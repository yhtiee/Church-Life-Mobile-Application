import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';

interface Props {
  /** Distance from the bottom of the screen, so the button clears the tab bar. */
  bottom: number;
  /** Distance from the right edge, lined up with the tab bar's edge. */
  right: number;
}

export const ASK_CHAT_BUTTON_SIZE = 56;

/**
 * The floating button that opens the AI chat (Magisterium) from the member
 * tabs. Rendered by the tabs layout above the floating tab bar.
 */
export function AskChatButton({ bottom, right }: Props) {
  const { colors } = useTheme();
  const router = useRouter();

  const open = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push('/(modals)/ask');
  };

  return (
    <Animated.View
      entering={ZoomIn.duration(220)}
      exiting={ZoomOut.duration(160)}
      style={[styles.wrap, { bottom, right }]}
    >
      <TouchableOpacity
        onPress={open}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Ask a question about the faith"
        accessibilityHint="Opens the AI chat"
        style={[styles.button, { backgroundColor: colors.primary, shadowColor: colors.primary }]}
      >
        <Ionicons name="chatbubble-ellipses" size={24} color="#FFFFFF" />
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
  },
  button: {
    width: ASK_CHAT_BUTTON_SIZE,
    height: ASK_CHAT_BUTTON_SIZE,
    borderRadius: ASK_CHAT_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
});
