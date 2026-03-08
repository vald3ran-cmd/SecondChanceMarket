import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Mail, Check } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const router = useRouter();

  async function handleSubmit() {
    if (!email.trim()) {
      Alert.alert('Attenzione', 'Inserisci la tua email');
      return;
    }
    setLoading(true);
    try {
      await api.forgotPassword(email.trim());
      setSent(true);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Richiesta fallita');
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.successContainer}>
          <View style={styles.successIcon}>
            <Check size={48} color={COLORS.brand.primary} strokeWidth={2} />
          </View>
          <Text style={styles.successTitle}>Email Inviata!</Text>
          <Text style={styles.successText}>
            Se l'indirizzo {email} è registrato, riceverai un'email con le istruzioni per reimpostare la password.
          </Text>
          <TouchableOpacity
            style={styles.button}
            onPress={() => router.replace('/login')}
          >
            <Text style={styles.buttonText}>Torna al Login</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenBackground />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <ArrowLeft size={24} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>

          <View style={styles.header}>
            <View style={styles.iconContainer}>
              <Mail size={40} color={COLORS.brand.primary} strokeWidth={1.5} />
            </View>
            <Text style={styles.title}>Password Dimenticata?</Text>
            <Text style={styles.subtitle}>
              Inserisci l'email del tuo account e ti invieremo un link per reimpostare la password.
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              testID="forgot-email-input"
              style={styles.input}
              placeholder="nome@email.com"
              placeholderTextColor={COLORS.text.muted}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <TouchableOpacity
              testID="forgot-submit-btn"
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.text.inverse} />
              ) : (
                <Text style={styles.buttonText}>Invia Link di Recupero</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, padding: SPACING.lg },
  backBtn: {
    width: 44, height: 44, justifyContent: 'center', alignItems: 'flex-start',
    marginBottom: SPACING.md,
  },
  header: { alignItems: 'center', marginBottom: SPACING.xl },
  iconContainer: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: COLORS.brand.primary + '15',
    justifyContent: 'center', alignItems: 'center',
    marginBottom: SPACING.md,
  },
  title: {
    fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary,
    marginBottom: SPACING.sm,
  },
  subtitle: {
    fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary,
    textAlign: 'center', lineHeight: 20,
  },
  form: { width: '100%' },
  label: {
    fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    marginBottom: SPACING.xs, marginLeft: SPACING.xs,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  input: {
    backgroundColor: 'rgba(255,255,240,0.85)',
    borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14,
    fontSize: 16, fontFamily: FONTS.body, color: COLORS.text.primary,
    marginBottom: SPACING.md,
  },
  button: {
    backgroundColor: COLORS.brand.primary,
    borderRadius: RADIUS.full,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: SPACING.sm,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: {
    color: COLORS.text.inverse, fontSize: 16, fontFamily: FONTS.bodyBold,
  },
  successContainer: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    padding: SPACING.xl,
  },
  successIcon: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: COLORS.brand.primary + '15',
    justifyContent: 'center', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  successTitle: {
    fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary,
    marginBottom: SPACING.md,
  },
  successText: {
    fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary,
    textAlign: 'center', lineHeight: 22, marginBottom: SPACING.xl,
  },
});
