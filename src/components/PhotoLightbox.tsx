import { useEffect, useMemo, useState } from 'react';
import type { Photo, Trip } from '../types';
import { db } from '../db/db';
import { BlobImage } from './BlobImage';
import { Icon } from './Icon';
import { ConfirmDialog, useToast } from './ui';
import { estimatePlace, flagEmoji, findCityByName, koreanCountryName } from '../lib/geo';
import { CITIES } from '../lib/cities';
import { fromDateStr, pad2, toDateStr } from '../lib/format';

export default function PhotoLightbox({
  photos,
  index,
  onChangeIndex,
  trips,
  onClose,
}: {
  photos: Photo[];
  index: number;
  onChangeIndex: (i: number) => void;
  trips: Trip[];
  onClose: () => void;
}) {
  const photo = photos[index];
  const toast = useToast();
  const [caption, setCaption] = useState('');
  const [date, setDate] = useState('');
  const [tripId, setTripId] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    if (!photo) return;
    setCaption(photo.caption || '');
    setDate(photo.takenDate || '');
    setTripId(photo.tripId || '');
    setCityInput(photo.city || '');
    setLatInput(photo.lat !== null ? String(photo.lat) : '');
    setLngInput(photo.lng !== null ? String(photo.lng) : '');
    setZoom(false);
  }, [photo?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < photos.length - 1) onChangeIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onChangeIndex(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos.length, onChangeIndex, onClose]);

  const source = useMemo(() => (photo ? photo.preview || photo.blob : null), [photo]);

  if (!photo) return null;

  const save = async () => {
    const patch: Partial<Photo> = {
      caption: caption.trim(),
      tripId: tripId || null,
    };
    if (date && date !== photo.takenDate) {
      const old = new Date(photo.takenAt || Date.now());
      const nd = fromDateStr(date);
      nd.setHours(old.getHours(), old.getMinutes(), old.getSeconds(), 0);
      patch.takenAt = nd.getTime();
      patch.takenDate = toDateStr(nd);
      patch.dateSource = 'manual';
    }
    // location
    const cityMatch = cityInput.trim() ? findCityByName(cityInput) : null;
    const latNum = latInput.trim() === '' ? null : Number(latInput);
    const lngNum = lngInput.trim() === '' ? null : Number(lngInput);
    if (cityMatch && (photo.city !== cityMatch.name || photo.lat !== cityMatch.lat)) {
      patch.lat = cityMatch.lat;
      patch.lng = cityMatch.lng;
      patch.gpsSource = 'manual';
      patch.countryCode = cityMatch.country;
      patch.countryName = koreanCountryName(cityMatch.country);
      patch.city = cityMatch.name;
    } else if (latNum !== null && lngNum !== null && isFinite(latNum) && isFinite(lngNum)) {
      if (latNum !== photo.lat || lngNum !== photo.lng) {
        const est = estimatePlace(latNum, lngNum);
        patch.lat = latNum;
        patch.lng = lngNum;
        patch.gpsSource = 'manual';
        patch.countryCode = est.countryCode;
        patch.countryName = est.countryName;
        patch.city = cityInput.trim() || est.city;
      }
    } else if (!cityMatch && cityInput.trim() === '' && latInput.trim() === '' && lngInput.trim() === '') {
      if (photo.lat !== null || photo.lng !== null) {
        patch.lat = null;
        patch.lng = null;
        patch.gpsSource = 'none';
        patch.countryCode = null;
        patch.countryName = null;
        patch.city = null;
      }
    }
    try {
      await db.photos.update(photo.id, patch);
      toast('사진 정보를 저장했습니다', 'success');
    } catch (e) {
      toast('저장 실패: ' + (e as Error).message, 'error');
    }
  };

  const setAsCover = async () => {
    const tid = tripId || photo.tripId;
    if (!tid) {
      toast('먼저 여행을 선택해 주세요', 'error');
      return;
    }
    await db.transaction('rw', [db.photos, db.trips], async () => {
      const siblings = await db.photos.where('tripId').equals(tid).toArray();
      for (const s of siblings) if (s.isCover) await db.photos.update(s.id, { isCover: false });
      await db.photos.update(photo.id, { isCover: true, tripId: tid });
      await db.trips.update(tid, { coverPhotoId: photo.id, updatedAt: Date.now() });
    });
    toast('대표 사진으로 지정했습니다', 'success');
  };

  const doDelete = async () => {
    const wasCover = photo.isCover;
    const tid = photo.tripId;
    await db.photos.delete(photo.id);
    if (wasCover && tid) {
      const nextCover = photos.find((p) => p.id !== photo.id && p.tripId === tid);
      await db.trips.update(tid, { coverPhotoId: nextCover ? nextCover.id : null });
    }
    setConfirmDelete(false);
    toast('사진을 삭제했습니다', 'success');
    if (photos.length <= 1) {
      onClose();
    } else if (index >= photos.length - 1) {
      onChangeIndex(Math.max(0, photos.length - 2));
    }
  };

  return (
    <div className="lightbox" data-testid="photo-lightbox" role="dialog" aria-modal="true">
      <div className="lb-stage" onClick={() => setZoom((z) => !z)}>
        <button className="lb-close" onClick={onClose} aria-label="닫기" type="button">
          <Icon name="close" />
        </button>
        {index > 0 && (
          <button className="lb-nav prev" onClick={() => onChangeIndex(index - 1)} aria-label="이전 사진" type="button">
            <Icon name="chevronLeft" />
          </button>
        )}
        {index < photos.length - 1 && (
          <button className="lb-nav next" onClick={() => onChangeIndex(index + 1)} aria-label="다음 사진" type="button">
            <Icon name="chevronRight" />
          </button>
        )}
        <div style={{ maxWidth: '100%', maxHeight: '100%', transform: zoom ? 'scale(1.6)' : undefined, transition: 'transform .25s', cursor: 'zoom-in' }}>
          <BlobImage source={source} alt={photo.caption || photo.name} fallback="🖼️" />
        </div>
        <div style={{ position: 'absolute', bottom: 14, left: '50%', transform: 'translateX(-50%)', color: 'rgba(255,255,255,.8)', fontSize: 12, fontWeight: 700 }}>
          {index + 1} / {photos.length}
        </div>
      </div>

      <div className="lb-panel">
        <div className="row-between">
          <div>
            <div className="eyebrow">{photo.takenDate ? photo.takenDate.replace(/-/g, '.') : 'NO DATE'}</div>
            <h3 style={{ marginTop: 3 }}>{photo.caption || '사진 정보'}</h3>
          </div>
          <span className="chip">{photo.dateSource === 'exif' ? 'EXIF 날짜' : photo.dateSource === 'manual' ? '수동 입력' : '파일 날짜'}</span>
        </div>

        {(photo.blobMissing || !photo.blob || photo.blob.size === 0) && (
          <div className="notice notice-warn">
            <Icon name="alert" />
            <div>이 사진은 메타데이터(JSON) 백업에서 복원되어 원본 이미지가 없습니다. 사진 원본은 ZIP 백업으로 복원할 수 있어요.</div>
          </div>
        )}

        <div className="field">
          <label htmlFor="lb-caption">설명 / 캡션</label>
          <textarea id="lb-caption" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="이 순간을 한 줄로 남겨 보세요" />
        </div>

        <div className="field">
          <label htmlFor="lb-date">촬영 날짜</label>
          <input id="lb-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <span className="hint">EXIF가 없는 사진도 여기서 직접 날짜를 지정할 수 있습니다.</span>
        </div>

        <div className="field">
          <label>위치</label>
          <div className="row" style={{ alignItems: 'center', marginBottom: 4 }}>
            <span className="chip chip-teal">
              {photo.countryCode ? flagEmoji(photo.countryCode) : '📍'} {photo.countryName || '위치 없음'}
              {photo.city ? ` · ${photo.city}` : ''}
            </span>
            <span className="muted small">{photo.gpsSource === 'exif' ? 'GPS 원본' : photo.gpsSource === 'manual' ? '수동 입력' : 'GPS 없음'}</span>
          </div>
          <input type="text" list="lb-city-dl" value={cityInput} onChange={(e) => setCityInput(e.target.value)} placeholder="도시 이름 (예: 오사카)" />
          <datalist id="lb-city-dl">
            {CITIES.map((c) => (
              <option key={c.country + c.name} value={c.name} />
            ))}
          </datalist>
          <div className="row mt-8">
            <input type="number" step="0.0001" value={latInput} onChange={(e) => setLatInput(e.target.value)} placeholder="위도 (lat)" aria-label="위도" />
            <input type="number" step="0.0001" value={lngInput} onChange={(e) => setLngInput(e.target.value)} placeholder="경도 (lng)" aria-label="경도" />
          </div>
        </div>

        <div className="field">
          <label htmlFor="lb-trip">여행 앨범</label>
          <select id="lb-trip" value={tripId} onChange={(e) => setTripId(e.target.value)}>
            <option value="">미분류</option>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.startDate ? t.startDate.slice(0, 7) : ''})
              </option>
            ))}
          </select>
        </div>

        <div className="row wrap">
          <button className="btn btn-primary btn-sm" onClick={save} data-testid="lb-save">
            <Icon name="check" /> 저장
          </button>
          <button className="btn btn-white btn-sm" onClick={setAsCover}>
            <Icon name="star" /> 대표 사진 지정
          </button>
          <button className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(true)} data-testid="lb-delete">
            <Icon name="trash" /> 삭제
          </button>
        </div>

        <div className="small muted" style={{ wordBreak: 'break-all' }}>
          {photo.name} · {Math.round(photo.size / 1024).toLocaleString()}KB{photo.width ? ` · ${photo.width}×${photo.height}` : ''}
          {photo.camera ? ` · ${photo.camera}` : ''}
          {photo.lat !== null && photo.lng !== null ? ` · ${photo.lat.toFixed(4)}, ${photo.lng.toFixed(4)}` : ''}
        </div>
      </div>

      {confirmDelete && (
        <ConfirmDialog title="이 사진을 삭제할까요?" danger confirmLabel="삭제" onCancel={() => setConfirmDelete(false)} onConfirm={doDelete}>
          기기(IndexedDB)에 저장된 원본과 썸네일이 함께 삭제되며 되돌릴 수 없습니다. 여행 앨범에서 제거만 하려면 대신 다른 여행으로 옮기거나 미분류로 변경하세요.
        </ConfirmDialog>
      )}
    </div>
  );
}
