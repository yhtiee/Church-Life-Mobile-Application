import React, { type ReactNode } from 'react';
import { Modal, Platform, StyleSheet, Text, View, Dimensions } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { Button } from './Button';

export interface CustomAlertProps {
  visible: boolean;
  title: string;
  message: string;
  type: 'success' | 'error';
  buttonLabel?: string;
  onPress: () => void;
  secondaryButtonLabel?: string;
  onSecondaryPress?: () => void;
}

const { width } = Dimensions.get('window');

/**
 * Where the alert is drawn, per platform.
 *
 * iOS: a React Native <Modal> is a UIKit view-controller presentation. Most
 * screens in this app are themselves native modal sheets, and two UIKit
 * presentations that overlap (an alert opening while a sheet or another Modal
 * is still animating) can leave an invisible layer that swallows every touch
 * until the app is killed. FullWindowOverlay instead draws the alert in the
 * key window above everything, with no presentation involved. It is mounted
 * only while the alert is showing, because a sheet presented after it mounts
 * would be stacked on top of it.
 *
 * Android: <Modal> is a Dialog and does not have that problem, so it stays.
 */
function AlertHost({
  visible,
  onBackPress,
  children,
}: {
  visible: boolean;
  onBackPress: () => void;
  children: ReactNode;
}) {
  if (Platform.OS === 'ios') {
    if (!visible) return null;
    return <FullWindowOverlay>{children}</FullWindowOverlay>;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onBackPress}
    >
      {children}
    </Modal>
  );
}

export function CustomAlert({
  visible,
  title,
  message,
  type,
  buttonLabel = 'OK',
  onPress,
  secondaryButtonLabel,
  onSecondaryPress,
}: CustomAlertProps) {
  const { colors, typography, radius } = useTheme();

  // The Android back button cancels when there is a cancel button, and is
  // otherwise ignored so it cannot skip past the alert's only action.
  const handleBackPress = () => {
    if (secondaryButtonLabel && onSecondaryPress) onSecondaryPress();
  };

  const config =
    type === 'success'
      ? {
          icon: 'checkmark-circle' as const,
          iconColor: colors.success || '#2E7D32',
          iconBg: colors.successBg || '#E8F5E9',
        }
      : {
          icon: 'alert-circle' as const,
          iconColor: colors.danger || '#C62828',
          iconBg: colors.dangerBg || '#FFEBEE',
        };

  return (
    <AlertHost visible={visible} onBackPress={handleBackPress}>
      <View style={styles.backdrop} accessibilityViewIsModal>
        <Animated.View
          entering={FadeIn.duration(180)}
          style={[styles.backdropBg, { backgroundColor: 'rgba(0,0,0,0.5)' }]}
        />

        <Animated.View
          entering={FadeIn.duration(180)}
          style={[
            styles.alertBox,
            {
              backgroundColor: colors.surface,
              borderRadius: radius.xl,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={[styles.iconCircle, { backgroundColor: config.iconBg }]}>
            <Ionicons name={config.icon} size={42} color={config.iconColor} />
          </View>

          <Text style={[styles.title, { color: colors.text, fontFamily: typography.fontFamily.extraBold }]}>
            {title}
          </Text>

          <Text style={[styles.message, { color: colors.textSecondary, fontFamily: typography.fontFamily.regular }]}>
            {message}
          </Text>

          <View style={[styles.actionsRow, secondaryButtonLabel ? styles.actionsRowMulti : null]}>
            {secondaryButtonLabel && (
              <Button
                label={secondaryButtonLabel}
                onPress={onSecondaryPress || (() => {})}
                variant="ghost"
                size="md"
                style={styles.actionBtn}
              />
            )}
            <Button
              label={buttonLabel}
              onPress={onPress}
              variant={type === 'success' ? 'primary' : 'danger'}
              size="md"
              style={styles.actionBtn}
            />
          </View>
        </Animated.View>
      </View>
    </AlertHost>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  backdropBg: {
    ...StyleSheet.absoluteFill,
  },
  alertBox: {
    width: Math.min(width - 48, 340),
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 20,
    textAlign: 'center',
    marginBottom: 10,
    letterSpacing: -0.3,
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
    paddingHorizontal: 8,
  },
  actionsRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  actionsRowMulti: {
    justifyContent: 'space-between',
  },
  actionBtn: {
    flex: 1,
  },
});
