import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Star } from 'lucide-react-native';
import { COLORS, FONTS } from '../theme';

/** "★ 4,5 (2 recensioni)", or "Nessuna recensione". */
export function RatingLine({ avg, count }: { avg?: number; count?: number }) {
  if (!count) return <Text style={styles.text}>Nessuna recensione</Text>;
  return (
    <View style={styles.row}>
      <Star size={14} color={COLORS.brand.accent} fill={COLORS.brand.accent} strokeWidth={1.5} />
      <Text style={styles.avg}>{(avg ?? 0).toFixed(1).replace('.', ',')}</Text>
      <Text style={styles.text}>({count} {count === 1 ? 'recensione' : 'recensioni'})</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  avg: { fontSize: 13, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  text: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.secondary },
});
