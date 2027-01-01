import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ScanFace,
  ShieldCheck,
  User,
} from 'lucide-react';
import FaceScannerModal from './FaceScannerModal';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const REMEMBERED_EMAIL_KEY = 'jarvis_remembered_email';

function GoogleGlyph() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.08.72-2.46 1.16-4.23 1.16-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.21 7.24 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.02 14.01c-.25-.72-.39-1.49-.39-2.29s.14-1.57.39-2.29V6.29H1.01C.37 7.57 0 9.01 0 10.5s.37 2.93 1.01 4.21l4.01-2.7Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.24 0 3.05 2.79 1.01 6.29l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
      />
    </svg>
  );
}

export default function AuthPage({ initialMode = 'login', onBackToLanding }) {
  const { login, register, loginWithGoogle, loginWithEmailOtp, loginWithFace } = useAuth();
  const [mode, setMode] = useState(initialMode === 'register' ? 'register' : 'login'); // 'login' | 'register' | 'forgot' | 'reset' | 'otp'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(
    () => localStorage.getItem(REMEMBERED_EMAIL_KEY) || ''
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [resetToken, setResetToken] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [backendWarning, setBackendWarning] = useState('');
  const [showFaceScanner, setShowFaceScanner] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(
    (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
  );
  const googleBtnRef = useRef(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('reset_token');
    if (urlToken) {
      setResetToken(urlToken);
      setMode('reset');
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    let active = true;
    const checkHealth = () => {
      api
        .health()
        .then((res) => {
          if (!active) return;
          if (!res?.database_connected) {
            setBackendWarning(
              'Backend is running, but the database is not connected. Check DATABASE_URL in backend/.env.'
            );
          } else {
            setBackendWarning('');
          }
        })
        .catch((err) => {
          if (!active) return;
          setBackendWarning(err.message);
        });
    };

    checkHealth();
    const timer = setInterval(checkHealth, 4000);

    api
      .googleConfig()
      .then((cfg) => {
        if (active && cfg?.enabled && cfg?.client_id) {
          setGoogleClientId(cfg.client_id);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (
      (mode !== 'login' && mode !== 'register') ||
      !googleClientId ||
      googleClientId.startsWith('your-google-client-id') ||
      !googleBtnRef.current
    ) {
      return;
    }

    const initGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return false;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          if (!response?.credential) return;
          setError('');
          setSubmitting(true);
          try {
            await loginWithGoogle(response.credential);
          } catch (err) {
            setError(err.message || 'Google Sign-In failed.');
          } finally {
            setSubmitting(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 360,
      });
      return true;
    };

    if (!initGoogleButton()) {
      const timer = setInterval(() => {
        if (initGoogleButton()) clearInterval(timer);
      }, 300);
      return () => clearInterval(timer);
    }
  }, [mode, googleClientId, loginWithGoogle]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);

    const formEl = e.currentTarget;
    const formData = new FormData(formEl);
    const submittedEmail = String(formData.get('email') ?? email).trim();
    const submittedPassword = String(formData.get('password') ?? password);
    const submittedName = String(formData.get('full_name') ?? fullName).trim();

    try {
      if (mode === 'login') {
        await login(submittedEmail, submittedPassword, rememberMe);
        if (rememberMe) {
          localStorage.setItem(REMEMBERED_EMAIL_KEY, submittedEmail);
          if (
            window.PasswordCredential &&
            navigator.credentials?.store
          ) {
            try {
              const cred = new window.PasswordCredential({
                id: submittedEmail,
                password: submittedPassword,
                name: submittedEmail,
              });
              await navigator.credentials.store(cred);
            } catch {
              // Ignore if browser restricts Credential Management API on HTTP
            }
          }
        } else {
          localStorage.removeItem(REMEMBERED_EMAIL_KEY);
        }
      } else if (mode === 'register') {
        await register(submittedName, submittedEmail, submittedPassword);
        localStorage.setItem(REMEMBERED_EMAIL_KEY, submittedEmail);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(submittedEmail);
        setNotice(res.message);
      } else if (mode === 'otp') {
        if (!otpSent) {
          const res = await api.sendEmailLoginOtp(submittedEmail);
          setNotice(res.message);
          setOtpSent(true);
        } else {
          await loginWithEmailOtp(submittedEmail, otpCode.trim(), submittedName);
          localStorage.setItem(REMEMBERED_EMAIL_KEY, submittedEmail);
        }
      } else if (mode === 'reset') {
        if (submittedPassword !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        const trimmedCodeOrToken = resetToken.trim();
        const isShortOtp = trimmedCodeOrToken.length <= 12;
        const res = await api.resetPassword({
          email: submittedEmail || email.trim(),
          token: isShortOtp ? null : trimmedCodeOrToken,
          verificationCode: isShortOtp ? trimmedCodeOrToken : null,
          newPassword: submittedPassword,
        });
        setNotice(res.message);
        setPassword('');
        setConfirmPassword('');
        setResetToken('');
        setMode('login');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFaceLoginSuccess = useCallback(
    async (descriptor) => {
      const targetEmail = email.trim() || null;
      const loggedUser = await loginWithFace(descriptor, targetEmail, rememberMe);
      if (rememberMe && loggedUser?.email) {
        localStorage.setItem(REMEMBERED_EMAIL_KEY, loggedUser.email);
      }
      setShowFaceScanner(false);
    },
    [email, rememberMe, loginWithFace]
  );

  const googleEnabled =
    Boolean(googleClientId) &&
    !googleClientId.startsWith('your-google-client-id');

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setNotice('');
    setOtpSent(false);
    setOtpCode('');
  };

  return (
    <div className="jarvis-grid-bg zetesis-auth-bg flex min-h-screen items-center justify-center p-4">
      <div className="jarvis-card w-full max-w-md rounded-3xl p-8 shadow-cyanGlow">
        {onBackToLanding && (
          <button
            type="button"
            onClick={onBackToLanding}
            className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-cyan-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to home
          </button>
        )}
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-400 shadow-cyanGlow">
            <Cpu className="h-7 w-7 text-slate-950" />
          </div>
          <h1 className="text-2xl font-bold tracking-[0.22em] text-white">
            ZETESIS AI
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Secure AI Personal Assistant &amp; Research Workspace
          </p>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <div className="mb-6 grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/70 p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-lg py-2 text-sm font-medium transition ${
                mode === 'login'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-lg py-2 text-sm font-medium transition ${
                mode === 'register'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {(mode === 'forgot' || mode === 'reset' || mode === 'otp') && (
          <div className="mb-5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </button>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {mode === 'forgot'
                ? 'Recover Account'
                : mode === 'otp'
                ? 'Direct Gmail / Email Sign-In'
                : 'Set New Password'}
            </span>
          </div>
        )}

        {backendWarning && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{backendWarning}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {notice && (
          <div className="mb-4 space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{notice}</span>
            </div>
            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setNotice('');
                  setMode('reset');
                }}
                className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Enter Verification Code from Gmail
              </button>
            )}
          </div>
        )}

        {(mode === 'login' || mode === 'register') && (
          <div className="mb-5 space-y-2.5">
            {googleEnabled ? (
              <div className="flex justify-center">
                <div ref={googleBtnRef} />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  switchMode('otp');
                  setNotice(
                    'Google OAuth popup needs GOOGLE_CLIENT_ID in backend/.env. You can sign in directly below with your Gmail ID + 6-digit verification code!'
                  );
                }}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 text-sm font-medium text-slate-200 transition hover:border-cyan-400/50 hover:bg-slate-900"
              >
                <GoogleGlyph />
                <span>Continue with Google / Gmail</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => switchMode('otp')}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Direct Sign-In with Gmail / Email Code (No Password)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setNotice('');
                setShowFaceScanner(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <ScanFace className="h-4 w-4 text-emerald-300" />
              <span>Sign In with Face Recognition (Face ID)</span>
            </button>

            <div className="pt-2 flex items-center gap-3 text-[11px] uppercase tracking-wider text-slate-500">
              <span className="h-px flex-1 bg-slate-800" />
              <span>or with password</span>
              <span className="h-px flex-1 bg-slate-800" />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} autoComplete="on" className="space-y-4">
          {mode === 'register' && (
            <div>
              <label
                htmlFor="jarvis-full-name"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                <input
                  id="jarvis-full-name"
                  name="full_name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Tony Stark"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'forgot' || mode === 'otp') && (
            <div>
              <label
                htmlFor="jarvis-email"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                {mode === 'otp' ? 'Google / Gmail or Email Address' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                <input
                  id="jarvis-email"
                  name="email"
                  type="email"
                  autoComplete={mode === 'login' ? 'username' : 'email'}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {mode === 'otp' && otpSent && (
            <div>
              <label
                htmlFor="jarvis-otp-code"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                6-Digit Sign-In Verification Code
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                <input
                  id="jarvis-otp-code"
                  name="otp_code"
                  type="text"
                  required
                  minLength={6}
                  maxLength={12}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label
                htmlFor="jarvis-reset-token"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                6-Digit Email Verification Code or Reset Token
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                <input
                  id="jarvis-reset-token"
                  name="reset_token"
                  type="text"
                  required
                  minLength={6}
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Enter 6-digit code or pasted reset token"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'reset') && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="jarvis-password"
                  className="block text-xs font-medium text-slate-300"
                >
                  {mode === 'reset' ? 'New Password' : 'Password'}{' '}
                  {(mode === 'register' || mode === 'reset') && '(min 8 characters)'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-cyan-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                <input
                  id="jarvis-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-10 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-2.5 rounded p-0.5 text-slate-400 hover:text-cyan-300"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {mode === 'login' && (
            <label className="flex cursor-pointer items-center justify-between text-xs text-slate-300">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-900 accent-cyan-400"
                />
                <span>Remember me &amp; save login</span>
              </span>
            </label>
          )}

          {mode === 'reset' && (
            <div>
              <label
                htmlFor="jarvis-confirm-password"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
                <input
                  id="jarvis-confirm-password"
                  name="confirm_password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2.5 text-sm font-semibold text-white shadow-cyanGlow transition hover:brightness-110 disabled:opacity-50"
          >
            {submitting
              ? 'Processing...'
              : mode === 'login'
              ? 'Initialize Session'
              : mode === 'register'
              ? 'Create ZETESIS AI Account'
              : mode === 'forgot'
              ? 'Send Reset Instructions'
              : mode === 'otp'
              ? otpSent
                ? 'Verify Code & Sign In'
                : 'Send Sign-In Code to Gmail / Email'
              : 'Update Password'}
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => switchMode('reset')}
              className="w-full text-center text-xs text-slate-400 hover:text-cyan-300"
            >
              Already have a reset token? Enter it here
            </button>
          )}
        </form>

        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-cyan-500" />
          <span>Protected by JWT, Google OAuth, Face ID &amp; bcrypt</span>
        </div>
      </div>

      {showFaceScanner && (
        <FaceScannerModal
          mode="login"
          email={email.trim()}
          onCaptureSuccess={handleFaceLoginSuccess}
          onClose={() => setShowFaceScanner(false)}
        />
      )}
    </div>
  );
}
