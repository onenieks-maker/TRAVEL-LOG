/**
 * 자체 내장 TIFF/EXIF + GPS 파서 (의존성 0, 순수 JS).
 *
 * exifr가 실패·시간 초과·미지원 파일(삼성/아이폰 JPEG 변형, 일부 HEIC 컨테이너, TIFF 원본)이라도
 * JPEG APP1 `Exif\0\0` 또는 TIFF 헤더(`II*\0` / `MM\0*`)를 바이트에서 직접 읽어
 *  - 촬영 일시(DateTimeOriginal → DateTimeDigitized → DateTime)
 *  - GPS 위도·경도(GPSLatitude/GPSLongitude + N/S/E/W Ref, RATIONAL 0/0 감지)
 *  - 제조사·모델
 * 를 뽑아낸다. 빅엔디안(MM)·리틀엔디안(II) 모두 지원.
 */

export const TIFF_TYPE_SIZE: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
  13: 4, // IFD
};

export interface TiffExifResult {
  /** EXIF 벽시계(현지 시각) 기준 epoch ms — 기기 시간대와 무관하게 촬영지 벽시계 날짜를 보존 */
  takenAt: number | null;
  takenDateStr: string | null;
  lat: number | null;
  lng: number | null;
  make: string | null;
  model: string | null;
  /** GPSLatitude/GPSLongitude 태그가 파일 안에 존재하는지 */
  hasGpsTag: boolean;
  /** GPS 태그는 있는데 값이 0/0 등으로 가려져 있는지 */
  gpsMasked: boolean;
  endian: 'II' | 'MM' | null;
  /** 어느 컨테이너에서 찾았는지 */
  source: 'jpeg-app1' | 'tiff' | 'heic' | 'raw-scan' | null;
}

function emptyTiff(): TiffExifResult {
  return {
    takenAt: null,
    takenDateStr: null,
    lat: null,
    lng: null,
    make: null,
    model: null,
    hasGpsTag: false,
    gpsMasked: false,
    endian: null,
    source: null,
  };
}

/** 바이트에서 ASCII 문자열 `needle` 위치 찾기 (indexOf 로 후보를 빠르게 건너뛴다) */
function findBytes(hay: Uint8Array, needle: number[], start = 0, end = hay.length): number {
  const n = needle.length;
  const last = Math.min(end, hay.length) - n;
  const first = needle[0];
  let i = start;
  while (i <= last) {
    const p = hay.indexOf(first, i);
    if (p < 0 || p > last) return -1;
    let ok = true;
    for (let j = 1; j < n; j++) {
      if (hay[p + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return p;
    i = p + 1;
  }
  return -1;
}

const EXIF_HDR = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

function looksLikeTiffHeader(bytes: Uint8Array, o: number): boolean {
  if (o < 0 || o + 8 > bytes.length) return false;
  const ii = bytes[o] === 0x49 && bytes[o + 1] === 0x49 && bytes[o + 2] === 0x2a && bytes[o + 3] === 0x00;
  const mm = bytes[o] === 0x4d && bytes[o + 1] === 0x4d && bytes[o + 2] === 0x00 && bytes[o + 3] === 0x2a;
  if (!ii && !mm) return false;
  // IFD0 오프셋이 파일 범위 안인지 최소 검증
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const le = ii;
  const off = dv.getUint32(o + 4, le);
  return off >= 8 && o + off + 2 <= bytes.length;
}

/**
 * EXIF/TIFF 블록이 시작되는 오프셋을 찾는다.
 * - 파일이 TIFF 자체(`II*\0` / `MM\0*`)면 0
 * - JPEG APP1 / HEIC Exif 아이템 안의 `Exif\0\0` 뒤 TIFF 헤더
 *   (HEIC meta 안의 `infe` 박스 item_type 문자열 "Exif" 뒤에 00 00 이 이어져
 *    가짜 `Exif\0\0` 가 먼저 나올 수 있으므로, TIFF 헤더가 실제로 있는 후보만 채택한다)
 * - 그래도 없으면 앞부분에서 `II*\0`/`MM\0*` TIFF 헤더를 직접 찾는다 (HEIC Exif 아이템이 Exif\0\0 없이 시작하는 변형)
 */
export function locateTiff(bytes: Uint8Array, scanLimit = 512 * 1024): { offset: number; source: TiffExifResult['source'] } | null {
  const limit = Math.min(bytes.length, Math.max(scanLimit, 16));
  if (limit >= 8) {
    const ii = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00;
    const mm = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a;
    if ((ii || mm) && looksLikeTiffHeader(bytes, 0)) return { offset: 0, source: 'tiff' };
  }
  const isJpeg = bytes.length > 1 && bytes[0] === 0xff && bytes[1] === 0xd8;
  // 1) "Exif\0\0" + 유효 TIFF 헤더 후보 모두 검사
  let from = 0;
  while (from < limit) {
    const exifPos = findBytes(bytes, EXIF_HDR, from, limit);
    if (exifPos < 0) break;
    const o = exifPos + 6;
    if (looksLikeTiffHeader(bytes, o)) {
      const source: TiffExifResult['source'] = isJpeg ? 'jpeg-app1' : 'heic';
      return { offset: o, source };
    }
    from = exifPos + 1;
  }
  // 2) TIFF 헤더 직접 검색 (HEIC/AVIF 컨테이너의 Exif 아이템, 원시 TIFF 조각)
  let pos = 0;
  while (pos < limit) {
    const p = bytes.indexOf(0x49, pos);
    const q = bytes.indexOf(0x4d, pos);
    let cand: number;
    if (p < 0 && q < 0) break;
    if (p < 0) cand = q;
    else if (q < 0) cand = p;
    else cand = Math.min(p, q);
    if (cand + 8 > limit) break;
    if (looksLikeTiffHeader(bytes, cand)) {
      return { offset: cand, source: 'heic' };
    }
    pos = cand + 1;
  }
  return null;
}

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  /** 값이 위치한 TIFF 시작 기준 절대 오프셋 */
  valueOffset: number;
  /** 값이 4바이트 안에 인라인으로 들어있는지 */
  inline: boolean;
  entryOffset: number;
}

class TiffReader {
  view: DataView;
  le: boolean;
  base: number;
  length: number;
  constructor(view: DataView, le: boolean, base: number) {
    this.view = view;
    this.le = le;
    this.base = base;
    this.length = view.byteLength - base;
  }
  ok(rel: number, size: number): boolean {
    return rel >= 0 && rel + size <= this.length;
  }
  u16(rel: number): number {
    if (!this.ok(rel, 2)) return 0;
    return this.view.getUint16(this.base + rel, this.le);
  }
  u32(rel: number): number {
    if (!this.ok(rel, 4)) return 0;
    return this.view.getUint32(this.base + rel, this.le);
  }
  i32(rel: number): number {
    if (!this.ok(rel, 4)) return 0;
    return this.view.getInt32(this.base + rel, this.le);
  }
  readIfd(relOffset: number): IfdEntry[] {
    const entries: IfdEntry[] = [];
    if (!this.ok(relOffset, 2)) return entries;
    const count = this.u16(relOffset);
    if (count > 512) return entries;
    for (let i = 0; i < count; i++) {
      const eo = relOffset + 2 + i * 12;
      if (!this.ok(eo, 12)) break;
      const tag = this.u16(eo);
      const type = this.u16(eo + 2);
      const n = this.u32(eo + 4);
      const size = TIFF_TYPE_SIZE[type] ?? 0;
      if (!size) continue;
      const total = size * n;
      const inline = total <= 4;
      const valueOffset = inline ? eo + 8 : this.u32(eo + 8);
      entries.push({ tag, type, count: n, valueOffset, inline, entryOffset: eo });
    }
    return entries;
  }
  /** ASCII 문자열 값 */
  ascii(e: IfdEntry): string {
    const len = e.count;
    if (len <= 0 || len > 4096) return '';
    const start = e.inline ? e.valueOffset : e.valueOffset;
    const abs = this.base + start;
    if (abs < 0 || abs + len > this.view.byteLength) return '';
    let s = '';
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + abs, Math.min(len, 512));
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  }
  /** 숫자 배열 (BYTE/SHORT/LONG/SLONG/SSHORT/RATIONAL/SRATIONAL/FLOAT/DOUBLE) */
  numbers(e: IfdEntry): number[] {
    const out: number[] = [];
    const n = Math.min(e.count, 16);
    const size = TIFF_TYPE_SIZE[e.type] ?? 0;
    if (!size) return out;
    const start = e.valueOffset;
    for (let i = 0; i < n; i++) {
      const rel = start + i * size;
      if (!this.ok(rel, size)) break;
      const abs = this.base + rel;
      const v = this.view;
      switch (e.type) {
        case 1:
        case 7:
          out.push(v.getUint8(abs));
          break;
        case 6:
          out.push(v.getInt8(abs));
          break;
        case 3:
          out.push(v.getUint16(abs, this.le));
          break;
        case 8:
          out.push(v.getInt16(abs, this.le));
          break;
        case 4:
        case 13:
          out.push(v.getUint32(abs, this.le));
          break;
        case 9:
          out.push(v.getInt32(abs, this.le));
          break;
        case 5: {
          const num = v.getUint32(abs, this.le);
          const den = v.getUint32(abs + 4, this.le);
          out.push(den === 0 ? (num === 0 ? NaN : Number.POSITIVE_INFINITY) : num / den);
          break;
        }
        case 10: {
          const num = v.getInt32(abs, this.le);
          const den = v.getInt32(abs + 4, this.le);
          out.push(den === 0 ? (num === 0 ? NaN : Number.POSITIVE_INFINITY) : num / den);
          break;
        }
        case 11:
          out.push(v.getFloat32(abs, this.le));
          break;
        case 12:
          out.push(v.getFloat64(abs, this.le));
          break;
        default:
          break;
      }
    }
    return out;
  }
  /** 원시 rational 분자/분모 (0/0 마스킹 판별용) */
  rationalPairs(e: IfdEntry): { num: number; den: number }[] {
    const out: { num: number; den: number }[] = [];
    if (e.type !== 5 && e.type !== 10) return out;
    const n = Math.min(e.count, 8);
    for (let i = 0; i < n; i++) {
      const rel = e.valueOffset + i * 8;
      if (!this.ok(rel, 8)) break;
      const abs = this.base + rel;
      const num = e.type === 5 ? this.view.getUint32(abs, this.le) : this.view.getInt32(abs, this.le);
      const den = e.type === 5 ? this.view.getUint32(abs + 4, this.le) : this.view.getInt32(abs + 4, this.le);
      out.push({ num, den });
    }
    return out;
  }
}

/** "2024:05:10 10:00:00" → 기기 시간대와 무관한 벽시계 로컬 Date */
export function parseExifDateString(s: string): Date | null {
  const m = s.match(/(\d{4})[:\-.](\d{2})[:\-.](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = m[4] !== undefined ? Number(m[4]) : 0;
  const mi = m[5] !== undefined ? Number(m[5]) : 0;
  const sec = m[6] !== undefined ? Number(m[6]) : 0;
  if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d, h, mi, sec, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

function toDateStrLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dmsToDecimal(nums: number[], ref: string | null): number | null {
  if (!nums.length) return null;
  if (nums.some((n) => !isFinite(n))) return null;
  const [d, m = 0, s = 0] = nums;
  let deg = d + m / 60 + s / 3600;
  if (!isFinite(deg)) return null;
  const r = (ref || '').trim().toUpperCase();
  if (r === 'S' || r === 'W') deg = -Math.abs(deg);
  return deg;
}

/**
 * TIFF 헤더가 있는 바이트에서 EXIF/GPS를 직접 읽는다.
 * `scanLimit`까지에서 `Exif\0\0` 또는 TIFF 헤더를 찾는다.
 */
export function parseTiffExif(input: ArrayBuffer | Uint8Array, scanLimit = 512 * 1024): TiffExifResult {
  const out = emptyTiff();
  let bytes: Uint8Array;
  let buffer: ArrayBuffer;
  let byteOffset = 0;
  if (input instanceof Uint8Array) {
    bytes = input;
    buffer = input.buffer as ArrayBuffer;
    byteOffset = input.byteOffset;
  } else {
    bytes = new Uint8Array(input);
    buffer = input;
  }
  if (bytes.length < 16) return out;
  const loc = locateTiff(bytes, scanLimit);
  if (!loc) return out;
  const o = loc.offset;
  const le = bytes[o] === 0x49;
  const mm = bytes[o] === 0x4d && bytes[o + 1] === 0x4d;
  if (!le && !mm) return out;
  out.source = loc.source;
  out.endian = le ? 'II' : 'MM';

  const view = new DataView(buffer, byteOffset, bytes.length);
  const r = new TiffReader(view, le, o);
  if (r.length < 8) return out;
  const magic = r.u16(2);
  if (magic !== 42) return out;
  const ifd0Rel = r.u32(4);
  const ifd0 = r.readIfd(ifd0Rel);
  const byTag = (list: IfdEntry[], tag: number) => list.find((e) => e.tag === tag);

  let make: string | null = null;
  let model: string | null = null;
  let dateTime: string | null = null;
  let exifIfdPtr: number | null = null;
  let gpsIfdPtr: number | null = null;

  for (const e of ifd0) {
    if (e.tag === 0x010f) make = r.ascii(e) || null;
    else if (e.tag === 0x0110) model = r.ascii(e) || null;
    else if (e.tag === 0x0132) dateTime = r.ascii(e) || null;
    else if (e.tag === 0x8769) {
      const v = r.numbers(e);
      if (v.length) exifIfdPtr = v[0];
    } else if (e.tag === 0x8825) {
      const v = r.numbers(e);
      if (v.length) gpsIfdPtr = v[0];
    }
  }

  let dateOriginal: string | null = null;
  let dateDigitized: string | null = null;
  if (exifIfdPtr !== null) {
    const exifIfd = r.readIfd(exifIfdPtr);
    const dO = byTag(exifIfd, 0x9003);
    const dD = byTag(exifIfd, 0x9004);
    if (dO) dateOriginal = r.ascii(dO) || null;
    if (dD) dateDigitized = r.ascii(dD) || null;
  }

  const chosenDate = [dateOriginal, dateDigitized, dateTime].find((s) => s && s.trim() && !/^0000/.test(s.trim())) || null;
  if (chosenDate) {
    const dt = parseExifDateString(chosenDate);
    if (dt) {
      out.takenAt = dt.getTime();
      out.takenDateStr = toDateStrLocal(dt);
    }
  }

  if (gpsIfdPtr !== null && gpsIfdPtr > 0) {
    const gpsIfd = r.readIfd(gpsIfdPtr);
    const latE = byTag(gpsIfd, 2);
    const lngE = byTag(gpsIfd, 4);
    const latRefE = byTag(gpsIfd, 1);
    const lngRefE = byTag(gpsIfd, 3);
    if (latE || lngE) out.hasGpsTag = true;
    const latRef = latRefE ? r.ascii(latRefE) || null : null;
    const lngRef = lngRefE ? r.ascii(lngRefE) || null : null;
    let masked = false;
    let lat: number | null = null;
    let lng: number | null = null;
    if (latE) {
      const pairs = r.rationalPairs(latE);
      if (pairs.some((p) => p.den === 0 || (p.num === 0 && p.den === 0))) masked = true;
      const nums = r.numbers(latE);
      lat = dmsToDecimal(nums, latRef);
    }
    if (lngE) {
      const pairs = r.rationalPairs(lngE);
      if (pairs.some((p) => p.den === 0 || (p.num === 0 && p.den === 0))) masked = true;
      const nums = r.numbers(lngE);
      lng = dmsToDecimal(nums, lngRef);
    }
    const valid =
      lat !== null &&
      lng !== null &&
      isFinite(lat) &&
      isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6);
    if (valid) {
      out.lat = lat;
      out.lng = lng;
    } else if (out.hasGpsTag) {
      const allZero =
        (lat === null || !isFinite(lat) || Math.abs(lat as number) < 1e-6) &&
        (lng === null || !isFinite(lng) || Math.abs(lng as number) < 1e-6);
      out.gpsMasked = masked || allZero;
      // 값이 0,0 이 마스킹이라고 하더라도 태그 존재는 남겨 둔다
      if (allZero) out.gpsMasked = true;
    }
  }

  out.make = make;
  out.model = model;
  return out;
}

/** XMP 패킷에서 GPS 좌표/촬영일을 문자열 정규식으로 보조 추출 (exifr XMP 파서 실패 대비). */
export function parseXmpFallback(bytes: Uint8Array, scanLimit = 1024 * 1024): {
  lat: number | null;
  lng: number | null;
  takenAt: number | null;
  hasGpsTag: boolean;
  gpsMasked: boolean;
} {
  const res = { lat: null as number | null, lng: null as number | null, takenAt: null as number | null, hasGpsTag: false, gpsMasked: false };
  try {
    const limit = Math.min(bytes.length, scanLimit);
    // XMP는 보통 ASCII/UTF-8 텍스트 — latin1 적재로 바이트 손실 없이 정규식 검색
    let text = '';
    const CHUNK = 32768;
    for (let i = 0; i < limit; i += CHUNK) {
      text += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, Math.min(limit, i + CHUNK))) as number[]);
    }
    if (!/xmpmeta|xmp:|exif:GPS/i.test(text)) return res;
    const grab = (name: string): string | null => {
      const re = new RegExp(`(?:exif:)?${name}\\s*=\\s*["']([^"']+)["']`, 'i');
      const m = text.match(re);
      if (m) return m[1];
      const re2 = new RegExp(`<(?:exif:)?${name}[^>]*>\\s*([^<]+?)\\s*<`, 'i');
      const m2 = text.match(re2);
      return m2 ? m2[1] : null;
    };
    const latRaw = grab('GPSLatitude');
    const lngRaw = grab('GPSLongitude');
    const latRef = grab('GPSLatitudeRef');
    const lngRef = grab('GPSLongitudeRef');
    if (latRaw || lngRaw) res.hasGpsTag = true;
    const toDec = (raw: string | null, ref: string | null): number | null => {
      if (!raw) return null;
      let s = raw.trim();
      let dir = (ref || '').trim().toUpperCase();
      const dm = s.match(/^(.+?)\s*([NSEW])\s*$/i);
      if (dm) {
        dir = dm[2].toUpperCase();
        s = dm[1];
      }
      const tokens = s.replace(/[°º'’"″]/g, ' ').split(/[,\s]+/).filter(Boolean);
      const nums: number[] = [];
      for (const t of tokens) {
        const m = t.match(/^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
        if (m) {
          const n = Number(m[1]);
          const d = Number(m[2]);
          nums.push(d === 0 ? NaN : n / d);
        } else {
          const n = Number(t);
          if (!isFinite(n)) return null;
          nums.push(n);
        }
      }
      if (!nums.length || nums.some((n) => !isFinite(n))) return null;
      // "34,41.622N" 처럼 도,분(십진 분) 형식
      const [d, m = 0, sec = 0] = nums;
      let deg = d + m / 60 + sec / 3600;
      if (dir === 'S' || dir === 'W') deg = -Math.abs(deg);
      return deg;
    };
    let lat = toDec(latRaw, latRef);
    let lng = toDec(lngRaw, lngRef);
    if (lat !== null && lng !== null && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)) {
      res.lat = lat;
      res.lng = lng;
    } else if (res.hasGpsTag) {
      res.gpsMasked = true;
    }
    const dateRaw = grab('DateTimeOriginal') || grab('CreateDate') || grab('DateCreated') || grab('ModifyDate');
    if (dateRaw) {
      const dt = parseExifDateString(dateRaw);
      if (dt) res.takenAt = dt.getTime();
    }
  } catch {
    /* XMP 손상 — 무시 */
  }
  return res;
}
