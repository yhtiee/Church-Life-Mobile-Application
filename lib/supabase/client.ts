import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

const customStorage = {
  getItem: (key: string) => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') {
        return Promise.resolve(null);
      }
      return Promise.resolve(window.localStorage.getItem(key));
    }
    return AsyncStorage.getItem(key);
  },
  setItem: (key: string, value: string) => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') {
        return Promise.resolve();
      }
      window.localStorage.setItem(key, value);
      return Promise.resolve();
    }
    return AsyncStorage.setItem(key, value);
  },
  removeItem: (key: string) => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') {
        return Promise.resolve();
      }
      window.localStorage.removeItem(key);
      return Promise.resolve();
    }
    return AsyncStorage.removeItem(key);
  },
};

/**
 * How long a request may take before it is abandoned. Every database call
 * reads the session first, and session reads queue behind one another, so a
 * single request that never settles (common on iOS when the app resumes and
 * the network is not back yet) would leave every screen loading forever.
 */
function timeoutFor(url: string): number {
  if (url.includes('/functions/v1/')) return 90_000; // AI answers take a while
  if (url.includes('/storage/v1/')) return 120_000; // image uploads on slow data
  return 20_000;
}

const TIMEOUT_MESSAGE = 'The request timed out. Check your connection and try again.';

const fetchWithTimeout: typeof fetch = (input, init = {}) => {
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutFor(url));

  // Keep honouring a caller's own abort signal.
  const outer = init.signal;
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener('abort', () => controller.abort());
  }

  return fetch(input, { ...init, signal: controller.signal })
    .catch((error) => {
      throw timedOut ? new Error(TIMEOUT_MESSAGE) : error;
    })
    .finally(() => clearTimeout(timer));
};

function createSupabaseClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      storage: customStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: {
      fetch: fetchWithTimeout,
    },
  });
}

export const supaBaseClient = createSupabaseClient();

// A native app cannot tell Supabase when it is in the foreground, so the
// session refresh timer has to be started and stopped by hand. Without this,
// the timer is frozen while the app is in the background and fires a backlog
// of refreshes the moment the app resumes, before the network is back.
// Registered once, at module load.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supaBaseClient.auth.startAutoRefresh();
    } else {
      supaBaseClient.auth.stopAutoRefresh();
    }
  });
}