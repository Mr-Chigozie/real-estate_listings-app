import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PERIOD_SUFFIX, naira } from '../format.js';

// Maps use Leaflet with OpenStreetMap tiles (no API key). Leaflet is loaded only on pages that
// show a map, so it doesn't weigh down the rest of the site.
// Before heavy production traffic, switch TILE_URL to a commercial tile provider: the public OSM
// servers are meant for light use (https://operations.osmfoundation.org/policies/tiles/).
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const NIGERIA = { center: [9.08, 8.68], zoom: 6 };
// Starting views for the busiest markets; anywhere else starts on the whole country.
const STATE_VIEWS = {
  Lagos: { center: [6.5244, 3.3792], zoom: 11 },
  FCT: { center: [9.0765, 7.3986], zoom: 11 },
  Rivers: { center: [4.8156, 7.0498], zoom: 11 },
  Oyo: { center: [7.3775, 3.947], zoom: 11 },
  Kano: { center: [12.0022, 8.592], zoom: 11 },
  Ogun: { center: [7.1475, 3.3619], zoom: 10 },
  Enugu: { center: [6.4584, 7.5464], zoom: 11 },
};

const IN_NIGERIA = (lat, lng) => lat >= 4 && lat <= 14 && lng >= 2.6 && lng <= 14.7;
const round6 = (n) => Math.round(n * 1e6) / 1e6;

let leafletPromise;
function loadLeaflet() {
  leafletPromise ||= Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([m]) => m.default || m);
  return leafletPromise;
}

// Creates the map once the library has loaded; removes it on unmount.
function useLeaflet(containerRef, initialView, options = {}) {
  const [ctx, setCtx] = useState(null);
  useEffect(() => {
    let map;
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !containerRef.current) return;
      map = L.map(containerRef.current, { scrollWheelZoom: false, ...options }).setView(initialView.center, initialView.zoom);
      L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
      setCtx({ L, map });
    });
    return () => {
      cancelled = true;
      map?.remove();
      setCtx(null);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return ctx;
}

const pinIcon = (L) => L.divIcon({ className: 'map-pin', html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 26] });

// ---------- Listing form: drop or drag a pin ----------
export function LocationPicker({ lat, lng, onChange, stateName }) {
  const ref = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hasPin = lat != null && lng != null;
  const ctx = useLeaflet(ref, hasPin ? { center: [lat, lng], zoom: 16 } : STATE_VIEWS[stateName] || NIGERIA);
  const markerRef = useRef(null);
  const [note, setNote] = useState('');

  const set = (la, ln) => {
    if (!IN_NIGERIA(la, ln)) return setNote('That point is outside Nigeria. Place the pin on the property.');
    setNote('');
    onChangeRef.current(round6(la), round6(ln));
  };

  useEffect(() => {
    if (!ctx) return undefined;
    const handler = (e) => set(e.latlng.lat, e.latlng.lng);
    ctx.map.on('click', handler);
    return () => ctx.map.off('click', handler);
  }, [ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ctx) return;
    const { L, map } = ctx;
    if (!hasPin) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      markerRef.current = L.marker([lat, lng], { draggable: true, icon: pinIcon(L), keyboard: true, title: 'Property location' }).addTo(map);
      markerRef.current.on('dragend', (e) => {
        const p = e.target.getLatLng();
        set(p.lat, p.lng);
      });
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }
  }, [ctx, lat, lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changing the state moves the map there, unless a pin is already placed.
  useEffect(() => {
    if (!ctx || hasPin) return;
    const v = STATE_VIEWS[stateName] || NIGERIA;
    ctx.map.setView(v.center, v.zoom);
  }, [ctx, stateName]); // eslint-disable-line react-hooks/exhaustive-deps

  function locateMe() {
    if (!navigator.geolocation) return setNote('Your browser cannot share its location.');
    setNote('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        set(pos.coords.latitude, pos.coords.longitude);
        if (IN_NIGERIA(pos.coords.latitude, pos.coords.longitude)) ctx?.map.setView([pos.coords.latitude, pos.coords.longitude], 17);
      },
      () => setNote('Could not get your location. Tap the map instead.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="map-picker">
      <div ref={ref} className="map map-tall" role="application" aria-label="Map: tap to place the property pin" />
      <div className="row-between map-tools">
        <span className="fine">
          {hasPin ? 'Drag the pin to adjust it.' : 'Tap the map where the property is.'} Renters only see the area (about 1 km), never the exact pin.
        </span>
        <span className="actions">
          <button type="button" className="btn btn-sm" onClick={locateMe}>Use my current location</button>
          {hasPin && <button type="button" className="btn btn-sm" onClick={() => onChangeRef.current(null, null)}>Remove pin</button>}
        </span>
      </div>
      {note && <p className="fine">{note}</p>}
    </div>
  );
}

// ---------- Listing page: exact pin or approximate area ----------
export function ListingLocationMap({ lat, lng, exact }) {
  const ref = useRef(null);
  const ctx = useLeaflet(ref, { center: [lat, lng], zoom: exact ? 16 : 14 });
  useEffect(() => {
    if (!ctx) return undefined;
    const { L, map } = ctx;
    const layer = exact
      ? L.marker([lat, lng], { icon: pinIcon(L), title: 'Property location' })
      : L.circle([lat, lng], { radius: 900, color: '#0b7a4b', weight: 2, fillOpacity: 0.12 });
    layer.addTo(map);
    map.setView([lat, lng], exact ? 16 : 14);
    return () => layer.remove();
  }, [ctx, lat, lng, exact]);
  return <div ref={ref} className="map" role="img" aria-label={exact ? 'Map showing the property location' : 'Map showing the approximate area'} />;
}

// ---------- Search results on a map ----------
export function ResultsMap({ points }) {
  const ref = useRef(null);
  const navigate = useNavigate();
  const ctx = useLeaflet(ref, NIGERIA, { scrollWheelZoom: true });

  useEffect(() => {
    if (!ctx) return undefined;
    const { L, map } = ctx;
    const group = L.featureGroup();
    for (const p of points) {
      // Points are rounded to ~1 km, so listings in the same area would stack exactly.
      // A small fixed offset per listing keeps them clickable without revealing anything.
      const angle = (p.id * 2.399) % (2 * Math.PI);
      const r = 0.002 * (1 + (p.id % 3));
      const marker = L.circleMarker([p.lat + r * Math.sin(angle), p.lng + r * Math.cos(angle)], {
        radius: 9, color: '#fff', weight: 2, fillColor: '#0b7a4b', fillOpacity: 0.9,
      });
      marker.bindPopup(() => popupFor(p, navigate), { closeButton: true });
      marker.bindTooltip(naira(p.price), { direction: 'top', offset: [0, -8] });
      group.addLayer(marker);
    }
    group.addTo(map);
    if (points.length) map.fitBounds(group.getBounds().pad(0.2), { maxZoom: 14 });
    else map.setView(NIGERIA.center, NIGERIA.zoom);
    return () => group.remove();
  }, [ctx, points, navigate]);

  return <div ref={ref} className="map map-results" role="application" aria-label="Map of matching listings" />;
}

// Built with DOM nodes (not HTML strings) so listing titles can't inject markup.
function popupFor(p, navigate) {
  const el = document.createElement('div');
  el.className = 'map-popup';
  const price = document.createElement('strong');
  price.textContent = naira(p.price) + (PERIOD_SUFFIX[p.price_period] || '');
  const title = document.createElement('div');
  title.textContent = p.title;
  const where = document.createElement('div');
  where.className = 'fine';
  where.textContent = `${p.area}, ${p.city}`;
  const link = document.createElement('a');
  link.href = `/listings/${p.id}`;
  link.textContent = 'View listing →';
  link.addEventListener('click', (e) => {
    e.preventDefault();
    navigate(`/listings/${p.id}`);
  });
  el.append(price, title, where, link);
  return el;
}
