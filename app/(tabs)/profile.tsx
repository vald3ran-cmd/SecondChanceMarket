import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert, ActivityIndicator, ScrollView, Image
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  MapPin, LogOut, Package, ShoppingBag, Clock, ChevronRight, ChevronDown, Users, Shield, BookOpen, Camera
} from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { Watermark } from '../../src/components/Watermark';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, SHADOW, FONTS } from '../../src/theme';

type MacroArea = {
  regione: string;
  province: { nome: string; lat: number; lng: number }[];
};

export default function ProfileScreen() {
  const { user, logout, refreshUser } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState({ listings_count: 0, sales_count: 0 });
  const [loading, setLoading] = useState(true);
  const [showLocation, setShowLocation] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Macro area state
  const [macroAreas, setMacroAreas] = useState<MacroArea[]>([]);
  const [selectedRegione, setSelectedRegione] = useState(user?.regione || '');
  const [selectedProvincia, setSelectedProvincia] = useState(user?.provincia || '');
  const [showRegioni, setShowRegioni] = useState(false);
  const [showProvince, setShowProvince] = useState(false);

  useEffect(() => {
    loadStats();
    api.getMacroAreas().then(setMacroAreas).catch(console.error);
  }, []);

  useEffect(() => {
    if (user) {
      setSelectedRegione(user.regione || '');
      setSelectedProvincia(user.provincia || '');
    }
  }, [user]);

  const currentRegion = macroAreas.find(a => a.regione === selectedRegione);
  const provinces = currentRegion?.province || [];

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

  async function handleUpdateLocation() {
    if (!selectedRegione || !selectedProvincia) {
      Alert.alert('Attenzione', 'Seleziona regione e provincia');
      return;
    }
    // Trova le coordinate della provincia selezionata
    const selectedProvData = provinces.find(p => p.nome === selectedProvincia);
    setSavingLocation(true);
    try {
      await api.updateLocation({
        latitude: selectedProvData?.lat || 41.9028,
        longitude: selectedProvData?.lng || 12.4964,
        neighborhood: selectedProvincia,
        regione: selectedRegione,
        provincia: selectedProvincia,
      });
      await refreshUser();
      Alert.alert('Fatto!', 'Posizione aggiornata');
      setShowLocation(false);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Aggiornamento fallito');
    } finally {
      setSavingLocation(false);
    }
  }

  function handleLogout() {
    Alert.alert('Esci', 'Vuoi uscire dal tuo account?', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Esci', style: 'destructive', onPress: async () => {
        await logout();
        router.replace('/login');
      }},
    ]);
  }

  function handleDeleteAccount() {
    Alert.alert(
      'Elimina Account',
      'Sei sicuro di voler eliminare il tuo account? Questa azione è irreversibile e tutti i tuoi dati, annunci e messaggi saranno cancellati permanentemente.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteAccount();
              Alert.alert('Account Eliminato', 'Il tuo account è stato eliminato con successo.');
              await logout();
              router.replace('/login');
            } catch (e: any) {
              Alert.alert('Errore', e.message || 'Eliminazione fallita');
            }
          },
        },
      ]
    );
  }

  async function handlePickAvatar() {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert('Permesso necessario', 'Per cambiare la foto del profilo, consenti l\'accesso alla libreria foto.');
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
        Alert.alert('Fatto!', 'Foto profilo aggiornata');
      } catch (e: any) {
        Alert.alert('Errore', e.message || 'Aggiornamento foto fallito');
      } finally {
        setUploadingAvatar(false);
      }
    }
  }

  const initial = user?.name?.charAt(0)?.toUpperCase() || '?';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <Watermark />
      <ScrollView contentContainerStyle={styles.scroll}>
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
            <Text style={styles.locationText}>{user?.neighborhood || 'Roma Centro'}</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{stats.listings_count}</Text>
            <Text style={styles.statLabel}>Annunci</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{stats.sales_count}</Text>
            <Text style={styles.statLabel}>Vendite</Text>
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
            <Text style={styles.menuText}>I miei annunci</Text>
            <ChevronRight size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>

          <TouchableOpacity testID="my-purchases-btn" style={styles.menuItem}>
            <View style={styles.menuIcon}>
              <ShoppingBag size={20} color={COLORS.brand.secondary} strokeWidth={1.5} />
            </View>
            <Text style={styles.menuText}>I miei acquisti</Text>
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
            <Text style={styles.menuText}>Cambia posizione</Text>
            <View style={styles.badge24h}>
              <Clock size={10} color={COLORS.text.inverse} strokeWidth={2} />
              <Text style={styles.badge24hText}>24h</Text>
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
            <Text style={styles.menuText}>Privacy Policy</Text>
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
            <Text style={styles.menuText}>Regole Community</Text>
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
            <Text style={styles.adminBtnText}>Pannello Admin</Text>
          </TouchableOpacity>
        )}

        {showLocation && (
          <View style={styles.locationPanel}>
            <Text style={styles.locationLabel}>Seleziona la tua zona</Text>
            
            {/* Selettore Regione */}
            <TouchableOpacity
              testID="profile-regione-selector"
              style={styles.selector}
              onPress={() => { setShowRegioni(!showRegioni); setShowProvince(false); }}
            >
              <Text style={[styles.selectorText, !selectedRegione && { color: COLORS.text.muted }]}>
                {selectedRegione || 'Seleziona regione'}
              </Text>
              <ChevronDown size={18} color={COLORS.text.muted} strokeWidth={1.5} />
            </TouchableOpacity>
            {showRegioni && (
              <View style={styles.dropdown}>
                <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                  {macroAreas.map(area => (
                    <TouchableOpacity
                      testID={`profile-regione-${area.regione}`}
                      key={area.regione}
                      style={[styles.dropdownItem, selectedRegione === area.regione && styles.dropdownItemActive]}
                      onPress={() => {
                        setSelectedRegione(area.regione);
                        setSelectedProvincia('');
                        setShowRegioni(false);
                      }}
                    >
                      <Text style={[styles.dropdownText, selectedRegione === area.regione && { color: COLORS.brand.primary, fontWeight: '600' }]}>
                        {area.regione}
                      </Text>
                      <Text style={styles.dropdownCount}>{area.province.length} prov.</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Selettore Provincia */}
            {selectedRegione ? (
              <>
                <TouchableOpacity
                  testID="profile-provincia-selector"
                  style={styles.selector}
                  onPress={() => { setShowProvince(!showProvince); setShowRegioni(false); }}
                >
                  <Text style={[styles.selectorText, !selectedProvincia && { color: COLORS.text.muted }]}>
                    {selectedProvincia || 'Seleziona provincia'}
                  </Text>
                  <ChevronDown size={18} color={COLORS.text.muted} strokeWidth={1.5} />
                </TouchableOpacity>
                {showProvince && (
                  <View style={styles.dropdown}>
                    <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                      {provinces.map(prov => (
                        <TouchableOpacity
                          testID={`profile-provincia-${prov.nome}`}
                          key={prov.nome}
                          style={[styles.dropdownItem, selectedProvincia === prov.nome && styles.dropdownItemActive]}
                          onPress={() => {
                            setSelectedProvincia(prov.nome);
                            setShowProvince(false);
                          }}
                        >
                          <Text style={[styles.dropdownText, selectedProvincia === prov.nome && { color: COLORS.brand.primary, fontWeight: '600' }]}>
                            {prov.nome}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </>
            ) : null}

            <Text style={styles.locationHint}>Puoi cambiare posizione una volta ogni 24 ore</Text>
            <TouchableOpacity
              testID="save-location-btn"
              style={[styles.saveLocationBtn, savingLocation && { opacity: 0.6 }]}
              onPress={handleUpdateLocation}
              disabled={savingLocation}
            >
              {savingLocation ? (
                <ActivityIndicator color={COLORS.text.inverse} size="small" />
              ) : (
                <Text style={styles.saveLocationText}>Salva Posizione</Text>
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
          <Text style={styles.logoutText}>Esci dall&apos;account</Text>
        </TouchableOpacity>

        <TouchableOpacity
          testID="delete-account-btn"
          style={styles.deleteAccountBtn}
          onPress={handleDeleteAccount}
        >
          <Text style={styles.deleteAccountText}>Elimina il mio account</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  scroll: { padding: SPACING.lg, paddingBottom: 200 },
  profileHeader: { alignItems: 'center', marginBottom: SPACING.lg },
  avatarContainer: {
    position: 'relative', marginBottom: SPACING.md,
  },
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
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs,
    marginTop: SPACING.sm,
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
    overflow: 'hidden', borderWidth: 1, borderColor: COLORS.border.light,
    marginBottom: SPACING.lg,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: SPACING.md, paddingHorizontal: SPACING.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  menuIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: COLORS.bg.primary, justifyContent: 'center', alignItems: 'center',
    marginRight: SPACING.md,
  },
  menuText: { flex: 1, fontSize: 15, color: COLORS.text.primary, fontWeight: '500' },
  badge24h: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: COLORS.brand.accent, borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
  },
  badge24hText: { fontSize: 10, color: COLORS.text.inverse, fontWeight: '700' },
  locationPanel: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  locationLabel: {
    fontSize: 13, fontWeight: '600', color: COLORS.text.secondary,
    textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: SPACING.sm,
  },
  selector: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 12, marginBottom: SPACING.sm,
  },
  selectorText: { fontSize: 15, color: COLORS.text.primary },
  dropdown: {
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border.light,
    marginBottom: SPACING.sm, overflow: 'hidden',
  },
  dropdownScroll: { maxHeight: 200 },
  dropdownItem: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingVertical: 11,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  dropdownItemActive: { backgroundColor: COLORS.brand.primary + '10' },
  dropdownText: { fontSize: 14, color: COLORS.text.primary },
  dropdownCount: { fontSize: 11, color: COLORS.text.muted },
  locationHint: { fontSize: 12, color: COLORS.text.muted, marginTop: SPACING.sm },
  saveLocationBtn: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 12, alignItems: 'center', marginTop: SPACING.md,
  },
  saveLocationText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 14 },
  logoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    paddingVertical: SPACING.md, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.status.error + '30',
  },
  logoutText: { fontSize: 15, color: COLORS.status.error, fontFamily: FONTS.bodySemiBold },
  deleteAccountBtn: {
    alignItems: 'center', paddingVertical: SPACING.md, marginTop: SPACING.lg,
  },
  deleteAccountText: {
    fontSize: 13, color: COLORS.text.muted, fontFamily: FONTS.body,
    textDecorationLine: 'underline',
  },
  adminBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.primaryDark, borderRadius: RADIUS.md,
    paddingVertical: SPACING.md, marginBottom: SPACING.lg,
  },
  adminBtnText: { fontSize: 15, color: COLORS.text.inverse, fontFamily: FONTS.bodyBold },
});
