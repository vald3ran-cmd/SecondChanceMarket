import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { CheckCircle } from 'lucide-react-native';
import { Watermark } from '../src/components/Watermark';
import { api } from '../src/api';
import { COLORS, SPACING, RADIUS } from '../src/theme';

export default function PaymentSuccessScreen() {
  const { session_id } = useLocalSearchParams<{ session_id: string }>();
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (session_id) {
      verifyPayment(session_id);
    } else {
      setChecking(false);
      setConfirmed(true);
    }
  }, [session_id]);

  async function verifyPayment(sid: string) {
    try {
      const status = await api.checkPaymentStatus(sid);
      if (status.payment_status === 'paid') {
        setConfirmed(true);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setChecking(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <Watermark />
      <View style={styles.container}>
        {checking ? (
          <>
            <ActivityIndicator size="large" color={COLORS.brand.primary} />
            <Text style={styles.text}>Verifica pagamento in corso...</Text>
          </>
        ) : (
          <>
            <View style={styles.iconCircle}>
              <CheckCircle size={64} color={COLORS.status.success} strokeWidth={1.5} />
            </View>
            <Text style={styles.title}>Pagamento Completato!</Text>
            <Text style={styles.subtitle}>
              Ora puoi chattare con il venditore per organizzare il ritiro.
            </Text>
            <TouchableOpacity
              testID="go-to-chats-btn"
              style={styles.button}
              onPress={() => router.replace('/(tabs)/chats')}
            >
              <Text style={styles.buttonText}>Vai alle Chat</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="go-home-btn"
              style={styles.secondaryButton}
              onPress={() => router.replace('/(tabs)')}
            >
              <Text style={styles.secondaryText}>Torna alla Home</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.xl },
  iconCircle: {
    width: 120, height: 120, borderRadius: 60,
    backgroundColor: COLORS.status.success + '15',
    justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.lg,
  },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.text.primary, textAlign: 'center' },
  subtitle: {
    fontSize: 15, color: COLORS.text.secondary, textAlign: 'center',
    marginTop: SPACING.sm, marginBottom: SPACING.xl, lineHeight: 22,
  },
  text: { fontSize: 15, color: COLORS.text.secondary, marginTop: SPACING.md },
  button: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, paddingHorizontal: SPACING.xl,
    width: '100%', alignItems: 'center',
  },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  secondaryButton: {
    marginTop: SPACING.md, paddingVertical: SPACING.md,
  },
  secondaryText: { color: COLORS.brand.primary, fontSize: 15, fontWeight: '600' },
});
