import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert, Dimensions
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, MapPin, Navigation, Globe, Building2 } from 'lucide-react-native';
import * as Location from 'expo-location';
import { useAuth } from '../src/auth';
import { coordsForCity } from '../src/geo';
import { showPermissionAlert } from '../src/permissions';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { Watermark } from '../src/components/Watermark';

const { width } = Dimensions.get('window');

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  
  // New international location fields
  const [paese, setPaese] = useState('');
  const [citta, setCitta] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [detectingLocation, setDetectingLocation] = useState(false);
  
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const { register, setGuestMode } = useAuth();
  const router = useRouter();

  // Auto-detect location on mount
  useEffect(() => {
    detectLocation();
  }, []);

  async function detectLocation() {
    setDetectingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        showPermissionAlert(
          'Permesso posizione',
          'Per rilevare automaticamente la tua posizione, abilita i permessi nelle impostazioni. In alternativa, scrivi tu paese e città.',
          { onReturn: detectIfAllowed },
        );
        setDetectingLocation(false);
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setLatitude(location.coords.latitude);
      setLongitude(location.coords.longitude);

      // Reverse geocoding to get city and country
      const [address] = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });

      if (address) {
        setPaese(address.country || '');
        setCitta(address.city || address.subregion || address.region || '');
      }
    } catch (error) {
      console.log('Location detection error:', error);
    } finally {
      setDetectingLocation(false);
    }
  }

  // Back from the phone settings: detect only if the permission is now granted, without asking again.
  async function detectIfAllowed() {
    const { granted } = await Location.getForegroundPermissionsAsync();
    if (granted) detectLocation();
  }

  async function handleRegister() {
    if (!name.trim() || !email.trim() || !password.trim()) {
      Alert.alert('Attenzione', 'Compila tutti i campi');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Attenzione', 'La password deve avere almeno 6 caratteri');
      return;
    }
    if (!paese.trim() || !citta.trim()) {
      Alert.alert('Attenzione', 'Inserisci il tuo paese e la tua città');
      return;
    }
    if (!acceptedPrivacy || !acceptedRules) {
      Alert.alert('Attenzione', 'Devi accettare la Privacy Policy e le Regole per registrarti');
      return;
    }
    setLoading(true);
    try {
      let coords = latitude != null && longitude != null ? { latitude, longitude } : null;
      if (!coords) coords = await coordsForCity(citta.trim(), paese.trim());
      if (!coords) {
        Alert.alert('Città non trovata', 'Controlla città e paese, oppure usa "Rileva posizione".');
        return;
      }
      await register({
        name: name.trim(),
        email: email.trim(),
        password,
        paese: paese.trim(),
        citta: citta.trim(),
        latitude: coords.latitude,
        longitude: coords.longitude,
        acceptedPrivacy,
        acceptedRules,
      });
      router.replace('/(tabs)');
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Registrazione fallita');
    } finally {
      setLoading(false);
    }
  }

  async function handleGuestMode() {
    setGuestMode(true);
    router.replace('/(tabs)');
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <ScreenBackground />
          <Watermark />

          <TouchableOpacity testID="register-back-btn" style={styles.backBtn} onPress={() => router.back()}>
            <ArrowLeft size={24} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>

          <View style={styles.header}>
            <Text style={styles.title}>Crea Account</Text>
            <Text style={styles.subtitle}>Unisciti alla comunità del riuso</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Nome</Text>
            <TextInput
              testID="register-name-input"
              style={styles.input}
              placeholder="Il tuo nome"
              placeholderTextColor={COLORS.text.muted}
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />

            <Text style={styles.label}>Email</Text>
            <TextInput
              testID="register-email-input"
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
              testID="register-password-input"
              style={styles.input}
              placeholder="Minimo 6 caratteri"
              placeholderTextColor={COLORS.text.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            {/* Location Section */}
            <View style={styles.locationSection}>
              <View style={styles.locationTitleRow}>
                <MapPin size={16} color={COLORS.brand.primary} strokeWidth={1.5} />
                <Text style={styles.locationTitle}>La tua posizione</Text>
              </View>

              {/* Detect Location Button */}
              <TouchableOpacity
                testID="detect-location-btn"
                style={styles.detectBtn}
                onPress={detectLocation}
                disabled={detectingLocation}
              >
                {detectingLocation ? (
                  <ActivityIndicator size="small" color={COLORS.brand.primary} />
                ) : (
                  <Navigation size={18} color={COLORS.brand.primary} strokeWidth={1.5} />
                )}
                <Text style={styles.detectBtnText}>
                  {detectingLocation ? 'Rilevamento...' : 'Rileva posizione automatica'}
                </Text>
              </TouchableOpacity>

              {/* Country Input */}
              <View style={styles.inputWithIcon}>
                <Globe size={18} color={COLORS.text.muted} strokeWidth={1.5} />
                <TextInput
                  testID="register-paese-input"
                  style={styles.inputField}
                  placeholder="Paese (es. Italia, Spain, UK)"
                  placeholderTextColor={COLORS.text.muted}
                  value={paese}
                  onChangeText={setPaese}
                  autoCapitalize="words"
                />
              </View>

              {/* City Input */}
              <View style={styles.inputWithIcon}>
                <Building2 size={18} color={COLORS.text.muted} strokeWidth={1.5} />
                <TextInput
                  testID="register-citta-input"
                  style={styles.inputField}
                  placeholder="Città (es. Roma, Madrid, London)"
                  placeholderTextColor={COLORS.text.muted}
                  value={citta}
                  onChangeText={setCitta}
                  autoCapitalize="words"
                />
              </View>

              {latitude && longitude && (
                <Text style={styles.coordsHint}>
                  Coordinate GPS rilevate
                </Text>
              )}
            </View>

            {/* Legal acceptance */}
            <View style={styles.legalSection}>
              <TouchableOpacity
                testID="accept-privacy-checkbox"
                style={styles.checkboxRow}
                onPress={() => setAcceptedPrivacy(!acceptedPrivacy)}
              >
                <View style={[styles.checkbox, acceptedPrivacy && styles.checkboxChecked]}>
                  {acceptedPrivacy && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <Text style={styles.checkboxLabel}>
                  Ho letto e accetto la{' '}
                </Text>
                <TouchableOpacity onPress={() => router.push('/privacy')}>
                  <Text style={styles.legalLink}>Privacy Policy</Text>
                </TouchableOpacity>
              </TouchableOpacity>

              <TouchableOpacity
                testID="accept-rules-checkbox"
                style={styles.checkboxRow}
                onPress={() => setAcceptedRules(!acceptedRules)}
              >
                <View style={[styles.checkbox, acceptedRules && styles.checkboxChecked]}>
                  {acceptedRules && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <Text style={styles.checkboxLabel}>
                  Ho letto e accetto le{' '}
                </Text>
                <TouchableOpacity onPress={() => router.push('/rules')}>
                  <Text style={styles.legalLink}>Regole della Community</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              testID="register-submit-btn"
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleRegister}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator color={COLORS.text.inverse} />
              ) : (
                <Text style={styles.buttonText}>Registrati</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="guest-mode-btn"
              style={styles.guestBtn}
              onPress={handleGuestMode}
            >
              <Text style={styles.guestBtnText}>Continua come Ospite</Text>
            </TouchableOpacity>

            <TouchableOpacity testID="go-to-login-btn" style={styles.linkContainer} onPress={() => router.back()}>
              <Text style={styles.linkText}>Hai già un account? </Text>
              <Text style={styles.linkTextBold}>Accedi</Text>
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
  scroll: { flexGrow: 1, padding: SPACING.lg, paddingTop: SPACING.xl },
  backBtn: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center', marginLeft: -SPACING.sm },
  header: { alignItems: 'center', marginBottom: SPACING.lg, marginTop: SPACING.sm },
  title: { fontSize: 28, fontFamily: FONTS.heading, color: COLORS.text.primary },
  subtitle: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, marginTop: SPACING.xs },
  form: { width: '100%' },
  label: {
    fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    marginBottom: SPACING.xs, marginLeft: SPACING.xs,
    textTransform: 'uppercase', letterSpacing: 0.5,
  },
  input: {
    backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14,
    fontSize: 16, fontFamily: FONTS.body, color: COLORS.text.primary, marginBottom: SPACING.md,
  },
  locationSection: {
    backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.brand.primary + '20',
  },
  locationTitleRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  locationTitle: { fontSize: 15, fontWeight: '700', color: COLORS.brand.primary },
  detectBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.primary + '15', borderRadius: RADIUS.md,
    paddingVertical: 12, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.brand.primary + '30',
  },
  detectBtnText: { fontSize: 14, fontWeight: '600', color: COLORS.brand.primary },
  inputWithIcon: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, marginBottom: SPACING.sm,
  },
  inputField: {
    flex: 1, paddingVertical: 12, paddingLeft: SPACING.sm,
    fontSize: 15, color: COLORS.text.primary,
  },
  coordsHint: {
    fontSize: 12, color: COLORS.status.success, textAlign: 'center',
    marginTop: SPACING.xs,
  },
  button: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, alignItems: 'center', marginTop: SPACING.sm,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  guestBtn: {
    borderRadius: RADIUS.full, paddingVertical: 14, alignItems: 'center',
    marginTop: SPACING.md, borderWidth: 1, borderColor: COLORS.border.medium,
  },
  guestBtnText: { fontSize: 15, fontWeight: '600', color: COLORS.text.secondary },
  linkContainer: {
    flexDirection: 'row', justifyContent: 'center',
    marginTop: SPACING.lg, paddingVertical: SPACING.sm, marginBottom: SPACING.xxl,
  },
  linkText: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary },
  linkTextBold: { fontSize: 14, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  legalSection: {
    marginBottom: SPACING.md,
  },
  checkboxRow: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
    marginBottom: SPACING.md,
  },
  checkbox: {
    width: 24, height: 24, borderRadius: RADIUS.sm,
    borderWidth: 2, borderColor: COLORS.border.medium,
    justifyContent: 'center', alignItems: 'center',
    marginRight: SPACING.sm, backgroundColor: 'rgba(255,255,240,0.85)',
  },
  checkboxChecked: {
    backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary,
  },
  checkmark: { color: COLORS.text.inverse, fontSize: 14, fontFamily: FONTS.bodyBold },
  checkboxLabel: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.secondary },
  legalLink: { fontSize: 13, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary, textDecorationLine: 'underline' },
});