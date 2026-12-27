import React from 'react';
import { Dimensions, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MapPin, Truck } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { canPickUp, DeliveryOptions } from '../delivery';
import { euro } from '../checkout';
import { totalForBuyer } from '../fees';
import { COLORS, FONTS, RADIUS, SHADOW, SPACING } from '../theme';

const { width } = Dimensions.get('window');
const CARD_WIDTH = (width - SPACING.lg * 2 - SPACING.md) / 2;

export type ListingItem = {
  id: string; title: string; price: number; category: string;
  condition: string; images: string[]; seller_name: string; seller_neighborhood: string;
  status?: string; distance_km?: number;
} & DeliveryOptions;

function place({ distance_km: km, seller_neighborhood }: ListingItem) {
  const town = (seller_neighborhood || '').split(',')[0];
  if (km == null) return town || 'Italia';
  const distance = km <= 1 ? 'meno di 1 km' : `${km} km`;
  return town ? `${distance} · ${town}` : distance;
}

/** Listing in a two-column grid (Home, Search, seller's page). */
export function ListingCard({ item, testID }: { item: ListingItem; testID?: string }) {
  const router = useRouter();
  const sold = item.status === 'sold' || item.status === 'reserved';
  return (
    <TouchableOpacity
      testID={testID}
      style={styles.card}
      onPress={() => router.push(`/listing/${item.id}`)}
      activeOpacity={0.8}
    >
      <View style={styles.cardImage}>
        {item.images?.[0] ? (
          <Image source={{ uri: item.images[0] }} style={styles.cardImageFull} resizeMode="cover" />
        ) : (
          <View style={styles.cardImagePlaceholder}>
            <Text style={styles.cardInitial}>{item.title.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {sold ? (item.status === 'sold' ? 'Venduto' : 'In acquisto') : item.condition}
          </Text>
        </View>
      </View>
      <View style={styles.cardBody}>
        <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.cardPrice}>{euro(item.price)}</Text>
        {!sold && <Text style={styles.cardTotal} numberOfLines={1}>{euro(totalForBuyer(item.price))} con protezione</Text>}
        <View style={styles.cardFooter}>
          <MapPin size={12} color={COLORS.text.secondary} strokeWidth={1.5} />
          <Text style={styles.cardLocation} numberOfLines={1}>{place(item)}</Text>
        </View>
        {item.shipping && (
          <View style={styles.cardFooter}>
            <Truck size={12} color={COLORS.text.secondary} strokeWidth={1.5} />
            <Text style={styles.cardLocation} numberOfLines={1}>
              {canPickUp(item) ? 'Anche con spedizione' : 'Solo con spedizione'}
            </Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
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
  cardImagePlaceholder: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  cardImageFull: { width: '100%', height: '100%' },
  cardInitial: { fontSize: 36, fontFamily: FONTS.heading, color: COLORS.brand.primaryLight },
  badge: {
    position: 'absolute', top: SPACING.sm, left: SPACING.sm,
    backgroundColor: 'rgba(255,255,240,0.9)', borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  badgeText: { fontSize: 10, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary },
  cardBody: { padding: SPACING.sm },
  cardTitle: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  cardPrice: { fontSize: 16, fontFamily: FONTS.bodyExtraBold, color: COLORS.brand.secondary, marginTop: 2 },
  cardTotal: { fontSize: 11, fontFamily: FONTS.body, color: COLORS.text.secondary },
  cardFooter: { flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs },
  cardLocation: { fontSize: 11, fontFamily: FONTS.body, color: COLORS.text.secondary, marginLeft: 3, flex: 1 },
});
