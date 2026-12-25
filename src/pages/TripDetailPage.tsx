import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useArchive, useTrip } from '../db/hooks';
import { db, uid } from '../db/db';
import type { ItineraryType, Place, TripNote } from '../types';
import { BlobImage } from '../components/BlobImage';
import { coverPhotoOf } from '../components/TripCard';
import { Icon } from '../components/Icon';
import { ConfirmDialog, EmptyState, Modal, useToast } from '../components/ui';
import PhotoLightbox from '../components/PhotoLightbox';
import PhotoTile from '../components/PhotoTile';
import PhotoDeleteDialog from '../components/PhotoDeleteDialog';
import TripFormModal from '../components/TripFormModal';
import TripMap from '../components/TripMap';
import AIStoryPanel from '../components/AIStoryPanel';
import { ExpenseAddForm, ExpenseDonut, ExpenseList } from '../components/ExpenseParts';
import { flagEmoji, findCityByName } from '../lib/geo';
import { CITIES } from '../lib/cities';
import { eachDate, fmtDot, fmtDuration, fmtKm, fmtKRW, fmtLongKo, fmtMonthDayKo, fmtRange, weekdayEn, weekdayKo } from '../lib/format';
import { expenseKRW, tripDistanceKm } from '../lib/stats';
import { ITINERARY_TYPES } from '../lib/palette';

type Tab = 'gallery' | 'map' | 'itinerary' | 'expense' | 'notes' | 'story';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'gallery', label: '갤러리', icon: 'image' },
  { id: 'map', label: '장소 지도', icon: 'mapPin' },
  { id: 'itinerary', label: '일정', icon: 'calendar' },
  { id: 'expense', label: '경비', icon: 'wallet' },
  { id: 'notes', label: '메모', icon: 'note' },
  { id: 'story', label: 'AI 여행기', icon: 'sparkles' },
];

export default function TripDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const trip = useTrip(id);
  const { trips, photos: allPhotos, itinerary: allItin, expenses: allExp, notes: allNotes, places: allPlaces, stories } = useArchive();

  const [tab, setTab] = useState<Tab>('gallery');
  const [showEdit, setShowEdit] = useState(false);
  const [showCover, setShowCover] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [delOriginals, setDelOriginals] = useState(false);
  const [lbIndex, setLbIndex] = useState<number | null>(null);
  const [photoLimit, setPhotoLimit] = useState(36);
  const [selMode, setSelMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);

  // itinerary form
  const [itDate, setItDate] = useState('');
  const [itTime, setItTime] = useState('');
  const [itType, setItType] = useState<ItineraryType>('activity');
  const [itTitle, setItTitle] = useState('');
  const [itNote, setItNote] = useState('');
  // place form
  const [plName, setPlName] = useState('');
  const [plCity, setPlCity] = useState('');
  const [plLat, setPlLat] = useState('');
  const [plLng, setPlLng] = useState('');
  const [plNote, setPlNote] = useState('');
  const [delPlaceId, setDelPlaceId] = useState<string | null>(null);
  const [delItinId, setDelItinId] = useState<string | null>(null);
  // note form
  const [nTitle, setNTitle] = useState('');
  const [nDate, setNDate] = useState('');
  const [nBody, setNBody] = useState('');
  const [delNoteId, setDelNoteId] = useState<string | null>(null);

  const tripPhotos = useMemo(
    () =>
      allPhotos
        .filter((p) => p.tripId === id)
        .sort((a, b) => (a.takenAt || Number.MAX_SAFE_INTEGER) - (b.takenAt || Number.MAX_SAFE_INTEGER)),
    [allPhotos, id],
  );
  const itinerary = useMemo(
    () => allItin.filter((i) => i.tripId === id).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.order - b.order),
    [allItin, id],
  );
  const expenses = useMemo(() => allExp.filter((e) => e.tripId === id), [allExp, id]);
  const notes = useMemo(() => allNotes.filter((n) => n.tripId === id).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt), [allNotes, id]);
  const places = useMemo(() => allPlaces.filter((p) => p.tripId === id).sort((a, b) => a.createdAt - b.createdAt), [allPlaces, id]);

  const dateOptions = useMemo(() => {
    const base = trip ? eachDate(trip.startDate, trip.endDate) : [];
    const set = new Set(base);
    for (const i of allItin) if (i.tripId === id && i.date) set.add(i.date);
    return [...set].sort();
  }, [trip, allItin, id]);

  useEffect(() => {
    if (trip && !itDate) setItDate(trip.startDate);
    if (trip && !nDate) setNDate(trip.startDate);
  }, [trip?.id]);

  useEffect(() => {
    setSelMode(false);
    setSelectedIds(new Set());
  }, [id]);

  // drop selected ids that no longer exist (deleted elsewhere / album changed)
  useEffect(() => {
    setSelectedIds((prev) => {
      if (!prev.size) return prev;
      const alive = new Set(tripPhotos.map((p) => p.id));
      const next = new Set([...prev].filter((pid) => alive.has(pid)));
      return next.size === prev.size ? prev : next;
    });
  }, [tripPhotos]);

  if (trip === undefined) {
    return (
      <div className="page">
        <div className="muted">여행 정보를 불러오는 중…</div>
      </div>
    );
  }
  if (!trip) {
    return (
      <div className="page">
        <EmptyState emoji="🧭" title="여행을 찾을 수 없습니다" sub="삭제되었거나 주소가 올바르지 않습니다." action={<Link to="/trips" className="btn btn-primary">앨범 목록으로</Link>} />
      </div>
    );
  }

  const cover = coverPhotoOf(trip, allPhotos);
  const flag = trip.countryCode ? flagEmoji(trip.countryCode) : '🏳️';
  const totalExpense = expenses.reduce((a, e) => a + expenseKRW(e), 0);
  const dist = tripDistanceKm(trip, allPhotos, places);
  const shownPhotos = tripPhotos.slice(0, photoLimit);
  const geoPhotoCount = tripPhotos.filter((p) => p.lat !== null && p.lng !== null).length;
  const allSelected = tripPhotos.length > 0 && tripPhotos.every((p) => selectedIds.has(p.id));

  const toggleSelectPhoto = (pid: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };
  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(tripPhotos.map((p) => p.id)));
  };

  const doDeleteTrip = async () => {
    const photoIds = tripPhotos.map((p) => p.id);
    await db.transaction(
      'rw',
      [db.trips, db.photos, db.itinerary, db.expenses, db.notes, db.places, db.stories],
      async () => {
        await db.itinerary.where('tripId').equals(trip.id).delete();
        await db.expenses.where('tripId').equals(trip.id).delete();
        await db.notes.where('tripId').equals(trip.id).delete();
        await db.places.where('tripId').equals(trip.id).delete();
        await db.stories.where('tripId').equals(trip.id).delete();
        for (const pid of photoIds) {
          if (delOriginals) await db.photos.delete(pid);
          else await db.photos.update(pid, { tripId: null, isCover: false });
        }
        await db.trips.delete(trip.id);
      },
    );
    toast(delOriginals ? '여행과 사진 원본을 삭제했습니다' : '여행 앨범을 삭제했습니다 (사진은 미분류로 남음)', 'success');
    navigate('/trips');
  };

  const setCoverPhoto = async (photoId: string | null) => {
    await db.transaction('rw', [db.trips, db.photos], async () => {
      const siblings = await db.photos.where('tripId').equals(trip.id).toArray();
      for (const s of siblings) if (s.isCover) await db.photos.update(s.id, { isCover: false });
      if (photoId) await db.photos.update(photoId, { isCover: true });
      await db.trips.update(trip.id, { coverPhotoId: photoId, updatedAt: Date.now() });
    });
    setShowCover(false);
    toast(photoId ? '대표 사진을 변경했습니다' : '대표 사진을 자동으로 설정했습니다', 'success');
  };

  const addItinerary = async () => {
    if (!itTitle.trim()) {
      toast('일정 제목을 입력해 주세요', 'error');
      return;
    }
    await db.itinerary.put({
      id: uid(),
      tripId: trip.id,
      date: itDate || trip.startDate,
      time: itTime,
      title: itTitle.trim(),
      note: itNote.trim(),
      type: itType,
      order: itinerary.length + 1,
    });
    setItTitle('');
    setItNote('');
    setItTime('');
    toast('일정을 추가했습니다', 'success');
  };

  const addPlace = async () => {
    if (!plName.trim()) {
      toast('장소 이름을 입력해 주세요', 'error');
      return;
    }
    let lat = Number(plLat);
    let lng = Number(plLng);
    if ((!isFinite(lat) || !isFinite(lng) || plLat === '' || plLng === '') && plCity.trim()) {
      const c = findCityByName(plCity);
      if (c) {
        lat = c.lat;
        lng = c.lng;
      }
    }
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      toast('좌표(위도·경도)를 입력하거나 도시를 선택해 주세요', 'error');
      return;
    }
    await db.places.put({
      id: uid(),
      tripId: trip.id,
      name: plName.trim(),
      lat,
      lng,
      city: plCity.trim(),
      note: plNote.trim(),
      createdAt: Date.now(),
    });
    setPlName('');
    setPlCity('');
    setPlLat('');
    setPlLng('');
    setPlNote('');
    toast('장소를 추가했습니다', 'success');
  };

  const autoPlacesFromGps = async () => {
    const geo = tripPhotos.filter((p) => p.lat !== null && p.lng !== null);
    if (!geo.length) {
      toast('GPS 정보가 있는 사진이 없습니다', 'error');
      return;
    }
    const groups = new Map<string, typeof geo>();
    for (const p of geo) {
      const key = p.placeName || p.city || p.countryName || `${(p.lat as number).toFixed(1)},${(p.lng as number).toFixed(1)}`;
      groups.set(key, [...(groups.get(key) || []), p]);
    }
    let added = 0;
    for (const [name, ps] of groups) {
      if (places.some((pl) => pl.name === name)) continue;
      const lat = ps.reduce((a, p) => a + (p.lat as number), 0) / ps.length;
      const lng = ps.reduce((a, p) => a + (p.lng as number), 0) / ps.length;
      await db.places.put({
        id: uid(),
        tripId: trip.id,
        name,
        lat,
        lng,
        city: ps[0].city || '',
        note: `GPS 사진 ${ps.length}장의 평균 위치로 추정`,
        createdAt: Date.now(),
      });
      added++;
    }
    toast(added ? `GPS 사진에서 장소 ${added}곳을 추가했습니다` : '추가할 새 장소가 없습니다', added ? 'success' : 'info');
  };

  const addNote = async () => {
    if (!nBody.trim() && !nTitle.trim()) {
      toast('메모 내용을 입력해 주세요', 'error');
      return;
    }
    const now = Date.now();
    const row: TripNote = {
      id: uid(),
      tripId: trip.id,
      date: nDate || trip.startDate,
      title: nTitle.trim(),
      body: nBody.trim(),
      createdAt: now,
      updatedAt: now,
    };
    await db.notes.put(row);
    setNTitle('');
    setNBody('');
    toast('메모를 저장했습니다', 'success');
  };

  return (
    <div className="page">
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="btn btn-white btn-sm"
          data-testid="trip-back"
          onClick={() => {
            /* [뒤로가기 통일] 상부 왼쪽 ← 버튼: 직전 화면이 있으면 history.back, 없으면 앨범 목록으로 */
            if (location.key !== 'default') navigate(-1);
            else navigate('/trips');
          }}
        >
          <Icon name="arrowLeft" /> 앨범 목록
        </button>
        <span className="muted small" style={{ marginLeft: 'auto' }}>
          {trip.source === 'discovery' ? 'AUTO DISCOVERY로 생성된 앨범' : '내가 만든 앨범'} · {fmtDot(trip.startDate)} ~ {fmtDot(trip.endDate)}
        </span>
      </div>

      <section className="trip-hero" data-testid="trip-hero">
        <BlobImage source={cover?.thumb || cover?.blob || cover?.preview} alt={trip.title} className="hero-bg" fallback="🌍" />
        <div className="hero-edit-fab">
          <button className="btn btn-white btn-sm" onClick={() => setShowCover(true)}>
            <Icon name="image" /> 표지 변경
          </button>
          <button className="btn btn-white btn-sm" onClick={() => setShowEdit(true)} data-testid="trip-edit-btn">
            <Icon name="edit" /> 편집
          </button>
          <button className="btn btn-amber btn-sm" onClick={() => navigate(`/trips/${trip.id}/book`)} data-testid="photobook-btn">
            <Icon name="print" /> 포토북
          </button>
          <button className="btn btn-danger btn-sm" onClick={() => setConfirmDel(true)} data-testid="trip-delete-btn">
            <Icon name="trash" /> 삭제
          </button>
        </div>
        <div className="trip-hero-content">
          <div className="eyebrow on-photo">
            {trip.status === 'upcoming' ? 'UPCOMING JOURNEY' : 'TRIP ALBUM'} · {trip.countryName || '미지정'}
          </div>
          <h1 className="trip-hero-title">{trip.title}</h1>
          <div className="trip-hero-meta">
            <span className="chip">
              {flag} {trip.countryName}
            </span>
            <span>
              {fmtRange(trip.startDate, trip.endDate)} · {fmtDuration(trip.startDate, trip.endDate)} ({fmtLongKo(trip.startDate)} 출발)
            </span>
            {trip.cities.length > 0 && <span>📍 {trip.cities.join(' · ')}</span>}
            {trip.tags.map((tg) => (
              <span className="chip chip-amber" key={tg}>
                #{tg}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>
            <Icon name={t.icon} style={{ width: 15, height: 15 }} />
            {t.label}
            <span className="tab-n">
              {t.id === 'gallery' && tripPhotos.length > 0 ? tripPhotos.length : t.id === 'map' && places.length > 0 ? places.length : t.id === 'itinerary' && itinerary.length > 0 ? itinerary.length : t.id === 'expense' && expenses.length > 0 ? expenses.length : t.id === 'notes' && notes.length > 0 ? notes.length : ''}
            </span>
          </button>
        ))}
      </div>

      {tab === 'gallery' && (
        <div className="stack" style={{ gap: 18 }}>
          {trip.summary && <p style={{ fontSize: 16, lineHeight: 1.75, color: 'var(--ink-2)', maxWidth: 860 }}>{trip.summary}</p>}
          <div className="fact-row">
            <div className="fact">
              <div className="f-label">PHOTOS</div>
              <div className="f-val">{tripPhotos.length}<span style={{ fontSize: 13, fontFamily: 'var(--sans)' }}>장</span></div>
            </div>
            <div className="fact">
              <div className="f-label">PLACES</div>
              <div className="f-val">{places.length}<span style={{ fontSize: 13, fontFamily: 'var(--sans)' }}>곳</span></div>
            </div>
            <div className="fact">
              <div className="f-label">ITINERARY</div>
              <div className="f-val">{itinerary.length}<span style={{ fontSize: 13, fontFamily: 'var(--sans)' }}>개</span></div>
            </div>
            <div className="fact">
              <div className="f-label">EXPENSE</div>
              <div className="f-val small-val">{totalExpense > 0 ? fmtKRW(totalExpense) : '—'}</div>
            </div>
            <div className="fact">
              <div className="f-label">DISTANCE</div>
              <div className="f-val small-val">{dist > 0 ? fmtKm(dist) : `${fmtDuration(trip.startDate, trip.endDate)}`}</div>
            </div>
          </div>

          {(trip.lodgingNote || trip.flightNote) && (
            <div className="grid-2">
              {trip.lodgingNote && (
                <div className="card card-pad-sm card-tint">
                  <div className="eyebrow amber">🏨 숙소 메모</div>
                  <div className="small mt-8" style={{ whiteSpace: 'pre-wrap' }}>{trip.lodgingNote}</div>
                </div>
              )}
              {trip.flightNote && (
                <div className="card card-pad-sm" style={{ background: '#eef8ff', border: '1px solid #cfeaff' }}>
                  <div className="eyebrow">✈️ 항공 메모</div>
                  <div className="small mt-8" style={{ whiteSpace: 'pre-wrap' }}>{trip.flightNote}</div>
                </div>
              )}
            </div>
          )}

          {tripPhotos.length === 0 ? (
            <EmptyState
              emoji="🖼️"
              title="아직 이 앨범에 사진이 없어요"
              sub="PHOTO IMPORT에서 사진을 가져와 이 여행에 연결하거나, 미분류 사진에서 이 여행으로 배정할 수 있습니다."
              action={<Link to="/import" className="btn btn-primary"><Icon name="upload" /> 사진 가져오기</Link>}
            />
          ) : (
            <>
              <div className="gallery-toolbar">
                <h3 className="section-title" style={{ fontSize: 19 }}>
                  📸 사진 갤러리
                </h3>
                <div className="gt-actions">
                  {selMode ? (
                    <>
                      <span className="chip chip-sky">선택 {selectedIds.size} / {tripPhotos.length}</span>
                      <button className="btn btn-white btn-sm" onClick={toggleSelectAll} type="button" data-testid="select-all-btn">
                        {allSelected ? '전체 해제' : '전체 선택'}
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => setDeleteIds([...selectedIds])}
                        disabled={!selectedIds.size}
                        type="button"
                        data-testid="bulk-delete-btn"
                      >
                        🗑️ 선택한 {selectedIds.size}장 삭제
                      </button>
                      <button
                        className="btn btn-white btn-sm"
                        onClick={() => {
                          setSelMode(false);
                          setSelectedIds(new Set());
                        }}
                        type="button"
                        data-testid="select-mode-cancel"
                      >
                        완료
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="muted small">사진을 누르면 크게 보고 위치·설명을 편집할 수 있어요</span>
                      <button className="btn btn-white btn-sm" onClick={() => setSelMode(true)} type="button" data-testid="select-mode-btn">
                        ☑️ 선택 삭제
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="photo-grid" data-testid="trip-photo-grid">
                {shownPhotos.map((p) => {
                  const idx = tripPhotos.findIndex((x) => x.id === p.id);
                  return (
                    <PhotoTile
                      key={p.id}
                      photo={p}
                      testId="trip-photo-tile"
                      selectMode={selMode}
                      selected={selectedIds.has(p.id)}
                      onToggleSelect={() => toggleSelectPhoto(p.id)}
                      onOpen={() => setLbIndex(idx)}
                      onDelete={() => setDeleteIds([p.id])}
                      badge={p.isCover ? <span className="pt-badge">★ 대표</span> : undefined}
                      caption={
                        p.caption ? (
                          <span className="pt-caption">{p.caption}</span>
                        ) : p.city || p.placeName ? (
                          <span className="pt-caption">📍 {p.placeName || p.city}</span>
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
              {tripPhotos.length > photoLimit && (
                <div className="load-more">
                  <button className="btn btn-white" onClick={() => setPhotoLimit((n) => n + 48)} data-testid="gallery-more">
                    사진 더 보기 ({shownPhotos.length} / {tripPhotos.length})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'map' && (
        <div className="stack" style={{ gap: 18 }}>
          <div className="card" style={{ padding: 14 }}>
            <TripMap places={places} photos={tripPhotos} lat={trip.lat} lng={trip.lng} height={400} />
            <div className="row wrap mt-16">
              <span className="chip chip-sky">📍 장소 {places.length}곳</span>
              <span className="chip chip-teal">📸 GPS 사진 {geoPhotoCount}장</span>
              <button className="btn btn-soft btn-sm" onClick={autoPlacesFromGps} data-testid="auto-places-btn">
                <Icon name="sparkles" /> GPS 사진에서 장소 후보 만들기
              </button>
              <span className="muted small">온라인 타일 지도 · 차단/오프라인이면 내장 국가 윤곽 지도로 자동 전환됩니다</span>
            </div>
          </div>

          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="card">
              <h3 className="section-title" style={{ fontSize: 19 }}>
                🗺️ 방문 장소
              </h3>
              <div className="stack mt-16" style={{ gap: 8 }}>
                {places.length === 0 && <div className="muted small">아직 등록된 장소가 없습니다. 아래에서 추가하거나 GPS 사진에서 후보를 만들어 보세요.</div>}
                {places.map((p) => (
                  <div className="place-row" key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 14, background: '#fbfcfd', border: '1px solid var(--line)' }}>
                    <span style={{ fontSize: 18 }}>📍</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{p.name}</div>
                      <div className="expense-meta">
                        {p.city ? `${p.city} · ` : ''}
                        {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                        {p.note ? ` · ${p.note}` : ''}
                      </div>
                    </div>
                    <button className="icon-btn" style={{ width: 32, height: 32, borderRadius: 10 }} onClick={() => setDelPlaceId(p.id)} aria-label="장소 삭제">
                      <Icon name="trash" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div className="card card-tint">
              <h3 className="section-title" style={{ fontSize: 19 }}>
                ➕ 장소 추가
              </h3>
              <div className="form-grid mt-16">
                <div className="field">
                  <label htmlFor="pl-name">장소 이름 *</label>
                  <input id="pl-name" type="text" value={plName} onChange={(e) => setPlName(e.target.value)} placeholder="예: 오사카성" />
                </div>
                <div className="field">
                  <label htmlFor="pl-city">도시 (선택 · 자동 좌표)</label>
                  <input id="pl-city" type="text" list="pl-city-dl" value={plCity} onChange={(e) => setPlCity(e.target.value)} placeholder="예: 오사카" />
                  <datalist id="pl-city-dl">
                    {CITIES.map((c) => (
                      <option key={c.country + c.name} value={c.name} />
                    ))}
                  </datalist>
                </div>
                <div className="field">
                  <label htmlFor="pl-lat">위도</label>
                  <input id="pl-lat" type="number" step="0.0001" value={plLat} onChange={(e) => setPlLat(e.target.value)} placeholder="34.6873" />
                </div>
                <div className="field">
                  <label htmlFor="pl-lng">경도</label>
                  <input id="pl-lng" type="number" step="0.0001" value={plLng} onChange={(e) => setPlLng(e.target.value)} placeholder="135.5259" />
                </div>
                <div className="field span-2">
                  <label htmlFor="pl-note">메모</label>
                  <input id="pl-note" type="text" value={plNote} onChange={(e) => setPlNote(e.target.value)} placeholder="선택" />
                </div>
              </div>
              <div className="mt-16">
                <button className="btn btn-primary btn-sm" onClick={addPlace} type="button" data-testid="place-add">
                  <Icon name="plus" /> 장소 추가
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'itinerary' && (
        <div className="stack" style={{ gap: 18 }}>
          <div className="card card-tint card-pad-sm">
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor="it-date">날짜</label>
                <select id="it-date" value={itDate} onChange={(e) => setItDate(e.target.value)}>
                  {dateOptions.map((d) => (
                    <option key={d} value={d}>
                      {fmtLongKo(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="it-time">시간</label>
                <input id="it-time" type="time" value={itTime} onChange={(e) => setItTime(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="it-type">종류</label>
                <select id="it-type" value={itType} onChange={(e) => setItType(e.target.value as ItineraryType)}>
                  {ITINERARY_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.emoji} {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field span-2">
                <label htmlFor="it-title">일정 제목 *</label>
                <input id="it-title" type="text" value={itTitle} onChange={(e) => setItTitle(e.target.value)} placeholder="예: 오사카성 산책" />
              </div>
              <div className="field">
                <label htmlFor="it-note">메모</label>
                <input id="it-note" type="text" value={itNote} onChange={(e) => setItNote(e.target.value)} placeholder="선택" />
              </div>
            </div>
            <div className="mt-16">
              <button className="btn btn-teal btn-sm btn-primary" onClick={addItinerary} type="button" data-testid="itinerary-add">
                <Icon name="plus" /> 일정 추가
              </button>
            </div>
          </div>

          {itinerary.length === 0 ? (
            <div className="muted small">아직 일정이 없습니다. 위에서 첫 일정을 추가해 보세요.</div>
          ) : (
            dateOptions
              .filter((d) => itinerary.some((i) => i.date === d))
              .map((d) => {
                const dayIdx = dateOptions.indexOf(d) + 1;
                const items = itinerary.filter((i) => i.date === d);
                return (
                  <div className="day-group" key={d}>
                    <div className="day-head">
                      <span className="day-badge">DAY {dayIdx}</span>
                      <span className="day-date">
                        {fmtMonthDayKo(d)} ({weekdayKo(d)}) · {weekdayEn(d)}
                      </span>
                    </div>
                    <div className="day-items">
                      {items.map((i) => {
                        const meta = ITINERARY_TYPES.find((t) => t.id === i.type) || ITINERARY_TYPES[5];
                        return (
                          <div className="schedule-row" key={i.id} data-testid="itinerary-item">
                            <div className="schedule-time">{i.time || '—'}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="schedule-title">
                                <span className="type-chip">
                                  {meta.emoji} {meta.label}
                                </span>
                                {i.title}
                              </div>
                              {i.note && <div className="schedule-note">{i.note}</div>}
                            </div>
                            <button className="icon-btn" style={{ width: 32, height: 32, borderRadius: 10 }} onClick={() => setDelItinId(i.id)} aria-label="일정 삭제">
                              <Icon name="trash" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
          )}
        </div>
      )}

      {tab === 'expense' && (
        <div className="stack" style={{ gap: 18 }}>
          <ExpenseAddForm trips={trips} fixedTripId={trip.id} defaultDate={trip.startDate} />
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="card">
              <div className="row-between">
                <h3 className="section-title" style={{ fontSize: 19 }}>
                  💰 경비 요약
                </h3>
                {trip.budget ? <span className="chip chip-amber">예산 {fmtKRW(trip.budget)}</span> : null}
              </div>
              <div className="mt-16">
                {expenses.length ? <ExpenseDonut expenses={expenses} /> : <div className="muted small">경비를 추가하면 분류별 차트가 나타납니다.</div>}
              </div>
              {trip.budget ? (
                <div className="mt-16">
                  <div className="row-between small">
                    <span className="muted">예산 사용률</span>
                    <b>{Math.round((totalExpense / trip.budget) * 100)}%</b>
                  </div>
                  <div className="progress-track mt-8">
                    <div className={`progress-bar ${totalExpense > trip.budget ? 'coral' : 'amber'}`} style={{ width: `${Math.min(100, (totalExpense / trip.budget) * 100)}%` }} />
                  </div>
                </div>
              ) : null}
            </div>
            <div>
              <div className="row-between mb-16">
                <h3 className="section-title" style={{ fontSize: 19 }}>
                  🧾 경비 목록 <span className="muted small">{expenses.length}건 · {fmtKRW(totalExpense)}</span>
                </h3>
              </div>
              <ExpenseList expenses={expenses} />
            </div>
          </div>
        </div>
      )}

      {tab === 'notes' && (
        <div className="stack" style={{ gap: 18 }}>
          <div className="card card-tint card-pad-sm">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="nt-title">메모 제목</label>
                <input id="nt-title" type="text" value={nTitle} onChange={(e) => setNTitle(e.target.value)} placeholder="예: 첫날의 기억" />
              </div>
              <div className="field">
                <label htmlFor="nt-date">날짜</label>
                <input id="nt-date" type="date" value={nDate} onChange={(e) => setNDate(e.target.value)} />
              </div>
              <div className="field span-2">
                <label htmlFor="nt-body">내용</label>
                <textarea id="nt-body" value={nBody} onChange={(e) => setNBody(e.target.value)} placeholder="그날의 기억, 느낀 점, 다음에 가고 싶은 곳을 자유롭게 적어 보세요" />
              </div>
            </div>
            <div className="mt-16">
              <button className="btn btn-amber btn-sm" onClick={addNote} type="button" data-testid="note-add">
                <Icon name="plus" /> 메모 저장
              </button>
            </div>
          </div>
          {notes.length === 0 ? (
            <div className="muted small">아직 메모가 없습니다. 여행 중의 순간이나 팁을 남겨 보세요.</div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              {notes.map((n) => (
                <div className="note-card" key={n.id} data-testid="note-card">
                  <div className="row-between">
                    <div>
                      <div className="note-title">{n.title || '메모'}</div>
                      <div className="expense-meta">{fmtLongKo(n.date || undefined)}</div>
                    </div>
                    <button className="icon-btn" style={{ width: 32, height: 32, borderRadius: 10 }} onClick={() => setDelNoteId(n.id)} aria-label="메모 삭제">
                      <Icon name="trash" />
                    </button>
                  </div>
                  <div className="note-body">{n.body}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'story' && (
        <AIStoryPanel trip={trip} trips={trips} photos={allPhotos} itinerary={allItin} expenses={allExp} notes={allNotes} places={allPlaces} stories={stories} />
      )}

      {showEdit && <TripFormModal trip={trip} photos={allPhotos} onClose={() => setShowEdit(false)} />}

      {showCover && (
        <Modal title="대표 사진 선택" subtitle="앨범 커버로 사용할 사진을 골라 주세요" onClose={() => setShowCover(false)} size="wide" testId="cover-modal">
          <div className="row wrap mb-16">
            <button className="btn btn-white btn-sm" onClick={() => setCoverPhoto(null)}>
              자동 (첫 사진)
            </button>
          </div>
          {tripPhotos.length === 0 ? (
            <div className="muted small">이 여행에 연결된 사진이 없습니다.</div>
          ) : (
            <div className="photo-grid">
              {tripPhotos.map((p) => (
                <button key={p.id} className="photo-tile" style={{ outline: trip.coverPhotoId === p.id ? '3px solid var(--sky)' : undefined }} onClick={() => setCoverPhoto(p.id)} type="button">
                  <BlobImage source={p.thumb} alt={p.name} />
                  {trip.coverPhotoId === p.id && <span className="pt-badge">★ 현재 표지</span>}
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {deleteIds && deleteIds.length > 0 && (
        <PhotoDeleteDialog
          photoIds={deleteIds}
          tripId={trip.id}
          tripTitle={trip.title}
          onClose={() => setDeleteIds(null)}
          onDone={() => {
            if (selMode) {
              setSelMode(false);
              setSelectedIds(new Set());
            } else {
              setSelectedIds((prev) => {
                const next = new Set(prev);
                deleteIds.forEach((pid) => next.delete(pid));
                return next;
              });
            }
            setDeleteIds(null);
          }}
        />
      )}

      {confirmDel && (
        <ConfirmDialog
          title="이 여행 앨범을 삭제할까요?"
          danger
          confirmLabel={delOriginals ? '여행 + 사진 원본 삭제' : '여행 앨범 삭제'}
          onCancel={() => setConfirmDel(false)}
          onConfirm={doDeleteTrip}
          testId="trip-delete-dialog"
        >
          <div className="stack">
            <div>
              ‘{trip.title}’ 앨범과 연결된 일정 {itinerary.length}개 · 경비 {expenses.length}건 · 메모 {notes.length}개 · 장소 {places.length}곳이 함께 삭제됩니다.
            </div>
            <label className="check-row">
              <input type="checkbox" checked={delOriginals} onChange={(e) => setDelOriginals(e.target.checked)} data-testid="delete-originals-check" />
              이 여행의 사진 원본 {tripPhotos.length}장도 함께 삭제 (체크 안 하면 사진은 ‘미분류’로 남습니다)
            </label>
            <div className="notice notice-warn">
              <Icon name="alert" />
              <div>사진 원본을 함께 삭제하면 기기에서 완전히 사라지며 되돌릴 수 없습니다. 필요하다면 먼저 BACKUP에서 ZIP 백업을 받아 두세요.</div>
            </div>
          </div>
        </ConfirmDialog>
      )}

      {delPlaceId && (
        <ConfirmDialog title="장소를 삭제할까요?" danger confirmLabel="삭제" onCancel={() => setDelPlaceId(null)} onConfirm={async () => { await db.places.delete(delPlaceId); setDelPlaceId(null); toast('장소를 삭제했습니다', 'success'); }}>
          이 여행의 장소 목록에서 제거됩니다. 사진은 삭제되지 않습니다.
        </ConfirmDialog>
      )}
      {delItinId && (
        <ConfirmDialog title="일정을 삭제할까요?" danger confirmLabel="삭제" onCancel={() => setDelItinId(null)} onConfirm={async () => { await db.itinerary.delete(delItinId); setDelItinId(null); toast('일정을 삭제했습니다', 'success'); }}>
          선택한 일정 항목이 삭제됩니다.
        </ConfirmDialog>
      )}
      {delNoteId && (
        <ConfirmDialog title="메모를 삭제할까요?" danger confirmLabel="삭제" onCancel={() => setDelNoteId(null)} onConfirm={async () => { await db.notes.delete(delNoteId); setDelNoteId(null); toast('메모를 삭제했습니다', 'success'); }}>
          선택한 메모가 삭제됩니다.
        </ConfirmDialog>
      )}

      {lbIndex !== null && lbIndex < tripPhotos.length && (
        <PhotoLightbox photos={tripPhotos} index={lbIndex} onChangeIndex={setLbIndex} trips={trips} onClose={() => setLbIndex(null)} />
      )}
    </div>
  );
}
