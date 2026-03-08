import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, ActivityIndicator, TextInput
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Trash2, Users, MapPin, Package, ShoppingBag, Search, X } from 'lucide-react-native';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';
import { COLORS, SPACING, RADIUS, SHADOW, FONTS } from '../src/theme';

type AdminUser = {
  id: string; name: string; email: string; role: string;
  neighborhood: string; regione: string; provincia: string;
  created_at: string; listings_count: number; purchases_count: number;
  accepted_privacy_at?: string; accepted_rules_at?: string;
};

export default function AdminScreen() {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUser[]>([]);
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

  useEffect(() => { loadUsers(); }, [loadUsers]);

  // Filtro utenti in base alla ricerca (nome o email)
  const filteredUsers = useMemo(() => {
    const regularUsers = users.filter(u => u.role !== 'admin');
    if (!searchQuery.trim()) return regularUsers;
    const query = searchQuery.toLowerCase().trim();
    return regularUsers.filter(u =>
      u.name.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query)
    );
  }, [users, searchQuery]);

  function handleDelete(user: AdminUser) {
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

  function renderUser({ item }: { item: AdminUser }) {
    const initial = item.name.charAt(0).toUpperCase();
    const date = new Date(item.created_at).toLocaleDateString('it-IT');

    return (
      <View testID={`admin-user-${item.id}`} style={styles.userCard}>
        <View style={styles.userRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.userInfo}>
            <Text style={styles.userName}>{item.name}</Text>
            <Text style={styles.userEmail}>{item.email}</Text>
            <View style={styles.userMeta}>
              <MapPin size={11} color={COLORS.text.muted} strokeWidth={1.5} />
              <Text style={styles.userMetaText}>{item.neighborhood || 'N/D'}</Text>
            </View>
          </View>
          <TouchableOpacity
            testID={`delete-user-${item.id}`}
            style={styles.deleteBtn}
            onPress={() => handleDelete(item)}
          >
            <Trash2 size={18} color={COLORS.status.error} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>
        <View style={styles.userStats}>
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
        {item.accepted_privacy_at && (
          <Text style={styles.acceptedText}>Privacy accettata</Text>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity testID="admin-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Users size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
        <Text style={styles.headerTitle}>Gestione Utenti</Text>
        <View style={styles.countBadge}>
          <Text style={styles.countText}>{filteredUsers.length}</Text>
        </View>
      </View>

      {/* Barra di ricerca */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Search size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          <TextInput
            testID="admin-search-input"
            style={styles.searchInput}
            placeholder="Cerca per nome o email..."
            placeholderTextColor={COLORS.text.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity testID="admin-clear-search" onPress={() => setSearchQuery('')}>
              <X size={18} color={COLORS.text.muted} strokeWidth={1.5} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.brand.primary} style={{ marginTop: SPACING.xl }} />
      ) : (
        <FlatList
          testID="admin-users-list"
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
  countBadge: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 2, minWidth: 28, alignItems: 'center',
  },
  countText: { fontSize: 12, fontFamily: FONTS.bodyBold, color: COLORS.text.inverse },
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
  userCard: {
    backgroundColor: 'rgba(255,255,240,0.9)', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light, ...SHADOW.soft,
  },
  userRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.brand.primaryLight + '30',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  avatarText: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  userInfo: { flex: 1 },
  userName: { fontSize: 15, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  userEmail: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.secondary },
  userMeta: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  userMetaText: { fontSize: 11, fontFamily: FONTS.body, color: COLORS.text.muted },
  deleteBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.status.error + '12',
    justifyContent: 'center', alignItems: 'center',
  },
  userStats: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border.light,
  },
  statChip: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: COLORS.bg.tertiary, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  statText: { fontSize: 11, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary },
  dateText: { fontSize: 10, fontFamily: FONTS.body, color: COLORS.text.muted, marginLeft: 'auto' },
  acceptedText: { fontSize: 10, fontFamily: FONTS.body, color: COLORS.status.success, marginTop: SPACING.xs },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 16, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary, marginTop: SPACING.md },
});
