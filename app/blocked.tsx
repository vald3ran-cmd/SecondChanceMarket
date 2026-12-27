import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';
import { useLanguage } from '../src/i18n/LanguageContext';
import { COLORS, FONTS, RADIUS, SPACING } from '../src/theme';

type BlockedUser = { id: string; name: string };

export default function BlockedUsersScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const [users, setUsers] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setUsers(await api.getBlockedUsers());
    } catch (e: any) {
      Alert.alert(t('common.error'), e.message);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  async function unblock(id: string) {
    try {
      await api.unblockUser(id);
      setUsers(list => list.filter(u => u.id !== id));
    } catch (e: any) {
      Alert.alert(t('common.error'), e.message);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('profile.blockedUsers')}</Text>
      </View>
      {loading ? (
        <ActivityIndicator style={styles.loader} size="large" color={COLORS.brand.primary} />
      ) : (
        <FlatList
          data={users}
          keyExtractor={u => u.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>{t('profile.noBlockedUsers')}</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
              <TouchableOpacity testID={`unblock-${item.id}`} style={styles.btn} onPress={() => unblock(item.id)}>
                <Text style={styles.btnText}>{t('profile.unblock')}</Text>
              </TouchableOpacity>
            </View>
          )}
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
  loader: { marginTop: SPACING.xl },
  list: { padding: SPACING.md, gap: SPACING.sm },
  empty: { textAlign: 'center', marginTop: SPACING.xl, color: COLORS.text.muted, fontFamily: FONTS.body },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.md,
    backgroundColor: COLORS.bg.tertiary, borderRadius: RADIUS.md,
  },
  name: { flex: 1, fontSize: 15, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  btn: { borderWidth: 1, borderColor: COLORS.brand.primary, borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  btnText: { fontFamily: FONTS.bodySemiBold, color: COLORS.brand.primary },
});
