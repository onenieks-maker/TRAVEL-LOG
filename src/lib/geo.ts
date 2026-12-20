import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { geoContains, geoCentroid } from 'd3-geo';
import iso from 'i18n-iso-countries';
import koLocale from 'i18n-iso-countries/langs/ko.json';
import enLocale from 'i18n-iso-countries/langs/en.json';
import topo from 'world-atlas/countries-110m.json';
import { CITIES, type CityEntry } from './cities';

iso.registerLocale(koLocale as never);
iso.registerLocale(enLocale as never);

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

const SPECIAL: Record<string, { a2: string; ko: string }> = {
  'N. Cyprus': { a2: 'CY', ko: '북키프로스' },
  Somaliland: { a2: 'SO', ko: '소말릴란드' },
  Kosovo: { a2: 'XK', ko: '코소보' },
  'W. Sahara': { a2: 'EH', ko: '서사하라' },
};

function alpha2ForNumeric(id: string | number | undefined, name: string): string | null {
  if (id !== undefined && id !== null && String(id) !== '-99') {
    const padded = String(id).padStart(3, '0');
    const a2 = iso.numericToAlpha2(padded) || iso.numericToAlpha2(String(Number(id)));
    if (a2) return a2;
  }
  const sp = SPECIAL[name];
  if (sp) return sp.a2;
  const byName = iso.getAlpha2Code(name, 'en');
  return byName || null;
}

const KO_OVERRIDES: Record<string, string> = {
  TW: '대만',
  RU: '러시아',
  CZ: '체코',
  PL: '폴란드',
  PT: '포르투갈',
  TN: '튀니지',
  AE: '아랍에미리트',
  CY: '키프로스',
  GE: '조지아',
  MK: '북마케도니아',
  SZ: '에스와티니',
  ZW: '짐바브웨',
  GW: '기니비사우',
  CD: '콩고민주공화국',
  PF: '프랑스령 폴리네시아',
  MP: '북마리아나 제도',
  GU: '괌',
  XK: '코소보',
};

export function koreanCountryName(a2: string | null | undefined, fallback = ''): string {
  if (!a2) return fallback;
  if (KO_OVERRIDES[a2]) return KO_OVERRIDES[a2];
  return iso.getName(a2, 'ko') || iso.getName(a2, 'en') || fallback;
}

export interface CountryFeatureProps {
  name: string;
  ko: string;
  a2: string | null;
}

let cachedFeatures: Feature<Geometry, CountryFeatureProps>[] | null = null;
let cachedGeoJson: FeatureCollection<Geometry, CountryFeatureProps> | null = null;

export function getWorldFeatures(): Feature<Geometry, CountryFeatureProps>[] {
  if (cachedFeatures) return cachedFeatures;
  const fc = feature(topo as never, ((topo as never as { objects: { countries: unknown } }).objects.countries) as never) as unknown as FeatureCollection<
    Geometry,
    { name: string }
  >;
  cachedFeatures = fc.features.map((f) => {
    const name = f.properties?.name || '';
    const a2 = alpha2ForNumeric((f as { id?: string | number }).id, name);
    let ko = koreanCountryName(a2, name);
    if (SPECIAL[name]) ko = SPECIAL[name].ko;
    return { ...f, properties: { name, ko, a2 } } as Feature<Geometry, CountryFeatureProps>;
  });
  return cachedFeatures;
}

export function getWorldGeoJson(): FeatureCollection<Geometry, CountryFeatureProps> {
  if (!cachedGeoJson) cachedGeoJson = { type: 'FeatureCollection', features: getWorldFeatures() };
  return cachedGeoJson;
}

const centroidCache = new Map<Feature<Geometry, CountryFeatureProps>, [number, number]>();

const containCache = new Map<string, { countryCode: string | null; countryName: string | null }>();

export function lookupCountry(lat: number, lng: number): { countryCode: string | null; countryName: string | null } {
  const key = `${lat.toFixed(1)},${lng.toFixed(1)}`;
  const hit = containCache.get(key);
  if (hit) return hit;
  const feats = getWorldFeatures();
  let found: Feature<Geometry, CountryFeatureProps> | null = null;
  for (const f of feats) {
    try {
      if (geoContains(f as never, [lng, lat])) {
        found = f;
        break;
      }
    } catch {
      /* malformed polygon — skip */
    }
  }
  if (!found) {
    // coast / simplified border fallback: nearest country centroid within 700 km
    let best = 900;
    for (const f of feats) {
      let c = centroidCache.get(f);
      if (!c) {
        const cc = geoCentroid(f as never) as [number, number];
        c = [cc[0], cc[1]];
        centroidCache.set(f, c);
      }
      const d = haversineKm(lat, lng, c[1], c[0]);
      if (d < best) {
        best = d;
        found = f;
      }
    }
  }
  const res = found
    ? { countryCode: found.properties.a2, countryName: found.properties.ko }
    : { countryCode: null, countryName: null };
  containCache.set(key, res);
  return res;
}

export function nearestCity(lat: number, lng: number, countryCode?: string | null, maxKm = 160): { city: CityEntry; km: number } | null {
  let best: CityEntry | null = null;
  let bestKm = Infinity;
  if (countryCode) {
    for (const c of CITIES) {
      if (c.country !== countryCode) continue;
      const d = haversineKm(lat, lng, c.lat, c.lng);
      if (d < bestKm) {
        bestKm = d;
        best = c;
      }
    }
  }
  if (best && bestKm <= maxKm) return { city: best, km: bestKm };
  bestKm = Infinity;
  best = null;
  for (const c of CITIES) {
    const d = haversineKm(lat, lng, c.lat, c.lng);
    if (d < bestKm) {
      bestKm = d;
      best = c;
    }
  }
  if (best && bestKm <= maxKm) return { city: best, km: bestKm };
  return null;
}

export function estimatePlace(lat: number, lng: number): {
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
} {
  const country = lookupCountry(lat, lng);
  const nc = nearestCity(lat, lng, country.countryCode, 180);
  return { ...country, city: nc ? nc.city.name : null };
}

export function flagEmoji(a2: string | null | undefined): string {
  if (!a2 || a2.length !== 2) return '🏳️';
  const code = a2.toUpperCase();
  if (code === 'XK') return '🇽🇰';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export function findCityByName(name: string): CityEntry | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  return (
    CITIES.find((c) => c.name === name.trim()) ||
    CITIES.find((c) => c.en.toLowerCase() === n) ||
    CITIES.find((c) => c.name.toLowerCase().includes(n)) ||
    null
  );
}

export function findCountryByName(name: string): { code: string; name: string } | null {
  const n = name.trim();
  if (!n) return null;
  for (const [code, ko] of Object.entries(KO_OVERRIDES)) {
    if (ko === n) return { code, name: ko };
  }
  const all = iso.getNames('ko') as Record<string, string>;
  for (const [code, ko] of Object.entries(all)) {
    const natural = koreanCountryName(code);
    if (natural === n) return { code, name: natural };
  }
  for (const [code] of Object.entries(all)) {
    const natural = koreanCountryName(code);
    if (natural.replace(/\s/g, '').includes(n.replace(/\s/g, ''))) return { code, name: natural };
  }
  const byEn = iso.getAlpha2Code(n, 'en');
  if (byEn) return { code: byEn, name: koreanCountryName(byEn) };
  const world = getWorldFeatures().find((f) => f.properties.name.toLowerCase() === n.toLowerCase() || f.properties.ko === n);
  if (world && world.properties.a2) return { code: world.properties.a2, name: world.properties.ko };
  return null;
}

export function countryOptions(): { code: string; name: string }[] {
  const all = iso.getNames('ko') as Record<string, string>;
  return Object.keys(all)
    .map((code) => ({ code, name: koreanCountryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

const CONTINENTS: Record<string, string> = {};
const addContinent = (cont: string, codes: string) => {
  for (const c of codes.split(' ')) if (c) CONTINENTS[c] = cont;
};
addContinent('아시아', 'KR KP JP CN TW HK MO MN VN LA KH TH MM MY SG ID PH BN TL IN PK BD LK NP BT MV IR IQ SA AE QA KW BH OM YE JO IL PS LB SY TR GE AM AZ KZ UZ TM KG TJ AF');
addContinent('유럽', 'GB IE FR DE IT ES PT NL BE LU CH AT CZ PL HU SK SI HR BA RS ME MK AL GR BG RO MD UA BY LT LV EE FI SE NO DK IS RU CY MT XK');
addContinent('북아메리카', 'US CA MX GT BZ SV HN NI CR PA CU JM HT DO PR BS BB TT');
addContinent('남아메리카', 'BR AR CL PE CO VE EC BO PY UY GY SR GF');
addContinent('오세아니아', 'AU NZ FJ PG SB VU WS TO PF NC GU MP');
addContinent('아프리카', 'EG LY TN DZ MA EH MR SD SS ET ER DJ SO KE UG TZ RW BI CD CG GA GQ CM NG NE TD CF SN GM GW GN SL LR CI GH TG BJ BF ML ZA NA BW ZW ZM MW MZ AO SZ LS MG MU SC KM CV');

export function continentOf(a2: string | null | undefined): string {
  if (!a2) return '기타';
  return CONTINENTS[a2] || '기타';
}

/** country centroids for plotting / map focus */
export function countryCentroid(a2: string): [number, number] | null {
  const f = getWorldFeatures().find((x) => x.properties.a2 === a2);
  if (!f) return null;
  const c = geoCentroid(f as never) as [number, number];
  return c; // [lng, lat]
}
