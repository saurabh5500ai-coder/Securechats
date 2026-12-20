import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { ContactPicker } from '../components/ContactPicker';
import { api } from '../lib/api';
import { colors } from '../lib/theme';
import { EXPIRY_OPTIONS, type ConversationDetail, type ExpiryMode } from '../lib/types';

export default function NewGroupScreen() {
  const [name, setName] = useState('');
  const [expiry, setExpiry] = useState<ExpiryMode>('24h');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const ready = name.trim().length > 0 && selected.size > 0 && !busy;

  const create = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const conv = await api<ConversationDetail>('POST', '/conversations/group', {
        name: name.trim(),
        memberIds: [...selected],
        expiryMode: expiry,
      });
      router.dismiss();
      router.push(`/chat/${conv.id}`);
    } catch (e: any) {
      Alert.alert('Could not create group', e.message);
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable onPress={() => router.dismiss()} hitSlop={8}>
              <Text style={styles.headerBtn}>Cancel</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={create} disabled={!ready} hitSlop={8}>
              <Text style={[styles.headerBtn, { fontWeight: '600', opacity: ready ? 1 : 0.4 }]}>Create</Text>
            </Pressable>
          ),
        }}
      />
      <ContactPicker
        selected={selected}
        onToggle={toggle}
        header={
          <View style={styles.top}>
            <TextInput style={styles.name} placeholder="Group name" value={name} onChangeText={setName} maxLength={80} />
            <Text style={styles.label}>Messages disappear</Text>
            <View style={styles.chips}>
              {EXPIRY_OPTIONS.map((o) => (
                <Pressable key={o.value} onPress={() => setExpiry(o.value)} style={[styles.chip, expiry === o.value && styles.chipOn]}>
                  <Text style={[styles.chipText, expiry === o.value && { color: '#fff' }]}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Members ({selected.size})</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  headerBtn: { color: colors.primary, fontSize: 16 },
  top: { padding: 12 },
  name: { backgroundColor: colors.card, borderRadius: 10, padding: 12, fontSize: 17 },
  label: { color: colors.muted, fontSize: 13, marginTop: 16, marginBottom: 6, textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 13 },
});
