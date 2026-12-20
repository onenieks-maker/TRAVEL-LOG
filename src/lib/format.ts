export const pad2 = (n: number): string => String(n).padStart(2, '0');

/** local YYYY-MM-DD for a timestamp */
export function toDateStr(ts: number | Date): string {
  const d = typeof ts === 'number' ? new Date(ts) : ts;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** parse YYYY-MM-DD as local noon to avoid timezone off-by-one */
export function fromDateStr(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function isValidDateStr(s: string | null | undefined): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = fromDateStr(s);
  return !isNaN(d.getTime()) && toDateStr(d) === s;
}

export function daysBetween(a: string, b: string): number {
  const ms = fromDateStr(b).getTime() - fromDateStr(a).getTime();
  return Math.round(ms / 86400000);
}

/** inclusive nights: start 05-10, end 05-14 => 4 nights, 5 days */
export function tripNights(startDate: string, endDate: string): number {
  return Math.max(0, daysBetween(startDate, endDate));
}

export function addDaysStr(s: string, n: number): string {
  const d = fromDateStr(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

export function eachDate(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const nights = Math.min(370, Math.max(0, daysBetween(startDate, endDate)));
  for (let i = 0; i <= nights; i++) out.push(addDaysStr(startDate, i));
  return out;
}

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WEEKDAYS_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function weekdayKo(s: string): string {
  return WEEKDAYS_KO[fromDateStr(s).getDay()];
}
export function weekdayEn(s: string): string {
  return WEEKDAYS_EN[fromDateStr(s).getDay()];
}

/** 2024.05.10 */
export function fmtDot(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return '';
  const str = typeof s === 'number' ? toDateStr(s) : s;
  if (!isValidDateStr(str)) return '';
  return str.replace(/-/g, '.');
}

/** 2024년 5월 10일 (금) */
export function fmtLongKo(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return '';
  const str = typeof s === 'number' ? toDateStr(s) : s;
  if (!isValidDateStr(str)) return '';
  const d = fromDateStr(str);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${weekdayKo(str)})`;
}

/** 5월 10일 */
export function fmtMonthDayKo(s: string): string {
  if (!isValidDateStr(s)) return s;
  const d = fromDateStr(s);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** 2024.05.10 – 05.14 */
export function fmtRange(startDate: string, endDate: string): string {
  if (!startDate) return '';
  if (!endDate || startDate === endDate) return fmtDot(startDate);
  const a = fromDateStr(startDate);
  const b = fromDateStr(endDate);
  if (a.getFullYear() === b.getFullYear()) {
    if (a.getMonth() === b.getMonth()) {
      return `${fmtDot(startDate)} – ${pad2(b.getDate())}`;
    }
    return `${fmtDot(startDate)} – ${pad2(b.getMonth() + 1)}.${pad2(b.getDate())}`;
  }
  return `${fmtDot(startDate)} – ${fmtDot(endDate)}`;
}

export function fmtDuration(startDate: string, endDate: string): string {
  const n = tripNights(startDate, endDate);
  return n === 0 ? '당일치기' : `${n}박 ${n + 1}일`;
}

export function fmtNumber(n: number): string {
  return Math.round(n).toLocaleString('ko-KR');
}

export function fmtKRW(n: number): string {
  if (!isFinite(n)) return '₩0';
  return '₩' + Math.round(n).toLocaleString('ko-KR');
}

export function fmtCurrency(amount: number, currency: string): string {
  const symbols: Record<string, string> = {
    KRW: '₩',
    USD: '$',
    JPY: '¥',
    EUR: '€',
    PHP: '₱',
    THB: '฿',
    VND: '₫',
    SGD: 'S$',
    GBP: '£',
    CNY: '¥',
  };
  const sym = symbols[currency] || currency + ' ';
  return sym + Math.round(amount).toLocaleString('ko-KR');
}

export function fmtKm(km: number): string {
  if (!isFinite(km) || km <= 0) return '0 km';
  if (km >= 1000) return `${Math.round(km).toLocaleString('ko-KR')} km`;
  return `${Math.round(km)} km`;
}

export function fmtDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function dday(targetDate: string, today: Date = new Date()): number {
  const t = fromDateStr(targetDate).getTime();
  const now = fromDateStr(toDateStr(today)).getTime();
  return Math.round((t - now) / 86400000);
}

export function ddayLabel(n: number): string {
  if (n === 0) return 'D-DAY';
  if (n > 0) return `D-${n}`;
  return `D+${-n}`;
}

export function monthLabelEn(m: number): string {
  return ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][m] || '';
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
