import L from 'leaflet';
import { getWorldGeoJson, type CountryFeatureProps } from './geo';
import type { Feature, Geometry } from 'geojson';

import { OFFLINE_MODE } from './offlineMode';
export { OFFLINE_MODE };

/** 온라인 실지도 타일 (Esri World Street Map — HTTPS·CORS, API 키 없음). 실패하면 오프라인 벡터 지도로 자동 폴백 */
const TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
const TILE_ATTR = 'Tiles © Esri — Source: Esri, HERE, Garmin, © OpenStreetMap contributors';

const LAND_STYLE = {
  fillColor: '#EFE6D8',
  fillOpacity: 1,
  color: '#FFFFFF',
  weight: 0.7,
};

/** 번들된 world-atlas 국가 경계를 밑바탕으로 깔아, 타일이 없어도 육지 모양이 보이게 한다. */
export function addOfflineLandLayer(map: L.Map): L.GeoJSON {
  // overlayPane(기본 400)는 tilePane(200) 위에 그려져 타일을 가리므로, 타일보다 아래(zIndex 150) 전용 pane 을 만든다.
  if (!map.getPane('tlogLand')) {
    const pane = map.createPane('tlogLand');
    pane.style.zIndex = '150';
    pane.style.pointerEvents = 'none';
  }
  const land = L.geoJSON(getWorldGeoJson() as never, {
    pane: 'tlogLand',
    interactive: false,
    style: (f) => {
      const code = (f as Feature<Geometry, CountryFeatureProps> | undefined)?.properties?.a2;
      // 대한민국은 살짝 다른 톤으로 강조
      if (code === 'KR') return { ...LAND_STYLE, fillColor: '#DCEBF2' };
      return LAND_STYLE;
    },
  });
  land.addTo(map);
  return land;
}

/**
 * 온라인 타일 레이어를 추가한다. 타일이 4장까지 실패하고 한 장도 못 받으면(오프라인/차단)
 * 레이어를 조용히 제거해 오프라인 벡터 지도만 남긴다.
 */
export function addOnlineTiles(map: L.Map, onOffline?: () => void): L.TileLayer | null {
  if (OFFLINE_MODE || typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    const layer = L.tileLayer(TILE_URL, {
      maxZoom: 19,
      maxNativeZoom: 19,
      minZoom: 1,
      attribution: TILE_ATTR,
      keepBuffer: 2,
    });
    let loaded = 0;
    let failed = 0;
    let removed = false;
    layer.on('tileload', () => {
      loaded++;
    });
    layer.on('tileerror', () => {
      failed++;
      if (!removed && loaded === 0 && failed >= 4) {
        removed = true;
        try {
          map.removeLayer(layer);
        } catch {
          /* ignore */
        }
        onOffline?.();
      }
    });
    layer.addTo(map);
    return layer;
  } catch {
    return null;
  }
}
