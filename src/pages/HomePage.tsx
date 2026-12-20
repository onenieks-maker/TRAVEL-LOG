import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useArchive } from '../db/hooks';
import { computeArchiveStats } from '../lib/stats';
import { flagEmoji } from '../lib/geo';
import { dday, ddayLabel, fmtDuration, fmtKm, fmtRange, fmtDot } from '../lib/format';
import { BlobImage } from '../components/BlobImage';
import TripCard, { coverPhotoOf } from '../components/TripCard';
import TripFormModal from '../components/TripFormModal';
import { Icon } from '../components/Icon';

export default function HomePage() {
  const { trips, photos, itinerary, expenses, notes, places } = useArchive();
  const navigate = useNavigate();
  const [showForm, setShowForm] = useState(false);

  const stats = useMemo(() => computeArchiveStats(trips, photos, expenses, places), [trips, photos, expenses, places]);
  const latest = stats.pastTrips[0] || null;
  const next = stats.upcomingTrips[0] || null;
  const heroTrip = latest || next;
  const heroIsUpcoming = !latest && !!next;
  const heroCover = heroTrip ? coverPhotoOf(heroTrip, photos) : undefined;

  const maxYearTrips = Math.max(1, ...stats.byYear.map((y) => y.trips));

  return (
    <div className="page">
      <section className="hero" data-testid="home-hero">
        {heroTrip && heroCover ? (
          <BlobImage source={heroCover.thumb || heroCover.blob} alt={heroTrip.title} className="hero-bg" fallback="" />
        ) : (
          <div className="hero-empty-art" aria-hidden="true">
            <div className="sun" />
            <div className="wave" />
            <div className="balloon">🎈</div>
            <div className="plane">✈️</div>
          </div>
        )}
        <div className="hero-content">
          <div className="hero-brandline">T-Log · Every Journey Becomes a Story</div>
          {heroTrip ? (
            <>
              <div className="hero-pill">
                <span>{heroIsUpcoming ? '✈️ 다가올 여행' : '🌍 최근 여행'}</span>
                <span>
                  {heroTrip.countryCode ? flagEmoji(heroTrip.countryCode) : ''} {heroTrip.countryName}
                </span>
                {heroIsUpcoming ? <span>· {ddayLabel(dday(heroTrip.startDate))}</span> : null}
              </div>
              <h1 className="hero-title">{heroTrip.title}</h1>
              <p className="hero-sub">
                {fmtRange(heroTrip.startDate, heroTrip.endDate)} · {fmtDuration(heroTrip.startDate, heroTrip.endDate)}
                {heroTrip.cities.length ? ` · ${heroTrip.cities.join(', ')}` : ''}
                {heroTrip.summary ? ` — ${heroTrip.summary}` : ''}
              </p>
              <div className="hero-actions">
                <button className="btn btn-coral btn-lg" onClick={() => navigate(`/trips/${heroTrip.id}`)}>
                  <Icon name="image" /> 여행 앨범 열기
                </button>
                <button className="btn btn-white btn-lg" onClick={() => navigate('/import')}>
                  <Icon name="upload" /> 사진 가져오기
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="hero-pill">
                <span>✨ 나만의 평생 여행 아카이브</span>
              </div>
              <h1 className="hero-title">사진 속 그날이, 한 권의 여행 이야기가 됩니다</h1>
              <p className="hero-sub">
                휴대폰 갤러리의 사진을 가져오면 촬영 날짜와 GPS를 읽어 과거 여행을 자동으로 복원하고, 지도·앨범·스토리로 남겨 드립니다.
              </p>
              <div className="hero-actions">
                <button className="btn btn-coral btn-lg" onClick={() => navigate('/import')} data-testid="hero-import">
                  <Icon name="upload" /> 사진 가져오기 시작
                </button>
                <button className="btn btn-white btn-lg" onClick={() => setShowForm(true)}>
                  <Icon name="plus" /> 여행 직접 만들기
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="stat-band" data-testid="home-stats">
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
          <div className="stat-label">누적 여행 거리</div>
        </div>
        <div className="stat-card" style={{ ['--sc' as string]: 'linear-gradient(135deg,#FBBF24,#F97316)', ['--sb' as string]: '#fef3c7' }}>
          <div className="stat-ico">📸</div>
          <div className="stat-val">{stats.photoCount.toLocaleString('ko-KR')}<small>장</small></div>
          <div className="stat-label">아카이브 사진</div>
        </div>
      </section>

      {next && (
        <section className="card mt-24" style={{ background: 'linear-gradient(120deg,#FFF7ED 0%,#FFE4E6 50%,#E0F2FE 100%)', border: '1px solid #FFE4D0' }} data-testid="home-next">
          <div className="row-between">
            <div>
              <div className="eyebrow coral">NEXT JOURNEY · 다가올 여행</div>
              <div className="display" style={{ fontSize: 30, marginTop: 6 }}>
                {next.countryCode ? flagEmoji(next.countryCode) : '✈️'} {next.title}
              </div>
              <div className="muted small mt-8">
                {fmtRange(next.startDate, next.endDate)} · {fmtDuration(next.startDate, next.endDate)}
                {next.cities.length ? ` · ${next.cities.join(', ')}` : ''}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div className="countdown-big">{ddayLabel(dday(next.startDate))}</div>
              <div className="muted small">{fmtDot(next.startDate)} 출발</div>
            </div>
          </div>
          <div className="mt-16">
            <Link to="/next" className="btn btn-coral btn-sm">
              <Icon name="plane" /> 다음 여행 준비하기
            </Link>
          </div>
        </section>
      )}

      {stats.pastTrips.length > 0 ? (
        <>
          <div className="section-head">
            <h2 className="section-title">🧭 최근 여행</h2>
            <Link to="/trips" className="link-btn">
              전체 앨범 보기 →
            </Link>
          </div>
          <div className="trip-grid">
            {stats.pastTrips.slice(0, 3).map((t) => (
              <TripCard key={t.id} trip={t} photos={photos} />
            ))}
          </div>

          <div className="grid-2 mt-24" style={{ alignItems: 'stretch' }}>
            <div className="card">
              <div className="eyebrow teal">YEARLY JOURNEY</div>
              <h3 className="section-title" style={{ marginTop: 6 }}>
                연도별 여행 통계
              </h3>
              {stats.byYear.length ? (
                <div className="bar-chart" data-testid="home-year-chart">
                  {stats.byYear.slice(-8).map((y, i) => (
                    <div className="bar-col" key={y.year}>
                      <div className="bar-val">{y.trips}회</div>
                      <div className={`bar-fill ${i % 3 === 1 ? 'coral' : i % 3 === 2 ? 'amber' : ''}`} style={{ height: `${Math.max(8, (y.trips / maxYearTrips) * 100)}%` }} />
                      <div className="bar-label">{y.year}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted small mt-16">아직 연도별 통계가 없어요.</p>
              )}
            </div>
            <div className="card">
              <div className="eyebrow violet">QUICK LINKS</div>
              <h3 className="section-title" style={{ marginTop: 6 }}>
                다음에 할 일
              </h3>
              <div className="stack mt-16">
                <button className="btn btn-white btn-block" onClick={() => navigate('/import')} style={{ justifyContent: 'space-between' }}>
                  <span>
                    <Icon name="upload" /> 사진 더 가져오기
                  </span>
                  <Icon name="chevronRight" />
                </button>
                <button className="btn btn-white btn-block" onClick={() => navigate('/discovery')} style={{ justifyContent: 'space-between' }}>
                  <span>
                    <Icon name="compass" /> AUTO DISCOVERY로 과거 여행 찾기
                  </span>
                  <Icon name="chevronRight" />
                </button>
                <button className="btn btn-white btn-block" onClick={() => navigate('/story')} style={{ justifyContent: 'space-between' }}>
                  <span>
                    <Icon name="sparkles" /> AI TRAVEL STORY 쓰기
                  </span>
                  <Icon name="chevronRight" />
                </button>
                <button className="btn btn-white btn-block" onClick={() => navigate('/backup')} style={{ justifyContent: 'space-between' }}>
                  <span>
                    <Icon name="download" /> ZIP 백업으로 소중한 사진 지키기
                  </span>
                  <Icon name="chevronRight" />
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <section className="mt-24">
          <div className="section-head">
            <h2 className="section-title">🚀 이렇게 시작하면 됩니다</h2>
          </div>
          <div className="grid-3">
            {[
              { n: '01', emoji: '📸', title: 'PHOTO IMPORT', desc: '휴대폰 갤러리에서 사진을 한 번에 골라 가져오세요. EXIF 촬영 날짜와 GPS 위치를 자동으로 읽습니다.', to: '/import', grad: 'var(--grad-ocean)' },
              { n: '02', emoji: '🌏', title: 'AUTO DISCOVERY', desc: '날짜 간격과 위치를 분석해 과거 여행 후보를 찾아 드려요. 확인 후 승인하면 앨범이 만들어집니다.', to: '/discovery', grad: 'var(--grad-sunset)' },
              { n: '03', emoji: '📖', title: 'ALBUM · STORY', desc: '여행별 앨범, 세계 지도, 타임라인, AI 스토리, 디지털 여권까지 — 당신의 여행 역사첩이 완성됩니다.', to: '/trips', grad: 'var(--grad-berry)' },
            ].map((s) => (
              <button key={s.n} className="card" style={{ textAlign: 'left', cursor: 'pointer', border: '1px solid var(--line)' }} onClick={() => navigate(s.to)}>
                <div className="row-between">
                  <div style={{ width: 54, height: 54, borderRadius: 18, background: s.grad, display: 'grid', placeItems: 'center', fontSize: 26 }}>{s.emoji}</div>
                  <span className="display" style={{ fontSize: 34, color: '#e2d8ca' }}>
                    {s.n}
                  </span>
                </div>
                <div className="eyebrow mt-16">{s.title}</div>
                <p className="small mt-8" style={{ color: 'var(--ink-2)', lineHeight: 1.65 }}>
                  {s.desc}
                </p>
              </button>
            ))}
          </div>
          <div className="notice notice-info mt-24">
            <Icon name="info" />
            <div>
              모든 데이터(사진 원본 포함)는 이 기기의 IndexedDB에만 저장됩니다. 서버 전송은 없으며, 필요할 때 JSON·ZIP으로 직접 백업할 수 있습니다. 아직 사진이 없다면{' '}
              <button className="link-btn" onClick={() => setShowForm(true)}>
                여행 앨범을 직접 만들어
              </button>{' '}
              시작해도 좋아요.
            </div>
          </div>
        </section>
      )}

      {showForm && <TripFormModal photos={photos} onClose={() => setShowForm(false)} onSaved={(t) => navigate(`/trips/${t.id}`)} />}
    </div>
  );
}
