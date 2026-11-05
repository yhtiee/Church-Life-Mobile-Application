import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { AuthService } from '@/lib/supabase/services/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supaBaseClient } from '@/lib/supabase/client';
import { USER_SCOPED_CACHE_KEYS } from '@/constants/storage-keys';
import { clearPushToken, registerForPushNotifications } from '@/lib/supabase/services/push';
import type { DutyRole } from '@/lib/supabase/entities/types';

export type UserRole = 'member' | 'group_admin' | 'parish_admin';
export type Sex = 'Male' | 'Female';
export type BirthdayMonth =
  | 'January' | 'February' | 'March' | 'April' | 'May' | 'June'
  | 'July' | 'August' | 'September' | 'October' | 'November' | 'December';

export interface AuthUser {
  id: string;
  fullName: string;
  baptismalName?: string;
  email: string;
  phoneNumber?: string | null;
  sex: Sex;
  birthdayMonth: BirthdayMonth;
  parishId: string | null;
  parishName: string | null;
  groupId?: string | null;
  groupName?: string | null;
  role: UserRole;
  /** Title only — confers no permissions. Access is decided by `role`. */
  duty_role?: DutyRole | null;
  /** Platform administrator. Orthogonal to `role`, not a replacement. */
  is_super_admin?: boolean;
  hasParishAccess: boolean;
  createdAt: string;
  push_token?: string | null;
  /** Optional emails (celebration wishes, admin weekly summary). Security and receipt emails always send. */
  email_updates?: boolean;
}

export interface RegisterPayload {
  fullName: string;
  baptismalName?: string;
  email: string;
  phoneNumber?: string;
  password: string;
  sex: Sex;
  birthdayMonth: BirthdayMonth;
  parishId: string | null;
  parishName: string | null;
  groupId?: string | null;
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (payload: RegisterPayload) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  /** Permanently deletes the account. Resolves with an error message on failure. */
  deleteAccount: () => Promise<{ success: boolean; error?: string }>;
  updateUser: (updates: Partial<AuthUser>) => Promise<void>;
  /**
   * True from the moment a reset code is submitted until the new password is
   * saved. Verifying the code signs the person in, and without this flag the
   * root layout would send them into the app before they set a password.
   */
  passwordRecovery: boolean;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; error?: string }>;
  verifyRecoveryCode: (email: string, code: string) => Promise<{ success: boolean; error?: string }>;
  completePasswordRecovery: (password: string) => Promise<{ success: boolean; error?: string }>;
  /** Releases the hold once the new password is saved, letting the layout route into the app. */
  finishPasswordRecovery: () => void;
  /** Abandons a recovery after the code was accepted, signing back out. */
  cancelPasswordRecovery: () => Promise<void>;
}

/** Turns Supabase Auth errors into messages a member can act on. */
function friendlyAuthError(error: any, fallback: string): string {
  const message = String(error?.message ?? '');
  if (/expired|invalid|otp/i.test(message) && /token|otp|code/i.test(message)) {
    return 'That code is incorrect or has expired. Check the latest email or request a new code.';
  }
  if (error?.status === 429 || /rate limit|security purposes|too many/i.test(message)) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (/same.*password|different from the old/i.test(message)) {
    return 'Choose a password you have not used for this account before.';
  }
  if (/weak|at least/i.test(message) && /password/i.test(message)) {
    return message;
  }
  return message || fallback;
}

const AuthContext = createContext<AuthContextType | null>(null);

const authService = new AuthService();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore session and subscribe to auth state changes on start
  useEffect(() => {
    let mounted = true;

    // Load the DB profile for a session user, falling back to auth metadata
    // if the profiles row isn't ready yet (e.g. mid-registration).
    const loadProfile = async (sessionUser: any) => {
      const profile = await authService.getUserProfile(sessionUser.id);
      if (!mounted) return;
      if (profile.data) {
        setUser(profile.data);
      } else {
        setUser({
          id: sessionUser.id,
          fullName: sessionUser.user_metadata?.fullName || '',
          baptismalName: sessionUser.user_metadata?.baptismalName || '',
          email: sessionUser.email || '',
          phoneNumber: sessionUser.user_metadata?.phoneNumber || null,
          sex: sessionUser.user_metadata?.sex || 'Male',
          birthdayMonth: sessionUser.user_metadata?.birthdayMonth || 'January',
          parishId: sessionUser.user_metadata?.parishId || null,
          parishName: sessionUser.user_metadata?.parishName || null,
          groupId: sessionUser.user_metadata?.groupId || null,
          groupName: sessionUser.user_metadata?.groupName || null,
          role: 'member',
          hasParishAccess: !!sessionUser.user_metadata?.parishId,
          createdAt: sessionUser.created_at,
        });
      }
    };

    // Initial session restore (a single profile fetch gating the splash).
    const restore = async () => {
      try {
        const { data: { session } } = await supaBaseClient.auth.getSession();
        if (session?.user) await loadProfile(session.user);
      } catch (error) {
        console.error('Error restoring session:', error);
      } finally {
        if (mounted) setIsLoading(false);
      }
    };
    restore();

    // React only to *transitions* (sign-in/out, token refresh). The initial
    // event is skipped because restore() already handles it — this avoids a
    // duplicate startup fetch. Supabase calls are deferred out of the callback
    // to avoid the auth-client lock/deadlock warned about in supabase-js v2.
    const { data: { subscription } } = supaBaseClient.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      if (session?.user) {
        setTimeout(() => { if (mounted) loadProfile(session.user); }, 0);
      } else {
        setUser(null);
      }
      if (mounted) setIsLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const login = async (email: string, password: string) => {
    const { data, error } = await authService.signInWithEmail(email, password);
    if (error) {
      return { success: false, error: error.message || 'Invalid email or password.' };
    }

    if (data?.user) {
      const profile = await authService.getUserProfile(data.user.id);
      if (profile.data) {
        setUser(profile.data);
      }
    }

    return { success: true };
  };

  const register = async (payload: RegisterPayload) => {
    const result = await authService.signUpWithEmail(payload);
    if (result.error) {
      return { success: false, error: result.error.message || 'Registration failed.' };
    }

    const { data, profile } = result;

    if (profile) {
      setUser(profile as any);
    } else if (data?.user) {
      // In case signup profile call didn't finish locally, fetch it
      const profileRes = await authService.getUserProfile(data.user.id);
      if (profileRes.data) {
        setUser(profileRes.data);
      }
    }

    return { success: true };
  };

  // Device caches that belong to the signed-in person. Left behind, the next
  // person to sign in on this phone would inherit them, and the Mass screen
  // would re-upload the previous person's bookings under the new account.
  const clearUserCaches = () =>
    AsyncStorage.multiRemove(USER_SCOPED_CACHE_KEYS).catch(() => {});

  const logout = async () => {
    // Before signing out, while this session can still write to the profile,
    // or the device keeps receiving this account's notifications.
    if (user?.id) await clearPushToken(user.id);
    await authService.signOut();
    await clearUserCaches();
    setUser(null);
  };

  const deleteAccount = async () => {
    const { error } = await authService.deleteMyAccount();
    if (error) {
      return { success: false, error: error.message ?? 'Your account could not be deleted.' };
    }
    await clearUserCaches();
    setUser(null);
    return { success: true };
  };

  const updateUser = async (updates: Partial<AuthUser>) => {
    if (!user) return;
    const { data, error } = await authService.updateUserProfile(user.id, updates);
    if (!error && data) {
      setUser(data);
    }
  };

  const [passwordRecovery, setPasswordRecovery] = useState(false);

  const requestPasswordReset = async (email: string) => {
    const { error } = await authService.requestPasswordReset(email);
    if (error) return { success: false, error: friendlyAuthError(error, 'We could not send the code. Please try again.') };
    return { success: true };
  };

  const verifyRecoveryCode = async (email: string, code: string) => {
    // Raised before the call: the sign-in it causes re-renders the layout,
    // which must already know to stay on the reset screen.
    setPasswordRecovery(true);
    const { error } = await authService.verifyRecoveryCode(email, code);
    if (error) {
      setPasswordRecovery(false);
      return { success: false, error: friendlyAuthError(error, 'That code could not be verified.') };
    }
    return { success: true };
  };

  const completePasswordRecovery = async (password: string) => {
    const { error } = await authService.updatePassword(password);
    if (error) return { success: false, error: friendlyAuthError(error, 'Your password could not be updated.') };
    return { success: true };
  };

  // Called from the success screen, which lets the layout route into the app.
  const finishPasswordRecovery = () => setPasswordRecovery(false);

  const cancelPasswordRecovery = async () => {
    await authService.signOut();
    setUser(null);
    setPasswordRecovery(false);
  };

  // Register push notifications when a user ID is present
  useEffect(() => {
    if (user?.id) {
      registerForPushNotifications(user.id);
    }
  }, [user?.id]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        login,
        register,
        logout,
        deleteAccount,
        updateUser,
        passwordRecovery,
        requestPasswordReset,
        verifyRecoveryCode,
        completePasswordRecovery,
        cancelPasswordRecovery,
        finishPasswordRecovery,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}

