import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { supaBaseClient } from '../client';

/**
 * Decides what happens to a push that lands while the app is open.
 *
 * Without a handler expo-notifications shows nothing in the foreground, so a
 * member using the app would never see an arriving notification. Safe to call
 * more than once; the last handler wins.
 */
export async function configureNotificationHandler() {
  if (isRunningInExpoGo()) return;

  try {
    const Notifications = await import('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (err) {
    console.warn('Could not configure the notification handler:', err);
  }
}

/**
 * Runs `onTap` when someone opens the app by tapping a notification, including
 * when the app was closed at the time. Returns a function that stops listening.
 */
export async function addNotificationTapListener(
  onTap: (data: Record<string, unknown>) => void
): Promise<() => void> {
  if (isRunningInExpoGo()) return () => {};

  try {
    const Notifications = await import('expo-notifications');

    // A tap that launched the app is already waiting here rather than arriving
    // through the listener.
    const initial = await Notifications.getLastNotificationResponseAsync();
    if (initial) {
      onTap(initial.notification.request.content.data ?? {});
    }

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      onTap(response.notification.request.content.data ?? {});
    });

    return () => subscription.remove();
  } catch (err) {
    console.warn('Could not listen for notification taps:', err);
    return () => {};
  }
}

/**
 * Detaches this device from the account being signed out.
 *
 * Must run while the session is still valid, since row level security only
 * lets someone update their own profile. Without it the device keeps receiving
 * that account's notifications after logout.
 */
export async function clearPushToken(userId: string) {
  try {
    const { error } = await supaBaseClient
      .from('profiles')
      .update({ push_token: null })
      .eq('id', userId);

    if (error) console.error('Error clearing push token:', error.message);
  } catch (err) {
    console.error('Error clearing push token:', err);
  }
}

export async function registerForPushNotifications(userId: string) {
  // Expo Go dropped remote notifications in SDK 53. On Android, expo-notifications
  // throws while its module body is still evaluating, so a static import at the top
  // of this file would take down every screen that reaches AuthContext. Load it only
  // once we know we are in a build that can actually register a token.
  if (isRunningInExpoGo()) {
    console.log(
      'Skipping push notification registration: Expo Go does not support remote notifications. Use a development build.'
    );
    return;
  }

  try {
    const Notifications = await import('expo-notifications');

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.log('Permission not granted for push notifications.');
      return;
    }

    // Get the push token
    let token = '';
    try {
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      const tokenData = await Notifications.getExpoPushTokenAsync({ projectId });
      token = tokenData.data;
    } catch (tokenErr) {
      console.warn('Failed to get Expo push token:', tokenErr);
    }

    if (token) {
      const { error } = await supaBaseClient
        .from('profiles')
        .update({ push_token: token })
        .eq('id', userId);

      if (error) {
        console.error('Error saving push token to profiles:', error.message);
      }
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7A',
      });
    }
  } catch (err) {
    console.error('Error registering for push notifications:', err);
  }
}
