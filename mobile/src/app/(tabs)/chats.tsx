import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Avatar } from '../../components/Avatar';
import { api } from '../../lib/api';
import { on } from '../../lib/events';
import { useSession } from '../../lib/store';
import { colors, formatTime } from '../../lib/theme';
import type { ConversationSummary } from '../../lib/types';

export default function ChatsScreen() {
  const decoy = useSession((s) => s.decoy);
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (decoy) return;
    try {
      setItems(await api<ConversationSummary[]>('GET', '/conversations'));
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }, [decoy]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    const offs = [
      on('message:new', load),
      on('message:deleted', load),
      on('conversation:updated', load),
      on('conversation:removed', load),
    ];
    return () => offs.forEach((off) => off());
  }, [load]);

  const refresh = async () => {
    setLoading(true);
    await load();
    setLoading(false);
  };

  return (
    <FlatList
      data={items}
      keyExtractor={(c) => c.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}
      contentContainerStyle={items.length ? undefined : styles.emptyWrap}
      ListEmptyComponent={
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>No conversations yet</Text>
          <Text style={styles.emptyText}>
            {error || 'Start a chat from the People tab.'}
          </Text>
        </View>
      }
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      renderItem={({ item }) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#EEF0F4' }]}
          onPress={() => router.push(`/chat/${item.id}`)}
        >
          <Avatar name={item.name} url={item.avatarUrl} size={50} />
          <View style={styles.body}>
            <View style={styles.line}>
              <Text style={styles.name} numberOfLines={1}>
                {item.type === 'group' ? '👥 ' : ''}
                {item.name}
              </Text>
              {item.lastMessage ? <Text style={styles.time}>{formatTime(item.lastMessage.at)}</Text> : null}
            </View>
            <View style={styles.line}>
              <Text style={styles.preview} numberOfLines={1}>
                {item.lastMessage
                  ? `${item.lastMessage.mine ? 'You: ' : ''}${item.lastMessage.preview ?? ''}`
                  : item.disabled
                    ? 'Disabled by administrator'
                    : 'No messages'}
              </Text>
              {item.unread > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.unread > 99 ? '99+' : item.unread}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.card },
  body: { flex: 1, marginLeft: 12 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: 16, fontWeight: '600', color: colors.text, flex: 1, marginRight: 8 },
  time: { fontSize: 12, color: colors.muted },
  preview: { fontSize: 14, color: colors.muted, flex: 1, marginTop: 2, marginRight: 8 },
  badge: { backgroundColor: colors.badge, borderRadius: 10, minWidth: 20, paddingHorizontal: 6, height: 20, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginLeft: 78 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', padding: 32 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
  emptyText: { color: colors.muted, marginTop: 6, textAlign: 'center' },
});
