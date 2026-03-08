import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { XCircle } from 'lucide-react-native';
import { Watermark } from '../src/components/Watermark';
import { COLORS, SPACING, RADIUS } from '../src/theme';

export default function PaymentCancelScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe}>
      <Watermark />
      <View style={styles.container}>
        <View style={styles.iconCircle}>
          <XCircle size={64} color={COLORS.status.error} strokeWidth={1.5} />
        </View>
        <Text style={styles.title}>Pagamento Annullato</Text>
        <Text style={styles.subtitle}>
          Il pagamento non è stato completato. L'articolo è ancora disponibile.
        </Text>
        <TouchableOpacity
          testID="cancel-go-home-btn"
          style={styles.button}
          onPress={() => router.replace('/(tabs)')}
        >
          <Text style={styles.buttonText}>Torna alla Home</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.xl },
  iconCircle: {
    width: 120, height: 120, borderRadius: 60,
    backgroundColor: COLORS.status.error + '15',
    justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.lg,
  },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.text.primary, textAlign: 'center' },
  subtitle: {
    fontSize: 15, color: COLORS.text.secondary, textAlign: 'center',
    marginTop: SPACING.sm, marginBottom: SPACING.xl, lineHeight: 22,
  },
  button: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, paddingHorizontal: SPACING.xl,
    width: '100%', alignItems: 'center',
  },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
});
