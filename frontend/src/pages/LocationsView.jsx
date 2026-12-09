import { useEffect, useState } from 'react';
import {
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { api } from '../services/api';

const LOCAL_SUGGESTIONS = [
  'Weather forecast today',
  'Best coffee shops with Wi-Fi',
  'Top restaurants nearby',
  'Hospitals and pharmacies',
  'Tech meetups and coworking spaces',
];

export default function LocationsView() {
  const [locations, setLocations] = useState([]);
  const [label, setLabel] = useState('Home');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [coords, setCoords] = useState({ latitude: null, longitude: null });
  const [isDefault, setIsDefault] = useState(true);
  const [detectingGps, setDetectingGps] = useState(false);
  const [saving, setSaving] = useState(false);

  // Local Search state
  const [selectedLocId, setSelectedLocId] = useState('');
  const [areaOverride, setAreaOverride] = useState('');
  const [localQuery, setLocalQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState(null);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadLocations = async () => {
    try {
      const list = await api.listLocations();
      setLocations(list);
      if (list.length > 0 && !selectedLocId) {
        const def = list.find((l) => l.is_default) || list[0];
        setSelectedLocId(String(def.id));
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadLocations();
  }, []);

  const handleDetectLocation = () => {
    setError('');
    setNotice('');
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser. Enter your address manually.');
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        setCoords({ latitude, longitude });
        try {
          const geo = await api.reverseGeocode(latitude, longitude);
          setAddress(geo.address);
          setCity(geo.city || '');
          setCountry(geo.country || '');
          setLabel((prev) => prev || 'Current Location');
          setNotice('Current GPS coordinates detected and resolved.');
        } catch (err) {
          setAddress(`Lat ${latitude.toFixed(5)}, Lon ${longitude.toFixed(5)}`);
          setNotice(err.message || 'GPS coordinates captured.');
        } finally {
          setDetectingGps(false);
        }
      },
      (geoErr) => {
        setDetectingGps(false);
        setError(`Location permission error: ${geoErr.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveLocation = async (e) => {
    e.preventDefault();
    if (!label.trim() || !address.trim()) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const created = await api.createLocation({
        label: label.trim(),
        address: address.trim(),
        city: city.trim() || null,
        country: country.trim() || null,
        latitude: coords.latitude,
        longitude: coords.longitude,
        is_default: isDefault,
      });
      await loadLocations();
      setSelectedLocId(String(created.id));
      setAddress('');
      setCity('');
      setCountry('');
      setCoords({ latitude: null, longitude: null });
      setNotice(`Saved "${created.label}" to your locations.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (locId) => {
    setError('');
    try {
      await api.updateLocation(locId, { is_default: true });
      await loadLocations();
      setSelectedLocId(String(locId));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteLocation(deleteTarget.id);
      await loadLocations();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteTarget(null);
    }
  };

  const runLocalSearch = async (queryOverride) => {
    const q = (queryOverride ?? localQuery).trim();
    if (!q || searching) return;
    setLocalQuery(q);
    setError('');
    setSearching(true);
    try {
      const res = await api.localSearch({
        query: q,
        location_id: selectedLocId ? Number(selectedLocId) : null,
        area_override: areaOverride.trim() || null,
      });
      setSearchResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="jarvis-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600/25 to-cyan-400/25 text-cyan-300">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">
              Locations &amp; Local Assistant
            </h2>
            <p className="text-xs text-slate-400">
              Save personal places (Home, Work), detect GPS coordinates with consent, and search nearby places, weather, or directions.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDetectLocation}
          disabled={detectingGps}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white shadow-cyanGlow transition hover:brightness-110 disabled:opacity-50"
        >
          {detectingGps ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Navigation className="h-4 w-4" />
          )}
          <span>{detectingGps ? 'Detecting GPS...' : 'Detect My Current Location'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Save & Manage Places */}
        <div className="space-y-6 lg:col-span-5">
          <form
            onSubmit={handleSaveLocation}
            className="jarvis-card space-y-3.5 rounded-2xl p-5"
          >
            <h3 className="font-semibold text-white">Save a Location</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Label</label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Home / Office / Gym"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Hyderabad"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Address / Area
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, neighborhood, or landmark"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">Country</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="India"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
              <span>Set as default location for JARVIS context</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save Place'}</span>
            </button>
          </form>

          <div className="jarvis-card rounded-2xl p-5">
            <h3 className="mb-3 font-semibold text-white">
              Saved Places ({locations.length})
            </h3>
            {locations.length === 0 ? (
              <p className="text-xs text-slate-400">
                No saved locations yet. Detect your GPS location or add one above.
              </p>
            ) : (
              <div className="space-y-2.5">
                {locations.map((loc) => (
                  <div
                    key={loc.id}
                    className={`rounded-xl border p-3.5 ${
                      loc.is_default
                        ? 'border-cyan-400/45 bg-cyan-500/10'
                        : 'border-slate-800 bg-slate-950/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white">
                            {loc.label}
                          </span>
                          {loc.is_default && (
                            <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-300">{loc.address}</p>
                        {(loc.city || loc.country) && (
                          <p className="text-[11px] text-slate-400">
                            {[loc.city, loc.country].filter(Boolean).join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {!loc.is_default && (
                          <button
                            onClick={() => handleSetDefault(loc.id)}
                            title="Set as default location"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                          >
                            <Star className="h-4 w-4" />
                          </button>
                        )}
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                            loc.latitude && loc.longitude
                              ? `${loc.latitude},${loc.longitude}`
                              : `${loc.address} ${loc.city || ''}`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Open in Google Maps"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                        <button
                          onClick={() => setDeleteTarget(loc)}
                          title="Delete location"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Local Search & Nearby Discovery */}
        <div className="space-y-6 lg:col-span-7">
          <div className="jarvis-card rounded-2xl p-6">
            <div className="flex items-center gap-2">
              <Compass className="h-5 w-5 text-cyan-400" />
              <h3 className="font-semibold text-white">
                Nearby Places, Weather &amp; Local Info
              </h3>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runLocalSearch();
              }}
              className="mt-4 space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={selectedLocId}
                  onChange={(e) => setSelectedLocId(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="">-- Use Default Saved Place --</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.label}: {loc.city || loc.address}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={areaOverride}
                  onChange={(e) => setAreaOverride(e.target.value)}
                  placeholder="Or type any city / area (optional)"
                  className="rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={localQuery}
                  onChange={(e) => setLocalQuery(e.target.value)}
                  placeholder="Ask e.g. 'Weather today', 'Best cafes', 'Nearby hospitals'..."
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={searching || !localQuery.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {searching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  <span>Search</span>
                </button>
              </div>
            </form>

            <div className="mt-4 flex flex-wrap gap-2">
              {LOCAL_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => runLocalSearch(s)}
                  className="rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {searchResult && (
            <div className="jarvis-card space-y-4 rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <p className="text-xs text-cyan-400">
                    Location: {searchResult.resolved_location}
                  </p>
                  <h4 className="text-base font-bold text-white">
                    {searchResult.query}
                  </h4>
                </div>
                <a
                  href={searchResult.maps_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>Open in Google Maps</span>
                </a>
              </div>

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                {searchResult.summary}
              </p>

              {searchResult.sources?.length > 0 && (
                <div className="border-t border-slate-800 pt-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-cyan-400">
                    Verified Sources
                  </p>
                  <div className="space-y-1.5">
                    {searchResult.sources.map((src, i) => (
                      <a
                        key={i}
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 text-xs text-cyan-300 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          [{i + 1}] {src.title}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Saved Location?"
        message={`Remove "${deleteTarget?.label}" from your saved places?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
