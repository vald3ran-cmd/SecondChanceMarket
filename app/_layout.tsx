import React, { useEffect, useRef } from 'react';
import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/auth';
import { ActivityProvider } from '../src/activity';
import { LanguageProvider } from '../src/i18n/LanguageContext';
import { COLORS } from '../src/theme';

// Tapping a notification opens the right screen.
function NotificationRouter() {
  const router = useRouter();
  const { loading } = useAuth();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;  // wait for the session, or the home redirect would cover the chat
    function open(response: Notifications.NotificationResponse | null) {
      if (!response || handled.current === response.notification.request.identifier) return;
      handled.current = response.notification.request.identifier;
      const data: any = response.notification.request.content.data;
      if (!data) return;
      if (data.type === 'offer') router.push('/offers');
      else if (data.chat_id) router.push(`/chat/${data.chat_id}`);
      else if (data.type === 'earnings') router.push('/earnings');
      else if (data.type === 'transaction') router.push('/(tabs)/chats');
    }
    // App opened from a notification while closed
    const timer = setTimeout(() => {
      Notifications.getLastNotificationResponseAsync()
        .then(r => open(r))
        .catch(() => {});
    }, 600);
    const sub = Notifications.addNotificationResponseReceivedListener(r => open(r));
    return () => { clearTimeout(timer); sub.remove(); };
  }, [router, loading]);
  return null;
}

// "Torna all'app" on our web pages opens a secondchancemarket:// link. On iOS the in-app browser
// stays on top of the app when that happens: close it, otherwise the button seems to do nothing.
function InAppBrowserCloser() {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subscription = Linking.addEventListener('url', () => {
      Promise.resolve(WebBrowser.dismissBrowser()).catch(() => {});
    });
    return () => subscription.remove();
  }, []);
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <AuthProvider>
          <ActivityProvider>
            <StatusBar style="dark" />
            <NotificationRouter />
            <InAppBrowserCloser />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: COLORS.bg.primary },
                animation: 'slide_from_right',
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="register" />
              <Stack.Screen name="reset-password" />
              <Stack.Screen name="privacy" />
              <Stack.Screen name="rules" />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="listing/[id]" />
              <Stack.Screen name="listing/edit" />
              <Stack.Screen name="listing/my-listings" />
              <Stack.Screen name="admin" />
              <Stack.Screen name="payment-success" />
              <Stack.Screen name="payment-cancel" />
              <Stack.Screen name="earnings" />
              <Stack.Screen name="offers" />
              <Stack.Screen name="blocked" />
              <Stack.Screen name="seller/[id]" />
              <Stack.Screen name="report" />
              <Stack.Screen name="chat/[id]" />
            </Stack>
          </ActivityProvider>
        </AuthProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}