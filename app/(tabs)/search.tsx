import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput,
  ActivityIndicator, Dimensions, ScrollView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  Search as SearchIcon, MapPin, SlidersHorizontal, X,
  Smartphone, Shirt, Armchair, Bike, BookOpen, Package
} from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, SHADOW, CONDITIONS, FONTS } from '../../src/theme';

const { width } = Dimensions.get('window');
const CARD_WIDTH = (width - SPACING.lg * 2 - SPACING.md) / 2;

const CATEGORY_ICONS: Record<string, any> = {
  'Elettronica': Smartphone, 'Abbigliamento': Shirt, 'Casa & Arredamento': Armchair,
  'Sport & Tempo Libero': Bike, 'Libri & Media': BookOpen, 'Altro': Package,
};
const ALL_CATEGORIES = ['Elettronica', 'Abbigliamento', 'Casa & Arredamento', 'Sport & Tempo Libero', 'Libri & Media', 'Altro'];

type Listing = {
  id: string; title: string; price: number; category: string;
  condition: string; images: string[]; seller_name: string; seller_neighborhood: string;
};

export default function SearchScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [selectedCondition, setSelectedCondition] = useState<string | null>(null);

  const doSearch = useCallback(async () => {
    setLoading(true);
    setSearched(true);
    try {
      const params: Record<string, any> = {};
      if (query.trim()) params.search = query.trim();
      if (selectedCategory) params.category = selectedCategory;
      if (minPrice) params.min_price = parseFloat(minPrice);
      if (maxPrice) params.max_price = parseFloat(maxPrice);
      if (selectedCondition) params.condition = selectedCondition;
      const data = await api.getListings(params);
      setResults(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [query, selectedCategory, minPrice, maxPrice, selectedCondition]);

  function clearFilters() {
    setSelectedCategory(null);
    setMinPrice('');
    setMaxPrice('');
    setSelectedCondition(null);
  }

  const hasFilters = selectedCategory || minPrice || maxPrice || selectedCondition;

  function renderCard({ item }: { item: Listing }) {
    const initial = item.title.charAt(0).toUpperCase();
    return (
      <TouchableOpacity
        testID={`search-result-${item.id}`}
        style={styles.card}
        onPress={() => router.push(`/listing/${item.id}`)}
        activeOpacity={0.8}
      >
        <View style={styles.cardImage}>
          <Text style={styles.cardInitial}>{initial}</Text>
          <View style={styles.conditionBadge}>
            <Text style={styles.conditionText}>{item.condition}</Text>
          </View>
        </View>
        <View style={styles.cardBody}>
          <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.cardPrice}>{item.price.toFixed(2)} €</Text>
          <View style={styles.cardFooter}>
            <MapPin size={12} color={COLORS.text.muted} strokeWidth={1.5} />
            <Text style={styles.cardLocation} numberOfLines={1}>{item.seller_neighborhood || 'Vicino'}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <Watermark />
      <View style={styles.container}>
        <Text style={styles.pageTitle}>Cerca</Text>

        <View style={styles.searchRow}>
          <View style={styles.searchBar}>
            <SearchIcon size={20} color={COLORS.text.muted} strokeWidth={1.5} />
            <TextInput
              testID="search-input"
              style={styles.searchInput}
              placeholder="Cerca oggetti..."
              placeholderTextColor={COLORS.text.muted}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={doSearch}
              returnKeyType="search"
            />
            {query ? (
              <TouchableOpacity onPress={() => { setQuery(''); }}>
                <X size={18} color={COLORS.text.muted} strokeWidth={1.5} />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity
            testID="toggle-filters-btn"
            style={[styles.filterBtn, showFilters && styles.filterBtnActive]}
            onPress={() => setShowFilters(!showFilters)}
          >
            <SlidersHorizontal size={20} color={showFilters ? COLORS.text.inverse : COLORS.brand.primary} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>

        {showFilters && (
          <View style={styles.filtersPanel}>
            <Text style={styles.filterLabel}>Categoria</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              {ALL_CATEGORIES.map(cat => {
                const Icon = CATEGORY_ICONS[cat] || Package;
                const active = selectedCategory === cat;
                return (
                  <TouchableOpacity
                    testID={`filter-cat-${cat}`}
                    key={cat}
                    style={[styles.chipBtn, active && styles.chipActive]}
                    onPress={() => setSelectedCategory(active ? null : cat)}
                  >
                    <Icon size={14} color={active ? COLORS.text.inverse : COLORS.text.secondary} strokeWidth={1.5} />
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={styles.filterLabel}>Prezzo</Text>
            <View style={styles.priceRow}>
              <TextInput
                testID="min-price-input"
                style={styles.priceInput}
                placeholder="Min €"
                placeholderTextColor={COLORS.text.muted}
                value={minPrice}
                onChangeText={setMinPrice}
                keyboardType="numeric"
              />
              <Text style={styles.priceSep}>—</Text>
              <TextInput
                testID="max-price-input"
                style={styles.priceInput}
                placeholder="Max €"
                placeholderTextColor={COLORS.text.muted}
                value={maxPrice}
                onChangeText={setMaxPrice}
                keyboardType="numeric"
              />
            </View>

            <Text style={styles.filterLabel}>Condizione</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
              {CONDITIONS.map(cond => {
                const active = selectedCondition === cond;
                return (
                  <TouchableOpacity
                    testID={`filter-cond-${cond}`}
                    key={cond}
                    style={[styles.chipBtn, active && styles.chipActive]}
                    onPress={() => setSelectedCondition(active ? null : cond)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{cond}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.filterActions}>
              {hasFilters ? (
                <TouchableOpacity testID="clear-filters-btn" onPress={clearFilters}>
                  <Text style={styles.clearText}>Pulisci filtri</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity testID="apply-filters-btn" style={styles.applyBtn} onPress={doSearch}>
                <Text style={styles.applyText}>Applica</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <TouchableOpacity testID="search-btn" style={styles.searchButton} onPress={doSearch}>
          <SearchIcon size={18} color={COLORS.text.inverse} strokeWidth={1.5} />
          <Text style={styles.searchButtonText}>Cerca</Text>
        </TouchableOpacity>

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.brand.primary} style={{ marginTop: SPACING.xl }} />
        ) : (
          <FlatList
            testID="search-results"
            data={results}
            keyExtractor={item => item.id}
            numColumns={2}
            columnWrapperStyle={styles.row}
            contentContainerStyle={styles.listContent}
            renderItem={renderCard}
            ListEmptyComponent={searched ? (
              <View style={styles.emptyContainer}>
                <SearchIcon size={48} color={COLORS.text.muted} strokeWidth={1} />
                <Text style={styles.emptyText}>Nessun risultato</Text>
                <Text style={styles.emptySubtext}>Prova a modificare la ricerca</Text>
              </View>
            ) : (
              <View style={styles.emptyContainer}>
                <SearchIcon size={48} color={COLORS.text.muted} strokeWidth={1} />
                <Text style={styles.emptyText}>Cerca nel mercatino</Text>
                <Text style={styles.emptySubtext}>Trova oggetti nella tua zona</Text>
              </View>
            )}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  container: { flex: 1, paddingHorizontal: SPACING.lg, paddingTop: SPACING.md },
  pageTitle: { fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary, marginBottom: SPACING.md },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  searchBar: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, height: 48,
  },
  searchInput: { flex: 1, fontSize: 15, color: COLORS.text.primary, marginLeft: SPACING.sm },
  filterBtn: {
    width: 48, height: 48, borderRadius: RADIUS.md,
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderColor: COLORS.brand.primary,
  },
  filterBtnActive: { backgroundColor: COLORS.brand.primary },
  filtersPanel: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  filterLabel: {
    fontSize: 12, fontWeight: '600', color: COLORS.text.secondary,
    textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: SPACING.sm, marginTop: SPACING.sm,
  },
  filterScroll: { marginBottom: SPACING.xs },
  chipBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full, borderWidth: 1, borderColor: COLORS.border.medium,
    marginRight: SPACING.sm, backgroundColor: COLORS.bg.primary,
  },
  chipActive: { backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary },
  chipText: { fontSize: 12, color: COLORS.text.secondary },
  chipTextActive: { color: COLORS.text.inverse },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  priceInput: {
    flex: 1, backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    fontSize: 14, color: COLORS.text.primary,
  },
  priceSep: { color: COLORS.text.muted, fontSize: 16 },
  filterActions: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: SPACING.md,
  },
  clearText: { fontSize: 13, color: COLORS.brand.secondary, fontWeight: '600' },
  applyBtn: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
  },
  applyText: { color: COLORS.text.inverse, fontWeight: '600', fontSize: 13 },
  searchButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 12, marginBottom: SPACING.md,
  },
  searchButtonText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 15 },
  row: { justifyContent: 'space-between' },
  listContent: { paddingBottom: 100 },
  card: {
    width: CARD_WIDTH, backgroundColor: COLORS.bg.primary,
    borderRadius: RADIUS.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light, ...SHADOW.soft,
  },
  cardImage: {
    width: '100%', height: CARD_WIDTH * 0.85,
    borderTopLeftRadius: RADIUS.md, borderTopRightRadius: RADIUS.md,
    overflow: 'hidden', backgroundColor: COLORS.bg.tertiary,
    justifyContent: 'center', alignItems: 'center',
  },
  cardInitial: { fontSize: 36, fontWeight: '700', color: COLORS.brand.primaryLight },
  conditionBadge: {
    position: 'absolute', top: SPACING.sm, left: SPACING.sm,
    backgroundColor: COLORS.bg.modal, borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  conditionText: { fontSize: 10, color: COLORS.text.secondary, fontWeight: '600' },
  cardBody: { padding: SPACING.sm },
  cardTitle: { fontSize: 14, fontWeight: '600', color: COLORS.text.primary },
  cardPrice: { fontSize: 16, fontWeight: '700', color: COLORS.brand.secondary, marginTop: 2 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs },
  cardLocation: { fontSize: 11, color: COLORS.text.muted, marginLeft: 3, flex: 1 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 16, fontWeight: '600', color: COLORS.text.secondary, marginTop: SPACING.md },
  emptySubtext: { fontSize: 13, color: COLORS.text.muted, marginTop: SPACING.xs },
});
