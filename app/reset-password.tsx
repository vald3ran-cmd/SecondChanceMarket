import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Lock, Check, AlertCircle } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';

export default function ResetPasswordScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const router = useRouter();

  if (!token) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.errorContainer}>
          <View style={styles.errorIcon}>
            <AlertCircle size={48} color={COLORS.status.error} strokeWidth={2} />
          </View>
          <Text style={styles.errorTitle}>Link Non Valido</Text>
          <Text style={styles.errorText}>
            Il link di recupero password non è valido o è scaduto.
          </Text>
          <TouchableOpacity
            style={styles.button}
            onPress={() => router.replace('/forgot-password')}
          >
            <Text style={styles.buttonText}>Richiedi Nuovo Link</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  async function handleSubmit() {
    if (!password.trim() || password.length < 6) {
      Alert.alert('Attenzione', 'La password deve avere almeno 6 caratteri');
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert('Attenzione', 'Le password non corrispondono');
      return;
    }
    setLoading(true);
    try {
      await api.resetPassword(token, password);
      setSuccess(true);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Ripristino password fallito');
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.successContainer}>
          <View style={styles.successIcon}>
            <Check size={48} color={COLORS.brand.primary} strokeWidth={2} />
          </View>
          <Text style={styles.successTitle}>Password Aggiornata!</Text>
          <Text style={styles.successText}>
            La tua password è stata reimpostata con successo. Ora puoi accedere con la nuova password.
          </Text>
          <TouchableOpacity
            style={styles.button}
            onPress={() => router.replace('/login')}
          >
            <Text style={styles.buttonText}>Vai al Login</Text>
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
          <View style={styles.header}>
            <View style={styles.iconContainer}>
              <Lock size={40} color={COLORS.brand.primary} strokeWidth={1.5} />
            </View>
            <Text style={styles.title}>Nuova Password</Text>
            <Text style={styles.subtitle}>
              Inserisci la tua nuova password. Assicurati che sia sicura e facile da ricordare.
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Nuova Password</Text>
            <TextInput
              testID="reset-password-input"
              style={styles.input}
              placeholder="Minimo 6 caratteri"
              placeholderTextColor={COLORS.text.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <Text style={styles.label}>Conferma Password</Text>
            <TextInput
              testID="reset-confirm-input"
              style={styles.input}
              placeholder="Ripeti la password"
              placeholderTextColor={COLORS.text.muted}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
            />

            <TouchableOpacity
              testID="reset-submit-btn"
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.text.inverse} />
              ) : (
                <Text style={styles.buttonText}>Reimposta Password</Text>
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
  scroll: { flexGrow: 1, justifyContent: 'center', padding: SPACING.lg },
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
  errorContainer: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    padding: SPACING.xl,
  },
  errorIcon: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: COLORS.status.error + '15',
    justifyContent: 'center', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  errorTitle: {
    fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary,
    marginBottom: SPACING.md,
  },
  errorText: {
    fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary,
    textAlign: 'center', lineHeight: 22, marginBottom: SPACING.xl,
  },
});
