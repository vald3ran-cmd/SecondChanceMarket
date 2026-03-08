import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { XCircle } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';

export default function ValuationCancelScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenBackground />
      <View style={styles.container}>
        <View style={styles.iconContainer}>
          <XCircle size={56} color={COLORS.status.error} strokeWidth={1.5} />
        </View>
        <Text style={styles.title}>Pagamento Annullato</Text>
        <Text style={styles.subtitle}>
          Il pagamento \u00e8 stato annullato. Puoi riprovare quando vuoi.
        </Text>

        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push('/valuation')}
        >
          <Text style={styles.buttonText}>Riprova</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() => router.replace('/(tabs)')}
        >
          <Text style={styles.secondaryText}>Torna alla Home</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.xl },
  iconContainer: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: COLORS.status.error + '15',
    justifyContent: 'center', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  title: { fontSize: 26, fontFamily: FONTS.heading, color: COLORS.text.primary, marginBottom: SPACING.sm },
  subtitle: {
    fontSize: 15, fontFamily: FONTS.body, color: COLORS.text.secondary,
    textAlign: 'center', lineHeight: 22, marginBottom: SPACING.xl,
  },
  button: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, paddingHorizontal: SPACING.xl, width: '100%',
    alignItems: 'center', marginBottom: SPACING.md,
  },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontFamily: FONTS.bodyBold },
  secondaryBtn: { paddingVertical: SPACING.md },
  secondaryText: { color: COLORS.text.muted, fontSize: 14 },
});
