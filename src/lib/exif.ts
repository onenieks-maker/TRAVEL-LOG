import exifr from 'exifr';
import { estimatePlace } from './geo';
import { toDateStr } from './format';

export const HEIC_EXT = /\.(heic|heif)$/i;

export function isHeicFile(file: File): boolean {
  return /image\/(heic|heif)/i.test(file.type) || HEIC_EXT.test(file.name) || /ftypheic|ftypheix|ftyphevc|ftypmif1/i.test(file.type);
}

export async function sha256Blob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ExifResult {
  takenAt: number | null;
  lat: number | null;
  lng: number | null;
  camera: string | null;
  make: string | null;
  model: string | null;
}

export async function parseExif(file: Blob): Promise<ExifResult> {
  const out: ExifResult = { takenAt: null, lat: null, lng: null, camera: null, make: null, model: null };
  try {
    const data = (await exifr.parse(file, { gps: true, tiff: true, exif: true, xmp: false, icc: false, iptc: false, jfif: false, ihdr: false })) as
      | Record<string, unknown>
      | undefined;
    if (!data) return out;
    const candidates = [data.DateTimeOriginal, data.CreateDate, data.ModifyDate, data.DateTimeDigitized];
    for (const c of candidates) {
      if (c instanceof Date && !isNaN(c.getTime())) {
        out.takenAt = c.getTime();
        break;
      }
    }
    const lat = data.latitude;
    const lng = data.longitude;
    if (typeof lat === 'number' && typeof lng === 'number' && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      if (!(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)) {
        out.lat = lat;
        out.lng = lng;
      }
    }
    const make = typeof data.Make === 'string' ? data.Make.trim() : null;
    const model = typeof data.Model === 'string' ? data.Model.trim() : null;
    out.make = make;
    out.model = model;
    out.camera = [make, model].filter(Boolean).join(' ').trim() || null;
  } catch {
    /* EXIF 없음 / 손상 — 오류 없이 진행 */
  }
  return out;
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

export async function makeThumb(source: Blob, maxSize = 640): Promise<ThumbResult | null> {
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(source);
  } catch {
    try {
      // HTMLImageElement fallback
      const url = URL.createObjectURL(source);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('decode failed'));
          image.src = url;
        });
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const scale = Math.min(1, maxSize / Math.max(iw, ih));
        const w = Math.max(1, Math.round(iw * scale));
        const h = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8));
        if (!blob) return null;
        return { thumb: blob, thumbMime: 'image/jpeg', width: iw, height: ih };
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      return null;
    }
  }
  if (!bmp) return null;
  const iw = bmp.width;
  const ih = bmp.height;
  try {
    const scale = Math.min(1, maxSize / Math.max(iw, ih));
    const w = Math.max(1, Math.round(iw * scale));
    const h = Math.max(1, Math.round(ih * scale));
    let blob: Blob | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const oc = new OffscreenCanvas(w, h);
      const ctx = oc.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bmp, 0, 0, w, h);
      blob = await oc.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bmp, 0, 0, w, h);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8));
    }
    if (!blob) return null;
    return { thumb: blob, thumbMime: 'image/jpeg', width: iw, height: ih };
  } catch {
    return null;
  } finally {
    bmp.close();
  }
}

export async function convertHeicToJpeg(file: Blob): Promise<Blob | null> {
  try {
    const mod = await import('heic2any');
    const fn = (mod as { default?: (o: { blob: Blob; toType?: string; quality?: number }) => Promise<Blob | Blob[]> }).default || (mod as unknown as (o: { blob: Blob; toType?: string; quality?: number }) => Promise<Blob | Blob[]>);
    const res = await fn({ blob: file, toType: 'image/jpeg', quality: 0.88 });
    const blob = Array.isArray(res) ? res[0] : res;
    return blob instanceof Blob ? blob : null;
  } catch {
    return null;
  }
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
  dateSource: 'exif' | 'none';
  lat: number | null;
  lng: number | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  camera: string | null;
}

/** Analyze one picked file: hash → EXIF → (HEIC 변환) → thumbnail → 오프라인 국가/도시 추정 */
export async function analyzeFile(file: File): Promise<AnalyzedFile> {
  const isHeic = isHeicFile(file);
  const hash = await sha256Blob(file);
  const exif = await parseExif(file);
  let previewBlob: Blob | null = null;
  let heicConvertFailed = false;
  if (isHeic) {
    previewBlob = await convertHeicToJpeg(file);
    if (!previewBlob) heicConvertFailed = true;
  }
  let thumbRes: ThumbResult | null = null;
  const source: Blob = previewBlob || file;
  thumbRes = await makeThumb(source, 640);
  if (!thumbRes && previewBlob) {
    // preview conversion produced something undecodable
    previewBlob = null;
    heicConvertFailed = true;
  }
  if (!thumbRes) {
    thumbRes = { thumb: placeholderThumbBlob(), thumbMime: 'image/svg+xml', width: 0, height: 0 };
  }
  let countryCode: string | null = null;
  let countryName: string | null = null;
  let city: string | null = null;
  if (exif.lat !== null && exif.lng !== null) {
    const place = estimatePlace(exif.lat, exif.lng);
    countryCode = place.countryCode;
    countryName = place.countryName;
    city = place.city;
  }
  return {
    hash,
    isHeic,
    heicConvertFailed,
    thumb: thumbRes.thumb,
    thumbMime: thumbRes.thumbMime,
    previewBlob,
    width: thumbRes.width,
    height: thumbRes.height,
    takenAt: exif.takenAt,
    takenDate: exif.takenAt ? toDateStr(exif.takenAt) : '',
    dateSource: exif.takenAt ? 'exif' : 'none',
    lat: exif.lat,
    lng: exif.lng,
    countryCode,
    countryName,
    city,
    camera: exif.camera,
  };
}
