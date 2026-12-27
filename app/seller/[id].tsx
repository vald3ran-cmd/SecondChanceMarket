import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, MapPin, MoreHorizontal, Star } from 'lucide-react-native';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { ListingCard, ListingItem } from '../../src/components/ListingCard';
import { RatingLine } from '../../src/components/RatingLine';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { showSafetyMenu } from '../../src/safety';
import { COLORS, FONTS, RADIUS, SPACING } from '../../src/theme';

type Seller = {
  id: string; name: string; neighborhood: string; created_at: string; avatar?: string | null;
  rating_avg?: number; rating_count?: number; sales_count: number;
};
type Review = { id: string; rater_name: string; rating: number; comment?: string; created_at: string };

const monthYear = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });

export default function SellerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [seller, setSeller] = useState<Seller | null>(null);
  const [listings, setListings] = useState<ListingItem[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [profile, items, ratings] = await Promise.all([
        api.getUser(id), api.getListings({ seller_id: id, limit: 100 }), api.getUserRatings(id),
      ]);
      setSeller(profile);
      setListings(items.filter((l: ListingItem) => l.status === 'active'));
      setReviews(ratings);
    } catch (e: any) {
      setError(e.message || 'Profilo non disponibile');
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity testID="seller-back-btn" accessibilityLabel="Indietro" onPress={() => router.back()} style={styles.iconBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Venditore</Text>
        {user && seller && user.id !== seller.id && (
          <TouchableOpacity
            testID="seller-more-btn"
            accessibilityLabel="Segnala o blocca"
            style={styles.iconBtn}
            onPress={() => showSafetyMenu(router, {
              userId: seller.id, name: seller.name, report: { type: 'user', id: seller.id },
              onChange: blocked => { if (blocked) router.dismissTo('/(tabs)'); },
            })}
          >
            <MoreHorizontal size={20} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>
        )}
      </View>
      {!seller ? (
        <View style={styles.center}>
          {error ? (
            <>
              <Text style={styles.muted}>{error}</Text>
              <TouchableOpacity onPress={load} style={styles.retry}><Text style={styles.retryText}>Riprova</Text></TouchableOpacity>
            </>
          ) : <ActivityIndicator size="large" color={COLORS.brand.primary} />}
        </View>
      ) : (
        <FlatList
          data={listings}
          keyExtractor={l => l.id}
          numColumns={2}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => <ListingCard item={item} testID={`seller-listing-${item.id}`} />}
          ListHeaderComponent={
            <View>
              <View style={styles.profile}>
                {seller.avatar ? <Image source={{ uri: seller.avatar }} style={styles.avatar} /> : (
                  <View style={styles.avatar}><Text style={styles.initial}>{seller.name.charAt(0).toUpperCase()}</Text></View>
                )}
                <View style={styles.profileText}>
                  <Text style={styles.name}>{seller.name}</Text>
                  <RatingLine avg={seller.rating_avg} count={seller.rating_count} />
                  {!!seller.neighborhood && (
                    <View style={styles.placeRow}>
                      <MapPin size={13} color={COLORS.brand.primaryDark} strokeWidth={1.5} />
                      <Text style={styles.muted}>{seller.neighborhood}</Text>
                    </View>
                  )}
                </View>
              </View>
              <Text style={styles.muted}>
                {seller.sales_count === 1 ? '1 vendita conclusa' : `${seller.sales_count} vendite concluse`}
                {seller.created_at ? ` · iscrizione: ${monthYear(seller.created_at)}` : ''}
              </Text>
              <Text style={styles.section}>Annunci in vendita</Text>
            </View>
          }
          ListEmptyComponent={<Text style={styles.muted}>Nessun annuncio in vendita al momento.</Text>}
          ListFooterComponent={
            <View>
              <Text style={styles.section}>Recensioni</Text>
              {reviews.length === 0 && <Text style={styles.muted}>Ancora nessuna recensione.</Text>}
              {reviews.map(r => (
                <View key={r.id} style={styles.review}>
                  <View style={styles.reviewTop}>
                    <Text style={styles.reviewName} numberOfLines={1}>{r.rater_name}</Text>
                    <View style={styles.stars} accessibilityLabel={`${r.rating} stelle su 5`}>
                      {[1, 2, 3, 4, 5].map(n => (
                        <Star key={n} size={13} strokeWidth={1.5} color={COLORS.brand.accent}
                          fill={n <= r.rating ? COLORS.brand.accent : 'none'} />
                      ))}
                    </View>
                  </View>
                  {!!r.comment && <Text style={styles.comment}>{r.comment}</Text>}
                  <Text style={styles.date}>{monthYear(r.created_at)}</Text>
                </View>
              ))}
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
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { flex: 1, fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.lg },
  retry: { marginTop: SPACING.md, backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.md, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
  retryText: { color: COLORS.text.inverse, fontFamily: FONTS.bodySemiBold },
  list: { padding: SPACING.lg, paddingBottom: SPACING.xxl },
  row: { justifyContent: 'space-between' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.md },
  avatar: {
    width: 64, height: 64, borderRadius: 32, justifyContent: 'center', alignItems: 'center',
    backgroundColor: COLORS.brand.primary + '25',
  },
  initial: { fontSize: 26, fontFamily: FONTS.bodyBold, color: COLORS.brand.primaryDark },
  profileText: { flex: 1, gap: 3 },
  name: { fontSize: 20, fontFamily: FONTS.bodyExtraBold, color: COLORS.text.primary },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  muted: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.secondary },
  section: { fontSize: 17, fontFamily: FONTS.bodyExtraBold, color: COLORS.text.primary, marginTop: SPACING.lg, marginBottom: SPACING.md },
  review: {
    padding: SPACING.md, marginBottom: SPACING.sm, borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg.secondary, borderWidth: 1, borderColor: COLORS.border.light,
  },
  reviewTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  reviewName: { flex: 1, fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  stars: { flexDirection: 'row', gap: 2 },
  comment: { fontSize: 14, lineHeight: 20, fontFamily: FONTS.body, color: COLORS.text.primary, marginTop: SPACING.xs },
  date: { fontSize: 12, fontFamily: FONTS.body, color: COLORS.text.secondary, marginTop: SPACING.xs },
});
