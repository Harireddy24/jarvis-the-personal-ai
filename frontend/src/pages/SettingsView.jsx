import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Languages,
  Mail,
  Save,
  ScanFace,
  Server,
  Sliders,
  Smartphone,
  Trash2,
  Volume2,
} from 'lucide-react';
import FaceScannerModal from '../components/FaceScannerModal';
import { SUPPORTED_LANGUAGES, getLanguageMeta } from '../constants/languages';
import { useVoice } from '../hooks/useVoice';
import { api } from '../services/api';

export default function SettingsView({ user, onUserUpdated }) {
  const [language, setLanguage] = useState(
    user?.voice_preferences?.language || 'en-US'
  );
  const { voices, speak } = useVoice({
    ...(user?.voice_preferences || {}),
    language,
  });
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [autoSpeak, setAutoSpeak] = useState(
    user?.voice_preferences?.auto_speak ?? true
  );
  const [rate, setRate] = useState(user?.voice_preferences?.rate ?? 1.0);
  const [pitch, setPitch] = useState(user?.voice_preferences?.pitch ?? 1.0);
  const [voiceName, setVoiceName] = useState(
    user?.voice_preferences?.voice_name || ''
  );
  const [health, setHealth] = useState(null);
  const [mobileInfo, setMobileInfo] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  // Change Password with Email Verification state
  const [sendingCode, setSendingCode] = useState(false);
  const [codeMessage, setCodeMessage] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwError, setPwError] = useState('');

  // Face ID Biometric Enrollment state
  const [showFaceEnroll, setShowFaceEnroll] = useState(false);
  const [faceNotice, setFaceNotice] = useState('');
  const [faceError, setFaceError] = useState('');
  const [removingFace, setRemovingFace] = useState(false);

  const handleFaceEnrollCapture = useCallback(
    async (descriptors) => {
      const updatedUser = await api.enrollFace(descriptors);
      onUserUpdated(updatedUser);
      setFaceError('');
      setFaceNotice('Face ID enrolled! You can now sign in hands-free using Face Recognition.');
      setShowFaceEnroll(false);
    },
    [onUserUpdated]
  );

  const handleDisableFace = async () => {
    setFaceError('');
    setFaceNotice('');
    setRemovingFace(true);
    try {
      const res = await api.disableFace();
      onUserUpdated({ ...user, face_enabled: false });
      setFaceNotice(res.message);
    } catch (err) {
      setFaceError(err.message || 'Failed to remove Face ID.');
    } finally {
      setRemovingFace(false);
    }
  };

  useEffect(() => {
    api.health().then(setHealth).catch(() => null);
    api.mobileAccessInfo().then(setMobileInfo).catch(() => null);
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSavedNotice('');
    setSaving(true);
    try {
      const updated = await api.updatePreferences({
        full_name: fullName.trim(),
        voice_preferences: {
          auto_speak: autoSpeak,
          rate: Number(rate),
          pitch: Number(pitch),
          voice_name: voiceName,
          language,
        },
      });
      onUserUpdated(updated);
      setSavedNotice('Settings saved successfully.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerificationCode = async () => {
    setPwError('');
    setPwSuccess('');
    setCodeMessage('');
    setSendingCode(true);
    try {
      const res = await api.sendChangePasswordCode();
      setCodeMessage(res.message);
    } catch (err) {
      setPwError(err.message);
    } finally {
      setSendingCode(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (newPassword !== confirmNewPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setChangingPw(true);
    try {
      const res = await api.changePassword({
        verificationCode,
        currentPassword,
        newPassword,
      });
      setPwSuccess(res.message);
      setVerificationCode('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setCodeMessage('');
    } catch (err) {
      setPwError(err.message);
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleSave} className="jarvis-card space-y-5 rounded-3xl p-6">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">
              Profile &amp; Voice Settings
            </h2>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
              {error}
            </div>
          )}
          {savedNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              <span>{savedNotice}</span>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Display Name
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-sm text-slate-200">
            <span>Auto-speak voice command replies</span>
            <input
              type="checkbox"
              checked={autoSpeak}
              onChange={(e) => setAutoSpeak(e.target.checked)}
              className="h-4 w-4 accent-cyan-400"
            />
          </label>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Languages className="h-3.5 w-3.5 text-cyan-400" />
              <span>Speaking &amp; AI Response Language</span>
            </label>
            <select
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setVoiceName('');
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Speech Synthesis Voice
            </label>
            <select
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">Auto-Match Selected Language</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Speech Rate ({rate}x)
              </label>
              <input
                type="range"
                min="0.6"
                max="1.6"
                step="0.1"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                Pitch ({pitch})
              </label>
              <input
                type="range"
                min="0.6"
                max="1.6"
                step="0.1"
                value={pitch}
                onChange={(e) => setPitch(e.target.value)}
                className="w-full accent-cyan-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                speak(getLanguageMeta(language).sampleGreeting, language)
              }
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-200 hover:border-cyan-400"
            >
              <Volume2 className="h-4 w-4 text-cyan-400" />
              <span>Test Voice</span>
            </button>
          </div>
        </form>

        {/* System Diagnostics */}
        <div className="jarvis-card space-y-4 rounded-3xl p-6">
          <div className="flex items-center gap-2">
            <Server className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">System Diagnostics</h2>
          </div>
          <p className="text-xs text-slate-400">
            API keys and SMTP credentials are securely managed on the backend server via environment variables.
          </p>

          <div className="space-y-3 text-sm">
            {[
              {
                label: 'Database Connection (MySQL / SQLAlchemy)',
                ok: health?.database_connected,
              },
              {
                label: 'OpenAI API Key Configured',
                ok: health?.openai_configured,
              },
              {
                label: 'Google Gemini API Key Configured',
                ok: health?.gemini_configured,
              },
              {
                label: 'Tavily Search API Key Configured',
                ok: health?.tavily_configured,
              },
              {
                label: 'SMTP Email Delivery (Verification Codes)',
                ok: health?.smtp_configured,
              },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3"
              >
                <span className="text-slate-200">{row.label}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    row.ok
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {row.ok ? 'Active' : 'Missing / Check .env'}
                </span>
              </div>
            ))}
          </div>

          {/* Mobile Phone LAN Access */}
          <div className="mt-4 rounded-2xl border border-cyan-500/25 bg-cyan-500/5 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-cyan-400" />
                <span className="text-sm font-semibold text-white">
                  Access from Mobile Phone (Same Wi-Fi)
                </span>
              </div>
              {mobileInfo?.primary_mobile_url && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(mobileInfo.primary_mobile_url);
                    setCopiedUrl(true);
                    setTimeout(() => setCopiedUrl(false), 1600);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 px-2.5 py-1 text-xs text-cyan-200 hover:bg-cyan-500/20"
                >
                  <Copy className="h-3 w-3" />
                  <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
                </button>
              )}
            </div>
            <p className="mt-1.5 font-mono text-sm text-cyan-300">
              {mobileInfo?.primary_mobile_url || 'Detecting local Wi-Fi IP...'}
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
              Connect your phone to the same Wi-Fi network and open this URL in Chrome or Safari, then tap <strong>Add to Home Screen</strong> to install J.A.R.V.I.S. as a mobile app.
            </p>
          </div>
        </div>
      </div>

      {/* Face ID Biometric Login */}
      <div className="jarvis-card rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <ScanFace className="h-5 w-5 text-emerald-400" />
              <h2 className="text-lg font-bold text-white">
                Face Recognition Login (Face ID)
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  user?.face_enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {user?.face_enabled ? 'Enrolled' : 'Not Enrolled'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Scan your face with your webcam to sign in to J.A.R.V.I.S. instantly without typing a password. Only a 128-D mathematical descriptor vector is stored.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setFaceError('');
                setFaceNotice('');
                setShowFaceEnroll(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:brightness-110"
            >
              <ScanFace className="h-4 w-4" />
              <span>{user?.face_enabled ? 'Re-scan & Update Face ID' : 'Enroll Face ID'}</span>
            </button>
            {user?.face_enabled && (
              <button
                type="button"
                onClick={handleDisableFace}
                disabled={removingFace}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{removingFace ? 'Removing...' : 'Disable Face ID'}</span>
              </button>
            )}
          </div>
        </div>

        {faceError && (
          <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
            {faceError}
          </div>
        )}
        {faceNotice && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>{faceNotice}</span>
          </div>
        )}
      </div>

      {/* Password Change with Email Verification */}
      <div className="jarvis-card rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-cyan-400" />
              <h2 className="text-lg font-bold text-white">
                Change Password (Email Verification)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Request a 6-digit verification code sent to <strong>{user?.email}</strong> before changing your password.
            </p>
          </div>

          <button
            type="button"
            onClick={handleSendVerificationCode}
            disabled={sendingCode}
            className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
          >
            <Mail className="h-4 w-4" />
            <span>
              {sendingCode ? 'Sending Code...' : 'Send Verification Code to Email'}
            </span>
          </button>
        </div>

        {pwError && (
          <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
            {pwError}
          </div>
        )}

        {pwSuccess && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>{pwSuccess}</span>
          </div>
        )}

        {codeMessage && (
          <div className="mt-4 rounded-xl border border-cyan-500/30 bg-slate-950/70 p-4 text-xs text-slate-200">
            <p>{codeMessage}</p>
          </div>
        )}

        <form
          onSubmit={handleChangePassword}
          className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-4"
        >
          {user?.auth_provider === 'local' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Current Password
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              6-Digit Email Code
            </label>
            <input
              type="text"
              required
              minLength={6}
              maxLength={12}
              value={verificationCode}
              onChange={(e) => setVerificationCode(e.target.value)}
              placeholder="123456"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              New Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Confirm password"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <button
              type="submit"
              disabled={changingPw}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <span>{changingPw ? 'Updating Password...' : 'Verify & Update Password'}</span>
            </button>
          </div>
        </form>
      </div>

      {showFaceEnroll && (
        <FaceScannerModal
          mode="enroll"
          email={user?.email || ''}
          onCaptureSuccess={handleFaceEnrollCapture}
          onClose={() => setShowFaceEnroll(false)}
        />
      )}
    </div>
  );
}
