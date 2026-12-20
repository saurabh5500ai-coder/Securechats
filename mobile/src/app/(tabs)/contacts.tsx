import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { Avatar } from '../../components/Avatar';
import { api } from '../../lib/api';
import { useSession } from '../../lib/store';
import { colors } from '../../lib/theme';
import type { Contact, ConversationDetail } from '../../lib/types';

export default function ContactsScreen() {
  const decoy = useSession((s) => s.decoy);
  const navigation = useNavigation();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [q, setQ] = useState('');
  const [opening, setOpening] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      navigation.setOptions({
        headerRight: () =>
          decoy ? null : (
            <Pressable onPress={() => router.push('/new-group')} hitSlop={10} style={{ marginRight: 16 }}>
              <Text style={{ color: colors.primary, fontSize: 16 }}>New group</Text>
            </Pressable>
          ),
      });
      if (!decoy) api<Contact[]>('GET', '/contacts').then(setContacts).catch(() => undefined);
    }, [decoy, navigation]),
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return contacts;
    return contacts.filter(
      (c) =>
        c.fullName.toLowerCase().includes(s) ||
        (c.designation ?? '').toLowerCase().includes(s) ||
        c.sharedOrganisations.some((o) => o.toLowerCase().includes(s)),
    );
  }, [contacts, q]);

  const open = async (c: Contact) => {
    if (opening) return;
    setOpening(c.id);
    try {
      const conv = await api<ConversationDetail>('POST', '/conversations/direct', { userId: c.id });
      router.push(`/chat/${conv.id}`);
    } catch (e: any) {
      Alert.alert('Unable to open chat', e.message);
    } finally {
      setOpening(null);
    }
  };

  return (
    <FlatList
      data={filtered}
      keyExtractor={(c) => c.id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <TextInput
          style={styles.search}
          placeholder="Search people"
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      }
      ListEmptyComponent={
        <Text style={styles.empty}>
          {q ? 'No matches' : 'Nobody shares an organisation with you yet.'}
        </Text>
      }
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      renderItem={({ item }) => (
        <Pressable style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#EEF0F4' }]} onPress={() => open(item)}>
          <Avatar name={item.fullName} url={item.avatarUrl} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.name}>{item.fullName}</Text>
            <Text style={styles.meta} numberOfLines={1}>
              {[item.designation, item.sharedOrganisations.join(', ')].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  search: { margin: 12, backgroundColor: colors.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.card },
  name: { fontSize: 16, fontWeight: '600', color: colors.text },
  meta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginLeft: 72 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 40, paddingHorizontal: 32 },
});
