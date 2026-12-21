import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import type { Photo, Place } from '../types';
import { fmtDot } from '../lib/format';
import { colorFor } from '../lib/palette';
import { BlobImage } from './BlobImage';
import { renderToStaticMarkup } from 'react-dom/server';
import { addOfflineLandLayer, addOnlineTiles } from '../lib/mapBase';

/** Offline graticule tile layer — no tile server requests. */
function createGraticuleLayer(): L.GridLayer {
  const Graticule = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = (this as unknown as { getTileSize: () => L.Point }).getTileSize();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      tile.width = size.x * dpr;
      tile.height = size.y * dpr;
      tile.style.width = size.x + 'px';
      tile.style.height = size.y + 'px';
      const ctx = tile.getContext('2d');
      const map = (this as unknown as { _map: L.Map })._map;
      if (!ctx || !map) return tile;
      ctx.scale(dpr, dpr);
      const nw = map.unproject(L.point(coords.x * size.x, coords.y * size.y), coords.z);
      const se = map.unproject(L.point((coords.x + 1) * size.x, (coords.y + 1) * size.y), coords.z);
      const z = coords.z;
      const step = z <= 2 ? 30 : z <= 4 ? 10 : z <= 6 ? 2 : z <= 8 ? 0.5 : z <= 10 ? 0.1 : 0.02;
      const labelStep = z <= 4 ? 30 : z <= 6 ? 10 : z <= 8 ? 1 : 0.25;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(14,116,163,0.16)';
      ctx.fillStyle = 'rgba(14,116,163,0.55)';
      ctx.font = '600 10px "Noto Sans KR", sans-serif';
      const startLng = Math.floor(nw.lng / step) * step;
      for (let lng = startLng; lng <= se.lng + step; lng += step) {
        if (lng < -180 || lng > 180) continue;
        const x = map.project(L.latLng(nw.lat, lng), z).x - coords.x * size.x;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size.y);
        ctx.stroke();
        const rounded = Math.round(lng / labelStep) * labelStep;
        if (Math.abs(lng - rounded) < step / 1000) {
          ctx.fillText(`${Math.abs(rounded)}°${rounded >= 0 ? 'E' : 'W'}`, x + 4, 12);
        }
      }
      const startLat = Math.floor(se.lat / step) * step;
      for (let lat = startLat; lat <= nw.lat + step; lat += step) {
        if (lat < -85 || lat > 85) continue;
        const y = map.project(L.latLng(lat, nw.lng), z).y - coords.y * size.y;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size.x, y);
        ctx.stroke();
        const rounded = Math.round(lat / labelStep) * labelStep;
        if (Math.abs(lat - rounded) < step / 1000) {
          ctx.fillText(`${Math.abs(rounded)}°${rounded >= 0 ? 'N' : 'S'}`, 4, y - 4);
        }
      }
      return tile;
    },
  });
  return new (Graticule as unknown as new (opts?: L.GridLayerOptions) => L.GridLayer)({ tileSize: 256 });
}

export default function TripMap({
  places,
  photos,
  lat,
  lng,
  height = 380,
}: {
  places: Place[];
  photos: Photo[];
  lat?: number | null;
  lng?: number | null;
  height?: number;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  const geoPhotos = useMemo(() => photos.filter((p) => p.lat !== null && p.lng !== null), [photos]);

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const map = L.map(hostRef.current, {
      center: [35, 135],
      zoom: 4,
      minZoom: 2,
      maxZoom: 17,
      scrollWheelZoom: false,
      attributionControl: true,
      zoomControl: true,
    });
    // 1) 오프라인 국가 윤곽(번들 world-atlas) → 2) 격자 → 3) 온라인 타일(실패 시 자동 제거)
    addOfflineLandLayer(map);
    createGraticuleLayer().addTo(map);
    addOnlineTiles(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const pts: L.LatLngExpression[] = [];

    for (const p of places) {
      const ll: L.LatLngExpression = [p.lat, p.lng];
      pts.push(ll);
      const color = colorFor(p.name);
      const icon = L.divIcon({
        className: 'place-pin-wrap',
        html: `<div style="width:34px;height:34px;border-radius:50% 50% 50% 8px;transform:rotate(-45deg);background:${color};border:3px solid #fff;box-shadow:0 8px 18px rgba(30,42,58,.28);display:grid;place-items:center"><span style="transform:rotate(45deg);font-size:15px">📍</span></div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 34],
        popupAnchor: [0, -30],
      });
      const m = L.marker([p.lat, p.lng], { icon });
      m.bindPopup(
        `<div class="map-pop-title">${escapeHtml(p.name)}</div>${p.city ? `<div style="color:#8c96a6;font-size:11.5px">${escapeHtml(p.city)}</div>` : ''}${p.note ? `<div style="margin-top:6px">${escapeHtml(p.note)}</div>` : ''}<div style="color:#8c96a6;font-size:11px;margin-top:6px">${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}</div>`,
      );
      m.addTo(group);
    }

    // group geo photos by ~10km to keep marker count sane
    const clusters = new Map<string, Photo[]>();
    for (const p of geoPhotos) {
      const key = `${(p.lat as number).toFixed(2)},${(p.lng as number).toFixed(2)}`;
      clusters.set(key, [...(clusters.get(key) || []), p]);
    }
    for (const [, ps] of clusters) {
      const p0 = ps[0];
      const ll: L.LatLngExpression = [p0.lat as number, p0.lng as number];
      pts.push(ll);
      const marker = L.circleMarker(ll, {
        radius: 6,
        color: '#fff',
        weight: 2,
        fillColor: '#0EA5E9',
        fillOpacity: 0.95,
      });
      const thumbMarkup = renderToStaticMarkup(
        <div style={{ width: 120, height: 84, borderRadius: 10, overflow: 'hidden', background: '#eef2f7' }}>
          <BlobImage source={p0.thumb} alt="" />
        </div>,
      );
      marker.bindPopup(
        `<div style="display:flex;gap:10px;align-items:center">${thumbMarkup}<div><div style="font-weight:800">${escapeHtml(p0.city || p0.countryName || '촬영 위치')}</div><div style="color:#8c96a6;font-size:11.5px">${fmtDot(p0.takenAt)}</div><div style="font-size:11.5px;margin-top:3px">사진 ${ps.length}장</div></div></div>`,
      );
      marker.addTo(group);
    }

    if (!pts.length && lat !== null && lat !== undefined && lng !== null && lng !== undefined) {
      pts.push([lat, lng]);
      L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2.5, fillColor: '#F59E0B', fillOpacity: 1 }).addTo(group);
    }

    if (pts.length === 1) {
      map.setView(pts[0], 11);
    } else if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 13 });
    }
  }, [places, geoPhotos, lat, lng]);

  return (
    <div
      ref={hostRef}
      data-testid="trip-map"
      style={{
        height,
        width: '100%',
        borderRadius: 20,
        overflow: 'hidden',
        background: 'linear-gradient(180deg, #e6f4fc 0%, #f5fbff 100%)',
        border: '1px solid var(--line)',
      }}
    />
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
