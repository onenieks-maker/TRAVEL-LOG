import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useArchive, useTrip } from '../db/hooks';
import { BlobImage } from '../components/BlobImage';
import { Icon } from '../components/Icon';
import { flagEmoji } from '../lib/geo';
import { eachDate, fmtDuration, fmtDot, fmtLongKo, fmtMonthDayKo, fmtRange, weekdayKo } from '../lib/format';
import { coverPhotoOf } from '../components/TripCard';
import { expenseKRW, tripDistanceKm } from '../lib/stats';
import { buildLocalStory } from '../lib/story';
import { fmtKRW } from '../lib/format';

export default function PhotoBookPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const trip = useTrip(id);
  const { trips, photos, itinerary: allItin, expenses: allExp, notes: allNotes, places: allPlaces } = useArchive();
  const [ready, setReady] = useState(false);

  const tripPhotos = useMemo(
    () => photos.filter((p) => p.tripId === id).sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0)),
    [photos, id],
  );
  const tripItin = useMemo(() => allItin.filter((i) => i.tripId === id).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '')), [allItin, id]);
  const tripExp = useMemo(() => allExp.filter((e) => e.tripId === id), [allExp, id]);
  const tripNotes = useMemo(() => allNotes.filter((n) => n.tripId === id), [allNotes, id]);
  const tripPlaces = useMemo(() => allPlaces.filter((p) => p.tripId === id), [allPlaces, id]);

  useEffect(() => {
    const t = setTimeout(() => setReady(true), 400);
    return () => clearTimeout(t);
  }, []);

  const story = useMemo(() => {
    if (!trip) return null;
    return buildLocalStory('summary', { trip, allTrips: trips, photos, itinerary: allItin, expenses: allExp, notes: allNotes, places: allPlaces });
  }, [trip, trips, photos, allItin, allExp, allNotes, allPlaces]);

  if (trip === undefined) return <div className="page">불러오는 중…</div>;
  if (!trip) {
    return (
      <div className="page">
        <div className="empty">
          <div className="em-ico">📖</div>
          <div className="em-title">여행을 찾을 수 없습니다</div>
          <button className="btn btn-primary mt-16" onClick={() => navigate('/trips')}>
            앨범 목록으로
          </button>
        </div>
      </div>
    );
  }

  const cover = coverPhotoOf(trip, photos);
  const flag = trip.countryCode ? flagEmoji(trip.countryCode) : '🏳️';
  const dateOptions = eachDate(trip.startDate, trip.endDate);
  // gallery pages: 4 photos per page (3 → layout g3, 2 → g2, 1 → g1)
  const chunks: typeof tripPhotos[] = [];
  for (let i = 0; i < tripPhotos.length; i += 4) chunks.push(tripPhotos.slice(i, i + 4));
  if (chunks.length === 0) chunks.push([]);
  const storyParas = (story?.body || '').split('\n\n').filter(Boolean);
  const totalExpense = tripExp.reduce((a, e) => a + expenseKRW(e), 0);
  const dist = tripDistanceKm(trip, photos, tripPlaces);

  return (
    <div style={{ background: '#efe9e1', minHeight: '100vh' }}>
      <div className="book-toolbar no-print">
        <button className="btn btn-white btn-sm" onClick={() => navigate(`/trips/${trip.id}`)}>
          <Icon name="arrowLeft" /> 여행 앨범으로
        </button>
        <div style={{ fontWeight: 800, fontFamily: 'var(--serif)', fontSize: 18 }}>
          포토북 미리보기 · {trip.title}
        </div>
        <button className="btn btn-coral" onClick={() => window.print()} data-testid="book-print">
          <Icon name="print" /> 인쇄 / PDF로 저장
        </button>
      </div>

      <div className="book-sheet-wrap">
        <div className="book-scale" id="photobook">
          {/* Cover */}
          <section className="book-page bp-cover">
            <BlobImage source={cover?.preview || cover?.blob || cover?.thumb} alt={trip.title} fallback="" eager />
            <div>
              <div className="bp-eyebrow">T-LOG PHOTO BOOK</div>
              <h1>{trip.title}</h1>
              <div className="bp-meta">
                {flag} {trip.countryName}
                {trip.cities.length ? ` · ${trip.cities.join(' · ')}` : ''} · {fmtRange(trip.startDate, trip.endDate)} · {fmtDuration(trip.startDate, trip.endDate)}
              </div>
            </div>
          </section>

          {/* Story intro */}
          <section className="book-page bp-text">
            <div className="bp-eyebrow">PROLOGUE</div>
            <h2>{story?.title || trip.title}</h2>
            {storyParas.slice(0, 4).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            <div style={{ marginTop: 'auto', display: 'flex', gap: '8mm', fontSize: '9.5pt', color: '#6b7686', borderTop: '0.4mm solid #e8e0d4', paddingTop: '4mm' }}>
              <span>사진 {tripPhotos.length}장</span>
              <span>일정 {tripItin.length}개</span>
              <span>장소 {tripPlaces.length}곳</span>
              <span>메모 {tripNotes.length}편</span>
              {totalExpense > 0 && <span>경비 {fmtKRW(totalExpense)}</span>}
              {dist > 0 && <span>이동 {Math.round(dist).toLocaleString()}km</span>}
            </div>
          </section>

          {/* Gallery pages */}
          {chunks.map((chunk, ci) => {
            const layout = chunk.length >= 4 ? 'g4' : chunk.length === 3 ? 'g3' : chunk.length === 2 ? 'g2' : 'g1';
            return (
              <section className="book-page" key={ci}>
                <div className="bp-gallery-head">
                  <span>GALLERY {String(ci + 1).padStart(2, '0')}</span>
                  <span>{trip.title}</span>
                </div>
                <div className={`bp-gallery ${layout}`} style={{ paddingTop: '16mm' }}>
                  {chunk.length === 0 && (
                    <div className="bp-photo" style={{ display: 'grid', placeItems: 'center', color: '#8c96a6', fontSize: '12pt' }}>
                      아직 이 여행에 연결된 사진이 없습니다
                    </div>
                  )}
                  {chunk.map((p, pi) => (
                    <div className={`bp-photo ${layout === 'g3' && pi === 0 ? 'g3-big' : ''}`} key={p.id}>
                      <BlobImage source={p.preview || p.blob || p.thumb} alt={p.caption || p.name} fallback="" eager />
                      {(p.caption || p.city || p.takenDate) && (
                        <div className="bp-cap">
                          {fmtDot(p.takenDate)}
                          {p.city ? ` · ${p.city}` : ''}
                          {p.caption ? ` — ${p.caption}` : ''}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          {/* Itinerary */}
          {tripItin.length > 0 && (
            <section className="book-page bp-text">
              <div className="bp-eyebrow">ITINERARY</div>
              <h2>여행 일정</h2>
              <div style={{ columnCount: 2, columnGap: '10mm', fontSize: '9.5pt', lineHeight: 1.6 }}>
                {dateOptions
                  .filter((d) => tripItin.some((i) => i.date === d))
                  .map((d) => (
                    <div key={d} style={{ breakInside: 'avoid', marginBottom: '4mm' }}>
                      <div style={{ fontWeight: 800, fontSize: '10.5pt', color: '#0ea5e9', marginBottom: '1.5mm' }}>
                        DAY {dateOptions.indexOf(d) + 1} · {fmtMonthDayKo(d)} ({weekdayKo(d)})
                      </div>
                      {tripItin
                        .filter((i) => i.date === d)
                        .map((i) => (
                          <div key={i.id} style={{ marginBottom: '1.2mm' }}>
                            <b>{i.time ? i.time + ' ' : ''}{i.title}</b>
                            {i.note ? <span style={{ color: '#6b7686' }}> — {i.note}</span> : null}
                          </div>
                        ))}
                    </div>
                  ))}
                {tripItin.some((i) => !dateOptions.includes(i.date)) && (
                  <div style={{ breakInside: 'avoid' }}>
                    {tripItin
                      .filter((i) => !dateOptions.includes(i.date))
                      .map((i) => (
                        <div key={i.id} style={{ marginBottom: '1.2mm' }}>
                          <b>{fmtLongKo(i.date)} · {i.title}</b>
                        </div>
                      ))}
                  </div>
                )}
              </div>
              {(trip.lodgingNote || trip.flightNote) && (
                <div style={{ marginTop: 'auto', display: 'flex', gap: '8mm', fontSize: '9.5pt' }}>
                  {trip.lodgingNote && (
                    <div style={{ flex: 1 }}>
                      <b>숙소</b>
                      <div style={{ whiteSpace: 'pre-wrap', color: '#4b586b' }}>{trip.lodgingNote}</div>
                    </div>
                  )}
                  {trip.flightNote && (
                    <div style={{ flex: 1 }}>
                      <b>항공</b>
                      <div style={{ whiteSpace: 'pre-wrap', color: '#4b586b' }}>{trip.flightNote}</div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Notes */}
          {tripNotes.length > 0 && (
            <section className="book-page bp-text">
              <div className="bp-eyebrow">MEMORIES</div>
              <h2>여행 메모</h2>
              {tripNotes.slice(0, 6).map((n) => (
                <div key={n.id} style={{ marginBottom: '4mm' }}>
                  <div style={{ fontWeight: 800, fontSize: '11pt' }}>{n.title || '메모'}</div>
                  <div style={{ fontSize: '8.5pt', color: '#8c96a6' }}>{n.date ? fmtLongKo(n.date) : ''}</div>
                  <p style={{ marginBottom: 0 }}>{n.body}</p>
                </div>
              ))}
            </section>
          )}

          {/* Closing */}
          <section className="book-page bp-cover">
            <BlobImage source={tripPhotos[tripPhotos.length - 1]?.preview || tripPhotos[tripPhotos.length - 1]?.blob || cover?.thumb} alt="" fallback="" eager />
            <div style={{ textAlign: 'center', marginBottom: '10mm' }}>
              <div className="bp-eyebrow">EVERY JOURNEY BECOMES A STORY</div>
              <h1 style={{ fontSize: '30pt' }}>{trip.title}</h1>
              <div className="bp-meta">
                {fmtRange(trip.startDate, trip.endDate)} · T-Log
              </div>
            </div>
          </section>
        </div>
        <div className="no-print muted small" style={{ paddingBottom: 30, textAlign: 'center' }}>
          인쇄 버튼을 누른 뒤 인쇄 대화상자에서 ‘PDF로 저장’을 선택하면 포토북 PDF가 완성됩니다. (A4 가로 · 총 {chunks.length + 2 + (tripItin.length > 0 ? 1 : 0) + (tripNotes.length > 0 ? 1 : 0)}페이지) · {ready ? '인쇄 준비 완료' : '이미지 준비 중…'}
        </div>
      </div>
    </div>
  );
}
