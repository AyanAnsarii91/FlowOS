import { create } from "zustand";
import * as SecureStore from "expo-secure-store";

import {
  authLogin,
  authMe,
  authSignup,
  setAuthToken,
  updateProfileApi,
  uploadAvatarApi,
} from "../services/ai/apiClient";

const TOKEN_STORAGE_KEY = "flowos_auth_jwt";
const USER_STORAGE_KEY = "flowos_auth_user";

const saveUserSnapshot = async (user) => {
  if (!user) return;
  try {
    // Store profile metadata without huge base64 avatar to stay within SecureStore size limits
    const { avatarUrl: _skip, ...meta } = user;
    await SecureStore.setItemAsync(USER_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Non-fatal fallback
  }
};

export const useAuthStore = create((set) => ({
  token: null,
  user: null,
  isHydrating: true,
  authError: null,

  hydrateAuth: async () => {
    set({ isHydrating: true, authError: null });
    try {
      const savedToken = await SecureStore.getItemAsync(TOKEN_STORAGE_KEY);
      if (!savedToken) {
        setAuthToken(null);
        set({ token: null, user: null, isHydrating: false });
        return;
      }

      setAuthToken(savedToken);
      const res = await authMe();
      const user = res?.user || null;
      if (user) await saveUserSnapshot(user);
      set({ token: savedToken, user, isHydrating: false });
    } catch {
      await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
      await SecureStore.deleteItemAsync(USER_STORAGE_KEY).catch(() => {});
      setAuthToken(null);
      set({ token: null, user: null, isHydrating: false });
    }
  },

  login: async ({ email, password }) => {
    set({ authError: null });
    try {
      const res = await authLogin({ email, password });
      if (!res?.token || !res?.user) throw new Error("Invalid login response.");
      await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, res.token);
      await saveUserSnapshot(res.user);
      setAuthToken(res.token);
      set({ token: res.token, user: res.user, authError: null });
      return { ok: true, user: res.user };
    } catch (error) {
      const msg = error?.message || "Login failed.";
      set({ authError: msg });
      return { ok: false, error: msg };
    }
  },

  signup: async ({ name, email, password }) => {
    set({ authError: null });
    try {
      const res = await authSignup({ name, email, password });
      if (!res?.token || !res?.user) throw new Error("Invalid signup response.");
      await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, res.token);
      await saveUserSnapshot(res.user);
      setAuthToken(res.token);
      set({ token: res.token, user: res.user, authError: null });
      return { ok: true, user: res.user };
    } catch (error) {
      const msg = error?.message || "Signup failed.";
      set({ authError: msg });
      return { ok: false, error: msg };
    }
  },

  logout: async () => {
    await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY).catch(() => {});
    await SecureStore.deleteItemAsync(USER_STORAGE_KEY).catch(() => {});
    setAuthToken(null);
    set({ token: null, user: null, authError: null });
  },

  updateProfile: async (payload) => {
    try {
      const res = await updateProfileApi(payload);
      if (res?.user) {
        await saveUserSnapshot(res.user);
        set({ user: res.user });
      }
      return { ok: true, user: res?.user };
    } catch (error) {
      return { ok: false, error: error?.message || "Failed to update profile." };
    }
  },

  uploadAvatar: async (imageUri) => {
    try {
      const res = await uploadAvatarApi(imageUri);
      if (res?.user) set({ user: res.user });
      return { ok: true, user: res?.user };
    } catch (error) {
      return { ok: false, error: error?.message || "Failed to upload avatar." };
    }
  },
}));
