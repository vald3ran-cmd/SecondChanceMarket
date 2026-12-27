import React, { useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Alert, ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, HandCoins } from 'lucide-react-native';
import { api } from '../src/api';
import { needsAction, OfferItem, useActivity } from '../src/activity';
import { canPickUp, Delivery } from '../src/delivery';
import { euro, payListing } from '../src/checkout';
import { buyerFee, totalForBuyer } from '../src/fees';
import { COLORS, FONTS, RADIUS, SHADOW, SPACING } from '../src/theme';

const STATUS: Record<string, string> = {
  pending: 'In attesa di risposta', accepted: 'Accettata', rejected: 'Rifiutata', withdrawn: 'Ritirata',
  expired: 'Scaduta', used: 'Pagata', closed: 'Chiusa',
};

const deadline = (iso: string) =>
  new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export default function OffersScreen() {
  const { offers, refresh } = useActivity();
  const router = useRouter();
  const [received, setReceived] = useState(() => !offers.some(o => o.can_pay) || offers.some(o => o.can_answer));
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const shown = offers.filter(o => o.received === received);
  const waiting = (side: boolean) => offers.filter(o => o.received === side && needsAction(o)).length;

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    try {
      await action();
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Operazione non riuscita');
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  function accept(offer: OfferItem) {
    Alert.alert('Accetti l\'offerta?',
      `${offer.other_name} potrà comprare a ${euro(offer.amount)} entro 24 ore. Riceverai tutto l'importo${offer.shipping ? ', più la spedizione se la sceglie' : ''}.`,
      [{ text: 'Annulla', style: 'cancel' },
       { text: 'Accetta', onPress: () => run(offer.id, () => api.acceptOffer(offer.id)) }]);
  }

  function pay(offer: OfferItem) {
    if (!offer.shipping) return payWith(offer, 'pickup');
    if (!canPickUp(offer)) return payWith(offer, 'shipping');
    Alert.alert('Come vuoi riceverlo?', offer.listing_title, [
      { text: `Ritiro di persona: ${euro(totalForBuyer(offer.amount))}`, onPress: () => payWith(offer, 'pickup') },
      { text: `Spedizione: ${euro(totalForBuyer(offer.amount, offer.shipping_price))}`, onPress: () => payWith(offer, 'shipping') },
      { text: 'Annulla', style: 'cancel' },
    ]);
  }

  function payWith(offer: OfferItem, delivery: Delivery) {
    run(offer.id, async () => {
      const outcome = await payListing(offer.listing_id, delivery, offer.id);
      if (outcome === 'paid') {
        Alert.alert('Acquisto completato! 🎉', delivery === 'shipping'
          ? 'Appena il venditore spedisce trovi il codice di tracciamento in chat.' : 'Accordati in chat per il ritiro.');
        router.push(`/chat/${offer.chat_id}`);
      } else if (outcome === 'expired') Alert.alert('Pagamento scaduto', 'Riprova.');
      else Alert.alert('Verifica pagamento', 'Il pagamento potrebbe essere ancora in elaborazione.');
    });
  }

  function renderOffer(offer: OfferItem) {
    const loading = busy === offer.id;
    return (
      <View key={offer.id} testID={`offer-${offer.id}`} style={[styles.card, needsAction(offer) && styles.cardWaiting]}>
        <TouchableOpacity style={styles.cardTop} onPress={() => router.push(`/listing/${offer.listing_id}`)}>
          {offer.listing_image
            ? <Image source={{ uri: offer.listing_image }} style={styles.photo} />
            : <View style={[styles.photo, styles.noPhoto]}><HandCoins size={22} color={COLORS.brand.primary} strokeWidth={1.5} /></View>}
          <View style={styles.info}>
            <Text style={styles.listing} numberOfLines={1}>{offer.listing_title}</Text>
            <Text style={styles.who}>{offer.received ? `Da ${offer.other_name}` : `A ${offer.other_name}`}</Text>
            <Text style={styles.amount}>
              {euro(offer.amount)} <Text style={styles.asked}>su {euro(offer.listing_price)}</Text>
            </Text>
          </View>
        </TouchableOpacity>
        <Text style={styles.status}>
          {offer.can_answer ? `Rispondi entro il ${deadline(offer.expires_at)}`
            : offer.can_pay ? `Accettata: paga entro il ${deadline(offer.expires_at)}`
              : STATUS[offer.status] || offer.status}
        </Text>
        {offer.can_pay && (
          <Text style={styles.status}>
            {euro(offer.amount)} + {euro(buyerFee(offer.amount))} di protezione acquisti
            {offer.shipping && !!offer.shipping_price ? ` + ${euro(offer.shipping_price)} di spedizione${canPickUp(offer) ? ', se la scegli' : ''}` : ''}
          </Text>
        )}
        {loading ? <ActivityIndicator color={COLORS.brand.primary} style={styles.actions} /> : (
          <>
            {offer.can_answer && (
              <View style={styles.actions}>
                <TouchableOpacity testID="reject-offer-btn" style={[styles.btn, styles.btnOutline]} disabled={!!busy}
                  onPress={() => run(offer.id, () => api.rejectOffer(offer.id))}>
                  <Text style={styles.btnOutlineText}>Rifiuta</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="accept-offer-btn" style={styles.btn} disabled={!!busy} onPress={() => accept(offer)}>
                  <Text style={styles.btnText}>Accetta</Text>
                </TouchableOpacity>
              </View>
            )}
            {offer.can_pay && (
              <View style={styles.actions}>
                <TouchableOpacity testID="pay-offer-btn" style={[styles.btn, styles.btnPay]} disabled={!!busy} onPress={() => pay(offer)}>
                  <Text style={styles.btnText}>{offer.shipping && canPickUp(offer) ? 'Scegli consegna e paga' : `Paga ${euro(totalForBuyer(offer.amount, offer.shipping_price))}`}</Text>
                </TouchableOpacity>
              </View>
            )}
            {offer.can_withdraw && (
              <View style={styles.actions}>
                <TouchableOpacity style={[styles.btn, styles.btnOutline]} disabled={!!busy}
                  onPress={() => run(offer.id, () => api.withdrawOffer(offer.id))}>
                  <Text style={styles.btnOutlineText}>Ritira offerta</Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity testID="offers-back-btn" style={styles.back}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.title}>Offerte</Text>
      </View>
      <View style={styles.tabs}>
        {[true, false].map(side => (
          <TouchableOpacity key={String(side)} style={[styles.tab, received === side && styles.tabActive]} onPress={() => setReceived(side)}>
            <Text style={[styles.tabText, received === side && styles.tabTextActive]}>
              {side ? 'Ricevute' : 'Inviate'}{waiting(side) > 0 ? ` (${waiting(side)})` : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={COLORS.brand.primary}
          onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}
      >
        {shown.length === 0
          ? <Text style={styles.empty}>{received ? 'Non hai ricevuto offerte.' : 'Non hai fatto offerte. Puoi farne una dalla pagina di un annuncio.'}</Text>
          : shown.map(renderOffer)}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 20, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  tabs: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginBottom: SPACING.sm },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: RADIUS.full, borderWidth: 1, borderColor: COLORS.border.light },
  tabActive: { backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary },
  tabText: { fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.text.secondary },
  tabTextActive: { color: COLORS.text.inverse },
  list: { padding: SPACING.lg, paddingBottom: SPACING.xl },
  empty: { textAlign: 'center', fontFamily: FONTS.body, fontSize: 15, color: COLORS.text.secondary, marginTop: SPACING.xl },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light, ...SHADOW.soft,
  },
  cardWaiting: { borderWidth: 2, borderColor: COLORS.brand.secondary },
  cardTop: { flexDirection: 'row', gap: SPACING.md },
  photo: { width: 72, height: 72, borderRadius: RADIUS.sm },
  noPhoto: { backgroundColor: COLORS.bg.secondary, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1 },
  listing: { fontFamily: FONTS.bodyBold, fontSize: 16, color: COLORS.text.primary },
  who: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.text.secondary },
  amount: { fontFamily: FONTS.bodyBold, fontSize: 20, color: COLORS.brand.secondary, marginTop: 2 },
  asked: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.text.secondary },
  status: { fontFamily: FONTS.body, fontSize: 13, color: COLORS.text.secondary, marginTop: SPACING.sm },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  btn: { flex: 1, alignItems: 'center', backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 12 },
  btnPay: { backgroundColor: COLORS.brand.secondary },
  btnText: { fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.text.inverse },
  btnOutline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: COLORS.brand.primary },
  btnOutlineText: { fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.brand.primary },
});
