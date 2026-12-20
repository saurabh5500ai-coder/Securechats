import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { Composer } from '../../components/Composer';
import { MessageBubble } from '../../components/MessageBubble';
import { MediaViewer, Viewing } from '../../components/MediaViewer';
import { Avatar } from '../../components/Avatar';
import { api, LocalFile, uploadFile } from '../../lib/api';
import { mediaUrl } from '../../lib/config';
import { on } from '../../lib/events';
import { useSession } from '../../lib/store';
import { colors } from '../../lib/theme';
import { expiryLabel, type ConversationDetail, type Message } from '../../lib/types';

const PAGE = 50;

function categoryFor(mime: string): Message['type'] {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.userId);
  const [conv, setConv] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [viewing, setViewing] = useState<Viewing>(null);
  const seen = useRef(new Set<string>());

  /* ---------- loading ---------- */
  const loadConversation = useCallback(async () => {
    try {
      setConv(await api<ConversationDetail>('GET', `/conversations/${id}`));
    } catch {
      router.back();
    }
  }, [id]);

  const loadMessages = useCallback(async () => {
    const rows = await api<Message[]>('GET', `/conversations/${id}/messages?limit=${PAGE}`).catch(() => null);
    if (rows) {
      setMessages((prev) => [...prev.filter((m) => m.pending), ...rows]);
      setHasMore(rows.length === PAGE);
    }
    setLoading(false);
  }, [id]);

  const loadOlder = async () => {
    if (loadingOlder || !hasMore || !messages.length) return;
    setLoadingOlder(true);
    const oldest = messages[messages.length - 1].createdAt;
    const rows = await api<Message[]>(
      'GET',
      `/conversations/${id}/messages?limit=${PAGE}&before=${encodeURIComponent(oldest)}`,
    ).catch(() => []);
    setMessages((prev) => [...prev, ...rows.filter((r) => !prev.some((p) => p.id === r.id))]);
    setHasMore(rows.length === PAGE);
    setLoadingOlder(false);
  };

  /** Tells the server what was read/seen. "After seen" messages are deleted once all members have seen them. */
  const flushSeen = useCallback(() => {
    const ids = [...seen.current];
    seen.current.clear();
    api('POST', `/conversations/${id}/read`, ids.length ? { seenIds: ids } : {}).catch(() => undefined);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      loadConversation();
      loadMessages();
      flushSeen();
      const sub = AppState.addEventListener('change', (s) => s !== 'active' && flushSeen());
      return () => {
        sub.remove();
        flushSeen();
      };
    }, [loadConversation, loadMessages, flushSeen]),
  );

  /* ---------- realtime ---------- */
  useEffect(() => {
    const offs = [
      on('message:new', (m) => {
        if (m.conversationId !== id) return;
        setMessages((prev) => (prev.some((p) => p.id === m.id) ? prev : [m, ...prev]));
      }),
      on('message:deleted', ({ conversationId, ids }) => {
        if (conversationId !== id) return;
        setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));
      }),
      on('conversation:updated', ({ conversationId }) => {
        if (conversationId === id) loadConversation();
        if (conversationId === '*') {
          loadConversation();
          loadMessages();
        }
      }),
      on('conversation:removed', ({ conversationId }) => {
        if (conversationId !== id) return;
        Alert.alert('Conversation closed', 'You are no longer part of this conversation.');
        router.back();
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [id, loadConversation, loadMessages]);

  // Hide timed-out messages straight away, even before the server sweep runs.
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setMessages((prev) => {
        const next = prev.filter((m) => !m.expiresAt || new Date(m.expiresAt).getTime() > now);
        return next.length === prev.length ? prev : next;
      });
    }, 15000);
    return () => clearInterval(t);
  }, []);

  const onViewable = useRef(({ viewableItems }: { viewableItems: { item: Message | null | undefined }[] }) => {
    for (const v of viewableItems) {
      const m = v.item;
      if (m && !m.pending && m.expiryMode === 'seen' && m.senderId && m.senderId !== useSession.getState().userId) {
        seen.current.add(m.id);
      }
    }
  }).current;

  /* ---------- sending ---------- */
  const addPending = (partial: Partial<Message>) => {
    const temp: Message = {
      id: `pending-${Date.now()}-${Math.random()}`,
      conversationId: id,
      senderId: me,
      senderName: null,
      type: 'text',
      body: null,
      media: null,
      expiryMode: conv?.expiryMode ?? '24h',
      createdAt: new Date().toISOString(),
      expiresAt: null,
      pending: true,
      ...partial,
    };
    setMessages((prev) => [temp, ...prev]);
    return temp.id;
  };

  const settle = (tempId: string, real: Message | null) =>
    setMessages((prev) => {
      const without = prev.filter((m) => m.id !== tempId);
      if (!real || without.some((m) => m.id === real.id)) return without;
      return [real, ...without];
    });

  const sendText = async (body: string) => {
    const tempId = addPending({ body });
    try {
      settle(tempId, await api<Message>('POST', `/conversations/${id}/messages`, { body }));
    } catch (e: any) {
      settle(tempId, null);
      Alert.alert('Not sent', e.message);
    }
  };

  const sendFile = async (file: LocalFile) => {
    const tempId = addPending({ type: categoryFor(file.mimeType), body: file.mimeType.startsWith('audio/') ? null : file.name });
    try {
      const media = await uploadFile<{ id: string }>('/media', file);
      settle(tempId, await api<Message>('POST', `/conversations/${id}/messages`, { mediaId: media.id }));
    } catch (e: any) {
      settle(tempId, null);
      Alert.alert('Not sent', e.message);
    } finally {
      // The picked/recorded copy is no longer needed on the phone.
      try {
        new File(file.uri).delete();
      } catch {
        /* not ours to delete (e.g. a photo-library reference) */
      }
    }
  };

  /* ---------- interactions ---------- */
  const openMedia = useCallback(async (m: Message) => {
    const uri = mediaUrl(m.media?.url);
    if (!uri || !m.media) return;
    if (m.type === 'image' || m.type === 'video') return setViewing({ kind: m.type, uri });
    try {
      const safeName = (m.media.name ?? 'document').replace(/[^\w.\- ]/g, '_');
      const dest = new File(Paths.cache, `${m.media.id}-${safeName}`);
      const file = dest.exists ? dest : await File.downloadFileAsync(uri, dest);
      await Sharing.shareAsync(file.uri, { mimeType: m.media.mime, dialogTitle: safeName });
    } catch (e: any) {
      Alert.alert('Could not open file', e?.message ?? 'Download failed');
    }
  }, []);

  const onLongPress = useCallback(
    (m: Message) => {
      if (m.senderId !== me || m.pending) return;
      Alert.alert('Delete message?', 'It will be removed for everyone in this chat.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete for everyone',
          style: 'destructive',
          onPress: () => {
            setMessages((prev) => prev.filter((x) => x.id !== m.id));
            api('DELETE', `/messages/${m.id}`).catch(() => loadMessages());
          },
        },
      ]);
    },
    [me, loadMessages],
  );

  const isGroup = conv?.type === 'group';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <Stack.Screen
        options={{
          headerTitle: () =>
            conv ? (
              <Pressable onPress={() => router.push(`/chat-info/${id}`)} style={styles.header}>
                <Avatar name={conv.name} url={conv.avatarUrl} size={32} />
                <View style={{ marginLeft: 8 }}>
                  <Text style={styles.headerTitle} numberOfLines={1}>
                    {conv.name}
                  </Text>
                  <Text style={styles.headerSub}>
                    {conv.expiryMode === 'lifetime' ? 'Messages kept' : `Disappear: ${expiryLabel(conv.expiryMode)}`}
                  </Text>
                </View>
              </Pressable>
            ) : (
              <View />
            ),
        }}
      />
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item, index }) => {
            const older = messages[index + 1];
            const showSender = isGroup && (!older || older.senderId !== item.senderId || older.type === 'system');
            return (
              <MessageBubble
                message={item}
                mine={item.senderId === me}
                showSender={showSender}
                onOpenMedia={openMedia}
                onLongPress={onLongPress}
              />
            );
          }}
          onEndReached={loadOlder}
          onEndReachedThreshold={0.3}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60, minimumViewTime: 300 }}
          contentContainerStyle={{ paddingVertical: 8, flexGrow: 1 }}
          ListFooterComponent={loadingOlder ? <ActivityIndicator style={{ margin: 12 }} /> : undefined}
          ListEmptyComponent={
            <View style={[styles.center, { transform: [{ scaleY: -1 }] }]}>
              <Text style={styles.empty}>
                {conv ? `Say hello. ${conv.expiryMode === 'lifetime' ? '' : `Messages disappear: ${expiryLabel(conv.expiryMode)}.`}` : ''}
              </Text>
            </View>
          }
        />
      )}
      <Composer
        disabled={!conv || conv.disabled}
        disabledReason={conv?.disabled ? 'This conversation was disabled by the administrator.' : ' '}
        onSendText={sendText}
        onSendFile={sendFile}
      />
      <MediaViewer viewing={viewing} onClose={() => setViewing(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', maxWidth: 260 },
  headerTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  headerSub: { fontSize: 11, color: colors.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.muted, textAlign: 'center', paddingHorizontal: 40 },
});
