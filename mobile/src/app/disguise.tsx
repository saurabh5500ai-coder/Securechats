import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import * as Disguise from '../../modules/app-disguise';
import { disguiseIcons } from '../lib/disguiseIcons';
import { withPicker } from '../lib/applock';
import { APP_NAME } from '../lib/config';
import { colors } from '../lib/theme';

const OPTIONS = [{ id: 'default', label: APP_NAME }, ...Disguise.presets];

export default function DisguiseScreen() {
  const [current, setCurrent] = useState<string>('default');
  const [busy, setBusy] = useState(false);
  const [pinSupported, setPinSupported] = useState(false);
  const [shortcutName, setShortcutName] = useState('');
  const [shortcutImage, setShortcutImage] = useState<string | null>(null);

  useEffect(() => {
    Disguise.getCurrent().then(setCurrent).catch(() => undefined);
    Disguise.isPinShortcutSupported().then(setPinSupported).catch(() => undefined);
  }, []);

  const apply = (id: string, label: string) => {
    if (id === current || busy) return;
    const message =
      Platform.OS === 'android'
        ? `Your home screen and app list will show “${label}” with this icon. Your phone may close the app for a moment while it updates.`
        : `Your home screen icon will change. iOS will show a short confirmation, and the name under the icon stays “${APP_NAME}”.`;
    Alert.alert('Change app icon?', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Change',
        onPress: async () => {
          setBusy(true);
          try {
            await Disguise.setDisguise(id);
            setCurrent(id);
          } catch (e: any) {
            Alert.alert('Could not change the icon', e?.message ?? 'Unknown error');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const pickImage = async () => {
    const res = await withPicker(() =>
      ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, aspect: [1, 1], quality: 0.9 }),
    );
    if (!res.canceled && res.assets[0]) setShortcutImage(res.assets[0].uri);
  };

  const addShortcut = async () => {
    const name = shortcutName.trim();
    if (!name) return Alert.alert('Name needed', 'Type the name to show under the icon.');
    if (!shortcutImage) return Alert.alert('Picture needed', 'Choose a picture for the icon.');
    try {
      const requested = await Disguise.pinShortcut(name, shortcutImage);
      if (requested) {
        Alert.alert(
          'Confirm on your phone',
          'Tap “Add” in the prompt from your phone. Then remove the original app icon from your home screen (long-press → Remove). The app stays installed and appears in the app list under the preset name chosen above.',
        );
      }
    } catch (e: any) {
      Alert.alert('Could not add shortcut', e?.message ?? 'Unknown error');
    } finally {
      // The launcher keeps its own copy of the picture; don't leave ours on the phone.
      try {
        new File(shortcutImage).delete();
      } catch {
        /* ignore */
      }
      setShortcutImage(null);
    }
  };

  if (!Disguise.isAvailable) {
    return (
      <View style={styles.center}>
        <Text style={styles.note}>Changing the app icon needs the installed app on a phone.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.root}>
      <Text style={styles.section}>{Platform.OS === 'android' ? 'Icon and name' : 'Icon'}</Text>
      <View style={styles.grid}>
        {OPTIONS.map((o) => {
          const selected = o.id === current;
          return (
            <Pressable key={o.id} style={styles.cell} onPress={() => apply(o.id, o.label)} disabled={busy}>
              <View style={[styles.iconWrap, selected && styles.iconSelected]}>
                <Image source={disguiseIcons[o.id] ?? disguiseIcons.default} style={styles.icon} />
              </View>
              <Text style={[styles.label, selected && { color: colors.primary, fontWeight: '600' }]} numberOfLines={1}>
                {Platform.OS === 'android' ? o.label : o.id === 'default' ? 'Original' : o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {Platform.OS === 'ios' ? (
        <Text style={styles.note}>
          iPhone apps can’t rename themselves. The name under the icon stays “{APP_NAME}” — the name is chosen when the
          app is built, so ask your administrator to build it with a neutral name if needed.
        </Text>
      ) : (
        <Text style={styles.note}>Changes the icon and name on your home screen and in the app list.</Text>
      )}

      {Platform.OS === 'android' && pinSupported ? (
        <>
          <Text style={styles.section}>Custom name and picture</Text>
          <View style={styles.card}>
            <View style={styles.customRow}>
              <Pressable onPress={pickImage} style={styles.customIcon}>
                {shortcutImage ? (
                  <Image source={{ uri: shortcutImage }} style={styles.customIconImg} />
                ) : (
                  <Text style={styles.customPlus}>＋{'\n'}Picture</Text>
                )}
              </Pressable>
              <TextInput
                style={styles.input}
                placeholder="Name under the icon"
                value={shortcutName}
                onChangeText={setShortcutName}
                maxLength={25}
              />
            </View>
            <Pressable style={styles.button} onPress={addShortcut}>
              <Text style={styles.buttonText}>Add to home screen</Text>
            </Pressable>
          </View>
          <Text style={styles.note}>
            Adds a home-screen shortcut with any name and picture that opens this app. Your phone will ask you to
            confirm. The app itself still appears in the app list under the icon chosen above.
          </Text>
        </>
      ) : null}

      {Platform.OS === 'ios' ? (
        <>
          <Text style={styles.section}>Any name and picture (iPhone)</Text>
          <View style={[styles.card, { padding: 14 }]}>
            {[
              'Open the Shortcuts app → tap ＋ → Add Action → “Open App” → choose this app.',
              'Tap the shortcut name at the top → Add to Home Screen.',
              'Type any name, tap the icon to choose a photo, then Add.',
              'Long-press the original icon → Remove App → “Remove from Home Screen” (it stays in the App Library).',
            ].map((step, i) => (
              <Text key={i} style={styles.step}>
                {i + 1}. {step}
              </Text>
            ))}
          </View>
          <Text style={styles.note}>
            iOS doesn’t let apps do this themselves. Opening through a shortcut briefly shows the Shortcuts banner.
          </Text>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { padding: 16, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  section: { fontSize: 13, color: colors.muted, textTransform: 'uppercase', marginTop: 12, marginBottom: 8, marginLeft: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.card, borderRadius: 12, paddingVertical: 8 },
  cell: { width: '33.33%', alignItems: 'center', paddingVertical: 10 },
  iconWrap: { padding: 3, borderRadius: 20, borderWidth: 2.5, borderColor: 'transparent' },
  iconSelected: { borderColor: colors.primary },
  icon: { width: 60, height: 60, borderRadius: 14 },
  label: { marginTop: 6, fontSize: 13, color: colors.text, maxWidth: 96 },
  note: { fontSize: 12, color: colors.muted, marginTop: 8, marginHorizontal: 4, lineHeight: 17 },
  card: { backgroundColor: colors.card, borderRadius: 12 },
  customRow: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  customIcon: { width: 64, height: 64, borderRadius: 14, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  customIconImg: { width: 64, height: 64 },
  customPlus: { color: colors.primary, textAlign: 'center', fontSize: 12 },
  input: { flex: 1, backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  button: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, padding: 14, alignItems: 'center' },
  buttonText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  step: { fontSize: 14, color: colors.text, marginBottom: 8, lineHeight: 20 },
});
