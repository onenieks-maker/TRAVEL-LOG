import { useEffect, useMemo, useState } from 'react';
import type { Photo, Trip } from '../types';
import { db } from '../db/db';
import { BlobImage } from './BlobImage';
import { Icon } from './Icon';
import { useBackLayer } from '../lib/backLayer';
import { useToast } from './ui';
import PhotoDeleteDialog from './PhotoDeleteDialog';
import { estimatePlace, flagEmoji, findCityByName, koreanCountryName } from '../lib/geo';
import { CITIES } from '../lib/cities';
import { fromDateStr, pad2, toDateStr } from '../lib/format';
import { formatCoord } from '../lib/geo';
import LocationPicker from './LocationPicker';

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
  useBackLayer(true, onClose);
  const photo = photos[index];
  const toast = useToast();
  const [caption, setCaption] = useState('');
  const [date, setDate] = useState('');
  const [tripId, setTripId] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [placeNameInput, setPlaceNameInput] = useState('');
  const [pickedGeo, setPickedGeo] = useState(false);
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
    setPlaceNameInput(photo.placeName || '');
    setPickedGeo(false);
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
    const validCoord =
      latNum !== null && lngNum !== null && isFinite(latNum) && isFinite(lngNum) && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180;
    const placeText = placeNameInput.trim() || photo.placeName || null;
    if (!pickedGeo && cityMatch && (photo.city !== cityMatch.name || photo.lat !== cityMatch.lat)) {
      patch.lat = cityMatch.lat;
      patch.lng = cityMatch.lng;
      patch.gpsSource = 'manual';
      patch.countryCode = cityMatch.country;
      patch.countryName = koreanCountryName(cityMatch.country);
      patch.city = cityMatch.name;
      patch.placeName = placeText;
    } else if (validCoord && (pickedGeo || latNum !== photo.lat || lngNum !== photo.lng || cityInput.trim() || placeNameInput.trim() !== (photo.placeName || ''))) {
      const est = estimatePlace(latNum as number, lngNum as number);
      patch.lat = latNum as number;
      patch.lng = lngNum as number;
      patch.gpsSource = 'manual';
      patch.countryCode = est.countryCode;
      patch.countryName = est.countryName;
      patch.city = cityInput.trim() || est.city;
      patch.placeName = placeText;
    } else if (!cityMatch && cityInput.trim() === '' && latInput.trim() === '' && lngInput.trim() === '') {
      if (photo.lat !== null || photo.lng !== null || photo.city || photo.placeName) {
        patch.lat = null;
        patch.lng = null;
        patch.gpsSource = 'none';
        patch.countryCode = null;
        patch.countryName = null;
        patch.city = null;
        patch.placeName = null;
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

  const afterDelete = () => {
    const remaining = photos.length - 1;
    if (remaining <= 0) onClose();
    else if (index > remaining - 1) onChangeIndex(remaining - 1);
  };

  return (
    <div className="lightbox" data-testid="photo-lightbox" role="dialog" aria-modal="true">
      <div className="lb-stage" onClick={() => setZoom((z) => !z)}>
        <button className="lb-close" onClick={onClose} aria-label="닫기" type="button">
          <Icon name="close" />
        </button>
        <button
          className="lb-delete-fab"
          onClick={(e) => {
            e.stopPropagation();
            setConfirmDelete(true);
          }}
          aria-label="사진 삭제"
          title="삭제"
          type="button"
          data-testid="lb-delete-fab"
        >
          🗑️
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
          {photo.placeName && (
            <div className="small muted" style={{ marginBottom: 6 }} data-testid="lb-place-name">
              📍 {photo.placeName}
            </div>
          )}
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
          <div className="mt-8">
            <LocationPicker
              lat={latInput.trim() !== '' && isFinite(Number(latInput)) ? Number(latInput) : null}
              lng={lngInput.trim() !== '' && isFinite(Number(lngInput)) ? Number(lngInput) : null}
              height={190}
              testId="lightbox-location-picker"
              onChange={(loc) => {
                setPickedGeo(true);
                setLatInput(String(Number(loc.lat.toFixed(6))));
                setLngInput(String(Number(loc.lng.toFixed(6))));
                if (loc.city) setCityInput(loc.city);
                if (loc.placeName) setPlaceNameInput(loc.placeName);
              }}
            />
          </div>
          {!photo.lat && (
            <div className="small muted mt-8" data-testid="lb-no-gps-hint">
              이 사진에는 GPS 위치가 없습니다. 지도를 클릭하거나 장소를 검색해 직접 지정한 뒤 저장하세요.
            </div>
          )}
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
          {photo.lat !== null && photo.lng !== null ? ` · ${formatCoord(photo.lat, photo.lng)}` : ''}
        </div>
      </div>

      {confirmDelete && (
        <PhotoDeleteDialog
          photoIds={[photo.id]}
          tripId={photo.tripId}
          onClose={() => setConfirmDelete(false)}
          onDone={afterDelete}
        />
      )}
    </div>
  );
}
