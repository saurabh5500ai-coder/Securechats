import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Avatar } from '../../components/Avatar';
import { api, uploadFile } from '../../lib/api';
import { withPicker } from '../../lib/applock';
import { useSession } from '../../lib/store';
import { colors } from '../../lib/theme';
import { EXPIRY_OPTIONS, type ConversationDetail, type ExpiryMode } from '../../lib/types';

export default function ChatInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.userId);
  const [conv, setConv] = useState<ConversationDetail | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);

  const load = useCallback(() => {
    api<ConversationDetail>('GET', `/conversations/${id}`).then(setConv).catch(() => router.back());
  }, [id]);
  useFocusEffect(load);

  if (!conv) return null;
  const isGroup = conv.type === 'group';
  const isAdmin = conv.myRole === 'admin';
  const canEdit = !isGroup || isAdmin;

  const setExpiry = async (mode: ExpiryMode) => {
    if (!canEdit || mode === conv.expiryMode) return;
    try {
      setConv(await api<ConversationDetail>('PATCH', `/conversations/${id}`, { expiryMode: mode }));
    } catch (e: any) {
      Alert.alert('Could not change', e.message);
    }
  };

  const saveName = async () => {
    const name = editingName?.trim();
    setEditingName(null);
    if (!name || name === conv.name) return;
    try {
      setConv(await api<ConversationDetail>('PATCH', `/conversations/${id}`, { name }));
    } catch (e: any) {
      Alert.alert('Could not rename', e.message);
    }
  };

  const changePhoto = async () => {
    const res = await withPicker(() =>
      ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, aspect: [1, 1], quality: 0.7 }),
    );
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    try {
      setConv(
        await uploadFile<ConversationDetail>(`/conversations/${id}/avatar`, {
          uri: a.uri,
          name: a.fileName ?? 'group.jpg',
          mimeType: a.mimeType ?? 'image/jpeg',
        }),
      );
    } catch (e: any) {
      Alert.alert('Could not update photo', e.message);
    }
  };

  const remove = (userId: string, name: string) => {
    const self = userId === me;
    Alert.alert(self ? 'Leave group?' : `Remove ${name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: self ? 'Leave' : 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api('DELETE', `/conversations/${id}/members/${userId}`);
            if (self) router.dismissTo('/chats');
            else load();
          } catch (e: any) {
            Alert.alert('Failed', e.message);
          }
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.root}>
      <Pressable onPress={isGroup && isAdmin ? changePhoto : undefined} style={{ alignItems: 'center' }}>
        <Avatar name={conv.name} url={conv.avatarUrl} size={96} />
        {isGroup && isAdmin ? <Text style={styles.link}>Change photo</Text> : null}
      </Pressable>
      {editingName !== null ? (
        <View style={styles.renameRow}>
          <TextInput value={editingName} onChangeText={setEditingName} style={styles.renameInput} autoFocus maxLength={80} onSubmitEditing={saveName} />
          <Pressable onPress={saveName} hitSlop={8}>
            <Text style={styles.link}>Save</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={isGroup && isAdmin ? () => setEditingName(conv.name) : undefined}>
          <Text style={styles.name}>{conv.name}</Text>
          {isGroup && isAdmin ? <Text style={styles.muted}>Tap the name to rename</Text> : null}
        </Pressable>
      )}
      {isGroup ? <Text style={styles.muted}>{conv.members.length} members</Text> : null}

      <Text style={styles.section}>Disappearing messages</Text>
      <View style={styles.card}>
        {EXPIRY_OPTIONS.map((o, i) => (
          <Pressable
            key={o.value}
            onPress={() => setExpiry(o.value)}
            style={[styles.option, i < EXPIRY_OPTIONS.length - 1 && styles.border, !canEdit && { opacity: 0.6 }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.optionLabel}>{o.label}</Text>
              <Text style={styles.optionHint}>{o.hint}</Text>
            </View>
            <View style={[styles.radio, conv.expiryMode === o.value && styles.radioOn]} />
          </Pressable>
        ))}
      </View>
      <Text style={styles.note}>
        {canEdit ? 'Applies to new messages.' : 'Only group admins can change this.'} Deletion covers this app and the
        server; it can’t remove screenshots or photos taken with another device.
      </Text>

      {isGroup ? (
        <>
          <View style={styles.sectionRow}>
            <Text style={styles.section}>Members</Text>
            {isAdmin ? (
              <Pressable onPress={() => router.push(`/add-members/${id}`)}>
                <Text style={styles.link}>Add people</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.card}>
            {conv.members.map((m, i) => (
              <View key={m.id} style={[styles.member, i < conv.members.length - 1 && styles.border]}>
                <Avatar name={m.fullName} url={m.avatarUrl} size={36} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.optionLabel}>
                    {m.id === me ? 'You' : m.fullName}
                    {m.role === 'admin' ? '  · admin' : ''}
                  </Text>
                  {m.designation ? <Text style={styles.optionHint}>{m.designation}</Text> : null}
                </View>
                {isAdmin && m.id !== me ? (
                  <Pressable onPress={() => remove(m.id, m.fullName)} hitSlop={8}>
                    <Text style={{ color: colors.danger }}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
          <Pressable style={[styles.card, styles.leave]} onPress={() => remove(me!, 'you')}>
            <Text style={{ color: colors.danger, fontSize: 16 }}>Leave group</Text>
          </Pressable>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { padding: 16, alignItems: 'stretch' },
  name: { fontSize: 22, fontWeight: '700', textAlign: 'center', marginTop: 10, color: colors.text },
  muted: { color: colors.muted, textAlign: 'center', marginTop: 2 },
  link: { color: colors.primary, marginTop: 6, fontSize: 15 },
  section: { fontSize: 13, color: colors.muted, textTransform: 'uppercase', marginTop: 24, marginBottom: 6, marginLeft: 4 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  card: { backgroundColor: colors.card, borderRadius: 12 },
  option: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  border: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  optionLabel: { fontSize: 16, color: colors.text },
  optionHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line },
  radioOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  note: { fontSize: 12, color: colors.muted, marginTop: 8, marginHorizontal: 4 },
  member: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  renameRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  renameInput: { flex: 1, backgroundColor: colors.card, borderRadius: 10, padding: 10, fontSize: 18 },
  leave: { marginTop: 24, padding: 14, alignItems: 'center' },
});
