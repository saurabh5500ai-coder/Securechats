import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../lib/theme';

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** Called automatically at `length` digits, or when ✓ is pressed. */
  onSubmit: (v: string) => void;
  length?: number;
  disabled?: boolean;
  /** Allow submitting fewer digits than `length` with the ✓ key. */
  allowShortSubmit?: boolean;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];

export function PinPad({ value, onChange, onSubmit, length = 6, disabled, allowShortSubmit = true }: Props) {
  useEffect(() => {
    if (value.length === length && !disabled) onSubmit(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const press = (k: string) => {
    if (disabled) return;
    if (k === 'del') return onChange(value.slice(0, -1));
    if (k === 'ok') {
      if (value.length && (allowShortSubmit || value.length === length)) onSubmit(value);
      return;
    }
    if (value.length < length) onChange(value + k);
  };

  return (
    <View>
      <View style={styles.dots} accessibilityLabel={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }).map((_, i) => (
          <View key={i} style={[styles.dot, i < value.length && styles.dotFilled]} />
        ))}
      </View>
      <View style={styles.grid}>
        {KEYS.map((k) => (
          <Pressable
            key={k}
            onPress={() => press(k)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed, disabled && { opacity: 0.5 }]}
            accessibilityRole="button"
            accessibilityLabel={k === 'del' ? 'Delete' : k === 'ok' ? 'Enter' : k}
          >
            <Text style={[styles.keyText, (k === 'del' || k === 'ok') && styles.keyAux]}>
              {k === 'del' ? '⌫' : k === 'ok' ? '✓' : k}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginVertical: 28 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: colors.muted },
  dotFilled: { backgroundColor: colors.text, borderColor: colors.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', width: 300, alignSelf: 'center' },
  key: { width: 84, height: 72, margin: 6, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  keyPressed: { backgroundColor: '#E6E9EF' },
  keyText: { fontSize: 30, color: colors.text, fontWeight: '400' },
  keyAux: { fontSize: 26, color: colors.muted },
});
