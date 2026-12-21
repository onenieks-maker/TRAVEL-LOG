import exifr from 'exifr';
import { estimatePlace } from './geo';
import { toDateStr } from './format';
import { parseTiffExif, parseXmpFallback, type TiffExifResult } from './exifTiff';

export const HEIC_EXT = /\.(heic|heif)$/i;

/**
 * Per-step / whole-file time budgets.
 * Android Pickle WebView에서 IndexedDB·crypto.subtle·createImageBitmap·heic2any·
 * OffscreenCanvas.convertToBlob 중 하나가 지연·대기 상태에 빠져도 가져오기 화면이
 * 0%에서 영원히 멈추지 않도록 모든 단계에 상한 시간을 둔다.
 */
export const ANALYZE_STEP_MS = {
  /** content:// 스트림 단 1회 읽기 상한 — 이 읽기가 넘으면 스트림을 다시 건드리지 않고 메타 폴백 */
  read: 5000,
  /** 전체 읽기 실패 시 EXIF만 구제하려고 파일 앞부분만 읽는 상한 */
  headRead: 1500,
  hash: 1500,
  /** EXIF 파싱 상한 — exifr가 느리면 자체 TIFF 파서 결과는 이미 확보돼 있다 */
  exif: 2500,
  heic: 3500,
  bitmap: 2000,
  imageLoad: 2000,
  encode: 2000,
  /** 썸네일 전체 상한 (EXIF와 분리) */
  thumbTotal: 4500,
  /** 파일 1장 분석 전체 상한 — 넘어도 지금까지 얻은 EXIF는 버리지 않는다 */
  analyzeTotal: 10000,
} as const;

/** EXIF/TIFF 헤더를 찾을 파일 앞부분 크기 (JPEG APP1·HEIC meta 는 파일 시작부에 있다) */
export const EXIF_HEAD_BYTES = 1024 * 1024;

/** promise가 ms 안에 끝나지 않거나 거절되면 fallback으로 해결한다. (지연된 원 promise의 거절도 여기서 흡수) */
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(value);
    };
    timer = setTimeout(() => finish(fallback), ms);
    try {
      promise.then(
        (v) => finish(v),
        () => finish(fallback),
      );
    } catch {
      finish(fallback);
    }
  });
}

export function isHeicFile(file: File): boolean {
  return /image\/(heic|heif)/i.test(file.type) || HEIC_EXT.test(file.name) || /ftypheic|ftypheix|ftyphevc|ftypmif1/i.test(file.type);
}

function fnv1a(bytes: Uint8Array, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function hex8(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

/**
 * 빠른 해시 폴백 — crypto.subtle가 없거나 1.5초 안에 끝나지 않는 WebView용.
 * 파일 크기·타입·메타 + 앞뒤 64KB 바이트로 64자 hex를 만든다. (접두 'fh'로 SHA-256과 구분)
 */
export async function fastHashBlob(blob: Blob, meta = ''): Promise<string> {
  const WIN = 65536;
  let head = new Uint8Array(0);
  let tail = new Uint8Array(0);
  try {
    if (blob.size > 0) {
      const headBuf = await withTimeout(blob.slice(0, Math.min(blob.size, WIN)).arrayBuffer(), 500, null as ArrayBuffer | null);
      if (headBuf) head = new Uint8Array(headBuf);
      if (blob.size > WIN) {
        const tailBuf = await withTimeout(blob.slice(Math.max(0, blob.size - WIN)).arrayBuffer(), 500, null as ArrayBuffer | null);
        if (tailBuf) tail = new Uint8Array(tailBuf);
      }
    }
  } catch {
    /* 바이트를 못 읽어도 메타 기반 해시는 만든다 */
  }
  let metaBytes: Uint8Array;
  try {
    metaBytes = new TextEncoder().encode(`${meta}|${blob.size}|${blob.type}`);
  } catch {
    metaBytes = new Uint8Array(0);
  }
  const h1 = fnv1a(head, 0x811c9dc5);
  const h2 = fnv1a(tail, 0x9e3779b9);
  const h3 = fnv1a(metaBytes, 0x85ebca6b);
  const h4 = fnv1a(metaBytes, (h1 ^ h2 ^ 0xc2b2ae35) >>> 0);
  return (
    'fh' +
    hex8(h1) +
    hex8(h2) +
    hex8(h3) +
    hex8(h4) +
    hex8(h1 ^ h3) +
    hex8(h2 ^ h4) +
    hex8(blob.size) +
    hex8(metaBytes.length)
  );
}

export async function sha256Blob(blob: Blob, meta = ''): Promise<string> {
  const subtle = typeof crypto !== 'undefined' ? (crypto as Crypto).subtle : undefined;
  if (!subtle || typeof subtle.digest !== 'function') {
    // 비보안 컨텍스트 등 crypto.subtle가 없는 WebView — 기다리지 않고 즉시 폴백
    return fastHashBlob(blob, meta);
  }
  const work = (async (): Promise<string | null> => {
    try {
      const buf = await blob.arrayBuffer();
      const digest = await subtle.digest('SHA-256', buf);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return null;
    }
  })();
  const hex = await withTimeout(work, ANALYZE_STEP_MS.hash, null as string | null);
  return hex || fastHashBlob(blob, meta);
}

/**
 * 이미 메모리로 읽어 둔 버퍼의 SHA-256.
 * content:// 원본 스트림을 다시 읽지 않으므로(blob.arrayBuffer() 재호출 0) WebView 스트림 충돌이 없다.
 * crypto.subtle가 없거나 1.5초 안에 끝나지 않으면 메모리 Blob 기반 빠른 해시로 폴백한다.
 */
export async function sha256Buffer(buf: ArrayBuffer, meta = '', type = 'image/jpeg'): Promise<string> {
  const memBlob = new Blob([buf], { type });
  const subtle = typeof crypto !== 'undefined' ? (crypto as Crypto).subtle : undefined;
  if (!subtle || typeof subtle.digest !== 'function') {
    return fastHashBlob(memBlob, meta);
  }
  const work = (async (): Promise<string | null> => {
    try {
      const digest = await subtle.digest('SHA-256', buf);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return null;
    }
  })();
  const hex = await withTimeout(work, ANALYZE_STEP_MS.hash, null as string | null);
  return hex || fastHashBlob(memBlob, meta);
}

/**
 * 파일명에서 촬영 날짜 추출 — EXIF가 없거나 읽기 실패한 사진의 폴백.
 * `20261219_203757.jpg`, `IMG_20261219_123456.jpg`, `2026-12-19.jpg`, `2026.12.19` 등을 지원.
 * 연도 2000~2035, 실제 달력에 존재하는 날짜만 인정한다.
 */
export function extractDateFromFilename(name: string): { takenAt: number; takenDate: string } | null {
  if (!name) return null;
  const base = name.split(/[\\/]/).pop() || name;
  const re = /(?:^|[^0-9])(20\d{2})([-_.]?)(0[1-9]|1[0-2])\2(0[1-9]|[12]\d|3[01])(?=$|[^0-9])/;
  const m = base.match(re);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[3]);
  const d = Number(m[4]);
  if (y < 2000 || y > 2035) return null;
  const dt = new Date(y, mo - 1, d, 12, 0, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return { takenAt: dt.getTime(), takenDate: toDateStr(dt.getTime()) };
}

export interface ExifResult {
  takenAt: number | null;
  lat: number | null;
  lng: number | null;
  camera: string | null;
  make: string | null;
  model: string | null;
  /** 사진에 GPSLatitude 태그는 있는데 OS가 값만 0/0(NaN)으로 가려 둔 경우 */
  gpsRedactedByOs: boolean;
}

type Dict = Record<string, unknown>;

function emptyExif(): ExifResult {
  return { takenAt: null, lat: null, lng: null, camera: null, make: null, model: null, gpsRedactedByOs: false };
}

function isPlainDict(v: unknown): v is Dict {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

/** exifr 출력(평탄화된 최상위 + 네임스페이스 객체)에서 태그 값을 찾는다. */
function pickTag(data: Dict, name: string): unknown {
  if (name in data) return data[name];
  for (const key of ['exif', 'tiff', 'xmp', 'xmpExif', 'xmpDM', 'photoshop']) {
    const ns = data[key];
    if (isPlainDict(ns) && name in ns) return ns[name];
  }
  for (const v of Object.values(data)) {
    if (isPlainDict(v) && name in v) return v[name];
  }
  return undefined;
}

function hasValidLatLng(lat: number | null, lng: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    isFinite(lat) &&
    isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
  );
}

/** "34,41.622N" · "135,30,8.28E" · "0/0" · "34.6937" 같은 좌표 토큰 하나를 숫자로. 0/0은 NaN. */
function parseCoordToken(token: string): number | null {
  const m = token.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
  if (m) {
    const num = Number(m[1]);
    const den = Number(m[2]);
    if (!isFinite(num) || !isFinite(den)) return null;
    if (den === 0) return num === 0 ? NaN : null;
    return num / den;
  }
  const n = Number(token);
  return isFinite(n) ? n : null;
}

/** XMP 등에 문자열/배열/숫자로 들어온 위도·경도를 십진수 도로 변환. 방향문자(N/S/E/W) 또는 Ref를 반영. */
function parseGpsCoord(value: unknown, ref?: unknown): number | null {
  if (value === null || value === undefined) return null;
  let explicitDir = '';
  const nums: number[] = [];

  if (typeof value === 'number') {
    if (!isFinite(value)) return null;
    nums.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'number') {
        if (!isFinite(item)) return null;
        nums.push(item);
      } else {
        const n = parseCoordToken(String(item));
        if (n === null) return null;
        nums.push(n);
      }
    }
  } else if (typeof value === 'string') {
    let text = value.trim();
    if (!text) return null;
    const dm = text.match(/^(.*?)\s*([NSEWnsew])\s*$/);
    if (dm) {
      explicitDir = dm[2].toUpperCase();
      text = dm[1].trim();
    }
    const tokens = text.replace(/[°º'"″]/g, ' ').split(/[,\s]+/).filter(Boolean);
    if (!tokens.length) return null;
    for (const t of tokens) {
      const n = parseCoordToken(t);
      if (n === null) return null;
      nums.push(n);
    }
  } else {
    return null;
  }

  if (!nums.length || nums.some((n) => !isFinite(n))) return null;
  const [d, m = 0, s = 0] = nums;
  let deg = d + m / 60 + s / 3600;
  if (!isFinite(deg)) return null;

  const refDir = typeof ref === 'string' ? ref.trim().toUpperCase().replace(/[^NSEW]/g, '') : '';
  const dir = explicitDir || refDir;
  if (dir) deg = (dir === 'S' || dir === 'W' ? -1 : 1) * Math.abs(deg);
  return deg;
}

function parseGpsPair(latVal: unknown, lngVal: unknown, latRef?: unknown, lngRef?: unknown): { lat: number; lng: number } | null {
  const lat = parseGpsCoord(latVal, latRef);
  const lng = parseGpsCoord(lngVal, lngRef);
  if (lat === null || lng === null || !hasValidLatLng(lat, lng)) return null;
  return { lat, lng };
}

/** GPSLatitude 값이 "태그는 있는데 0/0·NaN·0,0으로 마스킹"된 형태인지 */
function isMaskedGpsValue(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'number') return !isFinite(v) || Math.abs(v) < 1e-6;
  if (Array.isArray(v)) {
    return (
      v.length > 0 &&
      v.every((x) => {
        const n = typeof x === 'number' ? x : Number(x);
        return !isFinite(n) || Math.abs(n) < 1e-6;
      })
    );
  }
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return false;
    if (/^0+\s*\/\s*0+$/.test(s)) return true;
    const body = s.replace(/[NSEWnsew]$/, '').trim();
    const tokens = body.replace(/[°º'"″]/g, ' ').split(/[,\s]+/).filter(Boolean);
    if (!tokens.length) return false;
    return tokens.every((t) => {
      const n = parseCoordToken(t);
      return n !== null && (Number.isNaN(n) || Math.abs(n) < 1e-6);
    });
  }
  if (isPlainDict(v)) {
    if ('numerator' in v && 'denominator' in v) {
      const num = Number(v.numerator);
      const den = Number(v.denominator);
      return !isFinite(num) || !isFinite(den) || den === 0 || Math.abs(num) < 1e-6;
    }
  }
  return false;
}

function extractFromExifrData(data: Dict): ExifResult {
  const out = emptyExif();
  const candidates = [data.DateTimeOriginal, data.CreateDate, data.DateTimeDigitized, data.ModifyDate];
  for (const c of candidates) {
    if (c instanceof Date && !isNaN(c.getTime())) {
      out.takenAt = c.getTime();
      break;
    }
  }
  // exifr가 DMS를 십진수 도(latitude/longitude)로 계산해 둔 값
  let lat: number | null = typeof data.latitude === 'number' && isFinite(data.latitude) ? data.latitude : null;
  let lng: number | null = typeof data.longitude === 'number' && isFinite(data.longitude) ? data.longitude : null;
  if (!hasValidLatLng(lat, lng)) {
    lat = null;
    lng = null;
  }
  // XMP 태그(GPSLatitude/GPSLongitude 문자열) — EXIF에 없거나 0/0 마스킹된 경우 보조
  const gpsLat = pickTag(data, 'GPSLatitude');
  const gpsLng = pickTag(data, 'GPSLongitude');
  if (lat === null) {
    const pair = parseGpsPair(gpsLat, gpsLng, pickTag(data, 'GPSLatitudeRef'), pickTag(data, 'GPSLongitudeRef'));
    if (pair) {
      lat = pair.lat;
      lng = pair.lng;
    }
  }
  if (lat !== null && lng !== null && hasValidLatLng(lat, lng)) {
    out.lat = lat;
    out.lng = lng;
  } else {
    const hasGpsTag =
      gpsLat !== undefined ||
      (typeof data.latitude === 'number' && (!isFinite(data.latitude) || Math.abs(data.latitude) < 1e-6));
    out.gpsRedactedByOs =
      hasGpsTag &&
      (isMaskedGpsValue(gpsLat) ||
        (typeof data.latitude === 'number' && !isFinite(data.latitude)) ||
        (typeof data.latitude === 'number' && typeof data.longitude === 'number' && Math.abs(data.latitude) < 1e-6 && Math.abs(data.longitude) < 1e-6));
  }
  const make = typeof data.Make === 'string' ? data.Make.trim() : null;
  const model = typeof data.Model === 'string' ? data.Model.trim() : null;
  out.make = make;
  out.model = model;
  out.camera = [make, model].filter(Boolean).join(' ').trim() || null;
  return out;
}

async function parseExifWithExifr(input: Uint8Array, timeoutMs: number): Promise<Dict | undefined> {
  const work = (async (): Promise<Dict | undefined> => {
    try {
      // XMP(xmp: true)도 함께 읽어 EXIF에 없는 GPS나 XMP에만 있는 GPS까지 확인한다.
      return (await exifr.parse(input as never, { gps: true, tiff: true, exif: true, xmp: true, icc: false, iptc: false, jfif: false, ihdr: false })) as
        | Dict
        | undefined;
    } catch {
      return undefined;
    }
  })();
  return withTimeout(work, timeoutMs, undefined as Dict | undefined);
}

/**
 * 메모리 버퍼 하나에서 EXIF(촬영일·GPS·카메라)를 읽는다.
 *  1) 자체 TIFF/EXIF 파서(빅·리틀 엔디안, RATIONAL, GPS IFD) — 즉시·동기
 *  2) XMP 정규식 폴백 — exifr XMP 파서가 실패해도 GPS/날짜 구제
 *  3) exifr — HEIC/AVIF 컨테이너와 확장 태그를 보강 (상한 시간 뒤엔 버려도 1·2 결과는 유지)
 * 어느 한쪽이 실패해도 나머지 결과를 버리지 않는다.
 */
export async function parseExifBuffer(input: ArrayBuffer | Uint8Array, opts?: { exifrTimeout?: number }): Promise<ExifResult> {
  const out = emptyExif();
  let bytes: Uint8Array;
  try {
    bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  } catch {
    return out;
  }
  if (!bytes || bytes.length < 12) return out;

  let tiff: TiffExifResult | null = null;
  try {
    const scan = Math.min(bytes.length, 4 * 1024 * 1024);
    tiff = parseTiffExif(bytes, scan);
    if (!tiff.source && bytes.length > scan) {
      // HEIC 등 큰 컨테이너의 끝부분에 EXIF 아이템이 놓인 경우
      const tail = bytes.subarray(bytes.length - 2 * 1024 * 1024);
      const t2 = parseTiffExif(tail, tail.length);
      if (t2.source) tiff = t2;
    }
  } catch {
    tiff = null;
  }
  let xmp: ReturnType<typeof parseXmpFallback> | null = null;
  try {
    const needXmp = !tiff || tiff.lat === null || tiff.takenAt === null;
    if (needXmp) xmp = parseXmpFallback(bytes);
  } catch {
    xmp = null;
  }

  let data: Dict | undefined;
  try {
    data = await parseExifWithExifr(bytes, opts?.exifrTimeout ?? ANALYZE_STEP_MS.exif);
  } catch {
    data = undefined;
  }
  const fromExifr = data ? extractFromExifrData(data) : null;

  // 촬영 일시: exifr 우선, 없으면 자체 TIFF 파서, 없으면 XMP 폴백
  out.takenAt = fromExifr?.takenAt ?? tiff?.takenAt ?? xmp?.takenAt ?? null;

  // GPS: exifr 우선, 없으면 자체 TIFF 파서(빅·리틀 엔디안), 없으면 XMP
  let lat: number | null = fromExifr?.lat ?? null;
  let lng: number | null = fromExifr?.lng ?? null;
  if (!hasValidLatLng(lat, lng)) {
    lat = tiff && hasValidLatLng(tiff.lat, tiff.lng) ? tiff.lat : null;
    lng = lat !== null && tiff ? tiff.lng : null;
  }
  if (!hasValidLatLng(lat, lng)) {
    lat = xmp && hasValidLatLng(xmp.lat, xmp.lng) ? xmp.lat : null;
    lng = lat !== null && xmp ? xmp.lng : null;
  }
  if (hasValidLatLng(lat, lng)) {
    out.lat = lat;
    out.lng = lng;
    out.gpsRedactedByOs = false;
  } else {
    out.gpsRedactedByOs = !!(fromExifr?.gpsRedactedByOs || tiff?.gpsMasked || xmp?.gpsMasked);
  }

  const make = fromExifr?.make || tiff?.make || null;
  const model = fromExifr?.model || tiff?.model || null;
  out.make = make;
  out.model = model;
  out.camera = [make, model].filter(Boolean).join(' ').trim() || null;
  return out;
}

/** Blob 앞부분만 읽어 EXIF를 파싱한다 (하위 호환용). 전체 버퍼가 있으면 parseExifBuffer를 쓴다. */
export async function parseExif(file: Blob): Promise<ExifResult> {
  try {
    const head = file.slice(0, Math.min(file.size, EXIF_HEAD_BYTES));
    const buf = await withTimeout(head.arrayBuffer().catch(() => null as ArrayBuffer | null), ANALYZE_STEP_MS.headRead, null as ArrayBuffer | null);
    if (!buf || buf.byteLength < 12) return emptyExif();
    return await parseExifBuffer(buf, { exifrTimeout: ANALYZE_STEP_MS.exif });
  } catch {
    return emptyExif();
  }
}

export function placeholderThumbBlob(label = 'T-Log'): Blob {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0EA5E9"/><stop offset="0.55" stop-color="#14B8A6"/><stop offset="1" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect width="480" height="360" fill="url(#g)"/>
  <circle cx="352" cy="92" r="34" fill="#FFF7D6" opacity="0.9"/>
  <path d="M0 292 L128 196 L218 262 L306 178 L480 292 L480 360 L0 360 Z" fill="#FFFFFF" opacity="0.32"/>
  <path d="M0 316 L150 236 L258 300 L368 226 L480 300 L480 360 L0 360 Z" fill="#FFFFFF" opacity="0.22"/>
  <text x="50%" y="62%" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="36" fill="#FFFFFF" opacity="0.95">${label}</text>
</svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}

export interface ThumbResult {
  thumb: Blob;
  thumbMime: string;
  width: number;
  height: number;
}

async function decodeToBitmap(source: Blob): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    return await withTimeout(createImageBitmap(source), ANALYZE_STEP_MS.bitmap, null as ImageBitmap | null);
  } catch {
    return null;
  }
}

/** 비트맵/이미지를 캔버스에 그려 JPEG 썸네일로. OffscreenCanvas 우선, 실패·지연 시 DOM canvas로 폴백. */
async function encodeCanvas(bitmap: ImageBitmap | HTMLImageElement, iw: number, ih: number, maxSize: number): Promise<ThumbResult | null> {
  if (!iw || !ih) return null;
  const scale = Math.min(1, maxSize / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale));
  const h = Math.max(1, Math.round(ih * scale));

  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const oc = new OffscreenCanvas(w, h);
      const ctx = oc.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap as CanvasImageSource, 0, 0, w, h);
        const blob = await withTimeout(oc.convertToBlob({ type: 'image/jpeg', quality: 0.8 }), ANALYZE_STEP_MS.encode, null as Blob | null);
        if (blob) return { thumb: blob, thumbMime: 'image/jpeg', width: iw, height: ih };
      }
    } catch {
      /* DOM canvas로 폴백 */
    }
  }

  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap as CanvasImageSource, 0, 0, w, h);
    const toBlob = new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8);
      } catch {
        resolve(null);
      }
    });
    const blob = await withTimeout(toBlob, ANALYZE_STEP_MS.encode, null as Blob | null);
    if (!blob) return null;
    return { thumb: blob, thumbMime: 'image/jpeg', width: iw, height: ih };
  } catch {
    return null;
  }
}

/** 썸네일 생성 — 각 단계(createImageBitmap 2.5s · <img> 로드 2.5s · 인코딩 2.5s)에 상한. 실패 시 null → placeholder 폴백 */
export async function makeThumb(source: Blob, maxSize = 640): Promise<ThumbResult | null> {
  // 1) createImageBitmap
  const bmp = await decodeToBitmap(source);
  if (bmp) {
    try {
      const res = await encodeCanvas(bmp, bmp.width, bmp.height, maxSize);
      if (res) return res;
    } finally {
      try {
        bmp.close();
      } catch {
        /* noop */
      }
    }
  }

  // 2) HTMLImageElement 폴백
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  let url = '';
  try {
    url = URL.createObjectURL(source);
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      const t = setTimeout(() => resolve(null), ANALYZE_STEP_MS.imageLoad);
      image.onload = () => {
        clearTimeout(t);
        resolve(image);
      };
      image.onerror = () => {
        clearTimeout(t);
        resolve(null);
      };
      image.src = url;
    });
    if (!img) return null;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    return await encodeCanvas(img, iw, ih, maxSize);
  } catch {
    return null;
  } finally {
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* noop */
      }
    }
  }
}

export async function convertHeicToJpeg(file: Blob): Promise<Blob | null> {
  const work = (async (): Promise<Blob | null> => {
    try {
      const mod = await import('heic2any');
      const fn = (mod as { default?: (o: { blob: Blob; toType?: string; quality?: number }) => Promise<Blob | Blob[]> }).default || (mod as unknown as (o: { blob: Blob; toType?: string; quality?: number }) => Promise<Blob | Blob[]>);
      const res = await fn({ blob: file, toType: 'image/jpeg', quality: 0.88 });
      const blob = Array.isArray(res) ? res[0] : res;
      return blob instanceof Blob ? blob : null;
    } catch {
      return null;
    }
  })();
  // 4초 안에 변환되지 않으면 HEIC 변환 실패로 보고 원본 보관 + 플레이스홀더로 진행
  return withTimeout(work, ANALYZE_STEP_MS.heic, null as Blob | null);
}

export interface AnalyzedFile {
  hash: string;
  isHeic: boolean;
  heicConvertFailed: boolean;
  thumb: Blob;
  thumbMime: string;
  previewBlob: Blob | null;
  width: number;
  height: number;
  takenAt: number | null;
  takenDate: string;
  dateSource: 'exif' | 'filename' | 'none';
  lat: number | null;
  lng: number | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  camera: string | null;
  gpsRedactedByOs: boolean;
  /** 파일 자체를 읽지 못했을 때(0바이트·시간 초과)만 채워지는 짧은 진단 문구. 예: '파일 읽기 실패(0B)' */
  readError: string | null;
}

function fileMeta(file: File): string {
  return `${file.name || ''}|${file.size}|${file.lastModified || 0}`;
}

function fallbackThumb(): ThumbResult {
  return { thumb: placeholderThumbBlob(), thumbMime: 'image/svg+xml', width: 0, height: 0 };
}

/**
 * 6초 하드 타임아웃 · 읽기 실패 시 쓰는 최소 결과 — 원본 File 스트림은 절대 다시 읽지 않는다.
 * 파일명 날짜(20261219_203757.jpg 등)는 스트림 없이도 추출해 채우고, 해시는 메타 기반으로 만든다.
 */
async function fallbackAnalyzed(file: File, readError: string | null = null, exif: ExifResult | null = null): Promise<AnalyzedFile> {
  const isHeic = isHeicFile(file);
  let hash = '';
  try {
    // 빈 메모리 Blob → content:// 스트림 접근 0, 메타(name/size/lastModified) 기반 빠른 해시
    hash = await fastHashBlob(new Blob([]), fileMeta(file));
  } catch {
    hash = '';
  }
  const exifTaken = exif?.takenAt ?? null;
  const fnDate = exifTaken === null ? extractDateFromFilename(file.name) : null;
  const takenAt = exifTaken !== null ? exifTaken : fnDate ? fnDate.takenAt : null;
  const takenDate = exifTaken !== null ? toDateStr(exifTaken) : fnDate ? fnDate.takenDate : '';
  const dateSource: 'exif' | 'filename' | 'none' = exifTaken !== null ? 'exif' : fnDate ? 'filename' : 'none';
  const lat = exif && hasValidLatLng(exif.lat, exif.lng) ? exif.lat : null;
  const lng = lat !== null && exif ? exif.lng : null;
  const place = lat !== null && lng !== null ? estimatePlace(lat, lng) : null;
  const t = fallbackThumb();
  return {
    hash: hash || 'fh-timeout-' + file.size + '-' + (file.lastModified || 0),
    isHeic,
    heicConvertFailed: isHeic,
    thumb: t.thumb,
    thumbMime: t.thumbMime,
    previewBlob: null,
    width: 0,
    height: 0,
    takenAt,
    takenDate,
    dateSource,
    lat,
    lng,
    countryCode: place?.countryCode ?? null,
    countryName: place?.countryName ?? null,
    city: place?.city ?? null,
    camera: exif?.camera ?? null,
    gpsRedactedByOs: exif?.gpsRedactedByOs ?? false,
    readError,
  };
}

/**
 * 전체 File 읽기가 실패·시간 초과했을 때의 구조 요청 —
 * 파일 앞 1MB만 다시 읽어 EXIF(GPS·촬영일)라도 반드시 건져 낸다.
 */
async function rescueExifFromHead(file: File): Promise<ExifResult | null> {
  try {
    if (file.size <= 0) return null;
    const head = file.slice(0, Math.min(file.size, EXIF_HEAD_BYTES));
    const buf = await withTimeout(head.arrayBuffer().catch(() => null as ArrayBuffer | null), ANALYZE_STEP_MS.headRead, null as ArrayBuffer | null);
    if (!buf || buf.byteLength < 12) return null;
    return await parseExifBuffer(buf, { exifrTimeout: 1200 });
  } catch {
    return null;
  }
}

/**
 * 원본 File을 딱 1회 순차로 읽어 메모리 버퍼로 만든다 (4초 상한).
 * Android WebView의 content:// File은 동시에 여러 스트림으로 읽으면 충돌·지연되므로 이 한 번 외에는
 * 원본 스트림을 절대 건드리지 않는다.
 */
async function readOriginalOnce(file: File): Promise<{ buf: ArrayBuffer | null; error: string | null }> {
  try {
    const buf = await withTimeout(
      file.arrayBuffer().catch(() => null as ArrayBuffer | null),
      ANALYZE_STEP_MS.read,
      null as ArrayBuffer | null,
    );
    if (buf === null) return { buf: null, error: '파일 읽기 실패(시간 초과)' };
    if (buf.byteLength === 0) return { buf: null, error: '파일 읽기 실패(0B)' };
    return { buf, error: null };
  } catch {
    return { buf: null, error: '파일 읽기 실패(시간 초과)' };
  }
}

async function analyzeFileInner(file: File, onExif?: (e: ExifResult) => void): Promise<AnalyzedFile> {
  const isHeic = isHeicFile(file);
  const meta = fileMeta(file);

  // 1) 단일 순차 읽기 — 여기서 성공하면 이후 단계는 전부 메모리 Blob/버퍼에서만 동작한다.
  const read = await readOriginalOnce(file);
  if (!read.buf) {
    // 전체 읽기 실패 → 앞 1MB만 다시 읽어 EXIF(GPS·촬영일)를 구제한다.
    const rescued = await rescueExifFromHead(file);
    if (rescued) onExif?.(rescued);
    return fallbackAnalyzed(file, read.error || '파일 읽기 실패', rescued);
  }
  const buf = read.buf;
  const mime = file.type || (isHeic ? 'image/heic' : 'image/jpeg');
  const memBlob = new Blob([buf], { type: mime });

  // 2) EXIF 먼저 — 썸네일·HEIC 변환처럼 느린 단계보다 앞에 두어, 뒤가 느려도 GPS/시간을 절대 잃지 않는다.
  const exif = await parseExifBuffer(buf, { exifrTimeout: ANALYZE_STEP_MS.exif });
  onExif?.(exif);

  // 3) 해시 · (HEIC 변환) · 썸네일 — 모두 메모리 memBlob/buf 에서만, 썸네일은 전체 상한을 둔다
  const hashP = sha256Buffer(buf, meta, mime).catch(() => fastHashBlob(memBlob, meta));
  const previewP: Promise<Blob | null> = isHeic ? convertHeicToJpeg(memBlob) : Promise.resolve(null);
  const thumbWork = (async (): Promise<{ preview: Blob | null; thumb: ThumbResult | null }> => {
    const preview = await previewP;
    const thumb = await makeThumb(preview || memBlob, 640).catch(() => null);
    return { preview, thumb };
  })();
  const [hash, thumbBundle] = await Promise.all([
    hashP,
    withTimeout(thumbWork.catch(() => ({ preview: null as Blob | null, thumb: null as ThumbResult | null })), ANALYZE_STEP_MS.thumbTotal, {
      preview: null as Blob | null,
      thumb: null as ThumbResult | null,
    }),
  ]);

  let previewBlob: Blob | null = thumbBundle.preview;
  let heicConvertFailed = false;
  if (isHeic && !previewBlob) heicConvertFailed = true;
  let thumbRes: ThumbResult | null = thumbBundle.thumb;
  if (!thumbRes && previewBlob) {
    // preview conversion produced something undecodable
    previewBlob = null;
    heicConvertFailed = true;
  }
  if (!thumbRes) thumbRes = fallbackThumb();

  let countryCode: string | null = null;
  let countryName: string | null = null;
  let city: string | null = null;
  if (exif.lat !== null && exif.lng !== null) {
    const place = estimatePlace(exif.lat, exif.lng);
    countryCode = place.countryCode;
    countryName = place.countryName;
    city = place.city;
  }
  const fnDate = exif.takenAt === null ? extractDateFromFilename(file.name) : null;
  const takenAt = exif.takenAt !== null ? exif.takenAt : fnDate ? fnDate.takenAt : null;
  const takenDate = exif.takenAt !== null ? toDateStr(exif.takenAt) : fnDate ? fnDate.takenDate : '';
  const dateSource: 'exif' | 'filename' | 'none' = exif.takenAt !== null ? 'exif' : fnDate ? 'filename' : 'none';
  return {
    hash,
    isHeic,
    heicConvertFailed,
    thumb: thumbRes.thumb,
    thumbMime: thumbRes.thumbMime,
    previewBlob,
    width: thumbRes.width,
    height: thumbRes.height,
    takenAt,
    takenDate,
    dateSource,
    lat: exif.lat,
    lng: exif.lng,
    countryCode,
    countryName,
    city,
    camera: exif.camera,
    gpsRedactedByOs: exif.gpsRedactedByOs,
    readError: null,
  };
}

/**
 * Analyze one picked file: (1회 읽기) → EXIF → hash → (HEIC 변환) → thumbnail → 오프라인 국가/도시 추정.
 * 각 단계에 상한이 있고, 전체 상한(analyzeTotal)을 넘겨도 이미 읽은 EXIF(GPS·촬영일)는 버리지 않는다.
 */
export async function analyzeFile(file: File): Promise<AnalyzedFile> {
  let partialExif: ExifResult | null = null;
  const inner = analyzeFileInner(file, (e) => {
    partialExif = e;
  }).catch(() => null as AnalyzedFile | null);
  const res = await withTimeout(inner, ANALYZE_STEP_MS.analyzeTotal, null as AnalyzedFile | null);
  if (res) return res;
  // 전체 시간 초과 — 그동안 확보한 EXIF를 살리고, 없으면 파일 앞부분에서라도 EXIF를 구제한다.
  let exif = partialExif as ExifResult | null;
  if (!exif) exif = await withTimeout(rescueExifFromHead(file).catch(() => null), 2500, null as ExifResult | null);
  const fb = await withTimeout(fallbackAnalyzed(file, null, exif), 800, null as AnalyzedFile | null);
  if (fb) return fb;
  const fnDate = extractDateFromFilename(file.name);
  const t = fallbackThumb();
  const lat = exif && hasValidLatLng(exif.lat, exif.lng) ? exif.lat : null;
  const lng = lat !== null && exif ? exif.lng : null;
  const place = lat !== null && lng !== null ? estimatePlace(lat, lng) : null;
  return {
    hash: 'fh-timeout-' + file.size + '-' + (file.lastModified || 0),
    isHeic: isHeicFile(file),
    heicConvertFailed: isHeicFile(file),
    thumb: t.thumb,
    thumbMime: t.thumbMime,
    previewBlob: null,
    width: 0,
    height: 0,
    takenAt: exif?.takenAt ?? (fnDate ? fnDate.takenAt : null),
    takenDate: exif?.takenAt != null ? toDateStr(exif.takenAt) : fnDate ? fnDate.takenDate : '',
    dateSource: exif?.takenAt != null ? 'exif' : fnDate ? 'filename' : 'none',
    lat,
    lng,
    countryCode: place?.countryCode ?? null,
    countryName: place?.countryName ?? null,
    city: place?.city ?? null,
    camera: exif?.camera ?? null,
    gpsRedactedByOs: exif?.gpsRedactedByOs ?? false,
    readError: null,
  };
}
