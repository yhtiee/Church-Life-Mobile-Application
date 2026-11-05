import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { supaBaseClient } from '@/lib/supabase/client';

export default function EditEmailScreen() {
  const { colors, typography, radius } = useTheme();
  const { user } = useAuth();
  const router = useRouter();

  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleUpdateEmail = async () => {
    if (!user?.email || !user?.id) return;
    setLoading(true);
    try {
      // 1. Re-authenticate user
      const { error: authError } = await supaBaseClient.auth.signInWithPassword({
        email: user.email,
        password: password,
      });
      if (authError) throw authError;

      // 2. Ask Supabase Auth to change it. This only sends the confirmation
      // email (built by the auth-email hook); nothing changes until the link
      // is followed. The profile is not touched here: a database trigger
      // (sync_profile_email) copies the address across once it is confirmed,
      // so the app never shows or emails an address nobody has verified.
      const { error: updateAuthError } = await supaBaseClient.auth.updateUser(
        { email: newEmail.trim().toLowerCase() },
        { emailRedirectTo: 'https://churchlife.live' }
      );
      if (updateAuthError) throw updateAuthError;

      setSubmitted(true);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update email address');
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <ScreenWrapper edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.successWrapper}>
          <Animated.View 
            entering={ZoomIn.springify().damping(12)}
            style={[styles.successCircle, { backgroundColor: colors.successBg }]}
          >
            <Ionicons name="mail-unread" size={48} color={colors.success} />
          </Animated.View>
          <Text style={{ fontSize: 24, fontFamily: typography.fontFamily.extraBold, color: colors.text, marginTop: 24, textAlign: 'center' }}>
            Verification Sent!
          </Text>
          <Text style={{ fontSize: 15, fontFamily: typography.fontFamily.regular, color: colors.textSecondary, marginTop: 10, textAlign: 'center', lineHeight: 24, paddingHorizontal: 12 }}>
            {`We’ve sent a confirmation link to `}<Text style={{ fontFamily: typography.fontFamily.bold, color: colors.primary }}>{newEmail}</Text>{`. For your security we've also asked your current address to approve it. Your sign-in email changes once the change is confirmed.`}
          </Text>
          <Button
            label="Back to Profile"
            onPress={() => router.back()}
            fullWidth
            size="lg"
            style={{ marginTop: 32 }}
          />
        </View>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader title="Edit Email" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
        style={{ flex: 1 }}
      >
        <ScrollView 
          contentContainerStyle={styles.scroll} 
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets={true}
          keyboardShouldPersistTaps="handled"
        >
        
        <Animated.View 
          entering={FadeInDown.duration(400)}
          style={[styles.infoBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.border, borderRadius: radius.lg }]}
        >
          <Text style={{ fontSize: 12, fontFamily: typography.fontFamily.bold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.8 }}>
            Current Email
          </Text>
          <Text style={{ fontSize: 16, fontFamily: typography.fontFamily.bold, color: colors.text, marginTop: 6 }}>
            {user?.email ?? 'Not set'}
          </Text>
        </Animated.View>

        <View style={styles.form}>
          <Animated.View entering={FadeInDown.delay(100).duration(450)}>
            <View>
              <Label label="New Email Address" required />
              <Input
                placeholder="e.g., your.name@example.com"
                value={newEmail}
                onChangeText={setNewEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(180).duration(450)}>
            <View>
              <Label label="Current Password" required />
              <Input
                placeholder="Enter password to verify"
                value={password}
                onChangeText={setPassword}
                isPassword
              />
            </View>
          </Animated.View>
        </View>

        <Animated.View entering={FadeInDown.delay(260).duration(450)} style={styles.actions}>
          <Button
            label="Update Email"
            onPress={handleUpdateEmail}
            loading={loading}
            fullWidth
            size="lg"
            disabled={!newEmail || !password || loading}
            style={{ marginBottom: 12 }}
          />
          <Button
            label="Cancel"
            onPress={() => router.back()}
            variant="ghost"
            fullWidth
            size="md"
            disabled={loading}
          />
        </Animated.View>

      </ScrollView>
    </KeyboardAvoidingView>
  </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 48 },
  infoBox: { padding: 16, borderWidth: 1, marginBottom: 24 },
  form: { gap: 4, marginBottom: 24 },
  actions: { marginTop: 'auto' },
  successWrapper: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  successCircle: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
});
