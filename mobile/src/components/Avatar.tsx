import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { mediaUrl } from '../lib/config';

const PALETTE = ['#5B8DEF', '#E0796B', '#4FB286', '#B57EDC', '#E3A33B', '#4AA3B5'];

export function Avatar({ name, url, size = 44 }: { name: string; url?: string | null; size?: number }) {
  const uri = mediaUrl(url ?? null);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const bg = PALETTE[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (uri) {
    // memory-only cache: profile pictures are never written to disk.
    return <Image source={{ uri }} style={style} cachePolicy="memory" contentFit="cover" />;
  }
  return (
    <View style={[styles.fallback, style, { backgroundColor: bg }]}>
      <Text style={[styles.initials, { fontSize: size * 0.38 }]}>{initials || '?'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#fff', fontWeight: '600' },
});
