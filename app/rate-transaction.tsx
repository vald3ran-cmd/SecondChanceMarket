import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Star, Check } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';

export default function RateTransactionScreen() {
  const { transactionId, otherUserName } = useLocalSearchParams<{ transactionId: string; otherUserName: string }>();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [canRate, setCanRate] = useState(true);
  const [sent, setSent] = useState(false);
  const router = useRouter();

  useEffect(() => {
    checkCanRate();
  }, []);

  async function checkCanRate() {
    try {
      const result = await api.canRateTransaction(transactionId || '');
      setCanRate(result.can_rate);
      if (!result.can_rate) {
        Alert.alert('Info', result.reason);
      }
    } catch (e) {
      setCanRate(false);
    }
  }

  async function handleSubmit() {
    if (rating === 0) {
      Alert.alert('Attenzione', 'Seleziona una valutazione');
      return;
    }
    setLoading(true);
    try {
      await api.createRating({
        transaction_id: transactionId || '',
        rating,
        comment,
      });
      setSent(true);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Valutazione fallita');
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
          <Text style={styles.successTitle}>Grazie!</Text>
          <Text style={styles.successText}>
            La tua valutazione è stata inviata e aiuterà altri utenti della community.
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
          <Star size={20} color={COLORS.brand.accent} strokeWidth={1.5} />
          <Text style={styles.headerTitle}>Lascia una Valutazione</Text>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.userInfo}>
            <Text style={styles.ratingFor}>Come valuteresti</Text>
            <Text style={styles.userName}>{otherUserName || 'l\'utente'}?</Text>
          </View>

          <View style={styles.starsContainer}>
            {[1, 2, 3, 4, 5].map(star => (
              <TouchableOpacity
                key={star}
                onPress={() => setRating(star)}
                disabled={!canRate}
              >
                <Star
                  size={44}
                  color={star <= rating ? COLORS.brand.accent : COLORS.border.light}
                  fill={star <= rating ? COLORS.brand.accent : 'transparent'}
                  strokeWidth={1.5}
                />
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.ratingLabel}>
            {rating === 0 ? 'Tocca le stelle per valutare' :
             rating === 1 ? 'Pessimo' :
             rating === 2 ? 'Scarso' :
             rating === 3 ? 'Nella media' :
             rating === 4 ? 'Buono' : 'Eccellente'}
          </Text>

          <Text style={styles.label}>Commento (opzionale)</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Racconta la tua esperienza..."
            placeholderTextColor={COLORS.text.muted}
            value={comment}
            onChangeText={setComment}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            editable={canRate}
          />

          <TouchableOpacity
            style={[styles.submitBtn, (loading || !canRate) && styles.buttonDisabled]}
            onPress={handleSubmit}
            disabled={loading || !canRate}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <Text style={styles.submitText}>Invia Valutazione</Text>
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
  userInfo: { alignItems: 'center', marginBottom: SPACING.lg },
  ratingFor: { fontSize: 16, fontFamily: FONTS.body, color: COLORS.text.secondary },
  userName: { fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary },
  starsContainer: {
    flexDirection: 'row', justifyContent: 'center', gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  ratingLabel: {
    fontSize: 16, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.accent,
    textAlign: 'center', marginBottom: SPACING.xl,
  },
  label: {
    fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    marginBottom: SPACING.sm, textTransform: 'uppercase', letterSpacing: 0.5,
  },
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
    backgroundColor: COLORS.brand.primary,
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
