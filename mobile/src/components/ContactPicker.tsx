import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Avatar } from './Avatar';
import { api } from '../lib/api';
import { colors } from '../lib/theme';
import type { Contact } from '../lib/types';

interface Props {
  exclude?: string[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  header?: React.ReactElement;
}

export function ContactPicker({ exclude = [], selected, onToggle, header }: Props) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    api<Contact[]>('GET', '/contacts').then(setContacts).catch(() => undefined);
  }, []);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return contacts.filter((c) => !exclude.includes(c.id) && (!s || c.fullName.toLowerCase().includes(s)));
  }, [contacts, exclude, q]);

  return (
    <FlatList
      data={list}
      keyExtractor={(c) => c.id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View>
          {header}
          <TextInput style={styles.search} placeholder="Search people" value={q} onChangeText={setQ} autoCorrect={false} />
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>No one else to add.</Text>}
      renderItem={({ item }) => {
        const on = selected.has(item.id);
        return (
          <Pressable style={styles.row} onPress={() => onToggle(item.id)}>
            <Avatar name={item.fullName} url={item.avatarUrl} size={40} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.name}>{item.fullName}</Text>
              {item.designation ? <Text style={styles.meta}>{item.designation}</Text> : null}
            </View>
            <View style={[styles.check, on && styles.checkOn]}>{on ? <Text style={styles.tick}>✓</Text> : null}</View>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: 12, marginVertical: 8, backgroundColor: colors.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  name: { fontSize: 16, color: colors.text },
  meta: { fontSize: 12, color: colors.muted },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  tick: { color: '#fff', fontSize: 14, fontWeight: '700' },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 30 },
});
