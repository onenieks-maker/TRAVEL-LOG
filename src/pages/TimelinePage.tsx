import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import { computeArchiveStats, tripDistanceKm } from '../lib/stats';
import { flagEmoji } from '../lib/geo';
import { fmtDuration, fmtKm, fmtRange } from '../lib/format';
import { BlobImage } from '../components/BlobImage';
import { coverPhotoOf } from '../components/TripCard';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/ui';
import { GRADS } from '../lib/palette';

export default function TimelinePage() {
  const { trips, photos, expenses, places } = useArchive();
  const navigate = useNavigate();
  const stats = useMemo(() => computeArchiveStats(trips, photos, expenses, places), [trips, photos, expenses, places]);

  const byYear = useMemo(() => {
    const m = new Map<string, typeof trips>();
    for (const t of stats.pastTrips) {
      const y = (t.startDate || '').slice(0, 4) || '미상';
      m.set(y, [...(m.get(y) || []), t]);
    }
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [stats.pastTrips]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow teal">MY TIMELINE</div>
          <h1 className="display">
            여행 연대기 <em>chronicle</em>
          </h1>
          <p className="page-sub">연도별로 정리된 나의 여행 역사. 최신 여행부터 과거까지 한눈에 흐름을 따라가 보세요.</p>
        </div>
        <Link to="/trips" className="btn btn-white">
          <Icon name="image" /> 앨범 그리드 보기
        </Link>
      </div>

      {stats.upcomingTrips.length > 0 && (
        <div className="card card-tint" style={{ padding: 18 }}>
          <div className="eyebrow coral">UPCOMING · 예정된 여행</div>
          <div className="stack mt-8" style={{ gap: 8 }}>
            {stats.upcomingTrips.map((t) => (
              <button key={t.id} className="tl-item" style={{ ['--dot' as string]: 'var(--coral)' }} onClick={() => navigate(`/trips/${t.id}`)}>
                <div className="tl-thumb">
                  <BlobImage source={coverPhotoOf(t, photos)?.thumb} alt={t.title} fallback="✈️" />
                </div>
                <div className="tl-main">
                  <div className="tl-date">
                    {fmtRange(t.startDate, t.endDate)} · {fmtDuration(t.startDate, t.endDate)}
                  </div>
                  <div className="tl-title">
                    {t.countryCode ? flagEmoji(t.countryCode) : '✈️'} {t.title}
                  </div>
                  <div className="tl-meta">
                    {t.countryName}
                    {t.cities.length ? ` · ${t.cities.join(', ')}` : ''}
                  </div>
                </div>
                <span className="tl-arrow">
                  <Icon name="chevronRight" />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {byYear.length === 0 && stats.upcomingTrips.length === 0 ? (
        <EmptyState
          emoji="🗓️"
          title="아직 여행 연대기가 비어 있어요"
          sub="사진을 가져와 여행 앨범을 만들면 연도별 연대기가 자동으로 정리됩니다."
          action={
            <Link to="/import" className="btn btn-primary">
              <Icon name="upload" /> 사진 가져오기
            </Link>
          }
        />
      ) : (
        byYear.map(([year, list], yi) => (
          <section key={year} data-testid={`timeline-year-${year}`}>
            <div className="timeline-year">
              <div className="year-num" style={{ ['--yg' as string]: GRADS[yi % GRADS.length] }}>
                {year}
              </div>
              <div className="year-meta">
                여행 {list.length}회 · {list.map((t) => t.countryName).filter((v, i, a) => a.indexOf(v) === i).join(', ')}
              </div>
              <div className="year-line" />
            </div>
            <div className="tl-items" style={{ ['--dot' as string]: yi % 2 === 0 ? '#0EA5E9' : '#F43F5E' }}>
              {list.map((t, i) => {
                const count = photos.filter((p) => p.tripId === t.id).length;
                const dist = tripDistanceKm(t, photos, places);
                const dot = ['#0EA5E9', '#F43F5E', '#14B8A6', '#F59E0B', '#8B5CF6', '#10B981'][i % 6];
                return (
                  <div key={t.id} className="tl-item" style={{ ['--dot' as string]: dot }} onClick={() => navigate(`/trips/${t.id}`)} role="button" tabIndex={0} data-testid={`timeline-item-${t.id}`}>
                    <div className="tl-thumb">
                      <BlobImage source={coverPhotoOf(t, photos)?.thumb} alt={t.title} fallback="🌍" />
                    </div>
                    <div className="tl-main">
                      <div className="tl-date">
                        {fmtRange(t.startDate, t.endDate)} · {fmtDuration(t.startDate, t.endDate)}
                      </div>
                      <div className="tl-title">{t.title}</div>
                      <div className="tl-meta">
                        <span className="chip" style={{ padding: '3px 9px', fontSize: 11 }}>
                          {t.countryCode ? flagEmoji(t.countryCode) : '🏳️'} {t.countryName}
                        </span>
                        {t.cities.length > 0 && <span>{t.cities.join(' · ')}</span>}
                        <span>📸 {count}장</span>
                        {dist > 0 && <span>🧭 {fmtKm(dist)}</span>}
                      </div>
                    </div>
                    <span className="tl-arrow">
                      <Icon name="chevronRight" />
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
