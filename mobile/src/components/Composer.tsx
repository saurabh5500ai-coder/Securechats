import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withPicker } from '../lib/applock';
import { colors, formatDuration } from '../lib/theme';
import type { LocalFile } from '../lib/api';

const MAX_MB = 50;

interface Props {
  disabled?: boolean;
  disabledReason?: string;
  onSendText: (text: string) => void;
  onSendFile: (file: LocalFile) => void;
}

export function Composer({ disabled, disabledReason, onSendText, onSendFile }: Props) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);
  const [recording, setRecording] = useState(false);

  if (disabled) {
    return (
      <View style={[styles.disabled, { paddingBottom: insets.bottom + 10 }]}>
        <Text style={styles.disabledText}>{disabledReason ?? 'You can’t send messages here.'}</Text>
      </View>
    );
  }

  const tooBig = (size?: number | null) => {
    if (size && size > MAX_MB * 1024 * 1024) {
      Alert.alert('File too large', `Files must be under ${MAX_MB} MB.`);
      return true;
    }
    return false;
  };

  const pickMedia = async (camera: boolean) => {
    const perm = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed', 'Allow access in Settings to attach media.');
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images', 'videos'], quality: 0.8, videoMaxDuration: 180 };
    const res = await withPicker(() => (camera ? ImagePicker.launchCameraAsync(opts) : ImagePicker.launchImageLibraryAsync(opts)));
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    if (tooBig(a.fileSize)) return;
    const isVideo = a.type === 'video';
    onSendFile({
      uri: a.uri,
      name: a.fileName ?? (isVideo ? 'video.mp4' : 'photo.jpg'),
      mimeType: a.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg'),
    });
  };

  const pickDocument = async () => {
    const res = await withPicker(() => DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false }));
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    if (tooBig(a.size)) return;
    onSendFile({ uri: a.uri, name: a.name, mimeType: a.mimeType ?? 'application/octet-stream' });
  };

  const attach = () => {
    const options = ['Photo or video', 'Take photo', 'Document', 'Cancel'];
    const handle = (i: number) => {
      if (i === 0) pickMedia(false);
      if (i === 1) pickMedia(true);
      if (i === 2) pickDocument();
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: 3 }, handle);
    } else {
      Alert.alert('Attach', undefined, [
        { text: options[0], onPress: () => handle(0) },
        { text: options[1], onPress: () => handle(1) },
        { text: options[2], onPress: () => handle(2) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const startRecording = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return Alert.alert('Microphone needed', 'Allow microphone access in Settings to send voice messages.');
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setRecording(true);
  };

  const finishRecording = async (send: boolean) => {
    const durationMs = rec.durationMillis;
    await recorder.stop();
    setRecording(false);
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const uri = recorder.uri;
    if (!uri) return;
    if (send && durationMs > 500) {
      onSendFile({ uri, name: 'voice.m4a', mimeType: 'audio/mp4', durationMs });
    } else {
      try {
        new File(uri).delete();
      } catch {
        // already gone
      }
    }
  };

  if (recording) {
    return (
      <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
        <Pressable onPress={() => finishRecording(false)} style={styles.iconBtn} hitSlop={8}>
          <Text style={[styles.icon, { color: colors.danger }]}>✕</Text>
        </Pressable>
        <View style={styles.recInfo}>
          <View style={styles.recDot} />
          <Text style={styles.recText}>Recording {formatDuration(rec.durationMillis)}</Text>
        </View>
        <Pressable onPress={() => finishRecording(true)} style={styles.send}>
          <Text style={styles.sendText}>➤</Text>
        </Pressable>
      </View>
    );
  }

  const canSend = text.trim().length > 0;
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
      <Pressable onPress={attach} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Attach">
        <Text style={styles.icon}>＋</Text>
      </Pressable>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder="Message"
        multiline
        maxLength={4000}
        autoCorrect
      />
      {canSend ? (
        <Pressable
          style={styles.send}
          onPress={() => {
            onSendText(text.trim());
            setText('');
          }}
          accessibilityLabel="Send"
        >
          <Text style={styles.sendText}>➤</Text>
        </Pressable>
      ) : (
        <Pressable style={styles.iconBtn} onPress={startRecording} accessibilityLabel="Record voice message">
          <Text style={styles.icon}>🎤</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 8, paddingTop: 8, backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 24, color: colors.primary },
  input: { flex: 1, minHeight: 40, maxHeight: 120, backgroundColor: colors.bg, borderRadius: 20, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontSize: 16, marginHorizontal: 4 },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  sendText: { color: '#fff', fontSize: 18 },
  recInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 40, paddingHorizontal: 8 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger, marginRight: 8 },
  recText: { fontSize: 16, color: colors.text },
  disabled: { padding: 14, backgroundColor: colors.card, alignItems: 'center' },
  disabledText: { color: colors.muted },
});
