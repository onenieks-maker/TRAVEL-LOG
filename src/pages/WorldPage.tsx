import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import { computeArchiveStats } from '../lib/stats';
import WorldMap from '../components/WorldMap';
import { fmtRange } from '../lib/format';
import { Icon } from '../components/Icon';
import { BRIGHT, colorFor } from '../lib/palette';

export default function WorldPage() {
  const { trips, photos, expenses, places } = useArchive();
  const stats = useMemo(() => computeArchiveStats(trips, photos, expenses, places), [trips, photos, expenses, places]);
  const [focusCode, setFocusCode] = useState<string | null>(null);

  const tripsByCountry = useMemo(() => {
    const m = new Map<string, typeof trips>();
    for (const t of trips) {
      if (!t.countryCode) continue;
      m.set(t.countryCode, [...(m.get(t.countryCode) || []), t]);
    }
    return m;
  }, [trips]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">MY WORLD</div>
          <h1 className="display">
            세계 지도 <em>footprints</em>
          </h1>
          <p className="page-sub">
            방문한 국가는 화려한 색으로, 다가올 여행지는 주황빛 점선으로 표시됩니다. 나라를 클릭하면 연결된 여행 앨범을 볼 수 있어요.
          </p>
        </div>
        <div className="chip-row">
          <span className="chip chip-sky">🌍 방문 {stats.visitedCountries.length}개국</span>
          <span className="chip chip-coral">✈️ 예정 {stats.upcomingCountries.length}개국</span>
        </div>
      </div>

      <div className="map-wrap">
        <WorldMap trips={trips} focusCode={focusCode} onSelectCountry={(c) => setFocusCode(c)} />
      </div>
      <div className="map-legend">
        <span>
          <span className="legend-dot" style={{ background: 'linear-gradient(135deg,#0EA5E9,#14B8A6)' }} />
          방문한 나라 ({stats.visitedCountries.length})
        </span>
        <span>
          <span className="legend-dot" style={{ background: '#FDBA74', border: '1.5px dashed #F43F5E' }} />
          방문 예정 ({stats.upcomingCountries.length})
        </span>
        <span>
          <span className="legend-dot" style={{ background: '#EFE6D8' }} />
          아직 기록 전
        </span>
        <span className="muted">· 확대/축소 버튼으로 지도를 움직여 보세요</span>
      </div>

      {trips.length === 0 && (
        <div className="notice notice-info mt-24">
          <Icon name="info" />
          <div>
            아직 여행 기록이 없습니다.{' '}
            <Link to="/import" className="link-btn">
              사진을 가져오면
            </Link>{' '}
            위치 기반으로 세계 지도에 발자국이 찍힙니다.
          </div>
        </div>
      )}

      {stats.visitedCountries.length > 0 && (
        <>
          <div className="section-head">
            <h2 className="section-title">🌍 방문한 나라</h2>
          </div>
          <div className="country-list">
            {stats.visitedCountries.map((c) => {
              const ts = tripsByCountry.get(c.code) || [];
              const active = focusCode === c.code;
              return (
                <div key={c.code} className={`country-row ${active ? 'active' : ''}`} onClick={() => setFocusCode(c.code)} role="button" tabIndex={0} data-testid={`country-row-${c.code}`}>
                  <span className="country-flag">{c.flag}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="country-name">{c.name}</div>
                    <div className="country-meta">
                      {c.continent} · {c.trips}회 여행 · 사진 {c.photos}장
                    </div>
                    {active && ts.length > 0 && (
                      <div className="stack mt-8" style={{ gap: 6 }}>
                        {ts.map((t) => (
                          <Link
                            key={t.id}
                            to={`/trips/${t.id}`}
                            className="chip chip-sky"
                            style={{ width: 'fit-content' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {t.title} · {fmtRange(t.startDate, t.endDate)} →
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="legend-dot" style={{ background: colorFor(c.code), marginRight: 0 }} />
                </div>
              );
            })}
          </div>
        </>
      )}

      {stats.upcomingCountries.length > 0 && (
        <>
          <div className="section-head">
            <h2 className="section-title">✈️ 방문 예정인 나라</h2>
          </div>
          <div className="country-list">
            {stats.upcomingCountries.map((c) => {
              const ts = trips.filter((t) => t.status === 'upcoming' && (t.countryCode === c.code || t.countryName === c.name));
              return (
                <div key={c.code || c.name} className={`country-row ${focusCode === c.code ? 'active' : ''}`} onClick={() => setFocusCode(c.code || null)} role="button" tabIndex={0}>
                  <span className="country-flag">{c.flag}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="country-name">{c.name}</div>
                    <div className="country-meta">다가올 여행 {ts.length}개</div>
                    {ts.map((t) => (
                      <Link key={t.id} to={`/trips/${t.id}`} className="chip chip-coral mt-8" style={{ width: 'fit-content', display: 'flex' }} onClick={(e) => e.stopPropagation()}>
                        {t.title} · {fmtRange(t.startDate, t.endDate)} →
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <div aria-hidden="true" style={{ display: 'none' }}>
        {BRIGHT.length}
      </div>
    </div>
  );
}
