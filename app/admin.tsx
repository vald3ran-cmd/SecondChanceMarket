import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, ActivityIndicator, TextInput
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, Trash2, Users, MapPin, Package, ShoppingBag, Search, X, FileText, ShieldAlert, ExternalLink } from 'lucide-react-native';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';
import { COLORS, SPACING, RADIUS, SHADOW, FONTS } from '../src/theme';

type AdminUser = {
  id: string; name: string; email: string; role: string;
  neighborhood: string; regione: string; provincia: string;
  created_at: string; listings_count: number; purchases_count: number;
  accepted_privacy_at?: string; accepted_rules_at?: string;
};

type AdminListing = {
  id: string; title: string; price: number; category: string;
  status: string; created_at: string; seller_name: string; seller_email: string;
};

// Disputes, refunds and valuations are handled in the web panel, which has its own login.
const WEB_PANEL_URL = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api/admin-panel`;

export default function AdminScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'users' | 'listings'>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [listings, setListings] = useState<AdminListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const loadUsers = useCallback(async () => {
    try {
      const data = await api.getAdminUsers();
      setUsers(data);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Accesso negato');
      router.back();
    } finally {
      setLoading(false);
    }
  }, []);

  const loadListings = useCallback(async () => {
    try {
      setLoading(true);
      const data = await api.getAdminListings();
      setListings(data);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Errore caricamento annunci');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { 
    loadUsers(); 
  }, [loadUsers]);

  useEffect(() => {
    if (activeTab === 'listings' && listings.length === 0) {
      loadListings();
    }
  }, [activeTab]);

  const filteredUsers = useMemo(() => {
    const regularUsers = users.filter(u => u.role !== 'admin');
    if (!searchQuery.trim()) return regularUsers;
    const query = searchQuery.toLowerCase().trim();
    return regularUsers.filter(u =>
      u.name.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query)
    );
  }, [users, searchQuery]);

  const filteredListings = useMemo(() => {
    if (!searchQuery.trim()) return listings;
    const query = searchQuery.toLowerCase().trim();
    return listings.filter(l =>
      l.title.toLowerCase().includes(query) ||
      l.seller_name.toLowerCase().includes(query) ||
      l.seller_email.toLowerCase().includes(query)
    );
  }, [listings, searchQuery]);

  function handleDeleteUser(user: AdminUser) {
    Alert.alert(
      'Elimina Utente',
      `Sei sicuro di voler eliminare ${user.name} (${user.email})?\n\nI suoi annunci verranno rimossi.`,
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Elimina', style: 'destructive', onPress: async () => {
          try {
            await api.deleteAdminUser(user.id);
            setUsers(prev => prev.filter(u => u.id !== user.id));
            Alert.alert('Fatto', `Utente ${user.name} eliminato`);
          } catch (e: any) {
            Alert.alert('Errore', e.message || 'Eliminazione fallita');
          }
        }},
      ]
    );
  }

  function handleDeleteListing(listing: AdminListing) {
    Alert.alert(
      'Elimina Annuncio',
      `Sei sicuro di voler eliminare "${listing.title}"?\n\nVenditore: ${listing.seller_name}`,
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Elimina', style: 'destructive', onPress: async () => {
          try {
            await api.deleteAdminListing(listing.id);
            setListings(prev => prev.filter(l => l.id !== listing.id));
            Alert.alert('Fatto', `Annuncio "${listing.title}" eliminato`);
          } catch (e: any) {
            Alert.alert('Errore', e.message || 'Eliminazione fallita');
          }
        }},
      ]
    );
  }

  function renderUser({ item }: { item: AdminUser }) {
    const initial = item.name.charAt(0).toUpperCase();
    const date = new Date(item.created_at).toLocaleDateString('it-IT');

    return (
      <View style={styles.card}>
        <View style={styles.cardRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.cardTitle}>{item.name}</Text>
            <Text style={styles.cardSubtitle}>{item.email}</Text>
            <View style={styles.cardMeta}>
              <MapPin size={11} color={COLORS.text.muted} strokeWidth={1.5} />
              <Text style={styles.cardMetaText}>{item.neighborhood || 'N/D'}</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDeleteUser(item)}>
            <Trash2 size={18} color={COLORS.status.error} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>
        <View style={styles.cardStats}>
          <View style={styles.statChip}>
            <Package size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
            <Text style={styles.statText}>{item.listings_count} annunci</Text>
          </View>
          <View style={styles.statChip}>
            <ShoppingBag size={12} color={COLORS.brand.secondary} strokeWidth={1.5} />
            <Text style={styles.statText}>{item.purchases_count} acquisti</Text>
          </View>
          <Text style={styles.dateText}>Registrato: {date}</Text>
        </View>
      </View>
    );
  }

  function renderListing({ item }: { item: AdminListing }) {
    const initial = item.title.charAt(0).toUpperCase();
    const date = new Date(item.created_at).toLocaleDateString('it-IT');

    return (
      <View style={styles.card}>
        <View style={styles.cardRow}>
          <View style={[styles.avatar, { backgroundColor: COLORS.brand.secondary + '20' }]}>
            <Text style={[styles.avatarText, { color: COLORS.brand.secondary }]}>{initial}</Text>
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
            <Text style={styles.priceText}>{item.price.toFixed(2)} €</Text>
            <Text style={styles.cardSubtitle}>{item.seller_name}</Text>
          </View>
          <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDeleteListing(item)}>
            <Trash2 size={18} color={COLORS.status.error} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>
        <View style={styles.cardStats}>
          <View style={styles.statChip}>
            <Package size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
            <Text style={styles.statText}>{item.category}</Text>
          </View>
          <View style={[styles.statChip, item.status === 'active' ? styles.activeChip : styles.inactiveChip]}>
            <Text style={styles.statText}>{item.status}</Text>
          </View>
          <Text style={styles.dateText}>Creato: {date}</Text>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Pannello Admin</Text>
      </View>

      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'users' && styles.tabBtnActive]}
          onPress={() => { setActiveTab('users'); setSearchQuery(''); }}
        >
          <Users size={18} color={activeTab === 'users' ? COLORS.brand.primary : COLORS.text.muted} strokeWidth={1.5} />
          <Text style={[styles.tabText, activeTab === 'users' && styles.tabTextActive]}>Utenti</Text>
          <View style={[styles.tabBadge, activeTab === 'users' && styles.tabBadgeActive]}>
            <Text style={styles.tabBadgeText}>{filteredUsers.length}</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'listings' && styles.tabBtnActive]}
          onPress={() => { setActiveTab('listings'); setSearchQuery(''); }}
        >
          <FileText size={18} color={activeTab === 'listings' ? COLORS.brand.primary : COLORS.text.muted} strokeWidth={1.5} />
          <Text style={[styles.tabText, activeTab === 'listings' && styles.tabTextActive]}>Annunci</Text>
          <View style={[styles.tabBadge, activeTab === 'listings' && styles.tabBadgeActive]}>
            <Text style={styles.tabBadgeText}>{filteredListings.length}</Text>
          </View>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        testID="admin-web-panel-btn"
        style={styles.webPanelBtn}
        onPress={() => WebBrowser.openBrowserAsync(WEB_PANEL_URL)}
      >
        <ShieldAlert size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
        <View style={styles.webPanelTextBox}>
          <Text style={styles.webPanelTitle}>Vendite e contestazioni</Text>
          <Text style={styles.webPanelHint}>Si apre il pannello web, con accesso separato</Text>
        </View>
        <ExternalLink size={18} color={COLORS.text.muted} strokeWidth={1.5} />
      </TouchableOpacity>

      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Search size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          <TextInput
            style={styles.searchInput}
            placeholder={activeTab === 'users' ? "Cerca utente..." : "Cerca annuncio..."}
            placeholderTextColor={COLORS.text.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={18} color={COLORS.text.muted} strokeWidth={1.5} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.brand.primary} style={{ marginTop: SPACING.xl }} />
      ) : activeTab === 'users' ? (
        <FlatList
          data={filteredUsers}
          keyExtractor={item => item.id}
          renderItem={renderUser}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Users size={48} color={COLORS.text.muted} strokeWidth={1} />
              <Text style={styles.emptyText}>
                {searchQuery ? 'Nessun utente trovato' : 'Nessun utente registrato'}
              </Text>
            </View>
          }
        />
      ) : (
        <FlatList
          data={filteredListings}
          keyExtractor={item => item.id}
          renderItem={renderListing}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <FileText size={48} color={COLORS.text.muted} strokeWidth={1} />
              <Text style={styles.emptyText}>
                {searchQuery ? 'Nessun annuncio trovato' : 'Nessun annuncio presente'}
              </Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  backBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary, flex: 1 },
  webPanelBtn: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    marginHorizontal: SPACING.md, marginBottom: SPACING.sm, padding: SPACING.md,
    backgroundColor: COLORS.bg.tertiary, borderRadius: RADIUS.md,
  },
  webPanelTextBox: { flex: 1 },
  webPanelTitle: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  webPanelHint: { fontSize: 12, color: COLORS.text.muted },
  tabContainer: {
    flexDirection: 'row', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  tabBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: SPACING.xs, paddingVertical: SPACING.sm,
    backgroundColor: COLORS.bg.tertiary, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  tabBtnActive: {
    backgroundColor: COLORS.brand.primary + '15',
    borderColor: COLORS.brand.primary,
  },
  tabText: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.muted },
  tabTextActive: { color: COLORS.brand.primary },
  tabBadge: {
    backgroundColor: COLORS.text.muted + '30', borderRadius: RADIUS.full,
    paddingHorizontal: 6, paddingVertical: 1, minWidth: 22, alignItems: 'center',
  },
  tabBadgeActive: { backgroundColor: COLORS.brand.primary },
  tabBadgeText: { fontSize: 11, fontFamily: FONTS.bodyBold, color: COLORS.text.inverse },
  searchContainer: {
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
  },
  searchBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: 'rgba(255,255,240,0.9)', borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 10,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1, fontSize: 15, fontFamily: FONTS.body, color: COLORS.text.primary,
    paddingVertical: 0,
  },
  listContent: { padding: SPACING.lg, paddingBottom: 100 },
  card: {
    backgroundColor: 'rgba(255,255,240,0.9)', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light, ...SHADOW.soft,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.brand.primaryLight + '30',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  avatarText: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  cardInfo: { flex: 1 },
  cardTitle: { fontSize: 15, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  cardSubtitle: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.secondary },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  cardMetaText: { fontSize: 11, fontFamily: FONTS.body, color: COLORS.text.muted },
  priceText: { fontSize: 14, fontFamily: FONTS.bodyBold, color: COLORS.brand.secondary },
  deleteBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.status.error + '12',
    justifyContent: 'center', alignItems: 'center',
  },
  cardStats: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border.light,
  },
  statChip: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: COLORS.bg.tertiary, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  activeChip: { backgroundColor: COLORS.status.success + '20' },
  inactiveChip: { backgroundColor: COLORS.status.warning + '20' },
  statText: { fontSize: 11, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary },
  dateText: { fontSize: 10, fontFamily: FONTS.body, color: COLORS.text.muted, marginLeft: 'auto' },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 16, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary, marginTop: SPACING.md },
});