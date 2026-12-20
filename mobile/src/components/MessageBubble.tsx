import { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { AudioMessage } from './AudioMessage';
import { mediaUrl } from '../lib/config';
import { colors, formatSize, formatTime } from '../lib/theme';
import type { Message } from '../lib/types';

interface Props {
  message: Message;
  mine: boolean;
  showSender: boolean;
  onOpenMedia: (m: Message) => void;
  onLongPress: (m: Message) => void;
}

function timerGlyph(m: Message) {
  if (m.expiryMode === 'lifetime') return '';
  if (m.expiryMode === 'seen') return '👁 ';
  return '⏱ ';
}

export const MessageBubble = memo(function MessageBubble({ message: m, mine, showSender, onOpenMedia, onLongPress }: Props) {
  if (m.type === 'system') {
    return (
      <View style={styles.systemWrap}>
        <Text style={styles.system}>{m.body}</Text>
      </View>
    );
  }
  const uri = mediaUrl(m.media?.url);
  const textColor = mine ? colors.primaryText : colors.text;
  const metaColor = mine ? 'rgba(255,255,255,0.75)' : colors.muted;

  return (
    <View style={[styles.wrap, mine ? styles.right : styles.left]}>
      <Pressable
        onLongPress={() => onLongPress(m)}
        delayLongPress={350}
        style={[styles.bubble, mine ? styles.mine : styles.theirs, (m.type === 'image' || m.type === 'video') && styles.mediaBubble]}
      >
        {showSender && !mine && m.senderName ? <Text style={styles.sender}>{m.senderName}</Text> : null}

        {m.type === 'image' && uri ? (
          <Pressable onPress={() => onOpenMedia(m)}>
            <Image source={{ uri }} style={styles.image} contentFit="cover" cachePolicy="memory" transition={150} />
          </Pressable>
        ) : null}

        {m.type === 'video' && uri ? (
          <Pressable onPress={() => onOpenMedia(m)} style={styles.video}>
            <Text style={styles.play}>▶</Text>
            <Text style={styles.videoLabel}>Video{m.media ? ` · ${formatSize(m.media.size)}` : ''}</Text>
          </Pressable>
        ) : null}

        {m.type === 'audio' && uri ? <AudioMessage uri={uri} durationMs={m.media?.durationMs ?? null} mine={mine} /> : null}

        {m.type === 'file' && m.media ? (
          <Pressable onPress={() => onOpenMedia(m)} style={styles.file}>
            <Text style={styles.fileIcon}>📄</Text>
            <View style={{ flexShrink: 1 }}>
              <Text style={[styles.fileName, { color: textColor }]} numberOfLines={2}>
                {m.media.name ?? 'Document'}
              </Text>
              <Text style={{ color: metaColor, fontSize: 12 }}>{formatSize(m.media.size)} · tap to open</Text>
            </View>
          </Pressable>
        ) : null}

        {m.body ? <Text style={[styles.text, { color: textColor }, m.media && { marginTop: 6 }]}>{m.body}</Text> : null}

        <View style={styles.meta}>
          {m.pending ? <ActivityIndicator size="small" color={metaColor} style={{ transform: [{ scale: 0.6 }] }} /> : null}
          <Text style={[styles.time, { color: metaColor }]}>
            {timerGlyph(m)}
            {formatTime(m.createdAt)}
          </Text>
        </View>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 10, marginVertical: 2, flexDirection: 'row' },
  left: { justifyContent: 'flex-start' },
  right: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  mediaBubble: { padding: 4 },
  mine: { backgroundColor: colors.mine, borderBottomRightRadius: 4 },
  theirs: { backgroundColor: colors.theirs, borderBottomLeftRadius: 4 },
  sender: { fontSize: 12, fontWeight: '600', color: colors.primary, marginBottom: 2, paddingHorizontal: 4 },
  text: { fontSize: 16, lineHeight: 21 },
  image: { width: 230, height: 230, borderRadius: 12, backgroundColor: '#ccd' },
  video: { width: 230, height: 150, borderRadius: 12, backgroundColor: '#20242C', alignItems: 'center', justifyContent: 'center' },
  play: { color: '#fff', fontSize: 36 },
  videoLabel: { color: '#cfd3dc', fontSize: 12, marginTop: 4 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4, minWidth: 180 },
  fileIcon: { fontSize: 28 },
  fileName: { fontSize: 15, fontWeight: '500' },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 2, paddingHorizontal: 4 },
  time: { fontSize: 11 },
  systemWrap: { alignItems: 'center', marginVertical: 8, paddingHorizontal: 24 },
  system: { fontSize: 12, color: colors.muted, backgroundColor: '#E6E9EF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, textAlign: 'center', overflow: 'hidden' },
});
