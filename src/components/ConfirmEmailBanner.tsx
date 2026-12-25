import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, AppState, ActivityIndicator } from 'react-native';
import { Mail } from 'lucide-react-native';
import { useAuth } from '../auth';
import { api } from '../api';
import { COLORS, SPACING, RADIUS, FONTS } from '../theme';

/** Shown until the user opens the link in the confirmation email. */
export function ConfirmEmailBanner() {
  const { user, refreshUser } = useAuth();
  const [sending, setSending] = useState(false);
  const pending = !!user?.needs_email_confirmation;

  // The link opens in the browser or mail app: check again when the user comes back.
  useEffect(() => {
    if (!pending) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshUser();
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  if (!pending) return null;

  async function resend() {
    setSending(true);
    try {
      await api.resendVerification();
      Alert.alert('Email inviata', `Apri il link che abbiamo mandato a ${user?.email}. Controlla anche lo spam.`);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Invio non riuscito');
      refreshUser();
    } finally {
      setSending(false);
    }
  }

  return (
    <View testID="confirm-email-banner" style={styles.box}>
      <View style={styles.head}>
        <Mail size={18} color={COLORS.brand.primary} strokeWidth={1.8} />
        <Text style={styles.title}>Conferma la tua email</Text>
      </View>
      <Text style={styles.text}>
        Per pubblicare, scrivere e comprare apri il link che abbiamo mandato a {user?.email}. Controlla anche lo spam.
      </Text>
      <View style={styles.actions}>
        <TouchableOpacity testID="resend-email-btn" onPress={resend} disabled={sending}>
          {sending ? <ActivityIndicator color={COLORS.brand.primary} /> : <Text style={styles.link}>Invia di nuovo</Text>}
        </TouchableOpacity>
        <TouchableOpacity testID="email-confirmed-btn" onPress={refreshUser}>
          <Text style={styles.link}>Ho confermato</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1, borderColor: COLORS.brand.primary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md, gap: SPACING.sm,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  title: { fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.text.primary },
  text: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20, color: COLORS.text.secondary },
  actions: { flexDirection: 'row', gap: SPACING.lg },
  link: { fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.brand.primary },
});
