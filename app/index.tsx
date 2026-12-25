import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/auth';
import { COLORS, FONTS, SPACING } from '../src/theme';

export default function Index() {
  const { loading } = useAuth();
  const router = useRouter();
  const [slow, setSlow] = useState(false);

  // The server may take up to a minute to wake up: say so instead of showing only a spinner.
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!loading) {
      router.replace('/(tabs)');
    }
  }, [loading]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={COLORS.brand.primary} />
      {slow && <Text style={styles.text}>Il primo avvio può richiedere fino a un minuto. Ci siamo quasi…</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.bg.primary,
    padding: SPACING.lg,
  },
  text: { marginTop: SPACING.md, textAlign: 'center', fontFamily: FONTS.body, fontSize: 14, color: COLORS.text.secondary },
});