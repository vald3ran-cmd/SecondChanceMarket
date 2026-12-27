import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput,
  ActivityIndicator, ScrollView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Search as SearchIcon, SlidersHorizontal, X,
  Smartphone, Shirt, Armchair, Bike, BookOpen, Package
} from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { ListingCard, ListingItem } from '../../src/components/ListingCard';
import { ScopeToggle } from '../../src/components/ScopeToggle';
import { useSearchArea } from '../../src/searchArea';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, CONDITIONS, FONTS } from '../../src/theme';

const CATEGORY_ICONS: Record<string, any> = {
  'Elettronica': Smartphone, 'Abbigliamento': Shirt, 'Casa & Arredamento': Armchair,
  'Sport & Tempo Libero': Bike, 'Libri & Media': BookOpen, 'Altro': Package,
};
const ALL_CATEGORIES = ['Elettronica', 'Abbigliamento', 'Casa & Arredamento', 'Sport & Tempo Libero', 'Libri & Media', 'Altro'];

export default function SearchScreen() {
  const { scope, setScope, areaParams, locating } = useSearchArea();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [selectedCondition, setSelectedCondition] = useState<string | null>(null);
  const [onlyShipping, setOnlyShipping] = useState(false);

  const doSearch = useCallback(async () => {
    setLoading(true);
    setSearched(true);
    try {
      const params: Record<string, any> = areaParams();
      if (query.trim()) params.search = query.trim();
      if (selectedCategory) params.category = selectedCategory;
      if (minPrice) params.min_price = parseFloat(minPrice);
      if (maxPrice) params.max_price = parseFloat(maxPrice);
      if (selectedCondition) params.condition = selectedCondition;
      if (onlyShipping) params.shipping = true;
      const data = await api.getListings(params);
      setResults(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [query, selectedCategory, minPrice, maxPrice, selectedCondition, onlyShipping, areaParams]);

  // Changing the area repeats the search already on screen.
  const searchRef = useRef(doSearch);
  searchRef.current = doSearch;
  const lastArea = useRef(areaParams);
  useEffect(() => {
    if (lastArea.current === areaParams) return;
    lastArea.current = areaParams;
    if (searched) searchRef.current();
  }, [areaParams, searched]);

  function clearFilters() {
    setSelectedCategory(null);
    setMinPrice('');
    setMaxPrice('');
    setSelectedCondition(null);
    setOnlyShipping(false);
  }

  const hasFilters = selectedCategory || minPrice || maxPrice || selectedCondition || onlyShipping;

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

        <ScopeToggle scope={scope} onChange={setScope} locating={locating} />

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

            <Text style={styles.filterLabel}>Consegna</Text>
            <View style={{ flexDirection: 'row' }}>
              <TouchableOpacity
                testID="filter-shipping"
                accessibilityState={{ selected: onlyShipping }}
                style={[styles.chipBtn, onlyShipping && styles.chipActive]}
                onPress={() => setOnlyShipping(!onlyShipping)}
              >
                <Text style={[styles.chipText, onlyShipping && styles.chipTextActive]}>Con spedizione</Text>
              </TouchableOpacity>
            </View>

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
            renderItem={({ item }) => <ListingCard item={item} testID={`search-result-${item.id}`} />}
            ListEmptyComponent={searched ? (
              <View style={styles.emptyContainer}>
                <SearchIcon size={48} color={COLORS.text.muted} strokeWidth={1} />
                <Text style={styles.emptyText}>Nessun risultato</Text>
                <Text style={styles.emptySubtext}>{scope === 'near' ? 'Prova a cercare in tutta Italia' : 'Prova a modificare la ricerca'}</Text>
              </View>
            ) : (
              <View style={styles.emptyContainer}>
                <SearchIcon size={48} color={COLORS.text.muted} strokeWidth={1} />
                <Text style={styles.emptyText}>Cerca nel mercatino</Text>
                <Text style={styles.emptySubtext}>Trova oggetti vicino a te o in tutta Italia</Text>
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
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 16, fontWeight: '600', color: COLORS.text.secondary, marginTop: SPACING.md },
  emptySubtext: { fontSize: 13, color: COLORS.text.muted, marginTop: SPACING.xs },
});
