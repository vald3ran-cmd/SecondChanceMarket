import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Alert, AppState } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react-native';
import { api } from '../src/api';
import { useAuth } from '../src/auth';
import { euro } from '../src/checkout';
import { COLORS, SPACING, RADIUS, SHADOW } from '../src/theme';

type Sale = {
  transaction_id: string; listing_title: string; price: number; shipping_price?: number; commission: number;
  seller_net: number; payout_status: string; created_at: string; auto_release_at?: string | null;
};

const PAYOUT_LABEL: Record<string, string> = {
  held: 'In custodia: consegna l\'oggetto',
  handed_over: 'Consegnato: in attesa di conferma',
  releasing: 'In trasferimento',
  released: 'Nel saldo',
  disputed: 'Contestato: pagamento sospeso',
  refunded: 'Annullato e rimborsato',
  transferred: 'Accreditato su Stripe',
  to_pay: 'In attesa di pagamento',
  paid_manually: 'Pagato',
};

type Balance = {
  available: number; pending: number; fee: number; can_withdraw: boolean; free_from: number; small_payout_fee: number;
  min_payout: number; auto_payout_at: string | null; hold_days: number;
  last_payout: { amount: number; status: string; arrival_date: string } | null;
};

const longDay = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });

function payoutLine(p: NonNullable<Balance['last_payout']>): string {
  if (p.status === 'failed' || p.status === 'canceled') return `Il bonifico di ${euro(p.amount)} non è riuscito: il denaro è di nuovo nel saldo. Controlla l'IBAN su Stripe.`;
  if (p.status === 'paid') return `Ultimo bonifico: ${euro(p.amount)}, arrivo previsto ${longDay(p.arrival_date)}.`;
  return `Bonifico di ${euro(p.amount)} in viaggio: arrivo previsto ${longDay(p.arrival_date)}.`;
}

export default function EarningsScreen() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [earnings, setEarnings] = useState<any>(null);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, e, b] = await Promise.all([api.connectStatus(), api.getEarnings(), api.getBalance().catch(() => null)]);
      setStatus(s);
      setEarnings(e);
      setBalance(b);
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

  function confirmWithdraw() {
    if (!balance) return;
    const { available, fee, free_from, hold_days } = balance;
    Alert.alert(
      'Trasferisci in banca',
      fee > 0
        ? `Saldo ${euro(available)}, commissione ${euro(fee)}. Sul tuo conto arrivano ${euro(available - fee)}.\n\nÈ gratis da ${euro(free_from)} in su, oppure se aspetti il bonifico automatico dopo ${hold_days} giorni.`
        : `Sul tuo conto arrivano ${euro(available)}, senza commissione.`,
      [{ text: 'Annulla', style: 'cancel' }, { text: 'Trasferisci', onPress: () => withdraw(fee) }],
    );
  }

  async function withdraw(fee: number) {
    setWithdrawing(true);
    try {
      const r = await api.withdrawBalance(fee);
      Alert.alert('Bonifico partito', `${euro(r.amount)} verso il tuo conto, arrivo previsto ${longDay(r.arrival_date)}.`);
    } catch (err: any) {
      Alert.alert('Bonifico non partito', err.message || 'Riprova tra poco');
    } finally {
      await load();
      setWithdrawing(false);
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
              ? 'Puoi pubblicare annunci. Quando vendi, il pagamento resta in custodia fino alla consegna, poi entra nel tuo saldo e da lì lo trasferisci sul tuo IBAN.'
              : 'Per pubblicare annunci e ricevere i soldi delle vendite inserisci i tuoi dati e il tuo IBAN su Stripe, il servizio di pagamento sicuro che usiamo. Serve una sola volta.'}
          </Text>
          <Text style={styles.cardText}>
            Pubblicare è gratis e quando vendi incassi tutto il prezzo: la protezione acquisti la paga chi compra.
            Il denaro si sblocca quando chi compra conferma, oppure in automatico {earnings?.auto_release_days ?? 3} giorni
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

        {ready && balance && (
          <View style={styles.card} testID="balance-card">
            <Text style={styles.cardTitle}>Il tuo saldo</Text>
            <Text style={styles.balanceValue}>{euro(balance.available)}</Text>
            {balance.pending > 0 && (
              <Text style={styles.cardText}>Altri {euro(balance.pending)} si potranno trasferire tra qualche giorno.</Text>
            )}
            {balance.last_payout && <Text style={styles.cardText}>{payoutLine(balance.last_payout)}</Text>}
            <TouchableOpacity
              testID="withdraw-btn"
              style={[styles.button, (withdrawing || !balance.can_withdraw) && { opacity: 0.5 }]}
              disabled={withdrawing || !balance.can_withdraw}
              onPress={confirmWithdraw}
            >
              {withdrawing
                ? <ActivityIndicator color={COLORS.text.inverse} />
                : <Text style={styles.buttonText}>Trasferisci in banca</Text>}
            </TouchableOpacity>
            <Text style={styles.cardText}>
              Gratis da {euro(balance.free_from)} in su. Sotto, il bonifico costa {euro(balance.small_payout_fee)} e serve un saldo di almeno {euro(balance.min_payout)}.
              {balance.auto_payout_at
                ? ` Se non fai nulla, il saldo parte da solo e gratis, a partire da: ${longDay(balance.auto_payout_at)}.`
                : ` Il denaro fermo da ${balance.hold_days} giorni parte da solo, gratis.`}
            </Text>
          </View>
        )}
        {ready && !balance && <Text style={styles.empty}>Saldo non disponibile in questo momento. Riprova tra poco.</Text>}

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
  balanceValue: { fontSize: 32, fontWeight: '700', color: COLORS.brand.primary, marginTop: SPACING.sm },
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
