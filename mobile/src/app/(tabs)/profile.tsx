import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Avatar } from '../../components/Avatar';
import { api, uploadFile } from '../../lib/api';
import { lock } from '../../lib/auth';
import { withPicker } from '../../lib/applock';
import { useSession } from '../../lib/store';
import { colors } from '../../lib/theme';
import type { Me } from '../../lib/types';

export default function ProfileScreen() {
  const { decoy, fullName, designation, phone } = useSession();
  const [me, setMe] = useState<Me | null>(null);
  const [uploading, setUploading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!decoy) api<Me>('GET', '/me').then(setMe).catch(() => undefined);
    }, [decoy]),
  );

  const changePhoto = async () => {
    if (decoy) return;
    const res = await withPicker(() =>
      ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, aspect: [1, 1], quality: 0.7 }),
    );
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setUploading(true);
    try {
      const r = await uploadFile<{ avatarUrl: string }>('/me/avatar', {
        uri: a.uri,
        name: a.fileName ?? 'avatar.jpg',
        mimeType: a.mimeType ?? 'image/jpeg',
      });
      setMe((m) => (m ? { ...m, avatarUrl: r.avatarUrl } : m));
    } catch (e: any) {
      Alert.alert('Could not update photo', e.message);
    } finally {
      setUploading(false);
    }
  };

  const name = me?.fullName ?? fullName ?? '';
  return (
    <ScrollView contentContainerStyle={styles.root}>
      <Pressable onPress={changePhoto} style={styles.avatarWrap}>
        <Avatar name={name} url={me?.avatarUrl} size={110} />
        <Text style={styles.link}>{uploading ? 'Uploading…' : 'Change photo'}</Text>
      </Pressable>
      <Text style={styles.name}>{name}</Text>
      {me?.designation || designation ? <Text style={styles.muted}>{me?.designation ?? designation}</Text> : null}

      <View style={styles.card}>
        <Row label="Mobile" value={me?.phone ?? phone ?? ''} />
        <Row label="Organisations" value={me?.organisations.map((o) => o.name).join(', ') ?? ''} last />
      </View>

      <View style={styles.card}>
        <Pressable style={styles.action} onPress={() => router.push('/disguise')}>
          <Text style={styles.actionText}>App icon & name</Text>
        </Pressable>
        <View style={styles.sep} />
        <Pressable style={styles.action} onPress={() => !decoy && router.push('/change-pin')}>
          <Text style={styles.actionText}>Change PIN</Text>
        </Pressable>
        <View style={styles.sep} />
        <Pressable style={styles.action} onPress={() => lock()}>
          <Text style={[styles.actionText, { color: colors.danger }]}>Lock app</Text>
        </Pressable>
      </View>
      <Text style={styles.footer}>
        Screenshots are blocked where the phone allows it. Messages disappear on the schedule set in each chat.
      </Text>
    </ScrollView>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value || '—'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', padding: 20 },
  avatarWrap: { alignItems: 'center' },
  link: { color: colors.primary, marginTop: 8 },
  name: { fontSize: 22, fontWeight: '700', marginTop: 12, color: colors.text },
  muted: { color: colors.muted, marginTop: 4 },
  card: { alignSelf: 'stretch', backgroundColor: colors.card, borderRadius: 12, marginTop: 20 },
  row: { padding: 14 },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowLabel: { fontSize: 12, color: colors.muted },
  rowValue: { fontSize: 16, color: colors.text, marginTop: 2 },
  action: { padding: 14 },
  actionText: { fontSize: 16, color: colors.primary },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  footer: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 20, paddingHorizontal: 16 },
});
