import React, { createContext, useContext, useState, ReactNode, useCallback, useRef } from 'react';
import { Platform } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { Toast, ToastProps } from '@/components/ui/Toast';
import { CustomAlert } from '@/components/ui/CustomAlert';

interface AlertOptions {
  title: string;
  message: string;
  type: 'success' | 'error';
  buttonLabel?: string;
  onPress?: () => void;
  secondaryButtonLabel?: string;
  onSecondaryPress?: () => void;
}

interface FeedbackContextType {
  showToast: (message: string, type: 'success' | 'error' | 'info') => void;
  showAlert: (options: AlertOptions) => void;
  hideAlert: () => void;
}

const FeedbackContext = createContext<FeedbackContextType | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Omit<ToastProps, 'onDismiss'>[]>([]);
  const [alertConfig, setAlertConfig] = useState<AlertOptions & { visible: boolean }>({
    visible: false,
    title: '',
    message: '',
    type: 'success',
  });

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
  }, []);

  const handleDismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Set once a button of the current alert has been pressed, so a quick double
  // tap cannot run its action twice (e.g. two router.back() calls).
  const alertHandledRef = useRef(false);

  const showAlert = useCallback((options: AlertOptions) => {
    alertHandledRef.current = false;
    setAlertConfig({
      visible: true,
      ...options,
    });
  }, []);

  const hideAlert = useCallback(() => {
    setAlertConfig((prev) => ({ ...prev, visible: false }));
  }, []);

  // The button's action runs on the next frame, once the alert is gone.
  // Actions often navigate or open a Modal; starting that while the alert is
  // still on screen overlaps two transitions, which is what froze iOS.
  const runAfterHide = useCallback(
    (action?: () => void) => {
      if (alertHandledRef.current) return;
      alertHandledRef.current = true;
      hideAlert();
      if (action) requestAnimationFrame(() => action());
    },
    [hideAlert]
  );

  const handleAlertConfirm = useCallback(() => {
    runAfterHide(alertConfig.onPress);
  }, [alertConfig.onPress, runAfterHide]);

  const handleAlertSecondary = useCallback(() => {
    runAfterHide(alertConfig.onSecondaryPress);
  }, [alertConfig.onSecondaryPress, runAfterHide]);

  const toastViews = toasts.map((toast) => (
    <Toast
      key={toast.id}
      id={toast.id}
      message={toast.message}
      type={toast.type}
      onDismiss={handleDismissToast}
    />
  ));

  return (
    <FeedbackContext.Provider value={{ showToast, showAlert, hideAlert }}>
      {children}
      {/* Toasts. On iOS they sit in a full-window overlay, otherwise they
          are drawn underneath any native modal screen and never seen. The
          overlay is mounted only while a toast is showing and lets every touch
          outside the toast through. */}
      {toasts.length > 0 &&
        (Platform.OS === 'ios' ? <FullWindowOverlay>{toastViews}</FullWindowOverlay> : toastViews)}
      {/* Alert Overlay */}
      <CustomAlert
        visible={alertConfig.visible}
        title={alertConfig.title}
        message={alertConfig.message}
        type={alertConfig.type}
        buttonLabel={alertConfig.buttonLabel}
        onPress={handleAlertConfirm}
        secondaryButtonLabel={alertConfig.secondaryButtonLabel}
        onSecondaryPress={handleAlertSecondary}
      />
    </FeedbackContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useToast must be used within a FeedbackProvider');
  return ctx.showToast;
}

export function useAlert() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useAlert must be used within a FeedbackProvider');
  return {
    showAlert: ctx.showAlert,
    hideAlert: ctx.hideAlert,
  };
}
