import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl,
  ActivityIndicator, Dimensions, ScrollView, Image
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MapPin, Package, Euro } from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { OffersBanner } from '../../src/components/OffersBanner';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, SHADOW, FONTS } from '../../src/theme';

const { width } = Dimensions.get('window');
const CARD_WIDTH = (width - SPACING.lg * 2 - SPACING.md) / 2;

const CATEGORY_IMAGES: Record<string, any> = {
  'Elettronica': require('../../assets/categories/elettronica.png'),
  'Abbigliamento': require('../../assets/categories/abbigliamento.png'),
  'Casa & Arredamento': require('../../assets/categories/casa.png'),
  'Sport & Tempo Libero': require('../../assets/categories/sport.png'),
  'Libri & Media': require('../../assets/categories/libri.png'),
  'Altro': require('../../assets/categories/altro.png'),
};

type Listing = {
  id: string; title: string; price: number; category: string;
  condition: string; images: string[]; seller_name: string; seller_neighborhood: string;
  created_at: string;
};

export default function HomeScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [listings, setListings] = useState<Listing[]>([]);
  const [categories, setCategories] = useState<{ name: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [slow, setSlow] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoadError(false);
    const slowTimer = setTimeout(() => setSlow(true), 4000);
    try {
      const [cats, items] = await Promise.all([
        api.getCategories(),
        api.getListings(selectedCategory ? { category: selectedCategory } : {}),
      ]);
      setCategories(cats);
      setListings(items);
    } catch (e) {
      console.error(e);
      setLoadError(true);
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedCategory]);

  useEffect(() => { loadData(); }, [loadData]);

  function onRefresh() {
    setRefreshing(true);
    loadData();
  }

  function renderCategoryItem(cat: { name: string; count: number }) {
    const imgSource = CATEGORY_IMAGES[cat.name];
    const isActive = selectedCategory === cat.name;
    return (
      <TouchableOpacity
        testID={`category-${cat.name}`}
        key={cat.name}
        style={[styles.catItem, isActive && styles.catItemActive]}
        onPress={() => setSelectedCategory(isActive ? null : cat.name)}
        activeOpacity={0.7}
      >
        {imgSource && (
          <Image source={imgSource} style={styles.catImage} resizeMode="contain" />
        )}
        <Text style={[styles.catName, isActive && styles.catNameActive]} numberOfLines={1}>
          {cat.name}
        </Text>
        <Text style={styles.catCount}>{cat.count}</Text>
      </TouchableOpacity>
    );
  }

  function renderListingCard({ item }: { item: Listing }) {
    const initial = item.title.charAt(0).toUpperCase();
    const hasImage = item.images && item.images.length > 0 && item.images[0];
    
    return (
      <TouchableOpacity
        testID={`listing-card-${item.id}`}
        style={styles.card}
        onPress={() => router.push(`/listing/${item.id}`)}
        activeOpacity={0.8}
      >
        <View style={styles.cardImage}>
          {hasImage ? (
            <Image 
              source={{ uri: item.images[0] }} 
              style={styles.cardImageFull}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.cardImagePlaceholder}>
              <Text style={styles.cardInitial}>{initial}</Text>
            </View>
          )}
          <View style={styles.conditionBadge}>
            <Text style={styles.conditionText}>{item.condition}</Text>
          </View>
        </View>
        <View style={styles.cardBody}>
          <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.cardPrice}>{item.price.toFixed(2)} €</Text>
          <View style={styles.cardFooter}>
            <MapPin size={12} color={COLORS.text.muted} strokeWidth={1.5} />
            <Text style={styles.cardLocation} numberOfLines={1}>
              {item.seller_neighborhood || 'Vicino a te'}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
          {slow && (
            <Text style={styles.loadingText}>
              Stiamo aprendo il mercatino…{'\n'}Il primo avvio può richiedere fino a un minuto.
            </Text>
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (loadError && listings.length === 0) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Non riusciamo a raggiungere il mercatino.{'\n'}Controlla la connessione e riprova.</Text>
          <TouchableOpacity
            testID="home-retry"
            style={styles.retryButton}
            onPress={() => { setLoading(true); loadData(); }}
          >
            <Text style={styles.retryText}>Riprova</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <Watermark />
      <FlatList
        testID="home-listings"
        data={listings}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.listContent}
        renderItem={renderListingCard}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.brand.primary} />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <View>
                <Text style={styles.greeting}>Ciao, {user?.name?.split(' ')[0] || 'Ospite'}</Text>
                <View style={styles.locationRow}>
                  <MapPin size={14} color={COLORS.brand.primary} strokeWidth={1.5} />
                  <Text style={styles.locationText}>{user?.neighborhood || 'Scopri il tuo quartiere'}</Text>
                </View>
              </View>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.headerLogo}
                resizeMode="contain"
              />
            </View>

            <OffersBanner />
            {!user && (
              <TouchableOpacity
                testID="login-banner"
                style={styles.loginBanner}
                onPress={() => router.push('/login')}
              >
                <Text style={styles.loginBannerText}>Accedi per vendere, comprare e chattare</Text>
                <Text style={styles.loginBannerBtn}>Accedi</Text>
              </TouchableOpacity>
            )}

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Categorie</Text>
              {selectedCategory && (
                <TouchableOpacity testID="clear-category-btn" onPress={() => setSelectedCategory(null)}>
                  <Text style={styles.clearFilter}>Mostra tutto</Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catList}
            >
              {categories.map(cat => renderCategoryItem(cat))}
            </ScrollView>

            {/* Valuation Service Banner */}
            <TouchableOpacity
              testID="valuation-banner"
              style={styles.valuationBanner}
              onPress={() => router.push('/valuation')}
            >
              <View style={styles.valuationIcon}>
                <Euro size={22} color={COLORS.brand.primary} strokeWidth={2} />
              </View>
              <View style={styles.valuationContent}>
                <Text style={styles.valuationTitle}>Non sai quanto vale?</Text>
                <Text style={styles.valuationSubtitle}>Richiedi una valutazione professionale a solo 1€</Text>
              </View>
            </TouchableOpacity>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                {selectedCategory || 'Vicino a te'}
              </Text>
              <Text style={styles.sectionCount}>{listings.length} annunci</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Package size={48} color={COLORS.text.muted} strokeWidth={1} />
            <Text style={styles.emptyText}>Nessun annuncio trovato</Text>
            <Text style={styles.emptySubtext}>Sii il primo a pubblicare!</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: SPACING.lg },
  loadingText: {
    marginTop: SPACING.md, textAlign: 'center', fontSize: 14, lineHeight: 20,
    fontFamily: FONTS.body, color: COLORS.text.muted,
  },
  retryButton: {
    marginTop: SPACING.lg, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md, backgroundColor: COLORS.brand.primary,
  },
  retryText: { color: '#fff', fontSize: 15, fontFamily: FONTS.bodySemiBold },
  listContent: { padding: SPACING.lg, paddingBottom: 100 },
  row: { justifyContent: 'space-between' },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  greeting: { fontSize: 26, fontFamily: FONTS.heading, color: COLORS.text.primary },
  locationRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs },
  locationText: { fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.primary, marginLeft: 4 },
  headerLogo: { width: 52, height: 52 },
  sectionHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.md,
  },
  sectionTitle: { fontSize: 18, fontFamily: FONTS.bodyExtraBold, color: COLORS.text.primary },
  sectionCount: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.muted },
  clearFilter: { fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.secondary },
  catList: { paddingBottom: SPACING.lg, gap: SPACING.sm },
  catItem: {
    alignItems: 'center', paddingVertical: SPACING.sm, paddingHorizontal: SPACING.md,
    backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    borderWidth: 1.5, borderColor: COLORS.border.light, minWidth: 88,
  },
  catItemActive: {
    borderColor: COLORS.brand.primary,
    backgroundColor: COLORS.brand.primary + '15',
  },
  catImage: { width: 44, height: 44, marginBottom: SPACING.xs },
  catName: { fontSize: 11, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary, textAlign: 'center' },
  catNameActive: { color: COLORS.brand.primaryDark },
  catCount: { fontSize: 10, fontFamily: FONTS.body, color: COLORS.text.muted, marginTop: 2 },
  card: {
    width: CARD_WIDTH, backgroundColor: 'rgba(255,255,240,0.9)',
    borderRadius: RADIUS.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    ...SHADOW.soft,
  },
  cardImage: {
    width: '100%', height: CARD_WIDTH * 0.85,
    borderTopLeftRadius: RADIUS.md, borderTopRightRadius: RADIUS.md,
    overflow: 'hidden', backgroundColor: COLORS.bg.tertiary,
  },
  cardImagePlaceholder: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    backgroundColor: COLORS.bg.tertiary,
  },
  cardImageFull: { 
    width: '100%', 
    height: '100%',
  },
  cardInitial: { fontSize: 36, fontFamily: FONTS.heading, color: COLORS.brand.primaryLight },
  conditionBadge: {
    position: 'absolute', top: SPACING.sm, left: SPACING.sm,
    backgroundColor: 'rgba(255,255,240,0.9)', borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  conditionText: { fontSize: 10, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary },
  cardBody: { padding: SPACING.sm },
  cardTitle: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  cardPrice: { fontSize: 16, fontFamily: FONTS.bodyExtraBold, color: COLORS.brand.secondary, marginTop: 2 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs },
  cardLocation: { fontSize: 11, fontFamily: FONTS.body, color: COLORS.text.muted, marginLeft: 3, flex: 1 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 16, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary, marginTop: SPACING.md },
  emptySubtext: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.muted, marginTop: SPACING.xs },
  loginBanner: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: COLORS.brand.secondary + '15', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.brand.secondary + '30',
  },
  loginBannerText: { fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary, flex: 1 },
  loginBannerBtn: { fontSize: 14, fontFamily: FONTS.bodyBold, color: COLORS.brand.secondary, marginLeft: SPACING.sm },
  valuationBanner: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.brand.primary + '10',
    borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.brand.primary + '30',
  },
  valuationIcon: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.brand.primary + '20',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  valuationContent: { flex: 1 },
  valuationTitle: { fontSize: 15, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  valuationSubtitle: { fontSize: 12, color: COLORS.text.secondary, marginTop: 2 },
});