import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { PinPad } from '../components/PinPad';
import { api, ApiError } from '../lib/api';
import { startRealtime } from '../lib/auth';
import { useSession } from '../lib/store';
import { colors } from '../lib/theme';

type Step = 'current' | 'new' | 'confirm';

export default function ChangePinScreen() {
  const forced = useSession((s) => s.mustChangePin);
  const [step, setStep] = useState<Step>(forced ? 'new' : 'current');
  const [value, setValue] = useState('');
  const [current, setCurrent] = useState('');
  const [first, setFirst] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const title = {
    current: 'Enter your current PIN',
    new: forced ? 'Create your own 6-digit PIN' : 'Enter a new 6-digit PIN',
    confirm: 'Enter the new PIN again',
  }[step];

  const submit = async (v: string) => {
    if (v.length !== 6) return setError('PIN must be 6 digits');
    setError('');
    setValue('');
    if (step === 'current') {
      setCurrent(v);
      setStep('new');
      return;
    }
    if (step === 'new') {
      setFirst(v);
      setStep('confirm');
      return;
    }
    if (v !== first) {
      setError("PINs didn't match. Try again.");
      setStep('new');
      return;
    }
    setBusy(true);
    try {
      await api('POST', '/auth/change-pin', { newPin: v, ...(forced ? {} : { currentPin: current }) });
      if (forced) {
        useSession.getState().setSession({ mustChangePin: false });
        startRealtime();
        router.replace('/chats');
      } else {
        router.back();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
      setStep(forced ? 'new' : err instanceof ApiError && err.code === 'wrong_current_pin' ? 'current' : 'new');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: forced ? 'Set your PIN' : 'Change PIN', headerBackVisible: !forced }} />
      <Text style={styles.title}>{title}</Text>
      {forced && step === 'new' ? (
        <Text style={styles.hint}>Your temporary PIN only works once. Avoid simple patterns like 123456.</Text>
      ) : null}
      <View style={styles.status}>
        {busy ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.error}>{error}</Text>}
      </View>
      <PinPad value={value} onChange={setValue} onSubmit={submit} disabled={busy} allowShortSubmit={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', paddingBottom: 40 },
  title: { fontSize: 20, fontWeight: '600', textAlign: 'center', color: colors.text },
  hint: { color: colors.muted, textAlign: 'center', marginTop: 8, paddingHorizontal: 40 },
  status: { height: 24, marginTop: 8, alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.danger, textAlign: 'center' },
});
