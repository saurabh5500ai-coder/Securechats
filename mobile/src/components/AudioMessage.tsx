import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { formatDuration } from '../lib/theme';

export function AudioMessage({ uri, durationMs, mine }: { uri: string; durationMs: number | null; mine: boolean }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const total = (status.duration || (durationMs ?? 0) / 1000) * 1000;
  const progress = total ? Math.min(1, (status.currentTime * 1000) / total) : 0;
  const tint = mine ? '#fff' : '#1D2330';

  const toggle = () => {
    if (status.playing) return player.pause();
    if (status.didJustFinish || (total && status.currentTime * 1000 >= total - 100)) player.seekTo(0);
    player.play();
  };

  return (
    <View style={styles.row}>
      <Pressable onPress={toggle} hitSlop={8} style={[styles.button, { borderColor: tint }]}>
        <Text style={{ color: tint, fontSize: 14 }}>{status.playing ? '❚❚' : '▶'}</Text>
      </Pressable>
      <View style={styles.trackWrap}>
        <View style={[styles.track, { backgroundColor: mine ? 'rgba(255,255,255,0.35)' : '#D5DAE3' }]}>
          <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: tint }]} />
        </View>
        <Text style={[styles.time, { color: tint }]}>
          {formatDuration(status.playing ? status.currentTime * 1000 : total)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', width: 210 },
  button: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  trackWrap: { flex: 1, marginLeft: 10 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4 },
  time: { fontSize: 11, marginTop: 4, opacity: 0.85 },
});
