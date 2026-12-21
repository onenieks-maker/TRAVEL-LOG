import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { addOfflineLandLayer, addOnlineTiles, OFFLINE_MODE } from '../lib/mapBase';
import { estimatePlace, formatCoord } from '../lib/geo';
import { reverseGeocode, searchPlaces, type PlaceSearchResult } from '../lib/geocode';

export interface PickedLocation {
  lat: number;
  lng: number;
  placeName: string | null;
  city: string | null;
  countryName: string | null;
  countryCode: string | null;
  source: 'online' | 'offline';
}

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'loc-pin-wrap',
    html: '<div style="width:30px;height:30px;border-radius:50% 50% 50% 6px;transform:rotate(-45deg);background:#0EA5E9;border:3px solid #fff;box-shadow:0 6px 14px rgba(30,42,58,.3);display:grid;place-items:center"><span style="transform:rotate(45deg);font-size:13px">📍</span></div>',
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });
}

/**
 * 사진 위치 직접 지정 — 지도 클릭 + 장소 검색 + 역지오코딩.
 * EXIF GPS가 없거나(OS가 가린 경우 등) 잘못된 사진의 위치를 사용자가 직접 고칠 수 있게 한다.
 */
export default function LocationPicker({
  lat,
  lng,
  onChange,
  height = 220,
  testId = 'location-picker',
}: {
  lat: number | null;
  lng: number | null;
  onChange: (loc: PickedLocation) => void;
  height?: number;
  testId?: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [status, setStatus] = useState('');
  const [tilesOffline, setTilesOffline] = useState(OFFLINE_MODE);
  const reqSeq = useRef(0);

  const placeAt = (la: number, ln: number, detailed = false): PickedLocation => {
    const est = estimatePlace(la, ln);
    return {
      lat: la,
      lng: ln,
      placeName: detailed ? null : null,
      city: est.city,
      countryName: est.countryName,
      countryCode: est.countryCode,
      source: 'offline',
    };
  };

  const applyMarker = (la: number, ln: number, pan = false) => {
    const map = mapRef.current;
    if (!map) return;
    if (!markerRef.current) {
      markerRef.current = L.marker([la, ln], { icon: pinIcon(), keyboard: false }).addTo(map);
    } else {
      markerRef.current.setLatLng([la, ln]);
    }
    if (pan) {
      const z = map.getZoom();
      map.setView([la, ln], z < 12 ? 12 : z);
    }
  };

  const pick = (la: number, ln: number, pan = false) => {
    if (!isFinite(la) || !isFinite(ln)) return;
    applyMarker(la, ln, pan);
    const first = placeAt(la, ln);
    const seq = ++reqSeq.current;
    onChangeRef.current(first);
    if (OFFLINE_MODE) {
      setStatus(first.city ? `${first.countryName || ''} · ${first.city}`.trim() : formatCoord(la, ln));
      return;
    }
    setStatus('주소 확인 중…');
    reverseGeocode(la, ln)
      .then((p) => {
        if (seq !== reqSeq.current) return;
        const merged: PickedLocation = {
          lat: la,
          lng: ln,
          placeName: p.placeName,
          city: first.city || p.city,
          countryName: first.countryName || p.countryName,
          countryCode: first.countryCode || p.countryCode,
          source: p.source,
        };
        onChangeRef.current(merged);
        setStatus(p.source === 'online' && p.placeName ? p.placeName : first.city ? `${first.countryName || ''} · ${first.city}`.trim() : `좌표만 저장됨 (${formatCoord(la, ln)})`);
      })
      .catch(() => {
        if (seq !== reqSeq.current) return;
        setStatus(first.city ? `${first.countryName || ''} · ${first.city}`.trim() : formatCoord(la, ln));
      });
  };

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const hasPoint = typeof lat === 'number' && typeof lng === 'number' && isFinite(lat) && isFinite(lng);
    const map = L.map(hostRef.current, {
      center: hasPoint ? [lat as number, lng as number] : [35.5, 133.5],
      zoom: hasPoint ? 13 : 5,
      minZoom: 2,
      maxZoom: 18,
      scrollWheelZoom: false,
      attributionControl: true,
      zoomControl: true,
    });
    addOfflineLandLayer(map);
    addOnlineTiles(map, () => setTilesOffline(true));
    if (hasPoint) {
      markerRef.current = L.marker([lat as number, lng as number], { icon: pinIcon(), keyboard: false }).addTo(map);
    }
    map.on('click', (e: L.LeafletMouseEvent) => {
      pick(e.latlng.lat, e.latlng.lng);
    });
    mapRef.current = map;
    // 컨테이너 크기 확정 후 타일·마커 재계산
    setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {
        /* ignore */
      }
    }, 60);
    return () => {
      try {
        map.remove();
      } catch {
        /* ignore */
      }
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 부모에서 좌표가 바뀌면(검색 선택·초기값 등) 마커/시야 동기화
  useEffect(() => {
    if (!mapRef.current) return;
    if (typeof lat === 'number' && typeof lng === 'number' && isFinite(lat) && isFinite(lng)) {
      applyMarker(lat, lng, false);
    } else if (markerRef.current) {
      try {
        mapRef.current.removeLayer(markerRef.current);
      } catch {
        /* ignore */
      }
      markerRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng]);

  const doSearch = async () => {
    const q = query.trim();
    if (!q) return;
    const seq = ++reqSeq.current;
    setSearching(true);
    setResults([]);
    setStatus('검색 중…');
    try {
      const found = await searchPlaces(q);
      if (seq !== reqSeq.current) return;
      setResults(found);
      if (!found.length) setStatus(`‘${q}’ 검색 결과가 없습니다 — 지도를 직접 클릭해 지정하세요`);
      else setStatus(`${found.length}곳을 찾았습니다`);
    } catch {
      if (seq === reqSeq.current) setStatus('검색에 실패했습니다 — 지도를 직접 클릭해 지정하세요');
    } finally {
      if (seq === reqSeq.current) setSearching(false);
    }
  };

  const chooseResult = (r: PlaceSearchResult) => {
    setResults([]);
    setStatus(r.name);
    applyMarker(r.lat, r.lng, true);
    const first = placeAt(r.lat, r.lng);
    const seq = ++reqSeq.current;
    onChangeRef.current({
      ...first,
      placeName: r.address || r.name,
      source: r.source === 'online' ? 'online' : 'offline',
    });
    // 검색 결과에 이미 이름이 있으니 상세 행정구역으로 한 번 더 보정
    if (!OFFLINE_MODE && r.source === 'online') {
      reverseGeocode(r.lat, r.lng)
        .then((p) => {
          if (seq !== reqSeq.current) return;
          onChangeRef.current({
            lat: r.lat,
            lng: r.lng,
            placeName: p.placeName || r.name,
            city: first.city || p.city,
            countryName: first.countryName || p.countryName,
            countryCode: first.countryCode || p.countryCode,
            source: p.source,
          });
          if (p.placeName) setStatus(p.placeName);
        })
        .catch(() => undefined);
    }
  };

  const hasPoint = typeof lat === 'number' && typeof lng === 'number' && isFinite(lat) && isFinite(lng);

  return (
    <div className="loc-picker" data-testid={testId}>
      <div className="loc-search-row">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              doSearch();
            }
          }}
          placeholder="장소 검색 (예: 오사카성, 용인 동천동)"
          aria-label="장소 검색"
          data-testid="loc-search-input"
        />
        <button type="button" className="btn btn-soft btn-sm" onClick={doSearch} disabled={searching || !query.trim()} data-testid="loc-search-btn">
          {searching ? '검색 중…' : '검색'}
        </button>
      </div>
      {results.length > 0 && (
        <ul className="loc-results" data-testid="loc-results">
          {results.map((r, i) => (
            <li key={`${r.lat},${r.lng},${i}`}>
              <button type="button" onClick={() => chooseResult(r)} data-testid="loc-result">
                <b>{r.name}</b>
                <span>{r.address}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div ref={hostRef} className="loc-map" style={{ height }} data-testid="loc-map" data-tiles={tilesOffline ? 'offline' : 'online'} />
      <div className="loc-foot">
        <span className="loc-coords" data-testid="loc-coords">
          {hasPoint ? formatCoord(lat as number, lng as number) : '지도를 클릭하거나 장소를 검색해 위치를 지정하세요'}
        </span>
        {status && (
          <span className="loc-status" data-testid="loc-status">
            {status}
          </span>
        )}
      </div>
      <div className="loc-hint">
        {tilesOffline
          ? '오프라인 지도(국가 윤곽)입니다 — 지도를 클릭하거나 장소를 검색해 위치를 지정하세요'
          : '지도를 클릭하면 그 좌표로 위치가 저장되고, 주소·지명은 자동으로 확인됩니다'}
      </div>
    </div>
  );
}
