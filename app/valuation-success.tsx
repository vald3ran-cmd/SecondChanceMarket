import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, MessageCircle } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';

export default function ValuationSuccessScreen() {
  const { session_id, valuation_id } = useLocalSearchParams<{ session_id: string; valuation_id: string }>();
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (session_id && valuation_id) {
      checkPayment();
    }
  }, [session_id, valuation_id]);

  async function checkPayment() {
    try {
      const result = await api.checkValuationStatus(session_id!, valuation_id!);
      setSuccess(result.status === 'paid');
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
          <Text style={styles.loadingText}>Verifica pagamento...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenBackground />
      <View style={styles.container}>
        <View style={styles.iconContainer}>
          <Check size={56} color={COLORS.brand.primary} strokeWidth={2} />
        </View>
        <Text style={styles.title}>Richiesta Inviata!</Text>
        <Text style={styles.subtitle}>
          Grazie per la tua richiesta di valutazione. Un nostro esperto esaminer\u00e0 il tuo oggetto e ti contatter\u00e0 entro 48 ore.
        </Text>

        <View style={styles.infoBox}>
          <MessageCircle size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
          <Text style={styles.infoText}>
            Potrai chattare con l'operatore direttamente dall'app per ricevere la valutazione finale.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push('/my-valuations')}
        >
          <Text style={styles.buttonText}>Vedi Le Mie Valutazioni</Text>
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
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 16, color: COLORS.text.secondary, marginTop: SPACING.md },
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.xl },
  iconContainer: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: COLORS.brand.primary + '15',
    justifyContent: 'center', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  title: { fontSize: 26, fontFamily: FONTS.heading, color: COLORS.text.primary, marginBottom: SPACING.sm },
  subtitle: {
    fontSize: 15, fontFamily: FONTS.body, color: COLORS.text.secondary,
    textAlign: 'center', lineHeight: 22, marginBottom: SPACING.lg,
  },
  infoBox: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.primary + '10', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.xl, width: '100%',
  },
  infoText: { flex: 1, fontSize: 13, color: COLORS.text.secondary },
  button: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, paddingHorizontal: SPACING.xl, width: '100%',
    alignItems: 'center', marginBottom: SPACING.md,
  },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontFamily: FONTS.bodyBold },
  secondaryBtn: { paddingVertical: SPACING.md },
  secondaryText: { color: COLORS.text.muted, fontSize: 14 },
});
