/**
 * 좌표 ↔ 지명 (역지오코딩 · 장소 검색)
 *
 * - 오프라인 기본값: geo.ts 의 국가 경계 + 도시 목록 + 국내 권역 폴백 (네트워크 없이 즉시)
 * - 온라인 보강: HTTPS·CORS 를 지원하는 무료 공개 API (API 키 없음)
 *     1) BigDataCloud reverse-geocode-client  — 한국어 행정구역(시·도/시/구/동)에 강함
 *     2) Nominatim (OpenStreetMap)            — 역지오코딩 폴백 + 장소 검색
 *   실패·오프라인·차단(mini-app 처럼 외부 네트워크가 막힌 환경)이면 조용히 오프라인/수동 값으로 폴백한다.
 *   → fetch 오류를 console 에 찍지 않는다.
 */
import { estimatePlace, koreanCountryName, formatCoord } from './geo';
import { OFFLINE_MODE } from './offlineMode';

export interface GeocodePlace {
  /** 사람이 읽는 상세 지명 (예: 경기도 용인시 수지구 동천동) */
  placeName: string | null;
  city: string | null;
  countryName: string | null;
  countryCode: string | null;
  source: 'online' | 'offline';
}

export interface PlaceSearchResult {
  name: string;
  address: string;
  lat: number;
  lng: number;
  source: 'online' | 'offline';
}

const memCache = new Map<string, GeocodePlace>();
const CACHE_MAX = 600;

function cacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function canNetwork(): boolean {
  if (OFFLINE_MODE) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  } catch {
    /* ignore */
  }
  return typeof fetch === 'function';
}

async function fetchJson(url: string, timeoutMs = 3500): Promise<unknown | null> {
  if (!canNetwork()) return null;
  let ctrl: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    if (typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      timer = setTimeout(() => {
        try {
          ctrl?.abort();
        } catch {
          /* ignore */
        }
      }, timeoutMs);
    }
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: ctrl ? ctrl.signal : undefined,
      referrerPolicy: 'strict-origin-when-cross-origin',
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function dedupeTokens(tokens: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    const v = (t || '').trim();
    if (!v) continue;
    if (out.length && out[out.length - 1] === v) continue;
    if (out.includes(v)) continue;
    out.push(v);
  }
  return out;
}

interface BdcAdmin {
  name?: string;
  adminLevel?: number;
}

interface BdcResponse {
  countryName?: string;
  countryCode?: string;
  principalSubdivision?: string;
  city?: string;
  locality?: string;
  localityInfo?: { administrative?: BdcAdmin[] };
}

function fromBigDataCloud(lat: number, lng: number, d: BdcResponse): GeocodePlace | null {
  if (!d || typeof d !== 'object') return null;
  const cc = typeof d.countryCode === 'string' && d.countryCode ? d.countryCode.toUpperCase() : null;
  const countryName = typeof d.countryName === 'string' && d.countryName ? d.countryName : cc ? koreanCountryName(cc) : null;
  if (!cc && !countryName && !d.principalSubdivision && !d.locality) return null;
  const admins = Array.isArray(d.localityInfo?.administrative) ? d.localityInfo!.administrative! : [];
  // 국가(adminLevel 2)·대륙을 뺀 시·도 이하 행정구역만: 시·도 → 시 → 구 → 동
  const subAdmins = admins
    .filter((a) => typeof a?.name === 'string' && a.name && (a.adminLevel === undefined || a.adminLevel >= 4))
    .map((a) => a.name as string)
    .filter((n) => n !== d.countryName && n !== d.principalSubdivision);
  const firstSub = subAdmins.slice(0, 3);
  const tokens = dedupeTokens([d.principalSubdivision || null, ...firstSub, d.locality || null]);
  // 시·도가 없으면 countryName 으로 시작하지 않는다 (칩에 국가는 따로 표시)
  let placeName = tokens.join(' ');
  if (!placeName) placeName = countryName || '';
  // 너무 긴 지명(긴키 지방·기나이 같은 역사 지명 포함) 방지 — 최대 4토큰
  const parts = placeName.split(/\s+/).filter(Boolean);
  if (parts.length > 4) placeName = parts.slice(-4).join(' ');
  const city = typeof d.city === 'string' && d.city ? d.city : typeof d.locality === 'string' && d.locality ? d.locality : null;
  return {
    placeName: placeName || null,
    city,
    countryName: countryName || (cc ? koreanCountryName(cc) : null),
    countryCode: cc,
    source: 'online',
  };
}

interface NominatimAddress {
  country?: string;
  country_code?: string;
  state?: string;
  province?: string;
  region?: string;
  county?: string;
  city?: string;
  town?: string;
  village?: string;
  borough?: string;
  city_district?: string;
  district?: string;
  suburb?: string;
  quarter?: string;
  neighbourhood?: string;
  road?: string;
  house_number?: string;
}

interface NominatimReverse {
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
}

function fromNominatimReverse(d: NominatimReverse): GeocodePlace | null {
  if (!d || typeof d !== 'object') return null;
  const a = d.address || {};
  const cc = typeof a.country_code === 'string' && a.country_code ? a.country_code.toUpperCase() : null;
  const state = a.state || a.province || a.region || null;
  const city = a.city || a.town || a.village || a.county || null;
  const mid = a.borough || a.city_district || a.district || null;
  const local = a.suburb || a.quarter || a.neighbourhood || null;
  const road = a.road ? `${a.road}${a.house_number ? ' ' + a.house_number : ''}` : null;
  let tokens = dedupeTokens([state, city, mid, local]);
  if (tokens.length < 2 && road) tokens = dedupeTokens([...tokens, road]);
  if (!tokens.length && d.name) tokens = [d.name];
  if (!tokens.length && d.display_name) {
    tokens = d.display_name
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/^\d{4,}$/.test(s))
      .slice(0, 3);
  }
  const placeName = tokens.join(' ') || null;
  const countryName = typeof a.country === 'string' && a.country ? a.country : cc ? koreanCountryName(cc) : null;
  if (!placeName && !countryName) return null;
  return { placeName, city, countryName, countryCode: cc, source: 'online' };
}

/** 온라인 역지오코딩 — BigDataCloud 우선, 실패 시 Nominatim. 둘 다 실패하면 null. */
export async function reverseGeocodeOnline(lat: number, lng: number): Promise<GeocodePlace | null> {
  const key = cacheKey(lat, lng);
  const hit = memCache.get(key);
  if (hit) return hit;

  const bdcUrl =
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat.toFixed(6))}` +
    `&longitude=${encodeURIComponent(lng.toFixed(6))}&localityLanguage=ko`;
  const bdc = await fetchJson(bdcUrl, 3000);
  if (bdc) {
    const r = fromBigDataCloud(lat, lng, bdc as BdcResponse);
    if (r && (r.placeName || r.countryCode)) {
      remember(key, r);
      return r;
    }
  }

  await nominatimGate();
  const nomUrl =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat.toFixed(6))}` +
    `&lon=${encodeURIComponent(lng.toFixed(6))}&zoom=14&addressdetails=1&accept-language=ko`;
  const nom = await fetchJson(nomUrl, 3500);
  if (nom) {
    const r = fromNominatimReverse(nom as NominatimReverse);
    if (r) {
      remember(key, r);
      return r;
    }
  }
  return null;
}

function remember(key: string, place: GeocodePlace): void {
  if (memCache.size >= CACHE_MAX) {
    const first = memCache.keys().next().value;
    if (first !== undefined) memCache.delete(first);
  }
  memCache.set(key, place);
}

/** 오프라인 추정 → 온라인 상세 지명으로 보강한 최종 위치 정보 */
export async function reverseGeocode(lat: number, lng: number): Promise<GeocodePlace> {
  const est = estimatePlace(lat, lng);
  const offline: GeocodePlace = {
    placeName: [est.countryName, est.city].filter(Boolean).join(' ') || formatCoord(lat, lng),
    city: est.city,
    countryName: est.countryName,
    countryCode: est.countryCode,
    source: 'offline',
  };
  try {
    const online = await reverseGeocodeOnline(lat, lng);
    if (online) {
      return {
        placeName: online.placeName || offline.placeName,
        // 기존 오프라인 도시 버킷(예: '오사카'·'서울')과의 호환을 위해 city 는 오프라인이 있으면 유지
        city: est.city || online.city,
        countryName: est.countryName || online.countryName,
        countryCode: est.countryCode || online.countryCode,
        source: 'online',
      };
    }
  } catch {
    /* 오프라인 폴백 */
  }
  return offline;
}

// Nominatim 사용 정책: 초당 1회 이하
let lastNominatimAt = 0;
let nominatimChain: Promise<void> = Promise.resolve();
function nominatimGate(): Promise<void> {
  nominatimChain = nominatimChain.then(async () => {
    const wait = Math.max(0, 1100 - (Date.now() - lastNominatimAt));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastNominatimAt = Date.now();
  });
  return nominatimChain;
}

interface NominatimSearchItem {
  display_name?: string;
  name?: string;
  lat?: string;
  lon?: string;
}

/** 장소 검색 — Nominatim(한국어) 우선, 실패 시 오프라인 도시 목록(CITIES)으로 폴백 */
export async function searchPlaces(query: string, limit = 6): Promise<PlaceSearchResult[]> {
  const q = query.trim();
  if (q.length < 1) return [];
  const results: PlaceSearchResult[] = [];
  if (canNetwork() && q.length >= 2) {
    await nominatimGate();
    const url =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}` +
      `&limit=${limit}&addressdetails=0&accept-language=ko`;
    const data = await fetchJson(url, 4000);
    if (Array.isArray(data)) {
      for (const item of data as NominatimSearchItem[]) {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!isFinite(lat) || !isFinite(lng)) continue;
        const disp = (item.display_name || '').trim();
        const name = (item.name || disp.split(',')[0] || q).trim();
        results.push({ name, address: disp, lat, lng, source: 'online' });
      }
    }
  }
  if (!results.length) {
    // 오프라인 폴백: 내장 도시 목록
    const lower = q.toLowerCase();
    const { CITIES } = await import('./cities');
    const hits = CITIES.filter((c) => c.name.includes(q) || c.en.toLowerCase().includes(lower) || c.country.toLowerCase() === lower).slice(0, limit);
    for (const c of hits) {
      results.push({
        name: c.name,
        address: `${koreanCountryName(c.country)} · ${c.en}`,
        lat: c.lat,
        lng: c.lng,
        source: 'offline',
      });
    }
  }
  return results;
}
