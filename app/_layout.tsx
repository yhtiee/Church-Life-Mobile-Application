import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider as NavThemeProvider,
  useRouter,
  useSegments,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import 'react-native-reanimated';

import { AuthProvider, useAuth } from '@/context/AuthContext';
import {
  addNotificationTapListener,
  configureNotificationHandler,
} from '@/lib/supabase/services/push';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { FeedbackProvider } from '@/context/FeedbackContext';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';

import GlobalLoader from '@/components/ui/GlobalLoader';

export const unstable_settings = { anchor: '(tabs)' };

// React Query cannot see app focus in React Native. Tell it when the app
// returns to the foreground so stale screens refresh instead of showing data
// from before the phone was locked.
if (Platform.OS !== 'web') {
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener('change', (state) => handleFocus(state === 'active'));
    return () => sub.remove();
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // One retry instead of three. A screen shows its loader until the last
      // retry fails, and with request timeouts that would be well over a
      // minute of spinner on a dead connection.
      retry: 1,
    },
  },
});

function RootLayoutNav() {
  const { isAuthenticated, isLoading, user, passwordRecovery } = useAuth();
  const { resolvedMode } = useTheme();
  const segments = useSegments();
  const router = useRouter();

  // Show notifications that arrive while the app is open, and open the
  // notifications screen when one is tapped.
  useEffect(() => {
    configureNotificationHandler();
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;

    let stop: (() => void) | undefined;
    let cancelled = false;

    addNotificationTapListener(() => {
      router.push('/(modals)/notifications');
    }).then((remove) => {
      // The listener resolves asynchronously, so it may arrive after the
      // effect has already been cleaned up.
      if (cancelled) remove();
      else stop = remove;
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [isAuthenticated, router]);

  useEffect(() => {
    if (isLoading) return;
    const routeSegments = segments as string[];
    const inAuth = routeSegments[0] === '(auth)';
    const inAdmin = routeSegments[0] === '(admin)';
    
    if (!isAuthenticated && !inAuth) {
      router.replace('/(auth)/welcome');
    } else if (isAuthenticated && passwordRecovery && inAuth) {
      // A verified reset code signs the person in. Stay on the reset screen
      // until the new password is saved.
      return;
    } else if (isAuthenticated) {
      const atRoot = routeSegments.length === 0 || !routeSegments[0] || routeSegments[0] === '';
      if (inAuth || atRoot) {
        // Check user role for redirection
        if (user?.role === 'member') {
          router.replace('/(tabs)');
        } else {
          router.replace('/(admin)');
        }
      } else if (user?.role === 'member' && inAdmin) {
        // Security guard: prevent members from accessing admin pages
        router.replace('/(tabs)');
      }
    }
  }, [isAuthenticated, isLoading, segments, user?.role, router, passwordRecovery]);

  if (isLoading) {
    return (
      <NavThemeProvider value={resolvedMode === 'dark' ? DarkTheme : DefaultTheme}>
        <GlobalLoader visible={true} />
      </NavThemeProvider>
    );
  }

  return (
    <NavThemeProvider value={resolvedMode === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(admin)" options={{ headerShown: false }} />
        <Stack.Screen name="(modals)" options={{ headerShown: false, presentation: 'modal' }} />
      </Stack>
      <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />
    </NavThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <FeedbackProvider>
              <RootLayoutNav />
            </FeedbackProvider>
          </AuthProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
