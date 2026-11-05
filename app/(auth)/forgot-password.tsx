/**
 * Forgot password: email → 6-digit code → new password → done.
 *
 * One route with steps rather than three, so the email and the cooldown live
 * in one place. The code is emailed by the auth-email Edge Function.
 *
 * Verifying the code signs the person in. AuthContext's `passwordRecovery`
 * flag keeps the root layout from routing them into the app until the new
 * password is saved; leaving at that point signs them back out.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput,
  KeyboardAvoidingView, Platform, Pressable,
} from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeIn, ZoomIn } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/FeedbackContext';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Button } from '@/components/ui/Button';

type Step = 'email' | 'code' | 'password' | 'done';

const CODE_LENGTH = 6;
/** Supabase refuses a second recovery email to one address inside 60 seconds. */
const RESEND_SECONDS = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordScreen() {
  const { colors, typography, radius } = useTheme();
  const router = useRouter();
  const navigation = useNavigation();
  const showToast = useToast();
  const {
    requestPasswordReset, verifyRecoveryCode, completePasswordRecovery,
    finishPasswordRecovery, cancelPasswordRecovery,
  } = useAuth();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const codeRef = useRef<TextInput>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Once the code is accepted the person is signed in. Leaving before a new
  // password is saved must sign them out again, not drop them into the app.
  useEffect(() => {
    if (step !== 'password') return;
    const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
      e.preventDefault();
      cancelPasswordRecovery().finally(() => navigation.dispatch(e.data.action));
    });
    return unsubscribe;
  }, [step, navigation, cancelPasswordRecovery]);

  const normalisedEmail = email.trim().toLowerCase();

  const sendCode = async () => {
    if (!EMAIL_PATTERN.test(normalisedEmail)) {
      setError('Enter the email address you use to sign in.');
      return;
    }
    setLoading(true);
    setError('');
    const result = await requestPasswordReset(normalisedEmail);
    setLoading(false);
    if (!result.success) {
      setError(result.error ?? 'We could not send the code.');
      return;
    }
    setCode('');
    setCooldown(RESEND_SECONDS);
    setStep('code');
    setTimeout(() => codeRef.current?.focus(), 350);
  };

  const submitCode = async (value = code) => {
    if (value.length !== CODE_LENGTH || loading) return;
    setLoading(true);
    setError('');
    const result = await verifyRecoveryCode(normalisedEmail, value);
    setLoading(false);
    if (!result.success) {
      setError(result.error ?? 'That code could not be verified.');
      setCode('');
      codeRef.current?.focus();
      return;
    }
    setStep('password');
  };

  const onCodeChange = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (error) setError('');
    if (digits.length === CODE_LENGTH) submitCode(digits);
  };

  const savePassword = async () => {
    if (password.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    const result = await completePasswordRecovery(password);
    setLoading(false);
    if (!result.success) {
      setError(result.error ?? 'Your password could not be updated.');
      return;
    }
    setStep('done');
  };

  const strength = getPasswordStrength(password, colors);

  const goBack = () => {
    setError('');
    if (step === 'code') setStep('email');
    else router.back();
  };

  const header = {
    email: { icon: 'key-outline', title: 'Forgot your password?', body: "Enter the email you use to sign in and we'll send you a 6-digit code to reset it." },
    code: { icon: 'mail-open-outline', title: 'Check your email', body: `If an account exists for ${normalisedEmail}, we've sent it a 6-digit code. It expires in 15 minutes.` },
    password: { icon: 'lock-closed-outline', title: 'Choose a new password', body: 'Use at least 8 characters, with a mix of letters and numbers.' },
    done: { icon: 'shield-checkmark', title: 'Password updated', body: '' },
  }[step];

  if (step === 'done') {
    return (
      <ScreenWrapper edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.doneWrap}>
          <Animated.View entering={ZoomIn.springify().damping(12)} style={[styles.doneCircle, { backgroundColor: colors.successBg }]}>
            <Ionicons name="shield-checkmark" size={56} color={colors.success} />
          </Animated.View>
          <Text style={[styles.title, { color: colors.text, fontFamily: typography.fontFamily.extraBold, textAlign: 'center', marginTop: 24 }]}>
            Password updated
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary, fontFamily: typography.fontFamily.regular, textAlign: 'center' }]}>
            {"You're signed in with your new password. We've emailed you a confirmation for your records."}
          </Text>
          <Button
            label="Continue to Church Life"
            onPress={() => {
              showToast('Password updated', 'success');
              finishPasswordRecovery();
            }}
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
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
        >
          <TouchableOpacity
            onPress={goBack}
            style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={20} color={colors.text} />
          </TouchableOpacity>

          <Animated.View key={step} entering={FadeInDown.duration(380)}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name={header.icon as any} size={30} color={colors.primary} />
            </View>
            <Text style={[styles.title, { color: colors.text, fontFamily: typography.fontFamily.extraBold }]}>{header.title}</Text>
            <Text style={[styles.body, { color: colors.textSecondary, fontFamily: typography.fontFamily.regular }]}>{header.body}</Text>

            {step === 'email' && (
              <View style={{ marginTop: 28 }}>
                <Label label="Email Address" required />
                <Input
                  placeholder="you@example.com"
                  value={email}
                  onChangeText={(t) => { setEmail(t); if (error) setError(''); }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  textContentType="emailAddress"
                  leftIcon="mail-outline"
                  returnKeyType="send"
                  onSubmitEditing={sendCode}
                  error={error || undefined}
                  autoFocus
                />
                <Button label="Send reset code" onPress={sendCode} loading={loading} fullWidth size="lg" style={{ marginTop: 8 }} />
              </View>
            )}

            {step === 'code' && (
              <View style={{ marginTop: 28 }}>
                <Pressable onPress={() => codeRef.current?.focus()} style={styles.codeRow} accessibilityLabel="Enter the 6-digit code">
                  {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                    const active = i === Math.min(code.length, CODE_LENGTH - 1);
                    return (
                      <View
                        key={i}
                        style={[
                          styles.codeBox,
                          {
                            borderRadius: radius.md,
                            backgroundColor: colors.surface,
                            borderColor: error ? colors.danger : active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 24, fontFamily: typography.fontFamily.bold, color: colors.text }}>
                          {code[i] ?? ''}
                        </Text>
                      </View>
                    );
                  })}
                  {/* One real input under the boxes, so paste and SMS/email autofill work. */}
                  <TextInput
                    ref={codeRef}
                    value={code}
                    onChangeText={onCodeChange}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                    maxLength={CODE_LENGTH}
                    caretHidden
                    style={styles.hiddenInput}
                    editable={!loading}
                  />
                </Pressable>

                {!!error && (
                  <Animated.Text entering={FadeIn} style={{ color: colors.danger, fontFamily: typography.fontFamily.regular, fontSize: 13, marginTop: 12, textAlign: 'center' }}>
                    {error}
                  </Animated.Text>
                )}

                <Button
                  label="Verify code"
                  onPress={() => submitCode()}
                  loading={loading}
                  disabled={code.length !== CODE_LENGTH}
                  fullWidth
                  size="lg"
                  style={{ marginTop: 24 }}
                />

                <View style={styles.resendRow}>
                  <Text style={{ color: colors.textSecondary, fontFamily: typography.fontFamily.regular, fontSize: 14 }}>
                    {"Didn't get it? "}
                  </Text>
                  {cooldown > 0 ? (
                    <Text style={{ color: colors.textMuted, fontFamily: typography.fontFamily.medium, fontSize: 14 }}>
                      Resend in {cooldown}s
                    </Text>
                  ) : (
                    <TouchableOpacity onPress={sendCode} disabled={loading}>
                      <Text style={{ color: colors.primary, fontFamily: typography.fontFamily.semiBold, fontSize: 14 }}>Resend code</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <Text style={{ color: colors.textMuted, fontFamily: typography.fontFamily.regular, fontSize: 12, textAlign: 'center', marginTop: 8 }}>
                  Check your spam folder too. The email comes from no-reply@churchlife.live.
                </Text>
              </View>
            )}

            {step === 'password' && (
              <View style={{ marginTop: 28 }}>
                <Label label="New Password" required />
                <Input
                  placeholder="At least 8 characters"
                  value={password}
                  onChangeText={(t) => { setPassword(t); if (error) setError(''); }}
                  isPassword
                  leftIcon="lock-closed-outline"
                  textContentType="newPassword"
                  autoComplete="password-new"
                  autoFocus
                />
                {!!password && (
                  <View style={styles.strengthRow}>
                    {[1, 2, 3, 4].map((n) => (
                      <View
                        key={n}
                        style={[styles.strengthBar, { backgroundColor: n <= strength.score ? strength.color : colors.border }]}
                      />
                    ))}
                    <Text style={{ fontSize: 12, fontFamily: typography.fontFamily.medium, color: strength.color, marginLeft: 8, width: 48 }}>
                      {strength.label}
                    </Text>
                  </View>
                )}
                <Label label="Confirm New Password" required />
                <Input
                  placeholder="Type it again"
                  value={confirm}
                  onChangeText={(t) => { setConfirm(t); if (error) setError(''); }}
                  isPassword
                  leftIcon="lock-closed-outline"
                  textContentType="newPassword"
                  returnKeyType="done"
                  onSubmitEditing={savePassword}
                  error={error || (confirm && confirm !== password ? 'The passwords do not match.' : undefined)}
                />
                <Button
                  label="Save new password"
                  onPress={savePassword}
                  loading={loading}
                  disabled={password.length < 8 || password !== confirm}
                  fullWidth
                  size="lg"
                  style={{ marginTop: 8 }}
                />
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
}

function getPasswordStrength(pass: string, colors: { danger: string; accent: string; success: string }) {
  if (!pass) return { score: 0, label: '', color: 'transparent' };
  let score = 0;
  if (pass.length >= 8) score += 1;
  if (/[0-9]/.test(pass)) score += 1;
  if (/[A-Z]/.test(pass)) score += 1;
  if (/[^A-Za-z0-9]/.test(pass)) score += 1;
  if (score <= 1) return { score, label: 'Weak', color: colors.danger };
  if (score === 2) return { score, label: 'Fair', color: '#FB8C00' };
  if (score === 3) return { score, label: 'Good', color: colors.accent };
  return { score, label: 'Strong', color: colors.success };
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 40, flexGrow: 1 },
  backBtn: {
    width: 40, height: 40, borderRadius: 20, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center', marginBottom: 28,
  },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  title: { fontSize: 26, letterSpacing: -0.4 },
  body: { fontSize: 15, lineHeight: 23, marginTop: 8 },
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  codeBox: { flex: 1, aspectRatio: 0.86, maxWidth: 56, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  hiddenInput: { ...StyleSheet.absoluteFill, opacity: 0.011, color: 'transparent' },
  resendRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 22 },
  strengthRow: { flexDirection: 'row', alignItems: 'center', marginTop: -6, marginBottom: 16, marginHorizontal: 2 },
  strengthBar: { flex: 1, height: 4, borderRadius: 2, marginRight: 4 },
  doneWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  doneCircle: { width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center' },
});
