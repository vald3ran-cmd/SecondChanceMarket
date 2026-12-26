import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView,
  Platform, ScrollView, ActivityIndicator, Alert, Image
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, Camera, X, Euro, Clock, MessageCircle, ChevronDown } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';
import Constants from 'expo-constants';

const CATEGORIES = [
  'Elettronica', 'Abbigliamento', 'Arredamento', 'Sport',
  'Libri', 'Collezionismo', 'Arte', 'Gioielli', 'Orologi', 'Altro'
];

const CONDITIONS = [
  { value: 'nuovo', label: 'Nuovo / Mai usato' },
  { value: 'ottimo', label: 'Ottime condizioni' },
  { value: 'buono', label: 'Buone condizioni' },
  { value: 'discreto', label: 'Condizioni discrete' },
  { value: 'restaurare', label: 'Da restaurare' },
];

const DATINGS = [
  'Anni 50 o prima', 'Anni 60', 'Anni 70', 'Anni 80', 'Anni 90',
  'Anni 2000', 'Anni 2010', 'Recente (dopo 2020)', 'Sconosciuto'
];

async function isPaid(sessionId: string, valuationId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const { status } = await api.checkValuationStatus(sessionId, valuationId);
      if (status === 'paid') return true;
    } catch {
      // network hiccup: try again
    }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  return false;
}

export default function ValuationScreen() {
  const router = useRouter();
  const [images, setImages] = useState<string[]>([]);
  const [category, setCategory] = useState('');
  const [dating, setDating] = useState('');
  const [condition, setCondition] = useState('');
  const [description, setDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [loading, setLoading] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [showDatings, setShowDatings] = useState(false);
  const [showConditions, setShowConditions] = useState(false);

  async function pickImage() {
    if (images.length >= 5) {
      Alert.alert('Limite raggiunto', 'Puoi caricare massimo 5 foto');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.7,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setImages([...images, `data:image/jpeg;base64,${result.assets[0].base64}`]);
    }
  }

  function removeImage(index: number) {
    setImages(images.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (images.length === 0) {
      Alert.alert('Attenzione', 'Carica almeno una foto dell\'oggetto');
      return;
    }
    if (!category) {
      Alert.alert('Attenzione', 'Seleziona una categoria');
      return;
    }
    if (!condition) {
      Alert.alert('Attenzione', 'Seleziona le condizioni dell\'oggetto');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Attenzione', 'Aggiungi una descrizione');
      return;
    }

    setLoading(true);
    try {
      const baseUrl = Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL || '';
      const originUrl = baseUrl || 'https://secondchancemarket.store';
      
      const response = await api.createValuationCheckout({
        images,
        category,
        dating: dating || 'Sconosciuto',
        condition,
        description: description.trim(),
        brand: brand.trim(),
        origin_url: originUrl,
      });

      if (response.checkout_url) {
        await WebBrowser.openBrowserAsync(response.checkout_url);
        // Closing the page says nothing about the payment: ask the server.
        if (await isPaid(response.session_id, response.valuation_id)) {
          router.replace(`/valuation-success?session_id=${response.session_id}&valuation_id=${response.valuation_id}`);
        } else {
          Alert.alert('Pagamento non risultante', 'Se hai pagato, attendi qualche minuto e controlla in "Le mie valutazioni" prima di riprovare. Se non hai pagato, puoi riprovare quando vuoi.');
        }
      }
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Si \u00e8 verificato un errore');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Servizio Valutazione</Text>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Info Banner */}
          <View style={styles.infoBanner}>
            <Euro size={24} color={COLORS.brand.primary} strokeWidth={1.5} />
            <View style={styles.infoContent}>
              <Text style={styles.infoTitle}>Valutazione Professionale - 1,00\u20ac</Text>
              <Text style={styles.infoText}>Un esperto valuterà il tuo oggetto e ti contatterà per darti una stima accurata</Text>
            </View>
          </View>

          {/* Images */}
          <Text style={styles.label}>Foto dell'oggetto (max 5)</Text>
          <View style={styles.imagesRow}>
            {images.map((img, i) => (
              <View key={i} style={styles.imageContainer}>
                <Image source={{ uri: img }} style={styles.image} />
                <TouchableOpacity style={styles.removeBtn} onPress={() => removeImage(i)}>
                  <X size={14} color={COLORS.text.inverse} strokeWidth={2} />
                </TouchableOpacity>
              </View>
            ))}
            {images.length < 5 && (
              <TouchableOpacity style={styles.addImageBtn} onPress={pickImage}>
                <Camera size={24} color={COLORS.text.muted} strokeWidth={1.5} />
                <Text style={styles.addImageText}>Aggiungi</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Category */}
          <Text style={styles.label}>Categoria</Text>
          <TouchableOpacity style={styles.selector} onPress={() => setShowCategories(!showCategories)}>
            <Text style={[styles.selectorText, !category && { color: COLORS.text.muted }]}>
              {category || 'Seleziona categoria'}
            </Text>
            <ChevronDown size={18} color={COLORS.text.muted} />
          </TouchableOpacity>
          {showCategories && (
            <View style={styles.dropdown}>
              {CATEGORIES.map(cat => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.dropdownItem, category === cat && styles.dropdownItemActive]}
                  onPress={() => { setCategory(cat); setShowCategories(false); }}
                >
                  <Text style={[styles.dropdownText, category === cat && { color: COLORS.brand.primary }]}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Dating */}
          <Text style={styles.label}>Datazione presunta</Text>
          <TouchableOpacity style={styles.selector} onPress={() => setShowDatings(!showDatings)}>
            <Text style={[styles.selectorText, !dating && { color: COLORS.text.muted }]}>
              {dating || 'Seleziona periodo'}
            </Text>
            <ChevronDown size={18} color={COLORS.text.muted} />
          </TouchableOpacity>
          {showDatings && (
            <View style={styles.dropdown}>
              {DATINGS.map(d => (
                <TouchableOpacity
                  key={d}
                  style={[styles.dropdownItem, dating === d && styles.dropdownItemActive]}
                  onPress={() => { setDating(d); setShowDatings(false); }}
                >
                  <Text style={[styles.dropdownText, dating === d && { color: COLORS.brand.primary }]}>{d}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Condition */}
          <Text style={styles.label}>Condizioni</Text>
          <TouchableOpacity style={styles.selector} onPress={() => setShowConditions(!showConditions)}>
            <Text style={[styles.selectorText, !condition && { color: COLORS.text.muted }]}>
              {CONDITIONS.find(c => c.value === condition)?.label || 'Seleziona condizioni'}
            </Text>
            <ChevronDown size={18} color={COLORS.text.muted} />
          </TouchableOpacity>
          {showConditions && (
            <View style={styles.dropdown}>
              {CONDITIONS.map(c => (
                <TouchableOpacity
                  key={c.value}
                  style={[styles.dropdownItem, condition === c.value && styles.dropdownItemActive]}
                  onPress={() => { setCondition(c.value); setShowConditions(false); }}
                >
                  <Text style={[styles.dropdownText, condition === c.value && { color: COLORS.brand.primary }]}>{c.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Brand */}
          <Text style={styles.label}>Marca / Produttore (opzionale)</Text>
          <TextInput
            style={styles.input}
            placeholder="Es: Sony, IKEA, Rolex..."
            placeholderTextColor={COLORS.text.muted}
            value={brand}
            onChangeText={setBrand}
          />

          {/* Description */}
          <Text style={styles.label}>Descrizione</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Descrivi l'oggetto, eventuali segni, storia, provenienza..."
            placeholderTextColor={COLORS.text.muted}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />

          {/* Features */}
          <View style={styles.featuresRow}>
            <View style={styles.feature}>
              <Clock size={18} color={COLORS.brand.primary} strokeWidth={1.5} />
              <Text style={styles.featureText}>Risposta entro 48h</Text>
            </View>
            <View style={styles.feature}>
              <MessageCircle size={18} color={COLORS.brand.primary} strokeWidth={1.5} />
              <Text style={styles.featureText}>Chat con esperto</Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.submitBtn, loading && { opacity: 0.6 }]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={COLORS.text.inverse} />
            ) : (
              <Text style={styles.submitText}>Paga 1,00\u20ac e Richiedi Valutazione</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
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
  scroll: { padding: SPACING.lg, paddingBottom: 100 },
  infoBanner: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.brand.primary + '10', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.brand.primary + '30',
  },
  infoContent: { flex: 1 },
  infoTitle: { fontSize: 16, fontFamily: FONTS.bodyBold, color: COLORS.brand.primary },
  infoText: { fontSize: 13, fontFamily: FONTS.body, color: COLORS.text.secondary, marginTop: 2 },
  label: {
    fontSize: 13, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    marginBottom: SPACING.sm, textTransform: 'uppercase', letterSpacing: 0.5,
  },
  imagesRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginBottom: SPACING.lg,
  },
  imageContainer: { position: 'relative' },
  image: { width: 80, height: 80, borderRadius: RADIUS.sm },
  removeBtn: {
    position: 'absolute', top: -6, right: -6,
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: COLORS.status.error,
    justifyContent: 'center', alignItems: 'center',
  },
  addImageBtn: {
    width: 80, height: 80, borderRadius: RADIUS.sm,
    borderWidth: 2, borderStyle: 'dashed', borderColor: COLORS.border.medium,
    justifyContent: 'center', alignItems: 'center',
  },
  addImageText: { fontSize: 11, color: COLORS.text.muted, marginTop: 2 },
  selector: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14, marginBottom: SPACING.sm,
  },
  selectorText: { fontSize: 15, color: COLORS.text.primary },
  dropdown: {
    backgroundColor: COLORS.bg.primary, borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    marginBottom: SPACING.md, maxHeight: 200, overflow: 'hidden',
  },
  dropdownItem: {
    paddingHorizontal: SPACING.md, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  dropdownItemActive: { backgroundColor: COLORS.brand.primary + '10' },
  dropdownText: { fontSize: 14, color: COLORS.text.primary },
  input: {
    backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14,
    fontSize: 15, fontFamily: FONTS.body, color: COLORS.text.primary,
    marginBottom: SPACING.md,
  },
  textArea: { minHeight: 100 },
  featuresRow: {
    flexDirection: 'row', justifyContent: 'space-around',
    marginVertical: SPACING.lg,
  },
  feature: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  featureText: { fontSize: 13, color: COLORS.text.secondary },
  submitBtn: {
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingVertical: 16, alignItems: 'center',
  },
  submitText: { color: COLORS.text.inverse, fontSize: 16, fontFamily: FONTS.bodyBold },
});
