import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { PinPad } from '../components/PinPad';
import { describeLoginError, login } from '../lib/auth';
import { getRemembered } from '../lib/secure';
import { APP_NAME } from '../lib/config';
import { colors } from '../lib/theme';

export default function LoginScreen() {
  const [rememberedPhone, setRememberedPhone] = useState<string | null | undefined>(undefined);
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getRemembered().then((r) => setRememberedPhone(r.phone));
  }, []);

  const submit = useCallback(
    async (code: string) => {
      if (busy) return;
      if (!rememberedPhone && phone.trim().length < 7) {
        setError('Enter your mobile number first');
        setPin('');
        return;
      }
      setBusy(true);
      setError('');
      try {
        const result = await login(rememberedPhone ? '' : phone.trim(), code);
        // Same transition for every successful outcome — nothing on screen differs.
        router.replace(result === 'change_pin' ? '/change-pin' : '/chats');
      } catch (err) {
        setError(describeLoginError(err));
      } finally {
        setPin('');
        setBusy(false);
      }
    },
    [busy, phone, rememberedPhone],
  );

  if (rememberedPhone === undefined) return <View style={styles.root} />;

  const masked = rememberedPhone ? `•••• ${rememberedPhone.slice(-4)}` : null;

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.inner}>
        <View style={styles.header}>
          <Image source={require('../../assets/icon.png')} style={styles.logo} />
          <Text style={styles.title}>{APP_NAME}</Text>
          {masked ? (
            <Text style={styles.subtitle}>Enter your PIN · {masked}</Text>
          ) : (
            <>
              <Text style={styles.subtitle}>Sign in with the details from your administrator</Text>
              <TextInput
                style={styles.phone}
                value={phone}
                onChangeText={setPhone}
                placeholder="Mobile number, e.g. +919876543210"
                keyboardType="phone-pad"
                autoComplete="off"
                textContentType="none"
                importantForAutofill="no"
              />
            </>
          )}
        </View>
        <View style={styles.status}>
          {busy ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.error}>{error}</Text>}
        </View>
        <PinPad value={pin} onChange={setPin} onSubmit={submit} disabled={busy} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, justifyContent: 'center', paddingBottom: 24 },
  header: { alignItems: 'center', paddingHorizontal: 32 },
  logo: { width: 64, height: 64, borderRadius: 16, marginBottom: 12 },
  title: { fontSize: 26, fontWeight: '700', color: colors.text },
  subtitle: { marginTop: 6, color: colors.muted, fontSize: 15, textAlign: 'center' },
  phone: {
    marginTop: 18,
    alignSelf: 'stretch',
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    borderWidth: 1,
    borderColor: colors.line,
  },
  status: { height: 24, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center', paddingHorizontal: 24 },
});
