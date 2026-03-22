import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert, Dimensions
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronDown, MapPin, Search } from 'lucide-react-native';
import { useAuth } from '../src/auth';
import { api } from '../src/api';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { Watermark } from '../src/components/Watermark';

const { width } = Dimensions.get('window');

type MacroArea = {
  regione: string;
  province: { nome: string; lat: number; lng: number }[];
};

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [macroAreas, setMacroAreas] = useState<MacroArea[]>([]);
  const [selectedRegione, setSelectedRegione] = useState('');
  const [selectedProvincia, setSelectedProvincia] = useState('');
  const [showRegioni, setShowRegioni] = useState(false);
  const [showProvince, setShowProvince] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [provinciaSearch, setProvinciaSearch] = useState('');
  const { register } = useAuth();
  const router = useRouter();

  useEffect(() => {
    api.getMacroAreas().then(setMacroAreas).catch(console.error);
  }, []);

  const currentRegion = macroAreas.find(a => a.regione === selectedRegione);
  const provinces = currentRegion?.province || [];
  
  const filteredProvinces = provinciaSearch 
    ? provinces.filter(prov => prov.nome.toLowerCase().startsWith(provinciaSearch.toLowerCase()))
    : provinces;

  async function handleRegister() {
    if (!name.trim() || !email.trim() || !password.trim()) {
      Alert.alert('Attenzione', 'Compila tutti i campi');
      return;
    }
    if (password.length < 6) {
      Alert.alert('Attenzione', 'La password deve avere almeno 6 caratteri');
      return;
    }
    if (!selectedRegione || !selectedProvincia) {
      Alert.alert('Attenzione', 'Seleziona la tua regione e provincia');
      return;
    }
    if (!acceptedPrivacy || !acceptedRules) {
      Alert.alert('Attenzione', 'Devi accettare la Privacy Policy e le Regole per registrarti');
      return;
    }
    setLoading(true);
    try {
      await register(name.trim(), email.trim(), password, selectedRegione, selectedProvincia, acceptedPrivacy, acceptedRules);
      router.replace('/(tabs)');
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Registrazione fallita');
    } finally {
      setLoading(false);
    }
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

            <View style={styles.areaSection}>
              <View style={styles.areaTitleRow}>
                <MapPin size={16} color={COLORS.brand.primary} strokeWidth={1.5} />
                <Text style={styles.areaTitle}>La tua zona</Text>
              </View>

              <Text style={styles.label}>Regione</Text>
              <TouchableOpacity
                testID="regione-selector"
                style={styles.selector}
                onPress={() => { setShowRegioni(!showRegioni); setShowProvince(false); }}
              >
                <Text style={[styles.selectorText, !selectedRegione && { color: COLORS.text.muted }]}>
                  {selectedRegione || 'Seleziona regione'}
                </Text>
                <ChevronDown size={18} color={COLORS.text.muted} strokeWidth={1.5} />
              </TouchableOpacity>
              {showRegioni && (
                <View style={styles.dropdown}>
                  <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                    {macroAreas.map(area => (
                      <TouchableOpacity
                        testID={`regione-${area.regione}`}
                        key={area.regione}
                        style={[styles.dropdownItem, selectedRegione === area.regione && styles.dropdownItemActive]}
                        onPress={() => {
                          setSelectedRegione(area.regione);
                          setSelectedProvincia('');
                          setProvinciaSearch('');
                          setShowRegioni(false);
                        }}
                      >
                        <Text style={[styles.dropdownText, selectedRegione === area.regione && { color: COLORS.brand.primary, fontWeight: '600' }]}>
                          {area.regione}
                        </Text>
                        <Text style={styles.dropdownCount}>{area.province.length} prov.</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              {selectedRegione ? (
                <>
                  <Text style={styles.label}>Provincia</Text>
                  <TouchableOpacity
                    testID="provincia-selector"
                    style={styles.selector}
                    onPress={() => { setShowProvince(!showProvince); setShowRegioni(false); setProvinciaSearch(''); }}
                  >
                    <Text style={[styles.selectorText, !selectedProvincia && { color: COLORS.text.muted }]}>
                      {selectedProvincia || 'Seleziona provincia'}
                    </Text>
                    <ChevronDown size={18} color={COLORS.text.muted} strokeWidth={1.5} />
                  </TouchableOpacity>
                  {showProvince && (
                    <View style={styles.dropdown}>
                      <View style={styles.searchContainer}>
                        <Search size={16} color={COLORS.text.muted} strokeWidth={1.5} />
                        <TextInput
                          style={styles.searchInput}
                          placeholder="Cerca provincia..."
                          placeholderTextColor={COLORS.text.muted}
                          value={provinciaSearch}
                          onChangeText={setProvinciaSearch}
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                      </View>
                      <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                        {filteredProvinces.length > 0 ? (
                          filteredProvinces.map(prov => (
                            <TouchableOpacity
                              testID={`provincia-${prov.nome}`}
                              key={prov.nome}
                              style={[styles.dropdownItem, selectedProvincia === prov.nome && styles.dropdownItemActive]}
                              onPress={() => {
                                setSelectedProvincia(prov.nome);
                                setShowProvince(false);
                                setProvinciaSearch('');
                              }}
                            >
                              <Text style={[styles.dropdownText, selectedProvincia === prov.nome && { color: COLORS.brand.primary, fontWeight: '600' }]}>
                                {prov.nome}
                              </Text>
                            </TouchableOpacity>
                          ))
                        ) : (
                          <View style={styles.noResults}>
                            <Text style={styles.noResultsText}>Nessuna provincia trovata</Text>
                          </View>
                        )}
                      </ScrollView>
                    </View>
                  )}
                </>
              ) : null}
            </View>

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

            <TouchableOpacity testID="go-to-login-btn" style={styles.linkContainer} onPress={() => router.back()}>
              <Text style={styles.linkText}>Hai già un account? </Text>
              <Text style={styles.linkTextBold}>Accedi</Text>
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
  areaSection: {
    backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.brand.primary + '20',
  },
  areaTitleRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  areaTitle: { fontSize: 15, fontWeight: '700', color: COLORS.brand.primary },
  selector: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 12, marginBottom: SPACING.sm,
  },
  selectorText: { fontSize: 15, color: COLORS.text.primary },
  dropdown: {
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    marginBottom: SPACING.sm, overflow: 'hidden',
  },
  dropdownScroll: { maxHeight: 200 },
  dropdownItem: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingVertical: 11,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  dropdownItemActive: { backgroundColor: COLORS.brand.primary + '10' },
  dropdownText: { fontSize: 14, color: COLORS.text.primary },
  dropdownCount: { fontSize: 11, color: COLORS.text.muted },
  searchContainer: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
    backgroundColor: COLORS.bg.tertiary,
  },
  searchInput: {
    flex: 1, marginLeft: SPACING.sm,
    fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.primary,
    paddingVertical: 4,
  },
  noResults: {
    padding: SPACING.md, alignItems: 'center',
  },
  noResultsText: {
    fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.muted,
  },
  button: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, alignItems: 'center', marginTop: SPACING.sm,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  linkContainer: {
    flexDirection: 'row', justifyContent: 'center',
    marginTop: SPACING.lg, paddingVertical: SPACING.sm,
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
  guestDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 24,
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
    marginBottom: SPACING.xxl,
  },
  guestBtnText: {
    fontSize: 16,
    fontFamily: FONTS.bodySemiBold,
    color: COLORS.brand.primary,
  },
});