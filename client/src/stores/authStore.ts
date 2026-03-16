import { create } from 'zustand';
import { authApi, setAccessToken } from '../services/api';

interface User {
  id: string;
  email: string | null;
  username?: string;
  name?: string;
  locale: string;
  themeMode: string;
  isGuest: boolean;
}

interface AuthState {
  user: User | null;
  token: string | null; // in-memory only — never persisted
  isLoading: boolean;
  error: string | null;
  isInitialized: boolean;

  login: (email: string, password: string, rememberMe?: boolean, captchaToken?: string) => Promise<void>;
  register: (email: string, password: string, name?: string, captchaToken?: string) => Promise<void>;
  guestLogin: (captchaToken?: string) => Promise<void>;
  googleLogin: (idToken: string, captchaToken?: string) => Promise<void>;
  logout: () => void;
  clearError: () => void;
  setUser: (user: User) => void;
  initialize: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  isLoading: false,
  error: null,
  isInitialized: false,

  initialize: async () => {
    // Try to restore session from refresh token cookie
    try {
      const token = await authApi.refresh();
      if (token) {
        // Refresh succeeded — we have a valid session
        // Fetch user profile
        setAccessToken(token);
        set({ token, isInitialized: true });
        // TODO: fetch user profile here when user endpoint is ready
      } else {
        set({ isInitialized: true });
      }
    } catch {
      set({ isInitialized: true });
    }
  },

  login: async (email: string, password: string, rememberMe = false, captchaToken?: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await authApi.signin(email, password, rememberMe, captchaToken);
      const { user, accessToken } = res.data;
      setAccessToken(accessToken);
      set({ user, token: accessToken, isLoading: false });
    } catch (err) {
      const message = (err as Error).message || 'Login failed';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  register: async (email: string, password: string, name?: string, captchaToken?: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await authApi.signup(email, password, name, captchaToken);
      const { user, accessToken } = res.data;
      setAccessToken(accessToken);
      set({ user, token: accessToken, isLoading: false });
    } catch (err) {
      const message = (err as Error).message || 'Registration failed';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  guestLogin: async (captchaToken?: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await authApi.guest(captchaToken);
      const { user, accessToken } = res.data;
      setAccessToken(accessToken);
      set({ user: { ...user, isGuest: true }, token: accessToken, isLoading: false });
    } catch (err) {
      const message = (err as Error).message || 'Guest login failed';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  googleLogin: async (idToken: string, captchaToken?: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await authApi.google(idToken, captchaToken);
      const { user, accessToken } = res.data;
      setAccessToken(accessToken);
      set({ user, token: accessToken, isLoading: false });
    } catch (err) {
      const message = (err as Error).message || 'Google login failed';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  logout: () => {
    authApi.logout().catch(() => {});
    setAccessToken(null);
    set({ user: null, token: null });
  },

  clearError: () => set({ error: null }),

  setUser: (user: User) => set({ user }),
}));
