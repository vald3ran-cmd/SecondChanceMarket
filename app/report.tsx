import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Flag, Check } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';

const REASONS = [
  'Contenuto inappropriato',
  'Truffa o frode',
  'Articolo contraffatto',
  'Comportamento molesto',
  'Spam',
  'Altro',
];

export default function ReportScreen() {
  const { type, id } = useLocalSearchParams<{ type: string; id: string }>();
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const router = useRouter();

  async function handleSubmit() {
    if (!reason) {
      Alert.alert('Attenzione', 'Seleziona un motivo');
      return;
    }
    setLoading(true);
    try {
      await api.createReport({
        reported_type: type || 'user',
        reported_id: id || '',
        reason,
        description,
      });
      setSent(true);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Segnalazione fallita');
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
          <Text style={styles.successTitle}>Segnalazione Inviata</Text>
          <Text style={styles.successText}>
            Grazie per la tua segnalazione. Il nostro team la esaminerà al più presto.
          </Text>
          <TouchableOpacity
            style={styles.button}
            onPress={() => router.back()}
          >
            <Text style={styles.buttonText}>Chiudi</Text>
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
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>
          <Flag size={20} color={COLORS.status.error} strokeWidth={1.5} />
          <Text style={styles.headerTitle}>Segnala {type === 'listing' ? 'Annuncio' : 'Utente'}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Motivo della segnalazione</Text>
          <View style={styles.reasonsContainer}>
            {REASONS.map(r => (
              <TouchableOpacity
                key={r}
                style={[styles.reasonBtn, reason === r && styles.reasonBtnActive]}
                onPress={() => setReason(r)}
              >
                <Text style={[styles.reasonText, reason === r && styles.reasonTextActive]}>
                  {r}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Descrizione (opzionale)</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Fornisci dettagli aggiuntivi..."
            placeholderTextColor={COLORS.text.muted}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />

          <TouchableOpacity
            style={[styles.submitBtn, loading && styles.buttonDisabled]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <Text style={styles.submitText}>Invia Segnalazione</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  backBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary, flex: 1 },
  scroll: { padding: SPACING.lg },
  label: {
    fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    marginBottom: SPACING.sm, textTransform: 'uppercase', letterSpacing: 0.5,
  },
  reasonsContainer: {
    flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  reasonBtn: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full, borderWidth: 1, borderColor: COLORS.border.light,
    backgroundColor: 'rgba(255,255,240,0.85)',
  },
  reasonBtnActive: {
    backgroundColor: COLORS.status.error + '15',
    borderColor: COLORS.status.error,
  },
  reasonText: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary },
  reasonTextActive: { color: COLORS.status.error, fontFamily: FONTS.bodySemiBold },
  input: {
    backgroundColor: 'rgba(255,255,240,0.85)',
    borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 12,
    fontSize: 15, fontFamily: FONTS.body, color: COLORS.text.primary,
    marginBottom: SPACING.lg,
  },
  textArea: { minHeight: 100 },
  submitBtn: {
    backgroundColor: COLORS.status.error,
    borderRadius: RADIUS.full,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  submitText: { color: COLORS.text.inverse, fontSize: 16, fontFamily: FONTS.bodyBold },
  button: {
    backgroundColor: COLORS.brand.primary,
    borderRadius: RADIUS.full,
    paddingVertical: 16,
    alignItems: 'center',
    width: '100%',
  },
  buttonText: { color: COLORS.text.inverse, fontSize: 16, fontFamily: FONTS.bodyBold },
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
