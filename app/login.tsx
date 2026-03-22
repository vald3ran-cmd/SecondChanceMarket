import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert, Dimensions, Image
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';

const { width } = Dimensions.get('window');

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const router = useRouter();

  async function handleLogin() {
    if (!email.trim() || !password.trim()) {
      Alert.alert('Attenzione', 'Compila tutti i campi');
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password);
      router.replace('/(tabs)');
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Login fallito');
    } finally {
      setLoading(false);
    }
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
            <Image
              source={require('../assets/logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={styles.title}>Second Chance</Text>
            <Text style={styles.titleAccent}>Market</Text>
            <Text style={styles.subtitle}>Il mercatino digitale della tua comunità</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              testID="login-email-input"
              style={styles.input}
              placeholder="nome@email.com"
              placeholderTextColor={COLORS.text.muted}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.label}>Password</Text>
            <TextInput
              testID="login-password-input"
              style={styles.input}
              placeholder="La tua password"
              placeholderTextColor={COLORS.text.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <TouchableOpacity
              testID="login-submit-btn"
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.text.inverse} />
              ) : (
                <Text style={styles.buttonText}>Accedi</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="go-to-register-btn"
              style={styles.linkContainer}
              onPress={() => router.push('/register')}
            >
              <Text style={styles.linkText}>Non hai un account? </Text>
              <Text style={styles.linkTextBold}>Registrati</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="forgot-password-btn"
              style={styles.forgotContainer}
              onPress={() => router.push('/forgot-password')}
            >
              <Text style={styles.forgotText}>Password dimenticata?</Text>
            </TouchableOpacity>

            <View style={styles.guestDivider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>oppure</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity 
              testID="guest-access-btn"
              style={styles.guestBtn} 
              onPress={() => router.replace('/(tabs)')}
            >
              <Text style={styles.guestBtnText}>Continua come ospite</Text>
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
  logo: {
    width: 120, height: 120, marginBottom: SPACING.md,
  },
  title: {
    fontSize: 32, fontFamily: FONTS.heading, color: COLORS.text.primary,
  },
  titleAccent: {
    fontSize: 32, fontFamily: FONTS.heading, color: COLORS.brand.primary,
    marginTop: -4,
  },
  subtitle: {
    fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary,
    marginTop: SPACING.sm, textAlign: 'center',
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
  linkContainer: {
    flexDirection: 'row', justifyContent: 'center',
    marginTop: SPACING.lg, paddingVertical: SPACING.sm,
  },
  linkText: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary },
  linkTextBold: { fontSize: 14, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  forgotContainer: { alignItems: 'center', marginTop: SPACING.md },
  forgotText: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.muted },
  guestDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 32,
    marginBottom: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border.light,
  },
  dividerText: {
    marginHorizontal: 16,
    fontSize: 13,
    fontFamily: FONTS.body,
    color: COLORS.text.muted,
  },
  guestBtn: {
    borderWidth: 1.5,
    borderColor: COLORS.brand.primary,
    borderRadius: RADIUS.full,
    paddingVertical: 14,
    alignItems: 'center',
  },
  guestBtnText: {
    fontSize: 16,
    fontFamily: FONTS.bodySemiBold,
    color: COLORS.brand.primary,
  },
});