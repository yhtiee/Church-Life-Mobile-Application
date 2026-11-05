import { supaBaseClient } from '../client';
import { AuthUser, RegisterPayload } from '@/context/AuthContext';
import type { DutyRole, UserRole } from '../entities/types';

export class AuthService {

  /**
   * Signs in a user using email and password.
   * Returns the Supabase Auth response.
   */
  async signInWithEmail(email: string, password: string) {
    try {
      const { data, error } = await supaBaseClient.auth.signInWithPassword({
        email,
        password,
      });
  
      if (error) throw error;
      return { data, error: null };
    } catch (error: any) {
      // console.error('Error signing in:', error.message || error);
      return { data: null, error };
    }
  }
  
  /**
   * Registers a new user. This signs them up in Supabase Auth and creates
   * a corresponding profile record in the 'profiles' database table.
   */
  async signUpWithEmail(payload: RegisterPayload): Promise<{ data: any; profile: any; error: any }> {
    try {
      // 1. Sign up the user in Supabase Auth
      const { data: authData, error: authError } = await supaBaseClient.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: {
          data: {
            fullName: payload.fullName,
            baptismalName: payload.baptismalName,
            phoneNumber: payload.phoneNumber,
          },
        },
      });
  
      if (authError) throw authError;
      if (!authData.user) throw new Error('User creation failed - no user returned.');
  
      // Fetch the group name from 'groups'
      let groupName = 'Unknown Group';
      if (payload.groupId) {
        const { data: groupData } = await supaBaseClient
          .from('groups')
          .select('name')
          .eq('id', payload.groupId)
          .single();
        if (groupData) {
          groupName = groupData.name;
        }
      }

      // 2. Create the user profile in your database 'profiles' table
      const profileData = {
        id: authData.user.id,
        fullName: payload.fullName,
        baptismalName: payload.baptismalName,
        email: payload.email,
        phoneNumber: payload.phoneNumber ?? null,
        sex: payload.sex,
        birthdayMonth: payload.birthdayMonth,
        parishId: payload.parishId,
        parishName: payload.parishName,
        groupId: payload.groupId,
        groupName: groupName,
        role: 'member', // Default role for newly registered users
        hasParishAccess: payload.parishId !== null,
        createdAt: new Date().toISOString(),
      };
  
      const { error: profileError } = await supaBaseClient
        .from('profiles')
        .insert([profileData]);
  
      if (profileError) {
        console.error('Auth succeeded but profile creation failed:', profileError.message);
        throw profileError;
      }

      return { data: authData, profile: profileData, error: null };
    } catch (error: any) {
      console.error('Error during registration:', error.message || error);
      return { data: null, profile: null, error };
    }
  }
  
  /**
   * Emails a 6-digit password reset code.
   *
   * The email itself is built by the auth-email Edge Function (Send Email
   * hook). Supabase answers the same way whether or not the address has an
   * account, so the screen must not reveal which it was.
   */
  async requestPasswordReset(email: string) {
    try {
      const { error } = await supaBaseClient.auth.resetPasswordForEmail(email);
      if (error) throw error;
      return { error: null };
    } catch (error: any) {
      return { error };
    }
  }

  /**
   * Checks a password reset code. On success Supabase signs the person in,
   * which is what then allows the new password to be set.
   */
  async verifyRecoveryCode(email: string, token: string) {
    try {
      const { data, error } = await supaBaseClient.auth.verifyOtp({ email, token, type: 'recovery' });
      if (error) throw error;
      return { data, error: null };
    } catch (error: any) {
      return { data: null, error };
    }
  }

  /** Sets a new password for the signed-in account. */
  async updatePassword(password: string) {
    try {
      const { error } = await supaBaseClient.auth.updateUser({ password });
      if (error) throw error;
      return { error: null };
    } catch (error: any) {
      return { error };
    }
  }

  /**
   * Permanently deletes the signed-in account.
   *
   * The database function removes the login and profile and detaches the
   * parish's financial and Mass records from the person. The session is then
   * only cleared locally: the server has already invalidated it, so a normal
   * sign-out call would fail.
   */
  async deleteMyAccount() {
    try {
      const { error } = await supaBaseClient.rpc('delete_my_account');
      if (error) throw error;
      await supaBaseClient.auth.signOut({ scope: 'local' });
      return { error: null };
    } catch (error: any) {
      console.error('Error deleting account:', error.message || error);
      return { error };
    }
  }

  /**
   * Signs out the current user session.
   */
  async signOut() {
    try {
      const { error } = await supaBaseClient.auth.signOut();
      if (error) throw error;
      return { error: null };
    } catch (error: any) {
      console.error('Error signing out:', error.message || error);
      return { error };
    }
  }
  
  /**
   * Retrieves the profile of a user from the 'profiles' table by their user ID.
   */
  async getUserProfile(userId: string) {
    try {
      const { data, error } = await supaBaseClient
        .from('profiles')
        .select('*')
        .eq('id', userId);
  
      if (error) throw error;
      const profile = data && data.length > 0 ? data[0] : null;
      return { data: profile as AuthUser | null, error: null };
    } catch (error: any) {
      console.error(`Error fetching user profile (${userId}):`, error.message || error);
      return { data: null, error };
    }
  }
  
  /**
   * Updates the user's profile in the 'profiles' database table.
   */
  async updateUserProfile(userId: string, updates: Partial<AuthUser>) {
    try {
      const { data, error } = await supaBaseClient
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select()
        .single();
  
      if (error) throw error;
      return { data: data as AuthUser, error: null };
    } catch (error: any) {
      console.error(`Error updating user profile (${userId}):`, error.message || error);
      return { data: null, error };
    }
  }

  /**
   * Fetches all registered user profiles.
   */
  async fetchAllProfiles() {
    try {
      const { data, error } = await supaBaseClient
        .from('profiles')
        .select('*')
        .order('fullName', { ascending: true });
  
      if (error) throw error;
      return { data: data as AuthUser[], error: null };
    } catch (error: any) {
      console.error('Error fetching all profiles:', error.message || error);
      return { data: null, error };
    }
  }

  /**
   * Fetches the WhatsApp/phone number of the parish administrator for a parish.
   * Used to route "advertise with us" enquiries to the right admin.
   * @returns the admin's phoneNumber, or null if none is set / found.
   */
  async getParishAdminPhone(parishId: string): Promise<{ phone: string | null; error: any }> {
    try {
      const { data, error } = await supaBaseClient
        .from('profiles')
        .select('phoneNumber')
        .eq('parishId', parishId)
        .eq('role', 'parish_admin')
        .not('phoneNumber', 'is', null)
        .limit(1);

      if (error) throw error;
      const phone = data && data.length > 0 ? (data[0].phoneNumber as string | null) : null;
      return { phone: phone || null, error: null };
    } catch (error: any) {
      console.error(`Error fetching parish admin phone (${parishId}):`, error.message || error);
      return { phone: null, error };
    }
  }

  /**
   * Fetches profiles filtered by parish.
   */
  async fetchProfilesByParish(parishId: string) {
    try {
      const { data, error } = await supaBaseClient
        .from('profiles')
        .select('*')
        .eq('parishId', parishId)
        .order('fullName', { ascending: true });
  
      if (error) throw error;
      return { data: data as AuthUser[], error: null };
    } catch (error: any) {
      console.error(`Error fetching profiles for parish (${parishId}):`, error.message || error);
      return { data: null, error };
    }
  }

  /**
   * Sets another member's access role and/or duty title.
   *
   * Routed through the `assign_parish_member_roles` database function rather
   * than a direct update: it is the only path that enforces the parish
   * boundary, keeps the last parish admin in place, and limits writes to
   * those two columns. Pass `clearDutyRole` to remove a title.
   */
  async assignMemberRoles(
    targetUserId: string,
    updates: { role?: UserRole; dutyRole?: DutyRole | null }
  ) {
    try {
      const clearDutyRole = 'dutyRole' in updates && updates.dutyRole === null;
      const { data, error } = await supaBaseClient.rpc('assign_parish_member_roles', {
        target_user_id: targetUserId,
        new_role: updates.role ?? null,
        new_duty_role: clearDutyRole ? null : updates.dutyRole ?? null,
        clear_duty_role: clearDutyRole,
      });

      if (error) throw error;
      return { data: data as AuthUser, error: null };
    } catch (error: any) {
      console.error(`Error assigning roles for member (${targetUserId}):`, error.message || error);
      return { data: null, error };
    }
  }
}
