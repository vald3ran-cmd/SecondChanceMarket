import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Alert, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react-native';
import { api } from '../src/api';
import { useAuth } from '../src/auth';
import { COLORS, SPACING, RADIUS, SHADOW } from '../src/theme';

type Sale = {
  transaction_id: string; listing_title: string; price: number; shipping_price?: number; commission: number;
  seller_net: number; payout_status: string; created_at: string; auto_release_at?: string | null;
};

const PAYOUT_LABEL: Record<string, string> = {
  held: 'In custodia: consegna l\'oggetto',
  handed_over: 'Consegnato: in attesa di conferma',
  releasing: 'In trasferimento',
  released: 'Accreditato su Stripe',
  disputed: 'Contestato: pagamento sospeso',
  refunded: 'Annullato e rimborsato',
  transferred: 'Accreditato su Stripe',
  to_pay: 'In attesa di pagamento',
  paid_manually: 'Pagato',
};

export default function EarningsScreen() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [earnings, setEarnings] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const [s, e] = await Promise.all([api.connectStatus(), api.getEarnings()]);
      setStatus(s);
      setEarnings(e);
      refreshUser();  // payouts_ready decides whether the user can publish
    } catch (err: any) {
      Alert.alert('Errore', err.message || 'Impossibile caricare gli incassi');
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  // Refresh when coming back from the Stripe pages
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') load(); });
    return () => sub.remove();
  }, [load]);

  async function openStripe(kind: 'onboard' | 'dashboard') {
    setBusy(true);
    try {
      const res = kind === 'onboard' ? await api.connectOnboard() : await api.connectDashboard();
      await WebBrowser.openBrowserAsync(res.url);
      await load();
    } catch (err: any) {
      Alert.alert('Errore', err.message || 'Riprova tra poco');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={COLORS.brand.primary} /></View>;
  }

  const ready = status?.ready;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity testID="earnings-back-btn" onPress={() => router.back()} style={{ padding: SPACING.sm }}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.title}>Incassi e pagamenti</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACING.md, paddingBottom: SPACING.xl }}>
        <View style={styles.card}>
          <View style={styles.row}>
            {ready
              ? <CheckCircle2 size={20} color={COLORS.status.success} strokeWidth={1.8} />
              : <AlertCircle size={20} color={COLORS.status.warning} strokeWidth={1.8} />}
            <Text style={styles.cardTitle}>
              {ready ? 'Pagamenti attivi' : 'Configura i pagamenti'}
            </Text>
          </View>
          <Text style={styles.cardText}>
            {ready
              ? 'Puoi pubblicare annunci. Quando vendi, il pagamento resta in custodia fino alla consegna, poi arriva sul tuo conto Stripe e da lì sul tuo IBAN.'
              : 'Per pubblicare annunci e ricevere i soldi delle vendite inserisci i tuoi dati e il tuo IBAN su Stripe, il servizio di pagamento sicuro che usiamo. Serve una sola volta.'}
          </Text>
          <Text style={styles.cardText}>
            Pubblicare è gratis e quando vendi incassi tutto il prezzo: la protezione acquisti la paga chi compra.
            Ricevi il denaro quando chi compra conferma, oppure in automatico {earnings?.auto_release_days ?? 3} giorni
            dopo la consegna a mano o 14 giorni dopo la spedizione.
          </Text>
          <TouchableOpacity
            testID={ready ? 'stripe-dashboard-btn' : 'stripe-onboard-btn'}
            style={[styles.button, busy && { opacity: 0.6 }]}
            disabled={busy}
            onPress={() => openStripe(ready ? 'dashboard' : 'onboard')}
          >
            {busy
              ? <ActivityIndicator color={COLORS.text.inverse} />
              : <Text style={styles.buttonText}>
                  {ready ? 'Apri il mio conto Stripe' : status?.has_account ? 'Completa la configurazione' : 'Ricevi pagamenti'}
                </Text>}
          </TouchableOpacity>
        </View>

        <View style={styles.summary}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{(earnings?.total_sales ?? 0).toFixed(2)} €</Text>
            <Text style={styles.summaryLabel}>Venduto</Text>
          </View>
          {(earnings?.total_commission ?? 0) > 0 && (
            <View style={styles.summaryItem}>
              <Text style={styles.summaryValue}>{earnings.total_commission.toFixed(2)} €</Text>
              <Text style={styles.summaryLabel}>Commissioni</Text>
            </View>
          )}
          <View style={styles.summaryItem}>
            <Text style={styles.summaryValue}>{(earnings?.pending ?? 0).toFixed(2)} €</Text>
            <Text style={styles.summaryLabel}>In custodia</Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, { color: COLORS.brand.primary }]}>{(earnings?.total_net ?? 0).toFixed(2)} €</Text>
            <Text style={styles.summaryLabel}>Netto</Text>
          </View>
        </View>

        {(earnings?.sales ?? []).length === 0 ? (
          <Text style={styles.empty}>Nessuna vendita ancora.</Text>
        ) : (
          (earnings.sales as Sale[]).map(s => (
            <View key={s.transaction_id} style={styles.sale}>
              <Text style={styles.saleTitle}>{s.listing_title}</Text>
              <Text style={styles.saleLine}>
                Prezzo {s.price.toFixed(2)} €{s.shipping_price ? ` · spedizione ${s.shipping_price.toFixed(2)} €` : ''}{s.commission > 0 ? ` · commissione ${s.commission.toFixed(2)} €` : ''}
              </Text>
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <Text style={styles.saleNet}>Ricevi {s.seller_net.toFixed(2)} €</Text>
                <Text style={styles.saleStatus}>{PAYOUT_LABEL[s.payout_status] ?? s.payout_status}</Text>
              </View>
              {s.payout_status === 'handed_over' && s.auto_release_at && (
                <Text style={styles.saleLine}>
                  Sblocco automatico il {new Date(s.auto_release_at).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}
                </Text>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.text.primary, marginLeft: SPACING.sm },
  card: { backgroundColor: '#FFFFFF', borderRadius: RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.md, ...SHADOW.soft },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text.primary },
  cardText: { fontSize: 14, color: COLORS.text.secondary, marginTop: SPACING.sm, lineHeight: 20 },
  button: { backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 14, alignItems: 'center', marginTop: SPACING.md },
  buttonText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 15 },
  summary: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.md, ...SHADOW.soft },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryValue: { fontSize: 16, fontWeight: '700', color: COLORS.text.primary },
  summaryLabel: { fontSize: 12, color: COLORS.text.secondary, marginTop: 2 },
  empty: { textAlign: 'center', color: COLORS.text.secondary, marginTop: SPACING.lg },
  sale: { backgroundColor: '#FFFFFF', borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm },
  saleTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text.primary },
  saleLine: { fontSize: 13, color: COLORS.text.secondary, marginTop: 4 },
  saleNet: { fontSize: 14, fontWeight: '700', color: COLORS.brand.primary, marginTop: 6 },
  saleStatus: { fontSize: 12, color: COLORS.text.secondary, marginTop: 6 },
});
