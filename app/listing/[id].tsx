import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert,
  ActivityIndicator, Dimensions
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft, MapPin, Tag, Shield, ShoppingCart, Heart, Share2, Clock, CreditCard, Edit3
} from 'lucide-react-native';
import * as WebBrowser from 'expo-web-browser';
import { Watermark } from '../../src/components/Watermark';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, SHADOW } from '../../src/theme';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

const { width } = Dimensions.get('window');

type Listing = {
  id: string; title: string; description: string; price: number;
  category: string; condition: string; images: string[];
  seller_id: string; seller_name: string; seller_neighborhood: string;
  status: string; created_at: string;
};

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);

  useEffect(() => {
    if (id && id !== 'my-listings') {
      loadListing();
    } else if (id === 'my-listings') {
      setLoading(false);
    }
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

  async function handlePurchase() {
    if (!listing) return;

    Alert.alert(
      'Conferma Acquisto',
      `${listing.title}\n\nTotale: ${listing.price.toFixed(2)} €\nNessuna commissione per chi compra.\n\nVerrai reindirizzato al pagamento sicuro Stripe.`,
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Paga con Stripe', onPress: async () => {
          setPurchasing(true);
          try {
            const originUrl = BACKEND_URL;
            const result = await api.createCheckout(listing.id, originUrl);
            if (result.checkout_url) {
              await WebBrowser.openBrowserAsync(result.checkout_url);
              // After browser closes, poll for payment status
              pollPaymentStatus(result.session_id);
            }
          } catch (e: any) {
            Alert.alert('Errore', e.message || 'Pagamento fallito');
            setPurchasing(false);
          }
        }}
      ]
    );
  }

  async function pollPaymentStatus(sessionId: string, attempts = 0) {
    const maxAttempts = 10;
    const pollInterval = 2000;
    if (attempts >= maxAttempts) {
      setPurchasing(false);
      Alert.alert('Verifica Pagamento', 'Il pagamento potrebbe essere ancora in elaborazione. Controlla nella sezione Chat.');
      return;
    }
    try {
      const status = await api.checkPaymentStatus(sessionId);
      if (status.payment_status === 'paid') {
        setPurchasing(false);
        Alert.alert(
          'Acquisto Completato! 🎉',
          'Pagamento ricevuto. Ora puoi chattare con il venditore per organizzare il ritiro.',
          [{ text: 'Vai alle Chat', onPress: () => router.push('/(tabs)/chats') }]
        );
        return;
      } else if (status.status === 'expired') {
        setPurchasing(false);
        Alert.alert('Scaduto', 'La sessione di pagamento è scaduta. Riprova.');
        return;
      }
      setTimeout(() => pollPaymentStatus(sessionId, attempts + 1), pollInterval);
    } catch (e) {
      setPurchasing(false);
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

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Watermark />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.imageContainer}>
          <View style={styles.imagePlaceholder}>
            <Text style={styles.imageInitial}>{initial}</Text>
          </View>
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
          {isSold && (
            <View style={styles.soldBanner}>
              <Text style={styles.soldText}>{listing.status === 'reserved' ? 'IN ACQUISTO' : 'VENDUTO'}</Text>
            </View>
          )}
        </View>

        <View style={styles.content}>
          <View style={styles.priceRow}>
            <Text style={styles.price}>{listing.price.toFixed(2)} €</Text>
            <View style={styles.conditionTag}>
              <Shield size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
              <Text style={styles.conditionTagText}>{listing.condition}</Text>
            </View>
          </View>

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

          <Text style={styles.sectionLabel}>Venditore</Text>
          <View style={styles.sellerCard}>
            <View style={styles.sellerAvatar}>
              <Text style={styles.sellerInitial}>{listing.seller_name.charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sellerName}>{listing.seller_name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                <MapPin size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
                <Text style={styles.sellerLocation}>{listing.seller_neighborhood || 'Zona locale'}</Text>
              </View>
            </View>
          </View>

          {!isOwner && !isSold && (
            <View style={styles.commissionInfo}>
              <Text style={styles.commissionLabel}>Nessuna commissione per chi compra</Text>
              <Text style={styles.commissionTotal}>
                Totale: {listing.price.toFixed(2)} €
              </Text>
            </View>
          )}
          {isOwner && !isSold && (
            <View style={styles.commissionInfo}>
              <Text style={styles.commissionLabel}>Commissione SCM 5%, solo a vendita conclusa</Text>
              <Text style={styles.commissionTotal}>
                Riceverai: {(listing.price - Math.round(listing.price * 5) / 100).toFixed(2)} €
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      {!isOwner && !isSold && (
        <View style={styles.bottomBar}>
          <View style={styles.bottomPrice}>
            <Text style={styles.bottomPriceLabel}>Totale</Text>
            <Text style={styles.bottomPriceValue}>{listing.price.toFixed(2)} €</Text>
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
                <Text style={styles.purchaseBtnText}>Paga con Stripe</Text>
              </>
            )}
          </TouchableOpacity>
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
    </SafeAreaView>
  );
}

function MyListingsView() {
  const { user } = useAuth();
  const router = useRouter();
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { loadMyListings(); }, []);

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
                <View style={styles.myListingIcon}>
                  <Text style={styles.myListingInitial}>{item.title.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.myListingTitle}>{item.title}</Text>
                  <Text style={styles.myListingPrice}>{item.price.toFixed(2)} €</Text>
                </View>
                <View style={[styles.statusBadge, item.status === 'sold' && styles.statusSold]}>
                  <Text style={[styles.statusText, item.status === 'sold' && styles.statusTextSold]}>
                    {item.status === 'active' ? 'Attivo' : item.status === 'reserved' ? 'In acquisto' : 'Venduto'}
                  </Text>
                </View>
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
  scroll: { paddingBottom: 120 },
  imageContainer: {
    width: '100%', height: width * 0.7,
    backgroundColor: COLORS.bg.tertiary,
  },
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
  commissionLabel: { fontSize: 13, color: COLORS.text.secondary },
  commissionTotal: { fontSize: 16, fontWeight: '700', color: COLORS.brand.primary, marginTop: SPACING.xs },
  bottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.bg.primary, paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md, paddingBottom: SPACING.xl,
    borderTopWidth: 1, borderTopColor: COLORS.border.light, ...SHADOW.floating,
  },
  bottomPrice: {},
  bottomPriceLabel: { fontSize: 12, color: COLORS.text.muted },
  bottomPriceValue: { fontSize: 22, fontWeight: '700', color: COLORS.text.primary },
  purchaseBtn: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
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