import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ContactPicker } from '../../components/ContactPicker';
import { api } from '../../lib/api';
import { colors } from '../../lib/theme';
import type { ConversationDetail } from '../../lib/types';

export default function AddMembersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [existing, setExisting] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ConversationDetail>('GET', `/conversations/${id}`)
      .then((c) => setExisting(c.members.map((m) => m.id)))
      .catch(() => router.back());
  }, [id]);

  const toggle = (uid: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(uid) ? next.delete(uid) : next.add(uid);
      return next;
    });

  const add = async () => {
    if (!selected.size || busy) return;
    setBusy(true);
    try {
      await api('POST', `/conversations/${id}/members`, { userIds: [...selected] });
      router.back();
    } catch (e: any) {
      Alert.alert('Could not add', e.message);
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <Text style={styles.btn}>Cancel</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={add} disabled={!selected.size || busy} hitSlop={8}>
              <Text style={[styles.btn, { fontWeight: '600', opacity: selected.size ? 1 : 0.4 }]}>Add</Text>
            </Pressable>
          ),
        }}
      />
      <ContactPicker exclude={existing} selected={selected} onToggle={toggle} />
    </View>
  );
}

const styles = StyleSheet.create({ btn: { color: colors.primary, fontSize: 16 } });
