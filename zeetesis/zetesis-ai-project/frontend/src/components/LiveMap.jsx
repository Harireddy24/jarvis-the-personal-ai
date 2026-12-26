import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers } from 'lucide-react';

const TILE_LAYERS = {
  dark: {
    label: 'Dark HUD',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
  street: {
    label: 'Street',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
};

export default function LiveMap({
  livePosition,
  savedLocations = [],
  focusedLocation = null,
  liveTracking = false,
  onPickPoint,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const liveMarkerRef = useRef(null);
  const accuracyCircleRef = useRef(null);
  const savedLayerRef = useRef(null);
  const onPickRef = useRef(onPickPoint);

  const [mapStyle, setMapStyle] = useState('dark');

  useEffect(() => {
    onPickRef.current = onPickPoint;
  }, [onPickPoint]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter = livePosition
      ? [livePosition.latitude, livePosition.longitude]
      : [17.385, 78.4867];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: livePosition ? 15 : 5,
      zoomControl: true,
    });

    const layer = L.tileLayer(TILE_LAYERS.dark.url, {
      attribution: TILE_LAYERS.dark.attribution,
      maxZoom: 19,
    }).addTo(map);

    const savedGroup = L.layerGroup().addTo(map);

    map.on('click', (e) => {
      if (onPickRef.current) {
        onPickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;
    tileLayerRef.current = layer;
    savedLayerRef.current = savedGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      liveMarkerRef.current = null;
      accuracyCircleRef.current = null;
      savedLayerRef.current = null;
    };
  }, []);

  // Switch tile layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const spec = TILE_LAYERS[mapStyle] || TILE_LAYERS.dark;
    tileLayerRef.current = L.tileLayer(spec.url, {
      attribution: spec.attribution,
      maxZoom: 19,
    }).addTo(map);
  }, [mapStyle]);

  // Update live GPS marker and accuracy circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !livePosition) return;

    const latlng = [livePosition.latitude, livePosition.longitude];
    const accuracy = Math.max(15, Number(livePosition.accuracy) || 30);

    if (!liveMarkerRef.current) {
      liveMarkerRef.current = L.circleMarker(latlng, {
        radius: 9,
        color: '#22d3ee',
        weight: 3,
        fillColor: '#06b6d4',
        fillOpacity: 0.9,
      }).addTo(map);
    } else {
      liveMarkerRef.current.setLatLng(latlng);
    }

    liveMarkerRef.current.bindPopup(
      `<div style="font-size:12px;">
        <strong>Current Live Location</strong><br/>
        ${livePosition.latitude.toFixed(5)}, ${livePosition.longitude.toFixed(5)}<br/>
        Accuracy: ±${Math.round(accuracy)}m
      </div>`
    );

    if (!accuracyCircleRef.current) {
      accuracyCircleRef.current = L.circle(latlng, {
        radius: accuracy,
        color: '#22d3ee',
        weight: 1,
        fillColor: '#06b6d4',
        fillOpacity: 0.14,
      }).addTo(map);
    } else {
      accuracyCircleRef.current.setLatLng(latlng);
      accuracyCircleRef.current.setRadius(accuracy);
    }

    map.setView(latlng, Math.max(map.getZoom(), 15), { animate: true });
  }, [livePosition]);

  // Render saved location pins
  useEffect(() => {
    const group = savedLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();
    const withCoords = savedLocations.filter(
      (loc) => typeof loc.latitude === 'number' && typeof loc.longitude === 'number'
    );

    withCoords.forEach((loc) => {
      const marker = L.circleMarker([loc.latitude, loc.longitude], {
        radius: loc.is_default ? 8 : 7,
        color: loc.is_default ? '#34d399' : '#60a5fa',
        weight: 2.5,
        fillColor: loc.is_default ? '#10b981' : '#3b82f6',
        fillOpacity: 0.85,
      });
      marker.bindPopup(
        `<div style="font-size:12px;">
          <strong>${loc.label}${loc.is_default ? ' (Default)' : ''}</strong><br/>
          ${loc.address}${loc.city ? `, ${loc.city}` : ''}
        </div>`
      );
      marker.addTo(group);
    });

    if (!livePosition && withCoords.length > 0 && !focusedLocation) {
      const first = withCoords[0];
      map.setView([first.latitude, first.longitude], 13);
    }
  }, [savedLocations]);

  // Pan to clicked saved location
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !focusedLocation ||
      typeof focusedLocation.latitude !== 'number' ||
      typeof focusedLocation.longitude !== 'number'
    ) {
      return;
    }
    map.setView([focusedLocation.latitude, focusedLocation.longitude], 15, {
      animate: true,
    });
  }, [focusedLocation]);

  const handleCenterOnMe = () => {
    const map = mapRef.current;
    if (!map || !livePosition) return;
    map.setView([livePosition.latitude, livePosition.longitude], 16, {
      animate: true,
    });
    liveMarkerRef.current?.openPopup();
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-cyan-500/30 bg-slate-950">
      <div ref={containerRef} className="z-0 h-[360px] w-full md:h-[420px]" />

      {/* Top-right Map Style & Live Indicator */}
      <div className="absolute right-3 top-3 z-[400] flex flex-wrap items-center gap-2">
        {liveTracking && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-slate-950/90 px-3 py-1 text-[11px] font-semibold text-emerald-300 shadow">
            <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
            LIVE GPS
          </span>
        )}

        <div className="flex items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-950/90 p-1 shadow backdrop-blur">
          <Layers className="ml-1.5 h-3.5 w-3.5 text-cyan-400" />
          {Object.entries(TILE_LAYERS).map(([key, cfg]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMapStyle(key)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                mapStyle === key
                  ? 'bg-cyan-500/25 text-cyan-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {cfg.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom-right Center on Live GPS button */}
      {livePosition && (
        <button
          type="button"
          onClick={handleCenterOnMe}
          title="Center map on my live location"
          className="absolute bottom-4 right-3 z-[400] inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/50 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-cyan-200 shadow-cyanGlow backdrop-blur hover:bg-slate-900"
        >
          <Crosshair className="h-4 w-4 text-cyan-400" />
          <span>Center on Me</span>
        </button>
      )}

      <div className="border-t border-slate-800 bg-slate-950/95 px-4 py-2 text-[11px] text-slate-400">
        Tip: Click anywhere on the map to pick coordinates and resolve its address, or enable <strong>Live Tracking</strong> to follow your movement in real time.
      </div>
    </div>
  );
}
