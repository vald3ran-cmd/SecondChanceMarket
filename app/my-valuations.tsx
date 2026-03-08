import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, Image, RefreshControl
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Clock, Check, MessageCircle, Euro, ChevronRight } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';

type Valuation = {
  id: string;
  category: string;
  dating: string;
  condition: string;
  description: string;
  status: string;
  estimated_value: number | null;
  images: string[];
  messages: any[];
  created_at: string;
};

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending_payment: { label: 'In attesa pagamento', color: COLORS.text.muted },
  paid: { label: 'In attesa valutazione', color: COLORS.brand.accent },
  in_progress: { label: 'In lavorazione', color: COLORS.brand.primary },
  completed: { label: 'Completata', color: COLORS.status.success },
};

export default function MyValuationsScreen() {
  const router = useRouter();
  const [valuations, setValuations] = useState<Valuation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadValuations = useCallback(async () => {
    try {
      const data = await api.getValuations();
      setValuations(data.filter((v: Valuation) => v.status !== 'pending_payment'));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadValuations();
  }, [loadValuations]);

  function onRefresh() {
    setRefreshing(true);
    loadValuations();
  }

  function renderValuation({ item }: { item: Valuation }) {
    const status = STATUS_LABELS[item.status] || STATUS_LABELS.paid;
    const hasMessages = item.messages && item.messages.length > 0;

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => router.push(`/valuation-detail?id=${item.id}`)}
      >
        {item.images[0] && (
          <Image source={{ uri: item.images[0] }} style={styles.cardImage} />
        )}
        <View style={styles.cardContent}>
          <Text style={styles.cardCategory}>{item.category}</Text>
          <Text style={styles.cardDescription} numberOfLines={2}>{item.description}</Text>
          <View style={styles.cardMeta}>
            <View style={[styles.statusBadge, { backgroundColor: status.color + '20' }]}>
              {item.status === 'completed' ? (
                <Check size={12} color={status.color} strokeWidth={2} />
              ) : (
                <Clock size={12} color={status.color} strokeWidth={1.5} />
              )}
              <Text style={[styles.statusText, { color: status.color }]}>{status.label}</Text>
            </View>
            {hasMessages && (
              <View style={styles.messageBadge}>
                <MessageCircle size={12} color={COLORS.brand.primary} strokeWidth={1.5} />
              </View>
            )}
          </View>
          {item.status === 'completed' && item.estimated_value && (
            <View style={styles.valueRow}>
              <Euro size={16} color={COLORS.brand.primary} strokeWidth={2} />
              <Text style={styles.valueText}>Valore stimato: \u20ac{item.estimated_value.toFixed(2)}</Text>
            </View>
          )}
        </View>
        <ChevronRight size={20} color={COLORS.text.muted} />
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Le Mie Valutazioni</Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
        </View>
      ) : (
        <FlatList
          data={valuations}
          keyExtractor={item => item.id}
          renderItem={renderValuation}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.brand.primary} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Nessuna valutazione</Text>
              <Text style={styles.emptyText}>Richiedi una valutazione per i tuoi oggetti</Text>
              <TouchableOpacity style={styles.emptyBtn} onPress={() => router.push('/valuation')}>
                <Text style={styles.emptyBtnText}>Richiedi Valutazione</Text>
              </TouchableOpacity>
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
  headerTitle: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: SPACING.md },
  card: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  cardImage: { width: 70, height: 70, borderRadius: RADIUS.sm, marginRight: SPACING.md },
  cardContent: { flex: 1 },
  cardCategory: { fontSize: 11, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.primary, textTransform: 'uppercase' },
  cardDescription: { fontSize: 14, color: COLORS.text.primary, marginTop: 2 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.xs },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: SPACING.sm, paddingVertical: 3, borderRadius: RADIUS.full,
  },
  statusText: { fontSize: 11, fontWeight: '600' },
  messageBadge: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: COLORS.brand.primary + '15',
    justifyContent: 'center', alignItems: 'center',
  },
  valueRow: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACING.xs,
  },
  valueText: { fontSize: 14, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  empty: { alignItems: 'center', padding: SPACING.xl, marginTop: SPACING.xl },
  emptyTitle: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  emptyText: { fontSize: 14, color: COLORS.text.muted, marginTop: SPACING.xs, marginBottom: SPACING.lg },
  emptyBtn: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 12, paddingHorizontal: SPACING.xl,
  },
  emptyBtnText: { color: COLORS.text.inverse, fontFamily: FONTS.bodyBold },
});
