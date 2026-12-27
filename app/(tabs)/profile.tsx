import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert, ActivityIndicator, ScrollView, Image, TextInput, Modal
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  MapPin, LogOut, Package, ShoppingBag, Clock, ChevronRight, Users, Shield, BookOpen, Camera, Navigation, Globe, Building2, Languages, X, Check, Wallet, HandCoins, UserX
} from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { Watermark } from '../../src/components/Watermark';
import { ConfirmEmailBanner } from '../../src/components/ConfirmEmailBanner';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { coordsForCity } from '../../src/geo';
import { showPermissionAlert } from '../../src/permissions';
import { COLORS, SPACING, RADIUS, FONTS } from '../../src/theme';
import { useLanguage } from '../../src/i18n/LanguageContext';

const LANGUAGES = [
  { code: 'it', name: 'Italiano', flag: '🇮🇹' },
  { code: 'en', name: 'English', flag: '🇬🇧' },
  { code: 'es', name: 'Español', flag: '🇪🇸' },
];

export default function ProfileScreen() {
  const { user, logout, refreshUser } = useAuth();
  const { language, setAppLanguage, t } = useLanguage();
  const router = useRouter();
  const [stats, setStats] = useState({ listings_count: 0, sales_count: 0 });
  const [loading, setLoading] = useState(true);
  const [showLocation, setShowLocation] = useState(false);
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);

  // New international location fields
  const [paese, setPaese] = useState(user?.paese || '');
  const [citta, setCitta] = useState(user?.citta || '');
  const [latitude, setLatitude] = useState<number | null>(user?.latitude || null);
  const [longitude, setLongitude] = useState<number | null>(user?.longitude || null);

  useEffect(() => {
    if (user) loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (user) {
      setPaese(user.paese || user.regione || '');
      setCitta(user.citta || user.provincia || '');
      setLatitude(user.latitude || null);
      setLongitude(user.longitude || null);
    }
  }, [user]);

  // Require login to access profile
  if (!user) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenBackground />
        <View style={styles.loginRequired}>
          <Users size={64} color={COLORS.text.muted} strokeWidth={1} />
          <Text style={styles.loginTitle}>{t('auth.loginToProfile')}</Text>
          <Text style={styles.loginSubtitle}>{t('auth.loginToProfileDesc')}</Text>
          <TouchableOpacity style={styles.loginBtn} onPress={() => router.push('/login')}>
            <Text style={styles.loginBtnText}>{t('auth.login')}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/register')}>
            <Text style={styles.registerLink}>{t('auth.noAccount')} {t('auth.register')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  async function loadStats() {
    try {
      if (user) {
        const profile = await api.getUser(user.id);
        setStats({ listings_count: profile.listings_count, sales_count: profile.sales_count });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function detectLocation() {
    setDetectingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        showPermissionAlert(t('location.permissionNeeded'), t('location.permissionDesc'), {
          onReturn: detectIfAllowed, openLabel: t('common.openSettings'), cancelLabel: t('common.notNow'),
        });
        setDetectingLocation(false);
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setLatitude(location.coords.latitude);
      setLongitude(location.coords.longitude);

      const [address] = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });

      if (address) {
        setPaese(address.country || '');
        setCitta(address.city || address.subregion || address.region || '');
      }
    } catch (error) {
      console.log('Location detection error:', error);
      Alert.alert(t('common.error'), t('location.detectError'));
    } finally {
      setDetectingLocation(false);
    }
  }

  // Back from the phone settings: detect only if the permission is now granted, without asking again.
  async function detectIfAllowed() {
    const { granted } = await Location.getForegroundPermissionsAsync();
    if (granted) detectLocation();
  }

  async function handleUpdateLocation() {
    if (!paese.trim() || !citta.trim()) {
      Alert.alert(t('common.attention'), t('location.enterCountryCity'));
      return;
    }
    setSavingLocation(true);
    try {
      // City typed by hand: look up its coordinates (0,0 would break the distance search)
      const typedChanged = paese.trim() !== (user?.paese || '') || citta.trim() !== (user?.citta || '');
      const justDetected = latitude !== user?.latitude || longitude !== user?.longitude;
      let coords = latitude && longitude && (justDetected || !typedChanged) ? { latitude, longitude } : null;
      if (!coords) coords = await coordsForCity(citta.trim(), paese.trim());
      if (!coords) {
        Alert.alert(t('common.attention'), 'Città non trovata: controlla città e paese, oppure usa il rilevamento automatico.');
        return;
      }
      await api.updateLocation({
        latitude: coords.latitude,
        longitude: coords.longitude,
        neighborhood: `${citta}, ${paese}`,
        paese: paese.trim(),
        citta: citta.trim(),
      });
      await refreshUser();
      Alert.alert(t('common.done'), t('location.locationUpdated'));
      setShowLocation(false);
    } catch (e: any) {
      Alert.alert(t('common.error'), e.message || t('common.error'));
    } finally {
      setSavingLocation(false);
    }
  }

  function handleLogout() {
    Alert.alert(t('profile.logoutTitle'), t('profile.logoutDesc'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('auth.logout'), style: 'destructive', onPress: async () => {
        await logout();
        router.replace('/login');
      }},
    ]);
  }

  function handleDeleteAccount() {
    Alert.alert(
      t('profile.deleteAccountTitle'),
      t('profile.deleteAccountDesc'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteAccount();
              Alert.alert(t('profile.accountDeleted'), t('profile.accountDeletedDesc'));
              await logout();
              router.replace('/login');
            } catch (e: any) {
              Alert.alert(t('common.error'), e.message || t('profile.deleteFailed'));
            }
          },
        },
      ]
    );
  }

  async function handlePickAvatar() {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      showPermissionAlert(t('create.permissionNeeded'), t('profile.avatarPermission'), {
        openLabel: t('common.openSettings'), cancelLabel: t('common.notNow'),
      });
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      setUploadingAvatar(true);
      try {
        const base64Image = `data:image/jpeg;base64,${result.assets[0].base64}`;
        await api.updateAvatar(base64Image);
        await refreshUser();
        Alert.alert(t('common.done'), t('profile.avatarUpdated'));
      } catch (e: any) {
        Alert.alert(t('common.error'), e.message || t('common.error'));
      } finally {
        setUploadingAvatar(false);
      }
    }
  }

  async function handleChangeLanguage(langCode: 'it' | 'en' | 'es') {
    await setAppLanguage(langCode);
    setShowLanguageModal(false);
  }

  const initial = user?.name?.charAt(0)?.toUpperCase() || '?';
  const displayLocation = user?.neighborhood || `${user?.citta || user?.provincia || ''}, ${user?.paese || user?.regione || ''}`;
  const currentLang = LANGUAGES.find(l => l.code === language) || LANGUAGES[0];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <Watermark />
      <ScrollView contentContainerStyle={styles.scroll}>
        <ConfirmEmailBanner />
        <View style={styles.profileHeader}>
          <TouchableOpacity
            testID="avatar-picker"
            style={styles.avatarContainer}
            onPress={handlePickAvatar}
            disabled={uploadingAvatar}
          >
            {user?.avatar ? (
              <Image source={{ uri: user.avatar }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initial}</Text>
              </View>
            )}
            <View style={styles.avatarBadge}>
              {uploadingAvatar ? (
                <ActivityIndicator size="small" color={COLORS.text.inverse} />
              ) : (
                <Camera size={14} color={COLORS.text.inverse} strokeWidth={2} />
              )}
            </View>
          </TouchableOpacity>
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <View style={styles.locationBadge}>
            <MapPin size={14} color={COLORS.brand.primary} strokeWidth={1.5} />
            <Text style={styles.locationText}>{displayLocation}</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{stats.listings_count}</Text>
            <Text style={styles.statLabel}>{t('profile.announcements')}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{stats.sales_count}</Text>
            <Text style={styles.statLabel}>{t('profile.sales')}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <TouchableOpacity
            testID="my-listings-btn"
            style={styles.menuItem}
            onPress={() => router.push(`/listing/my-listings`)}
          >
            <View style={styles.menuIcon}>
              <Package size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.myListings')}</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="offers-btn"
            style={styles.menuItem}
            onPress={() => router.push('/offers')}
          >
            <View style={styles.menuIcon}>
              <HandCoins size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>Offerte</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="earnings-btn"
            style={styles.menuItem}
            onPress={() => router.push('/earnings')}
          >
            <View style={styles.menuIcon}>
              <Wallet size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>Incassi e pagamenti</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="my-purchases-btn"
            style={styles.menuItem}
            onPress={() => router.push('/(tabs)/chats')}
          >
            <View style={styles.menuIcon}>
              <ShoppingBag size={20} color={COLORS.brand.secondary} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.myPurchases')}</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="change-location-btn"
            style={styles.menuItem}
            onPress={() => setShowLocation(!showLocation)}
          >
            <View style={styles.menuIcon}>
              <MapPin size={20} color={COLORS.status.info} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.changeLocation')}</Text>
            <View style={styles.badge24h}>
              <Clock size={10} color={COLORS.text.inverse} strokeWidth={2} />
              <Text style={styles.badge24hText}>24h</Text>
            </View>
          </TouchableOpacity>

          {/* Language Selector */}
          <TouchableOpacity
            testID="change-language-btn"
            style={styles.menuItem}
            onPress={() => setShowLanguageModal(true)}
          >
            <View style={styles.menuIcon}>
              <Languages size={20} color={COLORS.brand.accent} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.language')}</Text>
            <View style={styles.languageBadge}>
              <Text style={styles.languageFlag}>{currentLang.flag}</Text>
              <Text style={styles.languageCode}>{currentLang.code.toUpperCase()}</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            testID="privacy-link-btn"
            style={styles.menuItem}
            onPress={() => router.push('/privacy')}
          >
            <View style={styles.menuIcon}>
              <Shield size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.privacyPolicy')}</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="rules-link-btn"
            style={styles.menuItem}
            onPress={() => router.push('/rules')}
          >
            <View style={styles.menuIcon}>
              <BookOpen size={20} color={COLORS.brand.accent} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.communityRules')}</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity
            testID="blocked-users-btn"
            style={styles.menuItem}
            onPress={() => router.push('/blocked')}
          >
            <View style={styles.menuIcon}>
              <UserX size={20} color={COLORS.status.error} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>{t('profile.blockedUsers')}</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>

        {user?.role === 'admin' && (
          <TouchableOpacity
            testID="admin-panel-btn"
            style={styles.adminBtn}
            onPress={() => router.push('/admin')}
          >
            <Users size={20} color={COLORS.text.inverse} strokeWidth={1.5} />
            <Text style={styles.adminBtnText}>{t('profile.adminPanel')}</Text>
          </TouchableOpacity>
        )}

        {showLocation && (
          <View style={styles.locationPanel}>
            <Text style={styles.locationLabel}>{t('location.updateLocation')}</Text>
            
            <TouchableOpacity
              testID="profile-detect-location-btn"
              style={styles.detectBtn}
              onPress={detectLocation}
              disabled={detectingLocation}
            >
              {detectingLocation ? (
                <ActivityIndicator size="small" color={COLORS.brand.primary} />
              ) : (
                <Navigation size={18} color={COLORS.brand.primary} strokeWidth={1.5} />
              )}
              <Text style={styles.detectBtnText}>
                {detectingLocation ? t('location.detecting') : t('location.detect')}
              </Text>
            </TouchableOpacity>

            <View style={styles.inputWithIcon}>
              <Globe size={18} color={COLORS.text.muted} strokeWidth={1.5} />
              <TextInput
                testID="profile-paese-input"
                style={styles.inputField}
                placeholder={t('location.countryPlaceholder')}
                placeholderTextColor={COLORS.text.muted}
                value={paese}
                onChangeText={setPaese}
                autoCapitalize="words"
              />
            </View>

            <View style={styles.inputWithIcon}>
              <Building2 size={18} color={COLORS.text.muted} strokeWidth={1.5} />
              <TextInput
                testID="profile-citta-input"
                style={styles.inputField}
                placeholder={t('location.cityPlaceholder')}
                placeholderTextColor={COLORS.text.muted}
                value={citta}
                onChangeText={setCitta}
                autoCapitalize="words"
              />
            </View>

            {latitude && longitude && (
              <Text style={styles.coordsHint}>{t('location.gpsDetected')}</Text>
            )}

            <Text style={styles.locationHint}>{t('location.change24h')}</Text>
            <TouchableOpacity
              testID="save-location-btn"
              style={[styles.saveLocationBtn, savingLocation && { opacity: 0.6 }]}
              onPress={handleUpdateLocation}
              disabled={savingLocation}
            >
              {savingLocation ? (
                <ActivityIndicator color={COLORS.text.inverse} size="small" />
              ) : (
                <Text style={styles.saveLocationText}>{t('location.saveLocation')}</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity
          testID="logout-btn"
          style={styles.logoutBtn}
          onPress={handleLogout}
        >
          <LogOut size={18} color={COLORS.status.error} strokeWidth={1.5} />
          <Text style={styles.logoutText}>{t('profile.logoutBtn')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          testID="delete-account-btn"
          style={styles.deleteAccountBtn}
          onPress={handleDeleteAccount}
        >
          <Text style={styles.deleteAccountText}>{t('profile.deleteAccount')}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Language Selection Modal */}
      <Modal
        visible={showLanguageModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLanguageModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowLanguageModal(false)}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('profile.language')}</Text>
              <TouchableOpacity onPress={() => setShowLanguageModal(false)}>
                <X size={24} color={COLORS.text.secondary} strokeWidth={1.5} />
              </TouchableOpacity>
            </View>
            {LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[styles.languageOption, language === lang.code && styles.languageOptionActive]}
                onPress={() => handleChangeLanguage(lang.code as 'it' | 'en' | 'es')}
              >
                <Text style={styles.languageOptionFlag}>{lang.flag}</Text>
                <Text style={[styles.languageOptionText, language === lang.code && styles.languageOptionTextActive]}>
                  {lang.name}
                </Text>
                {language === lang.code && (
                  <Check size={20} color={COLORS.brand.primary} strokeWidth={2} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  scroll: { padding: SPACING.lg, paddingBottom: 200 },
  profileHeader: { alignItems: 'center', marginBottom: SPACING.lg },
  avatarContainer: { position: 'relative', marginBottom: SPACING.md },
  avatar: {
    width: 90, height: 90, borderRadius: 45,
    backgroundColor: COLORS.brand.primaryLight + '30',
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 2, borderColor: COLORS.brand.primary + '30',
  },
  avatarImage: {
    width: 90, height: 90, borderRadius: 45,
    borderWidth: 2, borderColor: COLORS.brand.primary + '30',
  },
  avatarBadge: {
    position: 'absolute', bottom: 0, right: 0,
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: COLORS.brand.primary,
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 2, borderColor: COLORS.bg.primary,
  },
  avatarText: { fontSize: 32, fontWeight: '700', color: COLORS.brand.primary },
  name: { fontSize: 22, fontFamily: FONTS.heading, color: COLORS.text.primary },
  email: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, marginTop: SPACING.xs },
  locationBadge: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.brand.primary + '15', borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, marginTop: SPACING.sm,
  },
  locationText: { fontSize: 13, color: COLORS.brand.primary, fontWeight: '500', marginLeft: 4 },
  statsRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.lg, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  statItem: { alignItems: 'center', flex: 1 },
  statNumber: { fontSize: 28, fontWeight: '700', color: COLORS.text.primary },
  statLabel: { fontSize: 13, color: COLORS.text.secondary, marginTop: SPACING.xs },
  statDivider: { width: 1, height: 40, backgroundColor: COLORS.border.medium },
  section: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    overflow: 'hidden', borderWidth: 1, borderColor: COLORS.border.light, marginBottom: SPACING.lg,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: SPACING.md, paddingHorizontal: SPACING.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  menuIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: COLORS.bg.primary, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  menuText: { flex: 1, fontSize: 15, color: COLORS.text.primary, fontWeight: '500' },
  badge24h: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: COLORS.brand.accent, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  badge24hText: { fontSize: 10, color: COLORS.text.inverse, fontWeight: '700' },
  languageBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 4,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  languageFlag: { fontSize: 16 },
  languageCode: { fontSize: 12, fontWeight: '600', color: COLORS.text.secondary },
  locationPanel: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  locationLabel: {
    fontSize: 13, fontWeight: '600', color: COLORS.text.secondary,
    textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: SPACING.md,
  },
  detectBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.primary + '15', borderRadius: RADIUS.md,
    paddingVertical: 12, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.brand.primary + '30',
  },
  detectBtnText: { fontSize: 14, fontWeight: '600', color: COLORS.brand.primary },
  inputWithIcon: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, marginBottom: SPACING.sm,
  },
  inputField: { flex: 1, paddingVertical: 12, paddingLeft: SPACING.sm, fontSize: 15, color: COLORS.text.primary },
  coordsHint: { fontSize: 12, color: COLORS.status.success, textAlign: 'center', marginTop: SPACING.xs, marginBottom: SPACING.sm },
  locationHint: { fontSize: 12, color: COLORS.text.muted, marginTop: SPACING.sm },
  saveLocationBtn: { backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 12, alignItems: 'center', marginTop: SPACING.md },
  saveLocationText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 14 },
  logoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    paddingVertical: SPACING.md, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.status.error + '30',
  },
  logoutText: { fontSize: 15, color: COLORS.status.error, fontFamily: FONTS.bodySemiBold },
  deleteAccountBtn: { alignItems: 'center', paddingVertical: SPACING.md, marginTop: SPACING.lg },
  deleteAccountText: { fontSize: 13, color: COLORS.text.muted, fontFamily: FONTS.body, textDecorationLine: 'underline' },
  adminBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.primaryDark, borderRadius: RADIUS.md,
    paddingVertical: SPACING.md, marginBottom: SPACING.lg,
  },
  adminBtnText: { fontSize: 15, color: COLORS.text.inverse, fontFamily: FONTS.bodyBold },
  loginRequired: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.xl },
  loginTitle: { fontSize: 22, fontFamily: FONTS.heading, color: COLORS.text.primary, marginTop: SPACING.lg },
  loginSubtitle: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, textAlign: 'center', marginTop: SPACING.sm },
  loginBtn: { backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 14, paddingHorizontal: 48, marginTop: SPACING.lg },
  loginBtnText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  registerLink: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.secondary, marginTop: SPACING.md },
  // Modal styles
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center', alignItems: 'center', padding: SPACING.lg,
  },
  modalContent: {
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.lg,
    width: '100%', maxWidth: 340, padding: SPACING.lg,
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.lg, paddingBottom: SPACING.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  modalTitle: { fontSize: 18, fontFamily: FONTS.heading, color: COLORS.text.primary },
  languageOption: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    paddingVertical: SPACING.md, paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.md, marginBottom: SPACING.xs,
  },
  languageOptionActive: { backgroundColor: COLORS.brand.primary + '15' },
  languageOptionFlag: { fontSize: 24 },
  languageOptionText: { flex: 1, fontSize: 16, color: COLORS.text.primary },
  languageOptionTextActive: { fontWeight: '600', color: COLORS.brand.primary },
});