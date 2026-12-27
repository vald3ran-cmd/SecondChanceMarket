import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView,
  KeyboardAvoidingView, Platform, Alert, ActivityIndicator, Dimensions, Image, ActionSheetIOS
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera, X, ChevronDown, Smartphone, Shirt, Armchair, Bike, BookOpen, Package, ImageIcon
} from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { ConfirmEmailBanner } from '../../src/components/ConfirmEmailBanner';
import { DeliveryFields } from '../../src/components/DeliveryFields';
import { deliveryError, deliveryPayload, EMPTY_DELIVERY } from '../../src/delivery';
import { parseAmount, PAYOUT_NOTE } from '../../src/fees';
import { ScreenBackground } from '../../src/components/ScreenBackground';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { showPermissionAlert } from '../../src/permissions';
import { COLORS, SPACING, RADIUS, CATEGORIES, CONDITIONS, FONTS } from '../../src/theme';

const { width } = Dimensions.get('window');

const CATEGORY_ICONS: Record<string, any> = {
  'Elettronica': Smartphone, 'Abbigliamento': Shirt, 'Casa & Arredamento': Armchair,
  'Sport & Tempo Libero': Bike, 'Libri & Media': BookOpen, 'Altro': Package,
};

export default function CreateScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('');
  const [condition, setCondition] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [delivery, setDelivery] = useState(EMPTY_DELIVERY);
  const [loading, setLoading] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [showConditions, setShowConditions] = useState(false);

  // Require login to create listings
  if (!user) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenBackground />
        <View style={styles.loginRequired}>
          <Package size={64} color={COLORS.text.muted} strokeWidth={1} />
          <Text style={styles.loginTitle}>Accedi per vendere</Text>
          <Text style={styles.loginSubtitle}>Devi effettuare l'accesso per pubblicare annunci</Text>
          <TouchableOpacity style={styles.loginBtn} onPress={() => router.push('/login')}>
            <Text style={styles.loginBtnText}>Accedi</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/register')}>
            <Text style={styles.registerLink}>Non hai un account? Registrati</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Selling requires Stripe Connect: the money goes straight to the seller's Stripe account.
  if (!user.payouts_ready) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScreenBackground />
        <View style={styles.loginRequired}>
          <Package size={64} color={COLORS.text.muted} strokeWidth={1} />
          <Text style={styles.loginTitle}>Attiva gli incassi per vendere</Text>
          <Text style={styles.loginSubtitle}>
            Per ricevere i soldi delle vendite serve un conto Stripe con il tuo IBAN. Ci vogliono pochi minuti e si fa una volta sola.
          </Text>
          <TouchableOpacity testID="go-earnings-btn" style={styles.loginBtn} onPress={() => router.push('/earnings')}>
            <Text style={styles.loginBtnText}>Attiva gli incassi</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  async function pickImage() {
    // Mostra opzioni: Fotocamera o Libreria
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['Annulla', 'Scatta Foto', 'Scegli dalla Libreria'],
          cancelButtonIndex: 0,
        },
        async (buttonIndex) => {
          if (buttonIndex === 1) {
            await launchCamera();
          } else if (buttonIndex === 2) {
            await launchLibrary();
          }
        }
      );
    } else {
      // Android: Alert con opzioni
      Alert.alert(
        'Aggiungi Foto',
        'Come vuoi aggiungere la foto?',
        [
          { text: 'Annulla', style: 'cancel' },
          { text: 'Scatta Foto', onPress: launchCamera },
          { text: 'Libreria', onPress: launchLibrary },
        ]
      );
    }
  }

  async function launchCamera() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showPermissionAlert('Permesso necessario', 'Serve accesso alla fotocamera per scattare foto');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setImages(prev => [...prev, `data:image/jpeg;base64,${result.assets[0].base64}`].slice(0, 5));
    }
  }

  async function launchLibrary() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showPermissionAlert('Permesso necessario', 'Serve accesso alla galleria per aggiungere foto');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setImages(prev => [...prev, `data:image/jpeg;base64,${result.assets[0].base64}`].slice(0, 5));
    }
  }

  function removeImage(index: number) {
    setImages(prev => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (!title.trim()) { Alert.alert('Attenzione', 'Inserisci un titolo'); return; }
    if (!description.trim()) { Alert.alert('Attenzione', 'Inserisci una descrizione'); return; }
    const amount = parseAmount(price);
    if (!(amount >= 1)) { Alert.alert('Attenzione', 'Inserisci un prezzo valido, di almeno 1 €'); return; }
    if (!category) { Alert.alert('Attenzione', 'Seleziona una categoria'); return; }
    if (!condition) { Alert.alert('Attenzione', 'Seleziona la condizione'); return; }

    const problem = deliveryError(delivery);
    if (problem) { Alert.alert('Consegna', problem); return; }

    setLoading(true);
    try {
      await api.createListing({
        title: title.trim(),
        description: description.trim(),
        price: amount,
        category,
        condition,
        images,
        ...deliveryPayload(delivery),
      });
      Alert.alert('Pubblicato!', 'Il tuo annuncio è online', [
        { text: 'OK', onPress: () => {
          setTitle(''); setDescription(''); setPrice('');
          setCategory(''); setCondition(''); setImages([]);
          setDelivery(EMPTY_DELIVERY);
          router.push('/(tabs)');
        }}
      ]);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Pubblicazione fallita');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <Watermark />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.pageTitle}>Pubblica Annuncio</Text>
          <Text style={styles.pageSubtitle}>Dai una seconda chance ai tuoi oggetti</Text>
          <ConfirmEmailBanner />

          {/* Images */}
          <Text style={styles.label}>Foto (max 5)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imageScroll}>
            {images.map((img, i) => (
              <View key={i} style={styles.imageThumb}>
                <Image source={{ uri: img }} style={styles.imagePreview} />
                <TouchableOpacity
                  testID={`remove-image-${i}`}
                  style={styles.removeBtn}
                  onPress={() => removeImage(i)}
                >
                  <X size={14} color={COLORS.text.inverse} strokeWidth={2} />
                </TouchableOpacity>
              </View>
            ))}
            {images.length < 5 && (
              <TouchableOpacity testID="add-image-btn" style={styles.addImageBtn} onPress={pickImage}>
                <Camera size={24} color={COLORS.brand.primary} strokeWidth={1.5} />
                <Text style={styles.addImageText}>Aggiungi</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Title */}
          <Text style={styles.label}>Titolo</Text>
          <TextInput
            testID="create-title-input"
            style={styles.input}
            placeholder="Es: iPhone 13 Pro"
            placeholderTextColor={COLORS.text.muted}
            value={title}
            onChangeText={setTitle}
            maxLength={80}
          />

          {/* Description */}
          <Text style={styles.label}>Descrizione</Text>
          <TextInput
            testID="create-description-input"
            style={[styles.input, styles.textArea]}
            placeholder="Descrivi il tuo oggetto..."
            placeholderTextColor={COLORS.text.muted}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />

          {/* Price */}
          <Text style={styles.label}>Prezzo (€)</Text>
          <TextInput
            testID="create-price-input"
            style={styles.input}
            placeholder="0.00"
            placeholderTextColor={COLORS.text.muted}
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
          />
          <Text style={styles.priceHint}>Incassi tutto il prezzo. Chi compra paga in più 0,50 € + 3% di protezione acquisti. {PAYOUT_NOTE}</Text>

          {/* Category */}
          <Text style={styles.label}>Categoria</Text>
          <TouchableOpacity
            testID="category-selector"
            style={styles.selector}
            onPress={() => setShowCategories(!showCategories)}
          >
            <Text style={[styles.selectorText, !category && { color: COLORS.text.muted }]}>
              {category || 'Seleziona categoria'}
            </Text>
            <ChevronDown size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>
          {showCategories && (
            <View style={styles.dropdown}>
              {CATEGORIES.map(cat => {
                const Icon = CATEGORY_ICONS[cat.name] || Package;
                return (
                  <TouchableOpacity
                    testID={`select-cat-${cat.name}`}
                    key={cat.name}
                    style={[styles.dropdownItem, category === cat.name && styles.dropdownItemActive]}
                    onPress={() => { setCategory(cat.name); setShowCategories(false); }}
                  >
                    <Icon size={18} color={category === cat.name ? COLORS.brand.primary : COLORS.text.secondary} strokeWidth={1.5} />
                    <Text style={[styles.dropdownText, category === cat.name && { color: COLORS.brand.primary }]}>{cat.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Condition */}
          <Text style={styles.label}>Condizione</Text>
          <TouchableOpacity
            testID="condition-selector"
            style={styles.selector}
            onPress={() => setShowConditions(!showConditions)}
          >
            <Text style={[styles.selectorText, !condition && { color: COLORS.text.muted }]}>
              {condition || 'Seleziona condizione'}
            </Text>
            <ChevronDown size={18} color={COLORS.text.muted} strokeWidth={1.5} />
          </TouchableOpacity>
          {showConditions && (
            <View style={styles.dropdown}>
              {CONDITIONS.map(cond => (
                <TouchableOpacity
                  testID={`select-cond-${cond}`}
                  key={cond}
                  style={[styles.dropdownItem, condition === cond && styles.dropdownItemActive]}
                  onPress={() => { setCondition(cond); setShowConditions(false); }}
                >
                  <Text style={[styles.dropdownText, condition === cond && { color: COLORS.brand.primary }]}>{cond}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Text style={styles.label}>Consegna</Text>
          <DeliveryFields value={delivery} onChange={setDelivery} />

          {/* Submit */}
          <TouchableOpacity
            testID="publish-btn"
            style={[styles.submitBtn, loading && { opacity: 0.6 }]}
            onPress={handleSubmit}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <Text style={styles.submitText}>Pubblica Annuncio</Text>
            )}
          </TouchableOpacity>

          <View style={{ height: 100 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  flex: { flex: 1 },
  scroll: { padding: SPACING.lg },
  pageTitle: { fontSize: 24, fontFamily: FONTS.heading, color: COLORS.text.primary },
  pageSubtitle: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, marginTop: SPACING.xs, marginBottom: SPACING.lg },
  priceHint: { fontSize: 12, lineHeight: 17, color: COLORS.text.secondary, marginTop: SPACING.xs, marginBottom: SPACING.md },
  label: {
    fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    textTransform: 'uppercase', letterSpacing: 0.5,
    marginBottom: SPACING.xs, marginLeft: SPACING.xs,
  },
  input: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14,
    fontSize: 16, color: COLORS.text.primary, marginBottom: SPACING.md,
  },
  textArea: { minHeight: 100, textAlignVertical: 'top' },
  imageScroll: { marginBottom: SPACING.lg },
  imageThumb: { width: 80, height: 80, borderRadius: RADIUS.sm, marginRight: SPACING.sm, overflow: 'hidden' },
  imagePreview: {
    width: '100%', height: '100%', resizeMode: 'cover',
  },
  removeBtn: {
    position: 'absolute', top: 4, right: 4,
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: COLORS.status.error, justifyContent: 'center', alignItems: 'center',
  },
  addImageBtn: {
    width: 80, height: 80, borderRadius: RADIUS.sm,
    borderWidth: 2, borderColor: COLORS.border.medium, borderStyle: 'dashed',
    justifyContent: 'center', alignItems: 'center',
  },
  addImageText: { fontSize: 10, color: COLORS.brand.primary, marginTop: 4, fontWeight: '600' },
  selector: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14, marginBottom: SPACING.md,
  },
  selectorText: { fontSize: 16, color: COLORS.text.primary },
  dropdown: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    marginTop: -SPACING.sm, marginBottom: SPACING.md, overflow: 'hidden',
  },
  dropdownItem: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  dropdownItemActive: { backgroundColor: COLORS.brand.primary + '10' },
  dropdownText: { fontSize: 15, color: COLORS.text.primary },
  submitBtn: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, alignItems: 'center', marginTop: SPACING.md,
  },
  submitText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  loginRequired: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: SPACING.xl },
  loginTitle: { fontSize: 22, fontFamily: FONTS.heading, color: COLORS.text.primary, marginTop: SPACING.lg },
  loginSubtitle: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, textAlign: 'center', marginTop: SPACING.sm },
  loginBtn: { backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 14, paddingHorizontal: 48, marginTop: SPACING.lg },
  loginBtnText: { color: COLORS.text.inverse, fontSize: 16, fontWeight: '700' },
  registerLink: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.secondary, marginTop: SPACING.md },
});