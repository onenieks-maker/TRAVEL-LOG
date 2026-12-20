import { useMemo, useState } from 'react';
import type { Photo, Trip, TripStatus } from '../types';
import { db, uid } from '../db/db';
import { Modal, useToast } from './ui';
import { findCityByName, findCountryByName, countryOptions } from '../lib/geo';
import { CITIES } from '../lib/cities';
import { isValidDateStr, tripNights } from '../lib/format';
import { BlobImage } from './BlobImage';

export default function TripFormModal({
  trip,
  defaultStatus = 'past',
  photos,
  onClose,
  onSaved,
}: {
  trip?: Trip | null;
  defaultStatus?: TripStatus;
  photos: Photo[];
  onClose: () => void;
  onSaved?: (t: Trip) => void;
}) {
  const editing = !!trip;
  const [title, setTitle] = useState(trip?.title || '');
  const [status, setStatus] = useState<TripStatus>(trip?.status || defaultStatus);
  const [countryName, setCountryName] = useState(trip?.countryName || '');
  const [citiesText, setCitiesText] = useState((trip?.cities || []).join(', '));
  const [startDate, setStartDate] = useState(trip?.startDate || '');
  const [endDate, setEndDate] = useState(trip?.endDate || '');
  const [summary, setSummary] = useState(trip?.summary || '');
  const [tagsText, setTagsText] = useState((trip?.tags || []).join(', '));
  const [companions, setCompanions] = useState(trip?.companions || '');
  const [lodgingNote, setLodgingNote] = useState(trip?.lodgingNote || '');
  const [flightNote, setFlightNote] = useState(trip?.flightNote || '');
  const [budget, setBudget] = useState(trip?.budget ? String(trip.budget) : '');
  const [placeCity, setPlaceCity] = useState(trip?.cities?.[0] || '');
  const [lat, setLat] = useState<number | null>(trip?.lat ?? null);
  const [lng, setLng] = useState<number | null>(trip?.lng ?? null);
  const [coverPhotoId, setCoverPhotoId] = useState<string | null>(trip?.coverPhotoId ?? null);
  const [error, setError] = useState('');
  const toast = useToast();

  const countryDatalist = useMemo(() => countryOptions(), []);
  const coverOptions = useMemo(() => {
    const own = photos.filter((p) => p.tripId === trip?.id);
    const free = photos.filter((p) => !p.tripId);
    return [...own, ...free].slice(0, 200);
  }, [photos, trip?.id]);

  const applyPlaceCity = (value: string) => {
    setPlaceCity(value);
    const c = findCityByName(value);
    if (c) {
      setLat(c.lat);
      setLng(c.lng);
      if (!citiesText.trim()) setCitiesText(c.name);
      if (!countryName.trim()) setCountryName(findCountryByCodeSafe(c.country));
    }
  };

  const save = async () => {
    if (!title.trim()) {
      setError('여행 제목을 입력해 주세요.');
      return;
    }
    if (!isValidDateStr(startDate) || !isValidDateStr(endDate)) {
      setError('출발일과 귀국일을 올바르게 입력해 주세요.');
      return;
    }
    if (tripNights(startDate, endDate) < 0) {
      setError('귀국일은 출발일보다 빠를 수 없습니다.');
      return;
    }
    const cities = citiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const country = findCountryByName(countryName);
    let finalLat = lat;
    let finalLng = lng;
    if (finalLat === null || finalLng === null) {
      const c = findCityByName(placeCity) || cities.map((x) => findCityByName(x)).find(Boolean);
      if (c) {
        finalLat = c.lat;
        finalLng = c.lng;
      }
    }
    const now = Date.now();
    const data: Trip = {
      id: trip?.id || uid(),
      title: title.trim(),
      countryCode: country?.code || trip?.countryCode || null,
      countryName: country?.name || countryName.trim() || '미지정',
      cities,
      startDate,
      endDate,
      coverPhotoId: coverPhotoId || null,
      summary: summary.trim(),
      status,
      source: trip?.source || 'manual',
      tags: tags.length ? tags : status === 'past' ? trip?.tags || [] : tags,
      companions: companions.trim(),
      lodgingNote: lodgingNote.trim(),
      flightNote: flightNote.trim(),
      budget: budget.trim() ? Math.max(0, Number(budget.replace(/[^0-9.]/g, '')) || 0) : null,
      lat: finalLat,
      lng: finalLng,
      checklist: trip?.checklist || [],
      createdAt: trip?.createdAt || now,
      updatedAt: now,
    };
    try {
      await db.transaction('rw', [db.trips, db.photos], async () => {
        if (trip?.coverPhotoId && trip.coverPhotoId !== data.coverPhotoId) {
          const old = await db.photos.get(trip.coverPhotoId);
          if (old) await db.photos.update(old.id, { isCover: false });
        }
        if (data.coverPhotoId) {
          await db.photos.update(data.coverPhotoId, { isCover: true });
        }
        if (!editing && data.coverPhotoId) {
          await db.photos.update(data.coverPhotoId, { tripId: data.id });
        }
        await db.trips.put(data);
      });
      toast(editing ? '여행 정보를 저장했습니다' : '새 여행 앨범을 만들었습니다', 'success');
      onSaved?.(data);
      onClose();
    } catch (e) {
      setError('저장 중 오류가 발생했습니다: ' + (e as Error).message);
    }
  };

  return (
    <Modal
      title={editing ? '여행 정보 편집' : '새 여행 앨범'}
      subtitle={editing ? '앨범의 제목·기간·메모를 수정합니다' : '직접 여행을 기록하거나 다가올 여행을 계획해 보세요'}
      onClose={onClose}
      size="wide"
      testId="trip-form-modal"
      footer={
        <>
          <button className="btn btn-white" type="button" onClick={onClose}>
            취소
          </button>
          <button className="btn btn-primary" type="button" onClick={save} data-testid="trip-save">
            {editing ? '저장' : '앨범 만들기'}
          </button>
        </>
      }
    >
      <div className="stack">
        {error && <div className="notice notice-danger">{error}</div>}
        <div className="form-grid">
          <div className="field span-2">
            <label htmlFor="tf-title">여행 제목 *</label>
            <input id="tf-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 오사카 가족여행" />
          </div>
          <div className="field">
            <label htmlFor="tf-status">상태</label>
            <select id="tf-status" value={status} onChange={(e) => setStatus(e.target.value as TripStatus)}>
              <option value="past">다녀온 여행</option>
              <option value="upcoming">다가올 여행 (NEXT JOURNEY)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="tf-country">국가</label>
            <input id="tf-country" type="text" list="country-list-dl" value={countryName} onChange={(e) => setCountryName(e.target.value)} placeholder="예: 일본" />
            <datalist id="country-list-dl">
              {countryDatalist.map((c) => (
                <option key={c.code} value={c.name} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="tf-start">출발일 *</label>
            <input id="tf-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="tf-end">귀국일 *</label>
            <input id="tf-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="tf-cities">도시 (쉼표로 구분)</label>
            <input id="tf-cities" type="text" value={citiesText} onChange={(e) => setCitiesText(e.target.value)} placeholder="예: 오사카, 교토" />
          </div>
          <div className="field">
            <label htmlFor="tf-place">대표 위치 (도시 자동완성)</label>
            <input id="tf-place" type="text" list="city-list-dl" value={placeCity} onChange={(e) => applyPlaceCity(e.target.value)} placeholder="지도에 표시할 도시" />
            <datalist id="city-list-dl">
              {CITIES.map((c) => (
                <option key={c.country + c.name} value={c.name} />
              ))}
            </datalist>
            <span className="hint">{lat !== null && lng !== null ? `좌표 ${lat.toFixed(3)}, ${lng.toFixed(3)}` : '도시를 선택하면 MY WORLD 지도 좌표가 설정됩니다'}</span>
          </div>
          <div className="field">
            <label htmlFor="tf-tags">태그 (쉼표)</label>
            <input id="tf-tags" type="text" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="예: 가족, 생일" />
          </div>
          <div className="field">
            <label htmlFor="tf-comp">함께한 사람</label>
            <input id="tf-comp" type="text" value={companions} onChange={(e) => setCompanions(e.target.value)} placeholder="예: 아내, 지후, 지아" />
          </div>
          <div className="field span-2">
            <label htmlFor="tf-summary">한 줄 소개</label>
            <input id="tf-summary" type="text" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="이 여행을 한 문장으로 소개한다면" />
          </div>
          <div className="field">
            <label htmlFor="tf-budget">예산 (KRW)</label>
            <input id="tf-budget" type="number" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="예: 1500000" />
          </div>
          <div className="field">
            <label htmlFor="tf-cover">대표 사진</label>
            <select id="tf-cover" value={coverPhotoId || ''} onChange={(e) => setCoverPhotoId(e.target.value || null)}>
              <option value="">선택 안 함 (첫 사진 사용)</option>
              {coverOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.takenDate || '날짜 없음'}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="tf-lodging">숙소 메모</label>
            <textarea id="tf-lodging" value={lodgingNote} onChange={(e) => setLodgingNote(e.target.value)} placeholder="호텔 이름, 체크인/아웃, 예약 번호 등" />
          </div>
          <div className="field">
            <label htmlFor="tf-flight">항공 메모</label>
            <textarea id="tf-flight" value={flightNote} onChange={(e) => setFlightNote(e.target.value)} placeholder="항공편, 시간, 좌석 등" />
          </div>
          {coverPhotoId && (
            <div className="span-2">
              <div style={{ width: 140, height: 96, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }}>
                <BlobImage source={coverOptions.find((p) => p.id === coverPhotoId)?.thumb} alt="선택한 대표 사진" />
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function findCountryByCodeSafe(code: string): string {
  const c = countryOptions().find((x) => x.code === code);
  return c ? c.name : '';
}
