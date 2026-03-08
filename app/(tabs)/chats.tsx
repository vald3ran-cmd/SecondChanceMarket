timport React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MessageCircle, ChevronRight } from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, SHADOW, FONTS } from '../../src/theme';

type Chat = {
  id: string;
  listing_title: string;
  buyer_id: string;
  buyer_name: string;
  seller_id: string;
  seller_name: string;
  messages: { text: string; sender_name: string; created_at: string }[];
  created_at: string;
};

export default function ChatsScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [chats, setChats] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(true);

  const loadChats = useCallback(async () => {
    try {
      const data = await api.getChats();
      setChats(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadChats(); }, [loadChats]);

  function renderChat({ item }: { item: Chat }) {
    const otherName = item.buyer_id === user?.id ? item.seller_name : item.buyer_name;
    const lastMsg = item.messages?.[0];
    const initial = otherName.charAt(0).toUpperCase();

    return (
      <TouchableOpacity
        testID={`chat-item-${item.id}`}
        style={styles.chatItem}
        onPress={() => router.push(`/chat/${item.id}`)}
        activeOpacity={0.7}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <View style={styles.chatContent}>
          <View style={styles.chatHeader}>
            <Text style={styles.chatName} numberOfLines={1}>{otherName}</Text>
          </View>
          <Text style={styles.chatTitle} numberOfLines={1}>{item.listing_title}</Text>
          {lastMsg && (
            <Text style={styles.chatLastMsg} numberOfLines={1}>
              {lastMsg.sender_name}: {lastMsg.text}
            </Text>
          )}
        </View>
        <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <Watermark />
      <View style={styles.container}>
        <Text style={styles.pageTitle}>Chat</Text>
        <Text style={styles.pageSubtitle}>Organizza ritiri e spedizioni</Text>

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.brand.primary} style={{ marginTop: SPACING.xl }} />
        ) : (
          <FlatList
            testID="chats-list"
            data={chats}
            keyExtractor={item => item.id}
            renderItem={renderChat}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <MessageCircle size={48} color={COLORS.text.muted} strokeWidth={1} />
                <Text style={styles.emptyText}>Nessuna chat</Text>
                <Text style={styles.emptySubtext}>Le chat si attivano dopo un acquisto</Text>
              </View>
            }
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  container: { flex: 1, paddingHorizontal: SPACING.lg, paddingTop: SPACING.md },
  pageTitle: { fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary },
  pageSubtitle: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, marginTop: SPACING.xs, marginBottom: SPACING.lg },
  listContent: { paddingBottom: 100 },
  chatItem: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: COLORS.border.light, ...SHADOW.soft,
  },
  avatar: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: COLORS.brand.primaryLight + '30',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  avatarText: { fontSize: 18, fontWeight: '700', color: COLORS.brand.primary },
  chatContent: { flex: 1 },
  chatHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chatName: { fontSize: 15, fontWeight: '600', color: COLORS.text.primary, flex: 1 },
  chatTitle: { fontSize: 12, color: COLORS.brand.primary, marginTop: 2 },
  chatLastMsg: { fontSize: 13, color: COLORS.text.muted, marginTop: 2 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.xxl },
  emptyText: { fontSize: 16, fontWeight: '600', color: COLORS.text.secondary, marginTop: SPACING.md },
  emptySubtext: { fontSize: 13, color: COLORS.text.muted, marginTop: SPACING.xs },
});
