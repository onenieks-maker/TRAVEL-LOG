import type { Expense, ItineraryItem, Photo, Place, StoryType, Trip, TripNote } from '../types';
import {
  eachDate,
  fmtDot,
  fmtDuration,
  fmtKRW,
  fmtMonthDayKo,
  fmtRange,
  tripNights,
  weekdayKo,
  fmtLongKo,
} from './format';
import { expenseKRW } from './stats';

export const STORY_TYPES: { id: StoryType; label: string; en: string; desc: string; emoji: string; color: string }[] = [
  { id: 'summary', label: '여행 전체 요약', en: 'OVERVIEW', desc: '여행의 시작과 끝, 하이라이트를 한 편의 매거진 기사로', emoji: '🧭', color: 'linear-gradient(135deg,#0EA5E9,#14B8A6)' },
  { id: 'daily', label: '날짜별 여행 기록', en: 'DAY BY DAY', desc: '하루하루의 사진·일정·장소를 날짜 순서대로 기록', emoji: '📅', color: 'linear-gradient(135deg,#14B8A6,#10B981)' },
  { id: 'family', label: '가족 여행 이야기', en: 'FAMILY', desc: '함께한 시간을 따뜻한 가족 일기로', emoji: '💛', color: 'linear-gradient(135deg,#F59E0B,#FB7185)' },
  { id: 'essay', label: '감성적인 여행 에세이', en: 'ESSAY', desc: '여행의 공기와 풍경을 담은 문학적 에세이', emoji: '🌅', color: 'linear-gradient(135deg,#FB7185,#8B5CF6)' },
  { id: 'sns', label: 'SNS용 짧은 후기', en: 'SNS POST', desc: '인스타그램·블로그에 바로 올릴 수 있는 짧은 글', emoji: '📱', color: 'linear-gradient(135deg,#F43F5E,#F59E0B)' },
];

export interface StoryContext {
  trip: Trip | null; // null = 전체 아카이브
  allTrips: Trip[];
  photos: Photo[];
  itinerary: ItineraryItem[];
  expenses: Expense[];
  notes: TripNote[];
  places: Place[];
}

export interface LocalStory {
  title: string;
  body: string;
}

function cityText(t: Trip): string {
  const cs = t.cities.filter(Boolean);
  if (cs.length >= 2) return cs.join(' · ');
  if (cs.length === 1) return cs[0];
  return t.countryName || '그곳';
}

function dayLines(ctx: StoryContext, t: Trip): { date: string; dayIdx: number; photos: Photo[]; items: ItineraryItem[]; places: Place[]; notes: TripNote[] }[] {
  const dates = eachDate(t.startDate, t.endDate);
  const allDates = new Set<string>(dates);
  for (const p of ctx.photos) if (p.tripId === t.id) allDates.add(p.takenDate);
  for (const i of ctx.itinerary) if (i.tripId === t.id) allDates.add(i.date);
  const sorted = [...allDates].filter(Boolean).sort();
  return sorted.map((date) => ({
    date,
    dayIdx: Math.max(0, dates.indexOf(date)) + 1,
    photos: ctx.photos.filter((p) => p.tripId === t.id && p.takenDate === date),
    items: ctx.itinerary.filter((i) => i.tripId === t.id && i.date === date).sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.order - b.order),
    places: ctx.places.filter((p) => p.tripId === t.id),
    notes: ctx.notes.filter((n) => n.tripId === t.id && n.date === date),
  }));
}

function placesOfTrip(t: Trip, ctx: StoryContext): string[] {
  const fromPlaces = ctx.places.filter((p) => p.tripId === t.id).map((p) => p.name);
  const fromCities = t.cities.filter(Boolean);
  const fromCaptions = ctx.photos.filter((p) => p.tripId === t.id && p.caption).map((p) => p.caption);
  return [...new Set([...fromPlaces, ...fromCities, ...fromCaptions])].filter(Boolean).slice(0, 6);
}

function tripExpense(t: Trip, ctx: StoryContext): number {
  return ctx.expenses.filter((e) => e.tripId === t.id).reduce((a, e) => a + expenseKRW(e), 0);
}

function photoSpotText(p: Photo): string {
  if (p.city) return p.city;
  if (p.countryName) return p.countryName;
  return '';
}

export function buildLocalStory(type: StoryType, ctx: StoryContext): LocalStory {
  if (!ctx.trip) return buildArchiveStory(type, ctx);
  const t = ctx.trip;
  const tctx: StoryContext = {
    ...ctx,
    photos: ctx.photos.filter((p) => p.tripId === t.id),
    itinerary: ctx.itinerary.filter((i) => i.tripId === t.id),
    expenses: ctx.expenses.filter((e) => e.tripId === t.id),
    notes: ctx.notes.filter((n) => n.tripId === t.id),
    places: ctx.places.filter((p) => p.tripId === t.id),
  };
  switch (type) {
    case 'daily':
      return dailyStory(t, tctx);
    case 'family':
      return familyStory(t, tctx);
    case 'essay':
      return essayStory(t, tctx);
    case 'sns':
      return snsStory(t, tctx);
    default:
      return summaryStory(t, tctx);
  }
}

function summaryStory(t: Trip, ctx: StoryContext): LocalStory {
  const nights = tripNights(t.startDate, t.endDate);
  const days = nights + 1;
  const places = placesOfTrip(t, ctx);
  const total = tripExpense(t, ctx);
  const paras: string[] = [];
  const title = `${t.title} — ${cityText(t)}의 ${days}일`;
  paras.push(
    `${fmtDot(t.startDate)}부터 ${fmtDuration(t.startDate, t.endDate)}. ${t.title}의 기록은 ${cityText(t)}에서 시작되었다. 이 앨범에는 사진 ${ctx.photos.length}장과 일정 ${ctx.itinerary.length}개, 메모 ${ctx.notes.length}편이 남아 있다.`,
  );
  if (t.summary) paras.push(t.summary);
  if (places.length) {
    paras.push(`이 여행에서 기억할 곳은 ${places.join(', ')}. ${places.length > 1 ? '서로 다른 풍경이 한 편의 이야기처럼 이어졌다.' : '한 곳에 오래 머물며 그 장소의 표정을 천천히 담았다.'}`);
  }
  const dl = dayLines(ctx, t).filter((d) => d.photos.length || d.items.length || d.notes.length);
  if (dl.length) {
    paras.push('— 여행 하이라이트 —');
    for (const d of dl.slice(0, 10)) {
      const bits: string[] = [];
      if (d.items.length) bits.push(d.items.map((i) => i.title).filter(Boolean).join(', '));
      if (d.photos.length) bits.push(`사진 ${d.photos.length}장`);
      if (d.notes.length) bits.push(d.notes.map((n) => n.title || n.body.slice(0, 24)).join(', '));
      if (bits.length) paras.push(`${d.dayIdx}일차 · ${fmtMonthDayKo(d.date)} (${weekdayKo(d.date)}) — ${bits.join(' / ')}`);
    }
  }
  if (t.lodgingNote) paras.push(`숙소 메모: ${t.lodgingNote}`);
  if (t.flightNote) paras.push(`항공 메모: ${t.flightNote}`);
  if (total > 0) paras.push(`이번 여행의 기록된 경비는 총 ${fmtKRW(total)}. 남은 사진과 메모를 더하면 ${cityText(t)}의 여행은 오래도록 꺼내 볼 수 있는 한 권의 이야기가 된다.`);
  else if (!dl.length) paras.push('아직 일정과 메모가 비어 있다면, 사진 한 장에 설명을 붙이는 것부터 시작해 보자. 기록은 그렇게 한 줄씩 쌓인다.');
  return { title, body: paras.join('\n\n') };
}

function dailyStory(t: Trip, ctx: StoryContext): LocalStory {
  const dl = dayLines(ctx, t);
  const title = `${t.title} · 날짜별 기록`;
  const paras: string[] = [];
  paras.push(`${fmtRange(t.startDate, t.endDate)} · ${fmtDuration(t.startDate, t.endDate)} · ${cityText(t)}. 하루하루의 순서대로 남긴 기록이다.`);
  let hasContent = false;
  for (const d of dl) {
    if (!d.photos.length && !d.items.length && !d.notes.length) continue;
    hasContent = true;
    const head = `DAY ${d.dayIdx} · ${fmtMonthDayKo(d.date)} (${weekdayKo(d.date)})`;
    const lines: string[] = [];
    if (d.items.length) {
      for (const i of d.items) {
        lines.push(`${i.time ? i.time + ' · ' : ''}${i.title}${i.note ? ' — ' + i.note : ''}`);
      }
    }
    if (d.photos.length) {
      const spots = [...new Set(d.photos.map(photoSpotText).filter(Boolean))];
      lines.push(
        `사진 ${d.photos.length}장${spots.length ? ' · ' + spots.join(', ') : ''}.` +
          (d.photos.some((p) => p.caption) ? ' ' + d.photos.filter((p) => p.caption).map((p) => `“${p.caption}”`).join(' ') : ''),
      );
    }
    for (const n of d.notes) lines.push(`${n.title ? n.title + ': ' : ''}${n.body}`);
    paras.push(`${head}\n${lines.join('\n')}`);
  }
  // notes without a date
  const undated = ctx.notes.filter((n) => !n.date);
  if (undated.length) {
    hasContent = true;
    paras.push(`— 여행 메모 —\n${undated.map((n) => `${n.title ? n.title + ': ' : ''}${n.body}`).join('\n')}`);
  }
  if (!hasContent) paras.push('아직 날짜별 사진이나 일정이 연결되지 않았다. 사진을 가져오거나 일정을 추가하면 하루하루의 기록이 이곳에 채워진다.');
  return { title, body: paras.join('\n\n') };
}

function familyStory(t: Trip, ctx: StoryContext): LocalStory {
  const nights = tripNights(t.startDate, t.endDate);
  const days = nights + 1;
  const places = placesOfTrip(t, ctx);
  const title = `우리 가족의 ${cityText(t)} 일기`;
  const paras: string[] = [];
  paras.push(
    `${fmtDot(t.startDate)}, 우리 가족은 ${cityText(t)}로 향했다. ${nights === 0 ? '하루 동안의 짧은 나들이' : `${nights}박 ${days}일 동안의 여행`}이었고, 돌아온 뒤에도 사진첩에는 ${ctx.photos.length}장의 웃는 얼굴이 남았다.`,
  );
  if (places.length >= 2) {
    paras.push(`${places.slice(0, 4).join(', ')}을 함께 걸으며 우리는 평소에 미처 말하지 못했던 것들을 나눴다. 같은 풍경을 바라보는 것만으로도 가족이라는 사실이 참 고마운 순간들이었다.`);
  } else {
    paras.push(`${places[0] || cityText(t)}에서 보낸 시간은 느리게 흘렀다. 함께 밥을 먹고, 함께 사진을 찍고, 함께 길을 잃어본 것까지도 모두 우리 가족의 이야기가 되었다.`);
  }
  const items = ctx.itinerary.map((i) => i.title).filter(Boolean);
  if (items.length) paras.push(`일정표에는 ${items.slice(0, 5).join(', ')} 같은 약속들이 적혀 있었다. 약속을 지키는 것보다 더 소중했던 건 그 옆에 가족이 함께 있었다는 것이다.`);
  const notes = ctx.notes.map((n) => n.body).filter(Boolean);
  if (notes.length) paras.push(`그날의 메모 한 줄을 다시 읽어 본다. “${notes[0].slice(0, 80)}” — 여행이 끝나도 마음에 남는 건 결국 이런 문장들이다.`);
  paras.push(`다음에도 또 함께 떠나자. 이 앨범의 ${ctx.photos.length}장의 사진은 앞으로도 우리 가족이 꺼내 볼 수 있는 가장 다정한 기록이다.`);
  return { title, body: paras.join('\n\n') };
}

function essayStory(t: Trip, ctx: StoryContext): LocalStory {
  const places = placesOfTrip(t, ctx);
  const title = `${cityText(t)}의 공기 — 한 편의 여행 에세이`;
  const p1 = `${fmtMonthDayKo(t.startDate)}의 ${cityText(t)}는 어떤 색이었을까. 사진 ${ctx.photos.length}장이 남은 이 여행을 돌아보면, 기억은 늘 빛과 냄새와 발걸음의 속도로 남는다.`;
  const p2 = places.length
    ? `우리는 ${places.slice(0, 3).join(', ')}${places.length > 3 ? ' 그리고 이름을 다 적지 못한 작은 골목들' : ''}을 천천히 지나왔다. 어딘가는 서둘렀고, 어딘가는 이유 없이 오래 머물렀다.`
    : `멈춰 서서 바라본 것들이 기억에 남는다. 같은 자리에서도 빛이 달라지면 완전히 다른 풍경이 된다는 것을 이 여행에서 배웠다.`;
  const p3 = ctx.notes.length
    ? `메모장에 남긴 문장들 — ${ctx.notes.map((n) => `“${(n.title || n.body).slice(0, 40)}”`).join(', ')}. 그때의 마음이 고스란히 남아 있다.`
    : `여행은 떠나는 일이 아니라, 돌아온 뒤에도 마음속에 풍경을 남기는 일이다.`;
  const dl = dayLines(ctx, t).filter((d) => d.photos.length || d.items.length);
  const p4 = dl.length
    ? `${dl.length}일 동안의 동선은 하나의 이야기처럼 이어졌다. ${dl[0].dayIdx}일차의 설렘, 그리고 마지막 날의 아쉬움까지 — ${t.title}은 그렇게 완성되었다.`
    : `아직 사진이 적게 남았더라도 괜찮다. 기억은 사진이 아니라 마음에 남는 것이니까.`;
  const p5 = `언젠가 이 앨범을 다시 열어볼 때, ${fmtRange(t.startDate, t.endDate)}의 ${cityText(t)}가 다시 그 자리에 있을 것이다.`;
  return { title, body: [p1, p2, p3, p4, p5].join('\n\n') };
}

function snsStory(t: Trip, ctx: StoryContext): LocalStory {
  const nights = tripNights(t.startDate, t.endDate);
  const cs = t.cities.filter(Boolean);
  const tags = new Set<string>(['TLog', '여행기록']);
  tags.add(`${(cs[0] || t.countryName || '여행').replace(/\s/g, '')}여행`);
  if (t.countryName) tags.add(t.countryName.replace(/\s/g, ''));
  for (const tg of t.tags) if (tg.trim()) tags.add(tg.replace(/\s/g, ''));
  const emoji = t.countryName?.includes('일본') ? '🗾' : t.countryName?.includes('프랑스') ? '🗼' : '✈️';
  const lines = [
    `${emoji} ${t.title} (${fmtRange(t.startDate, t.endDate)} · ${nights === 0 ? '당일' : `${nights}박 ${nights + 1}일`})`,
    `📍 ${cs.length ? cs.join(' · ') : t.countryName}`,
  ];
  const items = ctx.itinerary.map((i) => i.title).filter(Boolean).slice(0, 3);
  if (items.length) lines.push(`✨ ${items.join(' / ')}`);
  lines.push(`📸 사진 ${ctx.photos.length}장의 추억`);
  if (t.summary) lines.push(`💬 ${t.summary.slice(0, 70)}`);
  lines.push([...tags].slice(0, 8).map((x) => '#' + x).join(' '));
  return { title: `${t.title} — SNS 후기`, body: lines.join('\n') };
}

function archiveSummaryLine(t: Trip): string {
  return `${fmtRange(t.startDate, t.endDate)} · ${t.title} (${[t.cities.join(', '), t.countryName].filter(Boolean).join(' · ') || '미지정'})`;
}

function buildArchiveStory(type: StoryType, ctx: StoryContext): LocalStory {
  const past = ctx.allTrips.filter((t) => t.status === 'past').sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
  if (!past.length) {
    return {
      title: '아직 여행 이야기가 없어요',
      body: '사진을 가져와 AUTO DISCOVERY로 첫 여행 앨범을 만들어 보세요. 여행 앨범이 생기면 그 기록을 바탕으로 이야기가 만들어집니다.',
    };
  }
  const countries = new Set(past.map((t) => t.countryCode || t.countryName).filter(Boolean));
  const photos = ctx.photos;
  const expense = ctx.expenses.reduce((a, e) => a + expenseKRW(e), 0);
  const intro = `지금까지 ${countries.size}개국, ${past.length}번의 여행, 그리고 ${photos.length}장의 사진. T-Log와 함께 쌓아 온 여행의 역사다.`;

  if (type === 'sns') {
    const t = past[0];
    const tc: StoryContext = {
      trip: t,
      allTrips: ctx.allTrips,
      photos: photos.filter((p) => p.tripId === t.id),
      itinerary: ctx.itinerary.filter((i) => i.tripId === t.id),
      expenses: ctx.expenses.filter((e) => e.tripId === t.id),
      notes: ctx.notes.filter((n) => n.tripId === t.id),
      places: ctx.places.filter((p) => p.tripId === t.id),
    };
    const s = snsStory(t, tc);
    return { title: `최근 여행 ${t.title} — SNS 후기`, body: s.body };
  }

  const paras: string[] = [intro];
  if (type === 'daily') {
    paras.push('— 연도별 여행 기록 —');
    const byYear = new Map<string, Trip[]>();
    for (const t of past) {
      const y = (t.startDate || '').slice(0, 4) || '미상';
      byYear.set(y, [...(byYear.get(y) || []), t]);
    }
    for (const [y, ts] of [...byYear.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))) {
      paras.push(`${y}년\n${ts.map((t) => `· ${archiveSummaryLine(t)} — 사진 ${photos.filter((p) => p.tripId === t.id).length}장`).join('\n')}`);
    }
  } else if (type === 'family') {
    paras.push(`가족과 함께한 여행을 한 장씩 넘겨본다. ${past.slice(0, 5).map((t) => `${t.title}(${fmtDot(t.startDate)})`).join(', ')}에서 우리는 같은 계절을 함께 보냈다.`);
    paras.push('사진 속에서 가족은 늘 나란히 서 있다. 그 나란함이 이 아카이브의 가장 큰 자랑이다.');
  } else if (type === 'essay') {
    paras.push(`여행은 지도의 점이 아니라 시간의 결이 된다. ${past[0].title}의 기억, ${past[past.length - 1].title}의 설렘 — 서로 다른 계절의 조각들이 이제 한 권의 역사첩으로 모였다.`);
    paras.push('10년 뒤에, 20년 뒤에 이 기록을 다시 펼쳤을 때 오늘의 공기가 그대로 떠오르기를 바란다.');
  } else {
    paras.push('— 최근 여행 —');
    for (const t of past.slice(0, 3)) {
      const n = photos.filter((p) => p.tripId === t.id).length;
      const cs = [t.cities.join(' · '), t.countryName].filter(Boolean).join(', ');
      paras.push(`${t.title} · ${fmtRange(t.startDate, t.endDate)} · ${cs} · 사진 ${n}장`);
    }
    const years = new Set(past.map((t) => (t.startDate || '').slice(0, 4)).filter(Boolean));
    paras.push(`총 ${years.size}개 연도에 걸쳐 ${past.length}번의 여행이 기록되어 있다${expense > 0 ? `. 기록된 경비는 ${fmtKRW(expense)}` : ''}.`);
  }
  return { title: '나의 여행 아카이브 — 전체 요약', body: paras.join('\n\n') };
}

// ---------------- AI proxy (serverless) ----------------

export interface AIPayload {
  type: StoryType;
  lang: 'ko';
  trip: {
    title: string;
    countryName: string;
    cities: string[];
    startDate: string;
    endDate: string;
    summary: string;
    tags: string[];
    companions: string;
    lodgingNote: string;
    flightNote: string;
  };
  photos: { takenDate: string; city: string | null; caption: string }[];
  itinerary: { date: string; time: string; title: string; note: string; type: string }[];
  notes: { date: string; title: string; body: string }[];
  places: { name: string; city: string; note: string }[];
  expenseSummary: { totalKRW: number; byCategory: Record<string, number> };
}

export function buildAIPayload(type: StoryType, ctx: StoryContext): AIPayload {
  const t = ctx.trip;
  const photos = ctx.photos.filter((p) => !t || p.tripId === t.id);
  const itin = ctx.itinerary.filter((i) => !t || i.tripId === t.id);
  const notes = ctx.notes.filter((n) => !t || n.tripId === t.id);
  const places = ctx.places.filter((p) => !t || p.tripId === t.id);
  const exps = ctx.expenses.filter((e) => !t || e.tripId === t.id);
  const byCategory: Record<string, number> = {};
  for (const e of exps) byCategory[e.category] = (byCategory[e.category] || 0) + expenseKRW(e);
  return {
    type,
    lang: 'ko',
    trip: t
      ? {
          title: t.title,
          countryName: t.countryName,
          cities: t.cities,
          startDate: t.startDate,
          endDate: t.endDate,
          summary: t.summary,
          tags: t.tags,
          companions: t.companions,
          lodgingNote: t.lodgingNote,
          flightNote: t.flightNote,
        }
      : {
          title: '나의 전체 여행 아카이브',
          countryName: [...new Set(ctx.allTrips.filter((x) => x.status === 'past').map((x) => x.countryName))].join(', '),
          cities: [...new Set(ctx.allTrips.flatMap((x) => x.cities))].slice(0, 20),
          startDate: '',
          endDate: '',
          summary: ctx.allTrips
            .filter((x) => x.status === 'past')
            .map(archiveSummaryLine)
            .join(' / '),
          tags: [],
          companions: '',
          lodgingNote: '',
          flightNote: '',
        },
    photos: photos.map((p) => ({ takenDate: p.takenDate, city: p.city, caption: p.caption })),
    itinerary: itin.map((i) => ({ date: i.date, time: i.time, title: i.title, note: i.note, type: i.type })),
    notes: notes.map((n) => ({ date: n.date, title: n.title, body: n.body })),
    places: places.map((p) => ({ name: p.name, city: p.city, note: p.note })),
    expenseSummary: { totalKRW: exps.reduce((a, e) => a + expenseKRW(e), 0), byCategory },
  };
}

export interface ConsentSummary {
  lines: string[];
  photoCount: number;
  noteCount: number;
}

export function consentSummary(ctx: StoryContext): ConsentSummary {
  const payload = buildAIPayload('summary', ctx);
  const lines = [
    `여행 정보: 제목, 국가·도시, 기간, 태그${ctx.trip ? '' : ` (여행 ${ctx.allTrips.length}개 요약)`}`,
    `일정 ${payload.itinerary.length}건 · 메모 ${payload.notes.length}건 · 장소 ${payload.places.length}곳`,
    `사진 정보 ${payload.photos.length}건 (촬영 날짜·도시·사용자가 쓴 설명만)`,
    `경비 요약 ${fmtKRW(payload.expenseSummary.totalKRW)}`,
  ];
  return { lines, photoCount: payload.photos.length, noteCount: payload.notes.length };
}

export async function requestAIStory(proxyUrl: string, payload: AIPayload, timeoutMs = 20000): Promise<LocalStory> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`AI 서버 오류 (HTTP ${res.status})`);
    const data = (await res.json()) as Record<string, unknown>;
    const body = (data.body || data.story || data.text || data.content || '') as string;
    const title = (data.title as string) || 'AI 여행 스토리';
    if (typeof body !== 'string' || !body.trim()) throw new Error('AI 서버가 빈 응답을 보냈습니다');
    return { title, body: body.trim() };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw new Error('AI 서버 응답 시간 초과');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
