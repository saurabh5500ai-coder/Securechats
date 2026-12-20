import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type Viewing = { kind: 'image' | 'video'; uri: string } | null;

function VideoContent({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.play();
  });
  return <VideoView player={player} style={styles.media} nativeControls contentFit="contain" />;
}

/** Full-screen viewer. Media is streamed and only held in memory, never saved to the gallery. */
export function MediaViewer({ viewing, onClose }: { viewing: Viewing; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!viewing} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait']}>
      <View style={styles.root}>
        {viewing?.kind === 'image' ? (
          <Image source={{ uri: viewing.uri }} style={styles.media} contentFit="contain" cachePolicy="memory" />
        ) : null}
        {viewing?.kind === 'video' ? <VideoContent uri={viewing.uri} /> : null}
        <Pressable onPress={onClose} style={[styles.close, { top: insets.top + 8 }]} hitSlop={12}>
          <Text style={styles.closeText}>✕</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  media: { width: '100%', height: '100%' },
  close: { position: 'absolute', right: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#fff', fontSize: 18 },
});
