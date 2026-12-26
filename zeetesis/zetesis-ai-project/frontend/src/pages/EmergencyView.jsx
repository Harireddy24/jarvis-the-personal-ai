import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Check,
  Copy,
  MapPin,
  MessageCircle,
  PhoneCall,
  Plus,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { api } from '../services/api';

export default function EmergencyView() {
  const [helplines, setHelplines] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [defaultLoc, setDefaultLoc] = useState(null);

  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('Family');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isPrimary, setIsPrimary] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [callTarget, setCallTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [copiedSos, setCopiedSos] = useState(false);
  const [error, setError] = useState('');

  const loadAll = async () => {
    try {
      const [hl, list, locs] = await Promise.all([
        api.getHelplines().catch(() => ({ helplines: [] })),
        api.listEmergencyContacts().catch(() => []),
        api.listLocations().catch(() => []),
      ]);
      setHelplines(hl.helplines || []);
      setContacts(list);
      if (locs.length > 0) {
        setDefaultLoc(locs.find((l) => l.is_default) || locs[0]);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleAddContact = async (e) => {
    e.preventDefault();
    if (!name.trim() || !phoneNumber.trim()) return;
    setError('');
    setSaving(true);
    try {
      await api.createEmergencyContact({
        name: name.trim(),
        relationship_label: relationship.trim() || 'Family',
        phone_number: phoneNumber.trim(),
        is_primary: isPrimary,
        notes: notes.trim() || null,
      });
      setName('');
      setPhoneNumber('');
      setNotes('');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSetPrimary = async (id) => {
    try {
      await api.updateEmergencyContact(id, { is_primary: true });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteEmergencyContact(deleteTarget.id);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleConfirmCall = () => {
    if (!callTarget) return;
    const sanitized = callTarget.phone_number.replace(/[^\d+]/g, '');
    setCallTarget(null);
    window.location.href = `tel:${sanitized}`;
  };

  const buildSosMessage = () => {
    const locSummary = defaultLoc
      ? `My location: ${defaultLoc.address}${defaultLoc.city ? `, ${defaultLoc.city}` : ''}`
      : 'Please check on me immediately.';
    const mapsPart =
      defaultLoc?.latitude && defaultLoc?.longitude
        ? ` https://www.google.com/maps?q=${defaultLoc.latitude},${defaultLoc.longitude}`
        : defaultLoc
        ? ` https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${defaultLoc.address} ${defaultLoc.city || ''}`
          )}`
        : '';
    return `SOS EMERGENCY: I need urgent help. ${locSummary}${mapsPart}`;
  };

  const handleCopySos = () => {
    navigator.clipboard?.writeText(buildSosMessage());
    setCopiedSos(true);
    setTimeout(() => setCopiedSos(false), 1800);
  };

  const primaryContact = contacts.find((c) => c.is_primary) || contacts[0];

  return (
    <div className="space-y-6">
      <div className="jarvis-card rounded-3xl border border-red-500/30 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/20 text-red-400">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">
                Emergency Calling &amp; SOS Contacts
              </h2>
              <p className="text-xs text-slate-400">
                One-tap confirmed phone dialing (`tel:`), regional emergency helplines, and instant SOS location sharing.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setCallTarget({
                  name: primaryContact?.name || 'National Emergency (112)',
                  phone_number: primaryContact?.phone_number || '112',
                })
              }
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-red-500"
            >
              <AlertOctagon className="h-4 w-4" />
              <span>
                SOS Call:{' '}
                {primaryContact ? primaryContact.name : '112 Emergency'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopySos}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              {copiedSos ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" />
                  <span>SOS Message Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Copy SOS Location Message</span>
                </>
              )}
            </button>
          </div>
        </div>

        {defaultLoc && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2 text-xs text-slate-300">
            <MapPin className="h-4 w-4 shrink-0 text-cyan-400" />
            <span>
              Attached Default Location for SOS:{' '}
              <strong>{defaultLoc.label}</strong> — {defaultLoc.address}
              {defaultLoc.city ? `, ${defaultLoc.city}` : ''}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Quick Helplines */}
      <div className="jarvis-card rounded-2xl p-6">
        <h3 className="mb-4 text-base font-bold text-white">
          Verified Emergency Helplines
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {helplines.map((h) => (
            <button
              key={`${h.region}-${h.number}`}
              type="button"
              onClick={() =>
                setCallTarget({
                  name: `${h.label} (${h.region})`,
                  phone_number: h.number,
                })
              }
              className="flex items-center justify-between rounded-2xl border border-red-500/25 bg-slate-950/80 p-4 text-left transition hover:border-red-400 hover:bg-red-500/10"
            >
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  {h.region}
                </p>
                <p className="mt-0.5 text-sm font-semibold text-white">
                  {h.label}
                </p>
                <p className="mt-1 text-lg font-extrabold text-red-400">
                  {h.number}
                </p>
              </div>
              <div className="rounded-full bg-red-500/20 p-2.5 text-red-400">
                <PhoneCall className="h-5 w-5" />
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Add Emergency Contact */}
        <form
          onSubmit={handleAddContact}
          className="jarvis-card space-y-3.5 rounded-2xl p-5 lg:col-span-5"
        >
          <h3 className="font-semibold text-white">Add Personal SOS Contact</h3>
          <div>
            <label className="mb-1 block text-xs text-slate-300">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Mom / Dr. Rao"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Relationship
              </label>
              <input
                type="text"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                placeholder="Family / Friend"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Phone Number
              </label>
              <input
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+91 9876543210"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">
              Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Blood group, medical note, etc."
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="h-4 w-4 accent-cyan-400"
            />
            <span>Set as primary SOS voice-call contact</span>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save SOS Contact'}</span>
          </button>
        </form>

        {/* Saved SOS Contacts */}
        <div className="jarvis-card rounded-2xl p-5 lg:col-span-7">
          <h3 className="mb-3 font-semibold text-white">
            Your Emergency Contacts ({contacts.length})
          </h3>
          {contacts.length === 0 ? (
            <p className="text-sm text-slate-400">
              No personal emergency contacts saved yet. Add a trusted contact on the left.
            </p>
          ) : (
            <div className="space-y-3">
              {contacts.map((c) => {
                const digits = c.phone_number.replace(/[^\d+]/g, '');
                const waNumber = c.phone_number.replace(/\D/g, '');
                return (
                  <div
                    key={c.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                      c.is_primary
                        ? 'border-red-500/40 bg-red-500/10'
                        : 'border-slate-800 bg-slate-950/70'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-white">{c.name}</p>
                        <span className="rounded-full border border-slate-700 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                          {c.relationship_label}
                        </span>
                        {c.is_primary && (
                          <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-red-300">
                            Primary SOS
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-sm text-cyan-300">
                        {c.phone_number}
                      </p>
                      {c.notes && (
                        <p className="mt-0.5 text-xs text-slate-400">{c.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!c.is_primary && (
                        <button
                          onClick={() => handleSetPrimary(c.id)}
                          title="Make primary SOS contact"
                          className="rounded-xl border border-slate-700 p-2 text-slate-300 hover:border-cyan-400 hover:text-cyan-300"
                        >
                          <Star className="h-4 w-4" />
                        </button>
                      )}
                      <a
                        href={`sms:${digits}?body=${encodeURIComponent(
                          buildSosMessage()
                        )}`}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-cyan-400" />
                        <span>SMS</span>
                      </a>
                      {waNumber.length >= 7 && (
                        <a
                          href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                            buildSosMessage()
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <span>WhatsApp</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setCallTarget(c)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-500"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        <span>Call</span>
                      </button>
                      <button
                        onClick={() => setDeleteTarget(c)}
                        className="rounded-xl p-2 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                        aria-label="Delete contact"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(callTarget)}
        title="Confirm Emergency Call"
        message={`Open your device's phone dialer to call ${callTarget?.name} (${callTarget?.phone_number})?`}
        confirmLabel="Open Phone Dialer"
        danger
        onConfirm={handleConfirmCall}
        onCancel={() => setCallTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Emergency Contact?"
        message={`Remove "${deleteTarget?.name}" from your emergency contacts?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
