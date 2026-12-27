import React, { useCallback, useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert,
  ActivityIndicator, Dimensions, Image, Modal, TextInput, KeyboardAvoidingView, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft, ChevronRight, MapPin, Tag, Shield, Clock, CreditCard, Edit3, Handshake, MessageCircle, Truck, HandCoins, MoreHorizontal, Trash2, X
} from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { RatingLine } from '../../src/components/RatingLine';
import { ConfirmEmailBanner } from '../../src/components/ConfirmEmailBanner';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { confirmDeleteListing } from '../../src/deleteListing';
import { payListing, euro } from '../../src/checkout';
import { canPickUp, Delivery, DeliveryOptions, shippingCost } from '../../src/delivery';
import { buyerFee, parseAmount, PAYOUT_NOTE, totalForBuyer } from '../../src/fees';
import { showSafetyMenu } from '../../src/safety';
import { COLORS, SPACING, RADIUS, SHADOW } from '../../src/theme';

const { width } = Dimensions.get('window');

type Listing = {
  id: string; title: string; description: string; price: number;
  category: string; condition: string; images: string[]; thumbnails?: string[];
  seller_id: string; seller_name: string; seller_neighborhood: string;
  seller_rating_avg?: number; seller_rating_count?: number;
  status: string; created_at: string;
} & DeliveryOptions;

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [chosenDelivery, setDelivery] = useState<Delivery | null>(null);
  const [offerVisible, setOfferVisible] = useState(false);
  const [offerAmount, setOfferAmount] = useState('');
  const [sendingOffer, setSendingOffer] = useState(false);

  useEffect(() => {
    if (id && id !== 'my-listings') {
      loadListing();
    } else if (id === 'my-listings') {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function loadListing() {
    try {
      const data = await api.getListing(id!);
      setListing(data);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Annuncio non trovato');
      router.back();
    } finally {
      setLoading(false);
    }
  }

  function requireLogin(): boolean {
    if (user) return true;
    Alert.alert('Accedi', 'Per comprare o scrivere al venditore devi accedere.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Accedi', onPress: () => router.push('/login') },
    ]);
    return false;
  }

  // Pickup unless the seller only ships, or the buyer chooses otherwise
  const delivery: Delivery = listing && (!canPickUp(listing) || (listing.shipping && chosenDelivery === 'shipping')) ? 'shipping' : 'pickup';
  const total = listing ? totalForBuyer(listing.price, shippingCost(listing, delivery)) : 0;

  function handlePurchase() {
    if (!listing || !requireLogin()) return;
    Alert.alert(
      'Conferma acquisto',
      `${listing.title}\n\nTotale: ${euro(total)}\n${delivery === 'shipping' ? 'Con spedizione: l\'indirizzo si scrive nella pagina di pagamento.' : 'Con ritiro di persona.'}\n\n` +
      `Il pagamento resta custodito da Second Chance Market: il venditore lo riceve solo dopo che hai ${delivery === 'shipping' ? 'ricevuto' : 'ritirato'} l'oggetto. ` +
      'Se c\'è un problema puoi segnalarlo prima.',
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Paga con Stripe', onPress: () => runPayment() },
      ]
    );
  }

  async function runPayment() {
    if (!listing) return;
    setPurchasing(true);
    try {
      const outcome = await payListing(listing.id, delivery);
      if (outcome === 'paid') {
        Alert.alert('Acquisto completato! 🎉',
          delivery === 'shipping'
            ? 'Il venditore prepara il pacco. In chat trovi il codice di tracciamento appena spedisce; quando arriva, conferma lì.'
            : 'Accordati con il venditore in chat per il ritiro. Quando hai l\'oggetto, conferma il ritiro nella chat.',
          [{ text: 'Vai alle chat', onPress: () => router.push('/(tabs)/chats') }]);
      } else if (outcome === 'expired') {
        Alert.alert('Pagamento scaduto', 'La pagina di pagamento è scaduta. Riprova.');
      } else {
        Alert.alert('Verifica pagamento', 'Il pagamento potrebbe essere ancora in elaborazione. Controlla nella sezione Chat.');
      }
      loadListing();
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Pagamento non riuscito');
    } finally {
      setPurchasing(false);
    }
  }

  async function handleContact() {
    if (!listing || !requireLogin()) return;
    setOpeningChat(true);
    try {
      const res = await api.openListingChat(listing.id);
      router.push(`/chat/${res.chat_id}`);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Impossibile aprire la chat');
    } finally {
      setOpeningChat(false);
    }
  }

  const offerValue = parseAmount(offerAmount);

  function renderDelivery(option: Delivery, label: string, detail: string) {
    const selectable = !!listing && canPickUp(listing) && !!listing.shipping && listing.seller_id !== user?.id;
    const active = selectable && delivery === option;
    const Icon = option === 'shipping' ? Truck : Handshake;
    return (
      <TouchableOpacity
        key={option}
        testID={`choose-${option}`}
        accessibilityRole={selectable ? 'radio' : 'text'}
        accessibilityState={selectable ? { checked: active } : undefined}
        disabled={!selectable}
        style={[styles.deliveryRow, active && styles.deliveryRowActive]}
        onPress={() => setDelivery(option)}
      >
        <Icon size={18} color={COLORS.brand.primaryDark} strokeWidth={1.6} />
        <Text style={styles.deliveryLabel}>{label}</Text>
        <Text style={styles.deliveryDetail} numberOfLines={1}>{detail}</Text>
        {selectable && <View style={[styles.radio, active && styles.radioActive]} />}
      </TouchableOpacity>
    );
  }

  function openOffer() {
    if (!listing || !requireLogin()) return;
    setOfferAmount('');
    setOfferVisible(true);
  }

  async function sendOffer() {
    if (!listing) return;
    const amount = offerValue;
    if (!isFinite(amount) || amount < 1) {
      Alert.alert('Offerta non valida', 'Inserisci un importo di almeno 1 €.');
      return;
    }
    if (amount >= listing.price) {
      Alert.alert('Offerta non valida', 'L\'offerta deve essere inferiore al prezzo. Altrimenti puoi acquistare direttamente.');
      return;
    }
    setSendingOffer(true);
    try {
      await api.makeOffer(listing.id, Math.round(amount * 100) / 100);
      setOfferVisible(false);
      Alert.alert('Offerta inviata', 'Il venditore ha 48 ore per rispondere. Ti avvisiamo appena lo fa.');
      router.push('/offers');
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Offerta non inviata');
    } finally {
      setSendingOffer(false);
    }
  }

  if (id === 'my-listings') {
    return <MyListingsView />;
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (!listing) return null;

  const isOwner = listing.seller_id === user?.id;
  const isSold = listing.status === 'sold' || listing.status === 'reserved';
  const initial = listing.title.charAt(0).toUpperCase();
  const timeAgo = getTimeAgo(listing.created_at);
  const photos = (listing.images || []).filter(Boolean);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Watermark />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.imageContainer}>
          {photos.length > 0 ? (
            <>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={e => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              >
                {photos.map((src, i) => (
                  <Image key={i} source={{ uri: src }} style={styles.photo} resizeMode="cover" />
                ))}
              </ScrollView>
              {photos.length > 1 && (
                <View style={styles.dots}>
                  {photos.map((_, i) => (
                    <View key={i} style={[styles.dot, i === photoIndex && styles.dotActive]} />
                  ))}
                </View>
              )}
            </>
          ) : (
            <View style={styles.imagePlaceholder}>
              <Text style={styles.imageInitial}>{initial}</Text>
            </View>
          )}
          <TouchableOpacity testID="listing-back-btn" style={styles.backBtn} onPress={() => router.back()}>
            <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>
          {isOwner && !isSold && (
            <TouchableOpacity
              testID="listing-edit-btn"
              style={styles.editBtn}
              onPress={() => router.push(`/listing/edit?id=${listing.id}`)}
            >
              <Edit3 size={20} color={COLORS.text.primary} strokeWidth={1.5} />
            </TouchableOpacity>
          )}
          {!isOwner && user && (
            <TouchableOpacity
              testID="listing-more-btn"
              accessibilityLabel="Segnala o blocca"
              style={styles.editBtn}
              onPress={() => showSafetyMenu(router, {
                userId: listing.seller_id,
                name: listing.seller_name,
                report: { type: 'listing', id: listing.id },
                onChange: blocked => { if (blocked) router.back(); },
              })}
            >
              <MoreHorizontal size={20} color={COLORS.text.primary} strokeWidth={1.5} />
            </TouchableOpacity>
          )}
          {isSold && (
            <View style={styles.soldBanner}>
              <Text style={styles.soldText}>{listing.status === 'reserved' ? 'IN ACQUISTO' : 'VENDUTO'}</Text>
            </View>
          )}
        </View>

        <View style={styles.content}>
          {!isOwner && <ConfirmEmailBanner />}
          <View style={styles.priceRow}>
            <Text style={styles.price}>{euro(listing.price)}</Text>
            <View style={styles.conditionTag}>
              <Shield size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
              <Text style={styles.conditionTagText}>{listing.condition}</Text>
            </View>
          </View>

          {!isOwner && !isSold && (
            <Text testID="listing-total" style={styles.totalLine}>{euro(total)} in totale, con protezione acquisti{delivery === 'shipping' ? ' e spedizione' : ''}</Text>
          )}

          <Text style={styles.title}>{listing.title}</Text>

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Tag size={14} color={COLORS.text.muted} strokeWidth={1.5} />
              <Text style={styles.metaText}>{listing.category}</Text>
            </View>
            <View style={styles.metaItem}>
              <Clock size={14} color={COLORS.text.muted} strokeWidth={1.5} />
              <Text style={styles.metaText}>{timeAgo}</Text>
            </View>
          </View>

          <View style={styles.divider} />

          <Text style={styles.sectionLabel}>Descrizione</Text>
          <Text style={styles.description}>{listing.description}</Text>

          <View style={styles.divider} />

          <Text style={styles.sectionLabel}>Consegna</Text>
          <View style={styles.deliveryList}>
            {canPickUp(listing) && renderDelivery('pickup', 'Ritiro di persona', listing.seller_neighborhood || 'Da concordare in chat')}
            {listing.shipping && renderDelivery('shipping', 'Spedizione in Italia', listing.shipping_price ? euro(listing.shipping_price) : 'Gratis')}
          </View>

          <Text style={styles.sectionLabel}>Venditore</Text>
          <TouchableOpacity
            testID="listing-seller-btn"
            accessibilityLabel={`Vedi il profilo di ${listing.seller_name}`}
            style={styles.sellerCard}
            onPress={() => router.push(`/seller/${listing.seller_id}`)}
          >
            <View style={styles.sellerAvatar}>
              <Text style={styles.sellerInitial}>{listing.seller_name.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sellerName}>{listing.seller_name}</Text>
              <RatingLine avg={listing.seller_rating_avg} count={listing.seller_rating_count} />
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                <MapPin size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
                <Text style={styles.sellerLocation}>{listing.seller_neighborhood || 'Zona locale'}</Text>
              </View>
            </View>
            <ChevronRight size={20} color={COLORS.text.secondary} strokeWidth={1.5} />
          </TouchableOpacity>

          {!isOwner && !isSold && (
            <View style={styles.commissionInfo}>
              <Text style={styles.commissionLabel}>Protezione acquisti: {euro(buyerFee(listing.price))}</Text>
              <Text style={styles.protectText}>
                È già nel totale di {euro(total)} (0,50 € + 3% del prezzo). Il venditore riceve i soldi dopo che hai
                l’oggetto: se non è come descritto puoi segnalarlo e, se hai ragione, ti rimborsiamo tutto.
              </Text>
            </View>
          )}
          {isOwner && !isSold && (
            <View style={styles.commissionInfo}>
              <Text style={styles.commissionLabel}>Incassi tutto il prezzo</Text>
              <Text style={styles.commissionTotal}>Nel tuo saldo: {euro(listing.price)}{listing.shipping && !!listing.shipping_price ? ` (+ ${euro(listing.shipping_price)} se spedisci)` : ''}</Text>
              <Text style={styles.protectText}>Il pagamento ti arriva dopo la consegna, quando l’acquirente conferma. {PAYOUT_NOTE}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {!isOwner && !isSold && (
        <View style={styles.bottomBar}>
          <View style={styles.secondaryRow}>
            <TouchableOpacity testID="contact-seller-btn" style={styles.outlineBtn} onPress={handleContact} disabled={openingChat}>
              {openingChat
                ? <ActivityIndicator color={COLORS.brand.primary} />
                : <><MessageCircle size={16} color={COLORS.brand.primary} strokeWidth={1.8} /><Text style={styles.outlineBtnText}>Scrivi</Text></>}
            </TouchableOpacity>
            <TouchableOpacity testID="make-offer-btn" style={styles.outlineBtn} onPress={openOffer}>
              <HandCoins size={16} color={COLORS.brand.primary} strokeWidth={1.8} />
              <Text style={styles.outlineBtnText}>Fai un’offerta</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            testID="purchase-btn"
            style={[styles.purchaseBtn, purchasing && { opacity: 0.6 }]}
            onPress={handlePurchase}
            disabled={purchasing}
            activeOpacity={0.8}
          >
            {purchasing ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <>
                <CreditCard size={18} color={COLORS.text.inverse} strokeWidth={1.5} />
                <Text style={styles.purchaseBtnText}>Compra a {euro(total)}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {isOwner && !isSold && (
        <View style={styles.bottomBar}>
          <View style={styles.ownerRow}>
            <TouchableOpacity testID="owner-offers-btn" style={styles.outlineBtn} onPress={() => router.push('/offers')}>
              <HandCoins size={16} color={COLORS.brand.primary} strokeWidth={1.8} />
              <Text style={styles.outlineBtnText}>Offerte ricevute</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="delete-listing-btn"
              style={[styles.outlineBtn, styles.deleteBtn]}
              onPress={() => confirmDeleteListing(listing, () => router.back())}
            >
              <Trash2 size={16} color={COLORS.status.error} strokeWidth={1.8} />
              <Text style={[styles.outlineBtnText, { color: COLORS.status.error }]}>Elimina annuncio</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {isSold && (
        <View style={styles.bottomBarSold}>
          <Text style={styles.soldBarText}>
            {listing.status === 'reserved'
              ? 'Qualcuno sta acquistando questo articolo. Riprova tra poco.'
              : 'Questo articolo è stato venduto'}
          </Text>
        </View>
      )}

      <Modal visible={offerVisible} transparent animationType="slide" onRequestClose={() => setOfferVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Fai un’offerta</Text>
              <TouchableOpacity onPress={() => setOfferVisible(false)} style={{ padding: SPACING.xs }}>
                <X size={20} color={COLORS.text.secondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalText}>
              Prezzo richiesto: {euro(listing.price)}. Il venditore ha 48 ore per rispondere; se accetta, avrai 24 ore per pagare.
              Al prezzo concordato si aggiungono la protezione acquisti (0,50 € + 3%) e l’eventuale spedizione.
            </Text>
            <View style={styles.amountRow}>
              <TextInput
                testID="offer-amount-input"
                style={styles.amountInput}
                keyboardType="decimal-pad"
                placeholder="0,00"
                placeholderTextColor={COLORS.text.muted}
                value={offerAmount}
                onChangeText={setOfferAmount}
                autoFocus
              />
              <Text style={styles.amountEuro}>€</Text>
            </View>
            {offerValue >= 1 && (
              <Text testID="offer-total" style={styles.offerTotal}>Totale per te se accetta: {euro(totalForBuyer(offerValue, shippingCost(listing, delivery)))}{delivery === 'shipping' ? ', con spedizione' : ''}</Text>
            )}
            <TouchableOpacity
              testID="send-offer-btn"
              style={[styles.purchaseBtn, { justifyContent: 'center' }, sendingOffer && { opacity: 0.6 }]}
              onPress={sendOffer}
              disabled={sendingOffer}
            >
              {sendingOffer ? <ActivityIndicator color={COLORS.text.inverse} /> : <Text style={styles.purchaseBtnText}>Invia offerta</Text>}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function MyListingsView() {
  const { user } = useAuth();
  const router = useRouter();
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Also when coming back from a listing that was edited or deleted
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { loadMyListings(); }, []));

  async function loadMyListings() {
    try {
      const data = await api.getListings({ seller_id: user?.id });
      setListings(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Watermark />
      <View style={styles.myListingsHeader}>
        <TouchableOpacity testID="my-listings-back-btn" onPress={() => router.back()} style={{ padding: SPACING.sm }}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.myListingsTitle}>I miei annunci</Text>
      </View>
      {loading ? (
        <ActivityIndicator size="large" color={COLORS.brand.primary} style={{ marginTop: SPACING.xl }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACING.lg }}>
          {listings.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>Nessun annuncio pubblicato</Text>
            </View>
          ) : (
            listings.map(item => (
              <TouchableOpacity
                testID={`my-listing-${item.id}`}
                key={item.id}
                style={styles.myListingItem}
                onPress={() => router.push(`/listing/${item.id}`)}
              >
                {item.images?.[0] ? (
                  <Image source={{ uri: item.images[0] }} style={styles.myListingIcon} />
                ) : (
                  <View style={styles.myListingIcon}>
                    <Text style={styles.myListingInitial}>{item.title.charAt(0).toUpperCase()}</Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.myListingTitle}>{item.title}</Text>
                  <Text style={styles.myListingPrice}>{euro(item.price)}</Text>
                </View>
                <View style={[styles.statusBadge, item.status === 'sold' && styles.statusSold]}>
                  <Text style={[styles.statusText, item.status === 'sold' && styles.statusTextSold]}>
                    {item.status === 'active' ? 'Attivo' : item.status === 'reserved' ? 'In acquisto' : 'Venduto'}
                  </Text>
                </View>
                {item.status === 'active' && (
                  <TouchableOpacity
                    testID={`delete-my-listing-${item.id}`}
                    accessibilityLabel={`Elimina ${item.title}`}
                    style={{ padding: SPACING.sm }}
                    hitSlop={8}
                    onPress={() => confirmDeleteListing(item, loadMyListings)}
                  >
                    <Trash2 size={20} color={COLORS.status.error} strokeWidth={1.6} />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function getTimeAgo(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 60) return `${diffMins}m fa`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h fa`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}g fa`;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scroll: { paddingBottom: 180 },
  imageContainer: {
    width: '100%', height: width * 0.7,
    backgroundColor: COLORS.bg.tertiary,
  },
  photo: { width, height: width * 0.7 },
  dots: { position: 'absolute', bottom: SPACING.md, alignSelf: 'center', flexDirection: 'row', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.55)' },
  dotActive: { backgroundColor: '#FFFFFF', width: 18 },
  protectText: { fontSize: 13, color: COLORS.text.secondary, marginTop: SPACING.xs, lineHeight: 19 },
  secondaryRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  outlineBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1.5, borderColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 11,
  },
  ownerRow: { flexDirection: 'row', gap: SPACING.sm },
  deleteBtn: { borderColor: COLORS.status.error },
  outlineBtnText: { color: COLORS.brand.primary, fontWeight: '700', fontSize: 14 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  modalCard: {
    backgroundColor: COLORS.bg.primary, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg,
    padding: SPACING.lg, paddingBottom: SPACING.xl,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text.primary },
  modalText: { fontSize: 14, color: COLORS.text.secondary, marginTop: SPACING.sm, lineHeight: 20 },
  amountRow: { flexDirection: 'row', alignItems: 'center', marginVertical: SPACING.lg },
  amountInput: {
    flex: 1, fontSize: 28, fontWeight: '700', color: COLORS.text.primary,
    borderBottomWidth: 2, borderBottomColor: COLORS.brand.primary, paddingVertical: SPACING.sm,
  },
  amountEuro: { fontSize: 24, fontWeight: '700', color: COLORS.text.secondary, marginLeft: SPACING.sm },
  imagePlaceholder: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
  },
  imageInitial: { fontSize: 80, fontWeight: '700', color: COLORS.brand.primaryLight + '40' },
  backBtn: {
    position: 'absolute', top: SPACING.md, left: SPACING.md,
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.bg.modal, justifyContent: 'center', alignItems: 'center',
    ...SHADOW.soft,
  },
  editBtn: {
    position: 'absolute', top: SPACING.md, right: SPACING.md,
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.bg.modal, justifyContent: 'center', alignItems: 'center',
    ...SHADOW.soft,
  },
  soldBanner: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: COLORS.status.error + 'E0', paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  soldText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 14, letterSpacing: 1 },
  content: { padding: SPACING.lg },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  price: { fontSize: 28, fontWeight: '700', color: COLORS.brand.secondary },
  conditionTag: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.brand.primary + '15', borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs,
  },
  conditionTagText: { fontSize: 12, color: COLORS.brand.primary, fontWeight: '600' },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.text.primary, marginBottom: SPACING.sm },
  metaRow: { flexDirection: 'row', gap: SPACING.md },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 13, color: COLORS.text.muted },
  divider: { height: 1, backgroundColor: COLORS.border.light, marginVertical: SPACING.lg },
  sectionLabel: {
    fontSize: 13, fontWeight: '600', color: COLORS.text.secondary,
    textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: SPACING.sm,
  },
  description: { fontSize: 15, color: COLORS.text.primary, lineHeight: 22 },
  sellerCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.border.light,
  },
  sellerAvatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.brand.primaryLight + '30',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  sellerInitial: { fontSize: 18, fontWeight: '700', color: COLORS.brand.primary },
  sellerName: { fontSize: 15, fontWeight: '600', color: COLORS.text.primary },
  sellerLocation: { fontSize: 12, color: COLORS.brand.primary, marginLeft: 3 },
  commissionInfo: {
    backgroundColor: COLORS.brand.primary + '08', borderRadius: RADIUS.md,
    padding: SPACING.md, marginTop: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.brand.primary + '20',
  },
  deliveryList: { gap: SPACING.sm, marginBottom: SPACING.lg },
  deliveryRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md, borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg.secondary, borderWidth: 1, borderColor: COLORS.border.light,
  },
  deliveryRowActive: { borderColor: COLORS.brand.primaryDark, backgroundColor: COLORS.brand.primary + '12' },
  deliveryLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: COLORS.text.primary },
  deliveryDetail: { fontSize: 13, color: COLORS.text.secondary, maxWidth: '45%' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: COLORS.brand.primary },
  radioActive: { borderWidth: 6, borderColor: COLORS.brand.primaryDark },
  totalLine: { fontSize: 14, color: COLORS.text.secondary, marginTop: 2, marginBottom: SPACING.sm },
  offerTotal: { fontSize: 14, fontWeight: '600', color: COLORS.text.primary, marginBottom: SPACING.md },
  commissionLabel: { fontSize: 13, color: COLORS.text.secondary },
  commissionTotal: { fontSize: 16, fontWeight: '700', color: COLORS.brand.primary, marginTop: SPACING.xs },
  bottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: COLORS.bg.primary, paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md, paddingBottom: SPACING.xl,
    borderTopWidth: 1, borderTopColor: COLORS.border.light, ...SHADOW.floating,
  },
  bottomPrice: {},
  bottomPriceLabel: { fontSize: 12, color: COLORS.text.muted },
  bottomPriceValue: { fontSize: 22, fontWeight: '700', color: COLORS.text.primary },
  purchaseBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.secondary, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md,
    ...SHADOW.soft,
  },
  purchaseBtnText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  bottomBarSold: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: COLORS.bg.tertiary, paddingVertical: SPACING.md,
    paddingBottom: SPACING.xl, alignItems: 'center',
    borderTopWidth: 1, borderTopColor: COLORS.border.light,
  },
  soldBarText: { fontSize: 15, color: COLORS.text.muted, fontWeight: '600' },
  // My Listings styles
  myListingsHeader: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  myListingsTitle: { fontSize: 20, fontWeight: '700', color: COLORS.text.primary },
  myListingItem: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  myListingIcon: {
    width: 44, height: 44, borderRadius: RADIUS.sm,
    backgroundColor: COLORS.bg.tertiary, justifyContent: 'center', alignItems: 'center',
    marginRight: SPACING.md,
  },
  myListingInitial: { fontSize: 18, fontWeight: '700', color: COLORS.brand.primaryLight },
  myListingTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text.primary },
  myListingPrice: { fontSize: 14, color: COLORS.brand.secondary, fontWeight: '600', marginTop: 2 },
  statusBadge: {
    backgroundColor: COLORS.status.success + '20', borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  statusSold: { backgroundColor: COLORS.status.error + '20' },
  statusText: { fontSize: 11, color: COLORS.status.success, fontWeight: '600' },
  statusTextSold: { color: COLORS.status.error },
  emptyContainer: { alignItems: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 15, color: COLORS.text.muted },
});