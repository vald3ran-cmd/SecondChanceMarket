import React from 'react';
import { Text, TouchableOpacity, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, HandCoins } from 'lucide-react-native';
import { needsAction, useActivity } from '../activity';
import { euro } from '../checkout';
import { COLORS, FONTS, RADIUS, SPACING } from '../theme';

/** Tells the user that an offer is waiting for them. Hidden when there is none. */
export function OffersBanner() {
  const { offers } = useActivity();
  const router = useRouter();
  const waiting = offers.filter(needsAction);
  if (waiting.length === 0) return null;

  const first = waiting[0];
  const title = waiting.length > 1
    ? `Hai ${waiting.length} offerte in attesa`
    : first.can_answer ? `Hai ricevuto un'offerta di ${euro(first.amount)}` : `Offerta di ${euro(first.amount)} accettata!`;
  const text = waiting.length > 1
    ? 'Rispondi o completa il pagamento'
    : first.can_answer ? `${first.other_name} per "${first.listing_title}"` : `Paga "${first.listing_title}" prima che scada`;

  return (
    <TouchableOpacity testID="offers-banner" style={styles.box} activeOpacity={0.8} onPress={() => router.push('/offers')}>
      <HandCoins size={24} color={COLORS.text.inverse} strokeWidth={1.8} />
      <View style={styles.body}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.text} numberOfLines={1}>{text}</Text>
      </View>
      <ChevronRight size={20} color={COLORS.text.inverse} strokeWidth={2} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, backgroundColor: COLORS.brand.secondary,
    borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md,
  },
  body: { flex: 1 },
  title: { fontFamily: FONTS.bodyBold, fontSize: 16, color: COLORS.text.inverse },
  text: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.text.inverse, marginTop: 2 },
});
