import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  api,
  getCachedUser,
  getStoredToken,
  setCachedUser,
  setStoredToken,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getCachedUser());
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    setStoredToken(null);
    setCachedUser(null);
    setUser(null);
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => logout();
    window.addEventListener('jarvis:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('jarvis:unauthorized', handleUnauthorized);
  }, [logout]);

  useEffect(() => {
    const bootstrap = async () => {
      const token = getStoredToken();
      if (!token) {
        setCachedUser(null);
        setUser(null);
        setLoading(false);
        return;
      }
      try {
        const profile = await api.me();
        const remember = Boolean(localStorage.getItem('jarvis_jwt_token'));
        setCachedUser(profile, remember);
        setUser(profile);
      } catch (err) {
        if (err?.status === 401) {
          setStoredToken(null);
          setCachedUser(null);
          setUser(null);
        } else {
          // Keep stored token & cached user when backend is temporarily restarting/offline
          const cached = getCachedUser();
          if (cached) setUser(cached);
        }
      } finally {
        setLoading(false);
      }
    };
    bootstrap();
  }, []);

  const login = async (email, password, rememberMe = true) => {
    const data = await api.login({ email, password, remember_me: rememberMe });
    setStoredToken(data.access_token, rememberMe);
    setCachedUser(data.user, rememberMe);
    setUser(data.user);
    return data.user;
  };

  const register = async (fullName, email, password) => {
    const data = await api.register({ full_name: fullName, email, password });
    setStoredToken(data.access_token, true);
    setCachedUser(data.user, true);
    setUser(data.user);
    return data.user;
  };

  const loginWithGoogle = async (credential) => {
    const data = await api.googleLogin(credential);
    setStoredToken(data.access_token, true);
    setCachedUser(data.user, true);
    setUser(data.user);
    return data.user;
  };

  const loginWithEmailOtp = async (email, verificationCode, fullName) => {
    const data = await api.verifyEmailLoginOtp({
      email,
      verificationCode,
      fullName,
      remember_me: true,
    });
    setStoredToken(data.access_token, true);
    setCachedUser(data.user, true);
    setUser(data.user);
    return data.user;
  };

  const loginWithFace = async (descriptor, email = null, rememberMe = true) => {
    const data = await api.faceLogin({ descriptor, email, rememberMe });
    setStoredToken(data.access_token, rememberMe);
    setCachedUser(data.user, rememberMe);
    setUser(data.user);
    return data.user;
  };

  const refreshUser = async () => {
    const profile = await api.me();
    const remember = Boolean(localStorage.getItem('jarvis_jwt_token'));
    setCachedUser(profile, remember);
    setUser(profile);
    return profile;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        loading,
        login,
        register,
        loginWithGoogle,
        loginWithEmailOtp,
        loginWithFace,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
