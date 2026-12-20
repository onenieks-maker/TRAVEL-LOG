import type { Discovery, Photo } from '../types';
import { haversineKm, estimatePlace } from './geo';
import { addDaysStr, daysBetween, fmtRange, fmtDuration, tripNights } from './format';
import { uid } from '../db/db';

export interface DiscoveryCandidate {
  id: string;
  title: string;
  countryCode: string | null;
  countryName: string;
  cities: string[];
  startDate: string;
  endDate: string;
  photoIds: string[];
  centroidLat: number | null;
  centroidLng: number | null;
  distanceFromHomeKm: number | null;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
}

export interface DiscoveryStats {
  analyzed: number;
  dated: number;
  undated: number;
  geo: number;
  homeCity: string | null;
  homeCountry: string | null;
  homeAreaPhotos: number;
  awayPhotos: number;
  unknownDayPhotos: number;
}

export interface DiscoveryRun {
  candidates: DiscoveryCandidate[];
  stats: DiscoveryStats;
}

interface DayInfo {
  date: string;
  photos: Photo[];
  geo: Photo[];
  lat: number | null;
  lng: number | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  status: 'away' | 'near' | 'unknown';
  distHome: number | null;
}

const HOME_RADIUS_KM = 80;
const GAP_DAYS = 3; // 3일 차이 = 2일 공백

function mode<T>(arr: T[]): T | null {
  if (!arr.length) return null;
  const m = new Map<T, number>();
  for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
  let best: T | null = null;
  let bestN = -1;
  for (const [k, n] of m) {
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return best;
}

function centroid(photos: Photo[]): { lat: number; lng: number } | null {
  const geo = photos.filter((p) => p.lat !== null && p.lng !== null);
  if (!geo.length) return null;
  let lat = 0;
  let lng = 0;
  for (const p of geo) {
    lat += p.lat as number;
    lng += p.lng as number;
  }
  return { lat: lat / geo.length, lng: lng / geo.length };
}

interface HomeInfo {
  lat: number;
  lng: number;
  city: string | null;
  countryCode: string | null;
  countryName: string | null;
}

function detectHome(days: DayInfo[]): HomeInfo | null {
  const geoDays = days.filter((d) => d.lat !== null && d.lng !== null);
  if (!geoDays.length) return null;
  // score by (country|city) distinct-day count — home is where photo-days repeat the most
  const buckets = new Map<string, { days: DayInfo[]; city: string | null; cc: string | null; cn: string | null }>();
  for (const d of geoDays) {
    const key = `${d.countryCode || '??'}|${d.city || '??'}`;
    const b = buckets.get(key) || { days: [], city: d.city, cc: d.countryCode, cn: d.countryName };
    b.days.push(d);
    buckets.set(key, b);
  }
  let best: { days: DayInfo[]; city: string | null; cc: string | null; cn: string | null } | null = null;
  for (const b of buckets.values()) {
    if (!best || b.days.length > best.days.length) best = b;
  }
  if (!best) return null;
  // home city unknown → fall back to country-level bucket
  if (best.city === null) {
    let countryBest: { days: DayInfo[]; city: string | null; cc: string | null; cn: string | null } | null = null;
    for (const d of geoDays) {
      if (best.cc && d.countryCode !== best.cc) continue;
      if (!countryBest) countryBest = { days: [], city: null, cc: d.countryCode, cn: d.countryName };
      countryBest.days.push(d);
    }
    if (countryBest && countryBest.days.length >= best.days.length) best = countryBest;
  }
  const pts = best.days.flatMap((d) => d.geo);
  const c = centroid(pts);
  if (!c) return null;
  return { lat: c.lat, lng: c.lng, city: best.city, countryCode: best.cc, countryName: best.cn };
}

function featureName(c: Pick<DiscoveryCandidate, 'cities' | 'countryName' | 'startDate'>): string {
  const city = c.cities[0];
  if (city) return `${city} 여행`;
  if (c.countryName) return `${c.countryName} 여행`;
  return `${c.startDate.slice(0, 7).replace('-', '.')} 여행`;
}

function autoTitle(cities: string[], countryName: string, startDate: string): string {
  const cs = cities.filter(Boolean);
  if (cs.length >= 2) return `${cs[0]} · ${cs[1]} 여행`;
  if (cs.length === 1) return `${cs[0]} 여행`;
  if (countryName) return `${countryName} 여행`;
  return `${startDate.slice(0, 7).replace('-', '.')} 여행`;
}

export function runDiscovery(allPhotos: Photo[], dismissed: Discovery[] = []): DiscoveryRun {
  const dated = allPhotos.filter((p) => !!p.takenDate && !!p.takenAt);
  const undated = allPhotos.length - dated.length;
  const geo = dated.filter((p) => p.lat !== null && p.lng !== null);

  // group by local date
  const byDate = new Map<string, Photo[]>();
  for (const p of dated) {
    const arr = byDate.get(p.takenDate) || [];
    arr.push(p);
    byDate.set(p.takenDate, arr);
  }
  const dates = [...byDate.keys()].sort();

  // day info from ALL dated photos (home detection)
  const allDays: DayInfo[] = dates.map((date) => {
    const photos = (byDate.get(date) || []).slice().sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0));
    const g = photos.filter((p) => p.lat !== null && p.lng !== null);
    const c = centroid(g);
    const cc = mode(g.map((p) => p.countryCode).filter(Boolean) as string[]) || null;
    let cn = mode(g.map((p) => p.countryName).filter(Boolean) as string[]) || null;
    let city = mode(g.map((p) => p.city).filter(Boolean) as string[]) || null;
    if (c && (!cc || !cn)) {
      const est = estimatePlace(c.lat, c.lng);
      cn = cn || est.countryName;
      city = city || est.city;
    }
    return {
      date,
      photos,
      geo: g,
      lat: c ? c.lat : null,
      lng: c ? c.lng : null,
      countryCode: cc,
      countryName: cn,
      city,
      status: 'unknown',
      distHome: null,
    };
  });

  const home = detectHome(allDays);
  let homeAreaPhotos = 0;
  let awayPhotos = 0;
  let unknownDayPhotos = 0;

  for (const d of allDays) {
    if (d.lat !== null && d.lng !== null && d.lat !== undefined) {
      if (home) {
        const dist = haversineKm(home.lat, home.lng, d.lat as number, d.lng as number);
        d.distHome = dist;
        const diffCountry = !!(home.countryCode && d.countryCode && home.countryCode !== d.countryCode);
        d.status = dist > HOME_RADIUS_KM || diffCountry ? 'away' : 'near';
      } else {
        d.status = 'away';
      }
    } else {
      d.status = 'unknown';
    }
  }

  // unassigned photos only take part in candidates, but home detection uses all
  const unassignedDay = (d: DayInfo): number => d.photos.filter((p) => !p.tripId).length;

  const candidates: DiscoveryCandidate[] = [];

  // split into segments by >= 2 empty days
  const segments: DayInfo[][] = [];
  let cur: DayInfo[] = [];
  for (const d of allDays) {
    if (cur.length && daysBetween(cur[cur.length - 1].date, d.date) >= GAP_DAYS) {
      segments.push(cur);
      cur = [];
    }
    cur.push(d);
  }
  if (cur.length) segments.push(cur);

  for (const seg of segments) {
    // build runs of away/unknown days; near days break runs
    let run: DayInfo[] = [];
    const runs: DayInfo[][] = [];
    for (const d of seg) {
      if (d.status === 'near') {
        if (run.length) runs.push(run);
        run = [];
      } else {
        run.push(d);
      }
    }
    if (run.length) runs.push(run);

    for (const r of runs) {
      if (!r.some((d) => unassignedDay(d) > 0)) continue;
      const awayDays = r.filter((d) => d.status === 'away');
      if (awayDays.length) {
        // GPS 없는 날은 away 구간에 바로 붙은 앞뒤 1일만 포함한다
        const firstAway = r.findIndex((d) => d.status === 'away');
        let lastAway = firstAway;
        for (let i = r.length - 1; i >= 0; i--) {
          if (r[i].status === 'away') {
            lastAway = i;
            break;
          }
        }
        let s = firstAway;
        let e = lastAway;
        if (firstAway > 0 && daysBetween(r[firstAway - 1].date, r[firstAway].date) <= 1) s = firstAway - 1;
        if (lastAway < r.length - 1 && daysBetween(r[lastAway].date, r[lastAway + 1].date) <= 1) e = lastAway + 1;
        const used = r.slice(s, e + 1);
        const photoIds = used.flatMap((d) => d.photos.filter((p) => !p.tripId).map((p) => p.id));
        if (!photoIds.length) continue;
        const awayGeo = awayDays.flatMap((d) => d.geo);
        const c = centroid(awayGeo) || centroid(awayDays.flatMap((d) => d.photos));
        const countryCode = mode(awayDays.map((d) => d.countryCode).filter(Boolean) as string[]) || null;
        const countryName = mode(awayDays.map((d) => d.countryName).filter(Boolean) as string[]) || '';
        const cities: string[] = [];
        for (const d of awayDays) {
          if (d.city && !cities.includes(d.city)) cities.push(d.city);
        }
        const startDate = used[0].date;
        const endDate = used[used.length - 1].date;
        const nights = tripNights(startDate, endDate);
        const dayCount = nights + 1;
        const distList = awayDays.map((d) => d.distHome).filter((x): x is number => x !== null);
        const avgDist = distList.length ? distList.reduce((a, b) => a + b, 0) / distList.length : null;
        const unknownCount = used.filter((d) => d.status === 'unknown').reduce((n, d) => n + d.photos.filter((p) => !p.tripId).length, 0);
        const reasons: string[] = [];
        if (home) {
          const homeLabel = home.city || home.countryName || '거주지';
          if (avgDist !== null) reasons.push(`${homeLabel} 추정 위치에서 약 ${Math.round(avgDist).toLocaleString('ko-KR')}km`);
        }
        if (countryName) reasons.push(`${countryName}${cities.length ? ' · ' + cities.slice(0, 3).join(', ') : ''}`);
        reasons.push(`${fmtRange(startDate, endDate)} · ${fmtDuration(startDate, endDate)}`);
        reasons.push(`사진 ${photoIds.length}장`);
        const prevDate = addDaysStr(startDate, -1);
        const before = allDays.filter((d) => d.date <= prevDate);
        if (before.length && daysBetween(before[before.length - 1].date, startDate) >= GAP_DAYS) {
          reasons.push(`앞선 사진과 ${daysBetween(before[before.length - 1].date, startDate) - 1}일 공백`);
        }
        if (unknownCount > 0) reasons.push(`위치 정보 없는 사진 ${unknownCount}장 포함`);
        const confidence: DiscoveryCandidate['confidence'] =
          dayCount >= 3 && photoIds.length >= 6 ? 'high' : dayCount >= 2 || photoIds.length >= 3 ? 'medium' : 'low';
        candidates.push({
          id: uid(),
          title: autoTitle(cities, countryName, startDate),
          countryCode,
          countryName: countryName || '미지정',
          cities,
          startDate,
          endDate,
          photoIds,
          centroidLat: c ? c.lat : null,
          centroidLng: c ? c.lng : null,
          distanceFromHomeKm: avgDist,
          confidence,
          reasons,
        });
        awayPhotos += awayDays.reduce((n, d) => n + d.photos.length, 0);
      } else {
        // unknown-only run (GPS 없음) — 날짜만으로 추정하는 보수적 후보
        const datesInRun = r.map((d) => d.date);
        const photoIds = r.flatMap((d) => d.photos.filter((p) => !p.tripId).map((p) => p.id));
        if (!photoIds.length) continue;
        if (r.length < 2 || photoIds.length < 4) continue;
        const startDate = datesInRun[0];
        const endDate = datesInRun[datesInRun.length - 1];
        const reasons = [`위치 정보(GPS)가 없는 사진 ${photoIds.length}장`, `${fmtRange(startDate, endDate)} · ${fmtDuration(startDate, endDate)}`, '날짜 간격만으로 추정한 낮은 신뢰도 후보 · 꼭 확인 후 승인하세요'];
        candidates.push({
          id: uid(),
          title: `${startDate.slice(0, 7).replace('-', '.')} 여행 후보`,
          countryCode: null,
          countryName: '',
          cities: [],
          startDate,
          endDate,
          photoIds,
          centroidLat: null,
          centroidLng: null,
          distanceFromHomeKm: null,
          confidence: 'low',
          reasons,
        });
      }
    }
  }

  for (const d of allDays) {
    if (d.status === 'near') homeAreaPhotos += d.photos.length;
    else if (d.status === 'unknown') unknownDayPhotos += d.photos.length;
  }

  // drop candidates that were already dismissed (>=60% photo overlap)
  const dismissedSets = dismissed.filter((d) => d.status === 'dismissed').map((d) => new Set(d.photoIds));
  const filtered = candidates.filter((c) => {
    for (const set of dismissedSets) {
      const overlap = c.photoIds.filter((id) => set.has(id)).length;
      if (set.size && overlap / c.photoIds.length >= 0.6) return false;
    }
    return true;
  });
  filtered.sort((a, b) => (a.startDate < b.startDate ? 1 : -1));

  return {
    candidates: filtered,
    stats: {
      analyzed: allPhotos.length,
      dated: dated.length,
      undated,
      geo: geo.length,
      homeCity: home?.city || null,
      homeCountry: home?.countryName || null,
      homeAreaPhotos,
      awayPhotos,
      unknownDayPhotos,
    },
  };
}

export function candidateToDiscovery(c: DiscoveryCandidate): Discovery {
  return { ...c, status: 'pending', tripId: null, createdAt: Date.now() };
}

export { featureName }
