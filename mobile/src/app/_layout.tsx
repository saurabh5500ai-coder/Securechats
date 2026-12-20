import { useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform, StyleSheet, Text, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ScreenCapture from 'expo-screen-capture';
import * as Notifications from 'expo-notifications';
import { lock } from '../lib/auth';
import { session } from '../lib/store';
import { isPickerOpen } from '../lib/applock';
import { APP_NAME, LOCK_AFTER_MS } from '../lib/config';
import { colors } from '../lib/theme';

export default function RootLayout() {
  const [appState, setAppState] = useState<AppStateStatus>((AppState.currentState as AppStateStatus) ?? 'active');
  const backgroundedAt = useRef<number | null>(null);

  // Block screenshots / screen recording, and hide content in the app switcher.
  useEffect(() => {
    ScreenCapture.preventScreenCaptureAsync().catch(() => undefined);
    if (Platform.OS === 'ios') ScreenCapture.enableAppSwitcherProtectionAsync(0.9).catch(() => undefined);
  }, []);

  // Auto-lock after the app has been in the background for a while.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setAppState(next);
      if (next === 'background') {
        backgroundedAt.current = Date.now();
      } else if (next === 'active' && backgroundedAt.current !== null) {
        const away = Date.now() - backgroundedAt.current;
        backgroundedAt.current = null;
        const s = session();
        if ((s.token || s.decoy) && away >= LOCK_AFTER_MS && !isPickerOpen()) lock();
      }
    });
    return () => sub.remove();
  }, []);

  // Tapping a notification opens the conversation (after unlocking, if needed).
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const id = (resp.notification.request.content.data as any)?.conversationId;
      if (id && session().token) router.push(`/chat/${id}`);
    });
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTintColor: colors.primary,
          headerTitleStyle: { color: colors.text },
          contentStyle: { backgroundColor: colors.bg },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="change-pin" options={{ title: 'Set your PIN', headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="chat/[id]" options={{ title: '' }} />
        <Stack.Screen name="chat-info/[id]" options={{ title: 'Chat info' }} />
        <Stack.Screen name="new-group" options={{ title: 'New group', presentation: 'modal' }} />
        <Stack.Screen name="disguise" options={{ title: 'App icon & name' }} />
        <Stack.Screen name="add-members/[id]" options={{ title: 'Add people', presentation: 'modal' }} />
      </Stack>
      {appState !== 'active' && (
        // Privacy cover while the app is inactive/backgrounded.
        <View style={[StyleSheet.absoluteFill, styles.cover]} pointerEvents="none">
          <Text style={styles.coverText}>{APP_NAME}</Text>
        </View>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  cover: { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  coverText: { fontSize: 22, fontWeight: '600', color: colors.muted },
});
