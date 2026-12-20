import type { Expense, Photo, Place, Trip } from '../types';
import { haversineKm, continentOf, flagEmoji } from './geo';

export function expenseKRW(e: Expense): number {
  if (e.currency === 'KRW') return e.amount;
  return typeof e.krwAmount === 'number' ? e.krwAmount : 0;
}

/** sum of travel legs: geo photos collapsed to distinct stops, else places */
export function tripDistanceKm(trip: Trip, photos: Photo[], places: Place[]): number {
  const geo = photos
    .filter((p) => p.tripId === trip.id && p.lat !== null && p.lng !== null && p.takenAt)
    .sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0));
  const pts: [number, number][] = [];
  for (const p of geo) {
    const lat = p.lat as number;
    const lng = p.lng as number;
    if (pts.length) {
      const [plat, plng] = pts[pts.length - 1];
      if (haversineKm(plat, plng, lat, lng) < 5) continue;
    }
    pts.push([lat, lng]);
  }
  if (pts.length >= 2) {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += haversineKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    return total;
  }
  const tp = places.filter((p) => p.tripId === trip.id).sort((a, b) => a.createdAt - b.createdAt);
  if (tp.length >= 2) {
    let total = 0;
    for (let i = 1; i < tp.length; i++) total += haversineKm(tp[i - 1].lat, tp[i - 1].lng, tp[i].lat, tp[i].lng);
    return total;
  }
  return 0;
}

export function tripDistanceCached(trip: Trip, photos: Photo[], places: Place[]): number {
  return tripDistanceKm(trip, photos, places);
}

export interface CountryStat {
  code: string;
  name: string;
  trips: number;
  cities: Set<string>;
  photos: number;
  flag: string;
  continent: string;
}

export interface ArchiveStats {
  visitedCountries: CountryStat[];
  upcomingCountries: { code: string; name: string; flag: string }[];
  pastTrips: Trip[];
  upcomingTrips: Trip[];
  tripCount: number;
  cityCount: number;
  photoCount: number;
  totalDistanceKm: number;
  totalExpenseKRW: number;
  byYear: { year: number; trips: number; photos: number; expense: number; days: number }[];
  photoByYear: { year: number; count: number }[];
  totals: { expenses: number };
}

function daysOfTrip(t: Trip): number {
  const a = new Date(t.startDate + 'T12:00:00').getTime();
  const b = new Date(t.endDate + 'T12:00:00').getTime();
  if (isNaN(a) || isNaN(b)) return 1;
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

export function computeArchiveStats(trips: Trip[], photos: Photo[], expenses: Expense[], places: Place[]): ArchiveStats {
  const past = trips.filter((t) => t.status === 'past').sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  const upcoming = trips.filter((t) => t.status === 'upcoming').sort((a, b) => (a.startDate < b.startDate ? -1 : 1));

  const map = new Map<string, CountryStat>();
  const cities = new Set<string>();
  for (const t of past) {
    const code = t.countryCode || `name:${t.countryName}`;
    if (!code) continue;
    let cs = map.get(code);
    if (!cs) {
      cs = {
        code,
        name: t.countryName || '미지정',
        trips: 0,
        cities: new Set(),
        photos: 0,
        flag: t.countryCode ? flagEmoji(t.countryCode) : '🏳️',
        continent: continentOf(t.countryCode),
      };
      map.set(code, cs);
    }
    cs.trips += 1;
    for (const c of t.cities) {
      if (c) {
        cs.cities.add(c);
        cities.add(c);
      }
    }
  }
  for (const p of photos) {
    if (p.tripId) {
      const t = trips.find((x) => x.id === p.tripId);
      if (t && t.status === 'past') {
        const code = t.countryCode || `name:${t.countryName}`;
        const cs = map.get(code);
        if (cs) cs.photos += 1;
      }
    }
    if (p.city && p.tripId) cities.add(p.city);
  }

  const upSeen = new Set<string>();
  const upcomingCountries: { code: string; name: string; flag: string }[] = [];
  for (const t of upcoming) {
    const code = t.countryCode || `name:${t.countryName}`;
    if (upSeen.has(code) || map.has(code)) continue;
    upSeen.add(code);
    upcomingCountries.push({ code: t.countryCode || '', name: t.countryName || '미지정', flag: t.countryCode ? flagEmoji(t.countryCode) : '🏳️' });
  }

  let totalDistanceKm = 0;
  for (const t of past) totalDistanceKm += tripDistanceKm(t, photos, places);

  const totalExpenseKRW = expenses.reduce((a, e) => a + expenseKRW(e), 0);

  const yearMap = new Map<number, { year: number; trips: number; photos: number; expense: number; days: number }>();
  for (const t of past) {
    const y = Number((t.startDate || '').slice(0, 4));
    if (!y) continue;
    const row = yearMap.get(y) || { year: y, trips: 0, photos: 0, expense: 0, days: 0 };
    row.trips += 1;
    row.days += daysOfTrip(t);
    row.photos += photos.filter((p) => p.tripId === t.id).length;
    row.expense += expenses.filter((e) => e.tripId === t.id).reduce((a, e) => a + expenseKRW(e), 0);
    yearMap.set(y, row);
  }
  // expenses without trip → attribute to year of date
  for (const e of expenses) {
    if (e.tripId) continue;
    const y = Number((e.date || '').slice(0, 4));
    if (!y) continue;
    const row = yearMap.get(y) || { year: y, trips: 0, photos: 0, expense: 0, days: 0 };
    row.expense += expenseKRW(e);
    yearMap.set(y, row);
  }
  const byYear = [...yearMap.values()].sort((a, b) => a.year - b.year);

  const pYear = new Map<number, number>();
  for (const p of photos) {
    const y = Number((p.takenDate || '').slice(0, 4));
    if (!y) continue;
    pYear.set(y, (pYear.get(y) || 0) + 1);
  }
  const photoByYear = [...pYear.entries()].map(([year, count]) => ({ year, count })).sort((a, b) => a.year - b.year);

  return {
    visitedCountries: [...map.values()].sort((a, b) => b.trips - a.trips || b.photos - a.photos),
    upcomingCountries,
    pastTrips: past,
    upcomingTrips: upcoming,
    tripCount: past.length,
    cityCount: cities.size,
    photoCount: photos.length,
    totalDistanceKm,
    totalExpenseKRW,
    byYear,
    photoByYear,
    totals: { expenses: expenses.length },
  };
}

// ---------- Passport badges ----------

export interface Badge {
  id: string;
  name: string;
  desc: string;
  emoji: string;
  color: string; // gradient css
  current: number;
  target: number;
  unlocked: boolean;
}

export function computeBadges(trips: Trip[], photos: Photo[], expenses: Expense[], places: Place[]): Badge[] {
  const s = computeArchiveStats(trips, photos, expenses, places);
  const past = s.pastTrips;
  const countries = s.visitedCountries.length;
  const continents = new Set(s.visitedCountries.map((c) => c.continent).filter((c) => c !== '기타')).size;
  const asia = s.visitedCountries.filter((c) => c.continent === '아시아').length;
  const europe = s.visitedCountries.filter((c) => c.continent === '유럽').length;
  const familyTrips = past.filter((t) => t.tags.some((x) => x.includes('가족')) || t.companions.includes('가족')).length;
  const repeat = s.visitedCountries.some((c) => c.trips >= 2) ? 1 : 0;
  const records = places.length + expenses.length + trips.reduce((n, t) => n + t.checklist.length, 0);
  const maxSingleTripDays = past.reduce((m, t) => Math.max(m, daysOfTrip(t)), 0);

  const mk = (id: string, name: string, desc: string, emoji: string, color: string, current: number, target: number): Badge => ({
    id,
    name,
    desc,
    emoji,
    color,
    current: Math.min(current, target),
    target,
    unlocked: current >= target,
  });

  return [
    mk('first', '첫 발자국', '첫 여행 앨범을 완성했습니다', '👟', 'linear-gradient(135deg,#0EA5E9,#14B8A6)', s.tripCount, 1),
    mk('c3', '3개국 탐험가', '서로 다른 3개국 방문', '🧭', 'linear-gradient(135deg,#14B8A6,#10B981)', countries, 3),
    mk('c5', '5개국 탐험가', '서로 다른 5개국 방문', '🌏', 'linear-gradient(135deg,#F59E0B,#FB7185)', countries, 5),
    mk('c10', '10개국 마스터', '서로 다른 10개국 방문', '🏆', 'linear-gradient(135deg,#F43F5E,#8B5CF6)', countries, 10),
    mk('asia', '아시아 여행자', '아시아 3개국 방문', '🌺', 'linear-gradient(135deg,#FB7185,#F59E0B)', asia, 3),
    mk('europe', '유럽 여행자', '유럽 3개국 방문', '🏰', 'linear-gradient(135deg,#0EA5E9,#8B5CF6)', europe, 3),
    mk('continents', '대륙 정복자', '3개 대륙 방문', '🗺️', 'linear-gradient(135deg,#10B981,#0EA5E9)', continents, 3),
    mk('family', '가족 여행자', '가족과 함께한 여행 3회', '💛', 'linear-gradient(135deg,#F59E0B,#FB7185)', familyTrips, 3),
    mk('p100', '사진 수집가', '사진 100장 아카이브', '📸', 'linear-gradient(135deg,#0EA5E9,#FB7185)', photos.length, 100),
    mk('p1000', '사진 아카이브 마스터', '사진 1,000장 아카이브', '📚', 'linear-gradient(135deg,#8B5CF6,#F43F5E)', photos.length, 1000),
    mk('km5000', '장거리 여행자', '누적 이동 거리 5,000km', '✈️', 'linear-gradient(135deg,#14B8A6,#0EA5E9)', Math.round(s.totalDistanceKm), 5000),
    mk('long', '오래 머문 여행자', '7일 이상 이어진 여행', '🌙', 'linear-gradient(135deg,#F59E0B,#F43F5E)', maxSingleTripDays >= 7 ? 1 : 0, 1),
    mk('repeat', '재방문자', '같은 나라를 두 번 이상 여행', '🔁', 'linear-gradient(135deg,#10B981,#F59E0B)', repeat, 1),
    mk('recorder', '기록의 달인', '장소·경비·준비물 기록 20개', '✍️', 'linear-gradient(135deg,#0EA5E9,#F59E0B)', records, 20),
  ];
}
