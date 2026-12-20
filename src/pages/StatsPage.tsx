import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import { computeArchiveStats, expenseKRW } from '../lib/stats';
import { fmtKRW, fmtKm, fmtRange } from '../lib/format';
import { EXPENSE_CATEGORIES, EXPENSE_META, GRADS } from '../lib/palette';
import { Donut } from '../components/Charts';
import { EmptyState } from '../components/ui';
import { Icon } from '../components/Icon';

export default function StatsPage() {
  const { trips, photos, expenses, places } = useArchive();
  const stats = useMemo(() => computeArchiveStats(trips, photos, expenses, places), [trips, photos, expenses, places]);

  const maxTrips = Math.max(1, ...stats.byYear.map((y) => y.trips));
  const maxExpense = Math.max(1, ...stats.byYear.map((y) => y.expense));
  const maxPhotoYear = Math.max(1, ...stats.photoByYear.map((y) => y.count));
  const maxCountryTrips = Math.max(1, ...stats.visitedCountries.map((c) => c.trips));

  const catTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) m.set(e.category, (m.get(e.category) || 0) + expenseKRW(e));
    return EXPENSE_CATEGORIES.map((c) => ({ label: c, value: m.get(c) || 0, color: EXPENSE_META[c].color })).filter((d) => d.value > 0);
  }, [expenses]);

  const continentStats = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of stats.visitedCountries) m.set(c.continent, (m.get(c.continent) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [stats.visitedCountries]);

  if (trips.length === 0 && photos.length === 0) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <div className="eyebrow teal">STATS</div>
            <h1 className="display">
              여행 통계 <em>insights</em>
            </h1>
          </div>
        </div>
        <EmptyState
          emoji="📊"
          title="아직 통계가 없어요"
          sub="사진을 가져오고 여행 앨범을 만들면 국가·연도·경비 통계가 이곳에 쌓입니다."
          action={
            <Link to="/import" className="btn btn-primary">
              <Icon name="upload" /> 사진 가져오기
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow teal">STATS</div>
          <h1 className="display">
            여행 통계 <em>insights</em>
          </h1>
          <p className="page-sub">지금까지의 모든 여행을 숫자와 차트로 돌아봅니다.</p>
        </div>
        <Link to="/passport" className="btn btn-white">
          <Icon name="book" /> 디지털 여권 보기
        </Link>
      </div>

      <div className="stat-band" style={{ marginTop: 0 }}>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#0EA5E9,#14B8A6)', ['--sb' as string]: '#e0f2fe' }}>
          <div className="stat-ico">🌍</div>
          <div className="stat-val">{stats.visitedCountries.length}<small>개국</small></div>
          <div className="stat-label">방문 국가</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#FB7185,#F59E0B)', ['--sb' as string]: '#ffe4e6' }}>
          <div className="stat-ico">🧳</div>
          <div className="stat-val">{stats.tripCount}<small>회</small></div>
          <div className="stat-label">여행 횟수</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#8B5CF6,#F43F5E)', ['--sb' as string]: '#ede9fe' }}>
          <div className="stat-ico">📍</div>
          <div className="stat-val">{stats.cityCount}<small>곳</small></div>
          <div className="stat-label">방문 도시</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#10B981,#0EA5E9)', ['--sb' as string]: '#d1fae5' }}>
          <div className="stat-ico">✈️</div>
          <div className="stat-val">{Math.round(stats.totalDistanceKm).toLocaleString('ko-KR')}<small>km</small></div>
          <div className="stat-label">누적 이동 거리</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#FBBF24,#F97316)', ['--sb' as string]: '#fef3c7' }}>
          <div className="stat-ico">💰</div>
          <div className="stat-val" style={{ fontSize: 24 }}>{fmtKRW(stats.totalExpenseKRW)}</div>
          <div className="stat-label">누적 경비</div>
        </div>
      </div>

      <div className="grid-2 mt-24" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="eyebrow">TRIPS BY YEAR</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>📅 연도별 여행</h3>
          {stats.byYear.length ? (
            <div className="bar-chart mt-16" data-testid="stats-year-chart">
              {stats.byYear.map((y, i) => (
                <div className="bar-col" key={y.year}>
                  <div className="bar-val">{y.trips}회</div>
                  <div className={`bar-fill ${i % 3 === 1 ? 'coral' : i % 3 === 2 ? 'amber' : ''}`} style={{ height: `${Math.max(8, (y.trips / maxTrips) * 100)}%` }} />
                  <div className="bar-label">{y.year}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted small mt-16">다녀온 여행 앨범이 생기면 연도별 차트가 그려집니다.</div>
          )}
        </div>
        <div className="card">
          <div className="eyebrow">COUNTRY RANKING</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>🏆 국가별 방문 기록</h3>
          <div className="mt-16">
            {stats.visitedCountries.length ? (
              stats.visitedCountries.map((c, i) => (
                <div className="rank-row" key={c.code} data-testid="country-rank-row">
                  <div className="rank-num">{i + 1}</div>
                  <div>
                    <div className="rank-name">
                      {c.flag} {c.name} <span className="rank-sub">· {c.continent}</span>
                    </div>
                    <div className="rank-sub">도시 {c.cities.size}곳 · 사진 {c.photos}장</div>
                    <div className="rank-bar">
                      <span style={{ width: `${(c.trips / maxCountryTrips) * 100}%`, background: GRADS[i % GRADS.length] }} />
                    </div>
                  </div>
                  <div className="rank-value">{c.trips}회</div>
                </div>
              ))
            ) : (
              <div className="muted small">국가가 지정된 여행 앨범이 아직 없습니다.</div>
            )}
          </div>
        </div>
      </div>

      <div className="grid-2 mt-24" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="eyebrow amber">EXPENSE BY YEAR</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>💸 연도별 지출</h3>
          {stats.byYear.some((y) => y.expense > 0) ? (
            <div className="bar-chart mt-16">
              {stats.byYear.map((y) => (
                <div className="bar-col" key={y.year}>
                  <div className="bar-val">{y.expense > 0 ? `${Math.round(y.expense / 10000).toLocaleString()}만` : '0'}</div>
                  <div className="bar-fill amber" style={{ height: `${Math.max(8, (y.expense / maxExpense) * 100)}%` }} />
                  <div className="bar-label">{y.year}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted small mt-16">경비를 기록하면 연도별 지출 차트가 나타납니다.</div>
          )}
          {catTotals.length > 0 && (
            <div className="mt-24" style={{ borderTop: '1px dashed var(--line)', paddingTop: 18 }}>
              <div className="eyebrow coral">BY CATEGORY</div>
              <div className="mt-16">
                <Donut data={catTotals} centerLabel="TOTAL" centerValue={fmtKRW(stats.totalExpenseKRW)} />
              </div>
            </div>
          )}
        </div>
        <div className="card">
          <div className="eyebrow violet">PHOTO ARCHIVE</div>
          <h3 className="section-title" style={{ marginTop: 4 }}>📸 연도별 사진 아카이브</h3>
          {stats.photoByYear.length ? (
            <div className="bar-chart mt-16">
              {stats.photoByYear.slice(-10).map((y) => (
                <div className="bar-col" key={y.year}>
                  <div className="bar-val">{y.count}</div>
                  <div className="bar-fill violet" style={{ height: `${Math.max(8, (y.count / maxPhotoYear) * 100)}%` }} />
                  <div className="bar-label">{y.year}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted small mt-16">사진을 가져오면 촬영 연도별 분포가 표시됩니다.</div>
          )}
          <div className="mt-24" style={{ borderTop: '1px dashed var(--line)', paddingTop: 18 }}>
            <div className="eyebrow teal">CONTINENTS</div>
            <div className="chip-row mt-8">
              {continentStats.length ? (
                continentStats.map(([cont, n], i) => (
                  <span key={cont} className="chip" style={{ background: `${['#0EA5E9', '#F43F5E', '#14B8A6', '#F59E0B', '#8B5CF6', '#10B981'][i % 6]}1f`, color: 'var(--ink)' }}>
                    {cont} {n}개국
                  </span>
                ))
              ) : (
                <span className="muted small">대륙 정보가 없습니다.</span>
              )}
            </div>
            <div className="mt-16 small muted">
              최근 여행: {stats.pastTrips[0] ? `${stats.pastTrips[0].title} (${fmtRange(stats.pastTrips[0].startDate, stats.pastTrips[0].endDate)})` : '—'} · 누적 거리 {fmtKm(stats.totalDistanceKm)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
