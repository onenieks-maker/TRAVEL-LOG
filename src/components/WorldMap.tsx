import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { getWorldGeoJson, countryCentroid, flagEmoji, type CountryFeatureProps } from '../lib/geo';
import { colorFor } from '../lib/palette';
import type { Trip } from '../types';
import { fmtRange } from '../lib/format';
import type { Feature, Geometry } from 'geojson';

const UNVISITED = { fillColor: '#EFE6D8', color: '#FFFFFF', weight: 0.7, fillOpacity: 1 };
const UPCOMING = { fillColor: '#FDBA74', color: '#F43F5E', weight: 1.6, dashArray: '4 3', fillOpacity: 0.7 };

export default function WorldMap({
  trips,
  focusCode,
  onSelectCountry,
}: {
  trips: Trip[];
  focusCode?: string | null;
  onSelectCountry?: (code: string | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const countryLayersRef = useRef<Map<string, L.GeoJSON>>(new Map());
  const onSelectRef = useRef(onSelectCountry);
  onSelectRef.current = onSelectCountry;

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const map = L.map(hostRef.current, {
      center: [24, 12],
      zoom: 2,
      minZoom: 1,
      maxZoom: 6,
      scrollWheelZoom: false,
      worldCopyJump: false,
      zoomControl: true,
      attributionControl: false,
      maxBounds: [
        [-85, -210],
        [85, 210],
      ],
    });
    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();
    countryLayersRef.current.clear();

    const past = trips.filter((t) => t.status === 'past');
    const upcoming = trips.filter((t) => t.status === 'upcoming');
    const visited = new Map<string, Trip[]>();
    for (const t of past) {
      if (!t.countryCode) continue;
      visited.set(t.countryCode, [...(visited.get(t.countryCode) || []), t]);
    }
    const upcomingMap = new Map<string, Trip[]>();
    for (const t of upcoming) {
      if (!t.countryCode || visited.has(t.countryCode)) continue;
      upcomingMap.set(t.countryCode, [...(upcomingMap.get(t.countryCode) || []), t]);
    }

    const geo = L.geoJSON(getWorldGeoJson() as never, {
      interactive: true,
      style: (feature) => {
        const code = (feature as Feature<Geometry, CountryFeatureProps>).properties?.a2;
        if (code && visited.has(code)) {
          return { fillColor: colorFor(code), color: '#FFFFFF', weight: 1, fillOpacity: 0.9 };
        }
        if (code && upcomingMap.has(code)) return { ...UPCOMING };
        return { ...UNVISITED };
      },
      onEachFeature: (feature, layer) => {
        const { a2, ko } = feature.properties as CountryFeatureProps;
        const flag = a2 ? flagEmoji(a2) : '🏳️';
        const visitedTrips = a2 ? visited.get(a2) || [] : [];
        const upcomingTrips = a2 ? upcomingMap.get(a2) || [] : [];
        if (a2) countryLayersRef.current.set(a2, layer as L.GeoJSON);
        let html = '';
        if (visitedTrips.length) {
          html += `<div class="map-pop-title">${flag} ${ko}</div><div style="color:#8c96a6;font-size:11.5px;font-weight:700;letter-spacing:.08em">VISITED · ${visitedTrips.length} TRIPS</div>`;
          for (const t of visitedTrips) {
            html += `<div style="margin-top:8px"><a href="#/trips/${t.id}" style="font-weight:700;color:#1e2a3a">${t.title}</a><div style="color:#8c96a6;font-size:11.5px">${fmtRange(t.startDate, t.endDate)}</div></div>`;
          }
        } else if (upcomingTrips.length) {
          html += `<div class="map-pop-title">${flag} ${ko}</div><div style="color:#f43f5e;font-size:11.5px;font-weight:800;letter-spacing:.08em">UPCOMING</div>`;
          for (const t of upcomingTrips) {
            html += `<div style="margin-top:8px"><a href="#/trips/${t.id}" style="font-weight:700;color:#1e2a3a">${t.title}</a><div style="color:#8c96a6;font-size:11.5px">${fmtRange(t.startDate, t.endDate)}</div></div>`;
          }
        } else {
          html += `<div class="map-pop-title">${flag} ${ko}</div><div style="color:#8c96a6;font-size:12px">아직 기록되지 않은 나라예요</div>`;
        }
        if (layer instanceof L.Path) {
          layer.bindPopup(html, { maxWidth: 260 });
          layer.on('click', () => {
            if (a2) onSelectRef.current?.(a2);
          });
          layer.on('mouseover', () => {
            const el = (layer as L.Path).getElement() as HTMLElement | null;
            if (el) el.style.filter = 'brightness(1.06)';
          });
          layer.on('mouseout', () => {
            const el2 = (layer as L.Path).getElement() as HTMLElement | null;
            if (el2) el2.style.filter = '';
          });
        }
        layer.bindTooltip(`${flag} ${ko}`, { sticky: true, direction: 'top', opacity: 0.95 });
      },
    });
    geo.addTo(group);

    // city markers from trip coordinates
    const seen = new Map<string, Trip[]>();
    for (const t of [...past, ...upcoming]) {
      if (t.lat === null || t.lng === null) continue;
      const key = `${t.countryCode || ''}|${t.lat.toFixed(1)}|${t.lng.toFixed(1)}`;
      seen.set(key, [...(seen.get(key) || []), t]);
    }
    for (const [, ts] of seen) {
      const t = ts[0];
      const isUpcoming = ts.some((x) => x.status === 'upcoming');
      const color = t.countryCode ? colorFor(t.countryCode) : '#0EA5E9';
      const marker = L.circleMarker([t.lat as number, t.lng as number], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: isUpcoming ? '#F43F5E' : color,
        fillOpacity: 1,
        className: 'city-marker',
      });
      let html = '';
      for (const x of ts) {
        html += `<div style="margin-bottom:8px"><a href="#/trips/${x.id}" style="font-family:'Playfair Display',serif;font-weight:700;font-size:15px;color:#1e2a3a">${x.title}</a><div style="color:#8c96a6;font-size:11.5px">${fmtRange(x.startDate, x.endDate)}</div></div>`;
      }
      marker.bindPopup(html || ' ');
      marker.addTo(group);
    }
  }, [trips]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCode) return;
    const layer = countryLayersRef.current.get(focusCode);
    if (layer) {
      try {
        map.flyToBounds(layer.getBounds(), { padding: [24, 24], maxZoom: 5, duration: 0.6 });
      } catch {
        const c = countryCentroid(focusCode);
        if (c) map.flyTo([c[1], c[0]], 4);
      }
    } else {
      const c = countryCentroid(focusCode);
      if (c) map.flyTo([c[1], c[0]], 4);
    }
  }, [focusCode]);

  return <div ref={hostRef} className="world-map" data-testid="world-map" />;
}
