import React, { useState } from 'react';
import { Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { useAlert } from '@/context/FeedbackContext';

/**
 * Permanently deletes the signed-in account, after one explicit confirmation.
 *
 * Required by both app stores for any app that lets people create an account.
 * The confirmation spells out what is removed and what the parish keeps,
 * because Apple asks that the consequences of deletion be clear.
 */
export function DeleteAccountButton() {
  const { colors, typography } = useTheme();
  const { deleteAccount } = useAuth();
  const { showAlert } = useAlert();
  const [deleting, setDeleting] = useState(false);

  const runDeletion = async () => {
    setDeleting(true);
    const result = await deleteAccount();
    setDeleting(false);

    // On success the user is signed out and routed to the welcome screen, so
    // there is nothing further to show here.
    if (!result.success) {
      showAlert({
        title: 'Could not delete account',
        message: result.error ?? 'Something went wrong. Please try again.',
        type: 'error',
      });
    }
  };

  const confirm = () => {
    showAlert({
      title: 'Delete your account?',
      message:
        'This permanently removes your profile, group memberships, messages and notifications, and signs you out. ' +
        'It cannot be undone.\n\n' +
        'Your parish keeps its records of donations, pledges and Mass bookings, but they will no longer show your name.',
      type: 'error',
      buttonLabel: 'Delete my account',
      onPress: runDeletion,
      secondaryButtonLabel: 'Cancel',
    });
  };

  return (
    <TouchableOpacity
      onPress={confirm}
      disabled={deleting}
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel="Delete account"
    >
      {deleting ? (
        <ActivityIndicator size="small" color={colors.danger} />
      ) : (
        <Text style={{ fontSize: 13, fontFamily: typography.fontFamily.medium, color: colors.danger }}>
          Delete Account
        </Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    marginTop: 4,
    minHeight: 48,
  },
});
