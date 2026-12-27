import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity,
  Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Image
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Check, Camera, X } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { showPermissionAlert } from '../../src/permissions';
import { DeliveryFields } from '../../src/components/DeliveryFields';
import { canPickUp, deliveryError, deliveryPayload, EMPTY_DELIVERY } from '../../src/delivery';
import { parseAmount, PAYOUT_NOTE } from '../../src/fees';
import { COLORS, SPACING, RADIUS, SHADOW, FONTS } from '../../src/theme';

const CATEGORIES = ['Elettronica', 'Abbigliamento', 'Casa & Arredamento', 'Sport & Tempo Libero', 'Libri & Media', 'Altro'];
const CONDITIONS = ['Nuovo', 'Come nuovo', 'Buono', 'Discreto', 'Da riparare'];

type Listing = {
  id: string;
  title: string;
  description: string;
  price: number;
  category: string;
  condition: string;
  images: string[];
  seller_id: string;
};

export default function EditListingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [listing, setListing] = useState<Listing | null>(null);
  
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('');
  const [condition, setCondition] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [delivery, setDelivery] = useState(EMPTY_DELIVERY);

  useEffect(() => {
    loadListing();
  }, [id]);

  async function loadListing() {
    try {
      const data = await api.getListing(id!);
      
      // Check if user is the owner
      if (data.seller_id !== user?.id) {
        Alert.alert('Errore', 'Non sei autorizzato a modificare questo annuncio');
        router.back();
        return;
      }
      
      setListing(data);
      setTitle(data.title);
      setDescription(data.description);
      setPrice(data.price.toString().replace('.', ','));
      setCategory(data.category);
      setCondition(data.condition);
      setImages(data.images || []);
      setDelivery({
        pickup: canPickUp(data), shipping: !!data.shipping,
        shippingPrice: data.shipping ? String(data.shipping_price ?? 0).replace('.', ',') : '',
      });
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Annuncio non trovato');
      router.back();
    } finally {
      setLoading(false);
    }
  }

  async function handleSave() {
    if (!title.trim()) {
      Alert.alert('Errore', 'Inserisci un titolo');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Errore', 'Inserisci una descrizione');
      return;
    }
    const priceNum = parseAmount(price);
    if (isNaN(priceNum) || priceNum < 1) {
      Alert.alert('Errore', 'Inserisci un prezzo valido');
      return;
    }
    if (!category) {
      Alert.alert('Errore', 'Seleziona una categoria');
      return;
    }
    if (!condition) {
      Alert.alert('Errore', 'Seleziona la condizione');
      return;
    }

    const problem = deliveryError(delivery);
    if (problem) {
      Alert.alert('Consegna', problem);
      return;
    }

    setSaving(true);
    try {
      await api.updateListing(id!, {
        title: title.trim(),
        description: description.trim(),
        price: priceNum,
        category,
        condition,
        images,
        ...deliveryPayload(delivery),
      });
      Alert.alert('Successo', 'Annuncio aggiornato!', [
        { text: 'OK', onPress: () => router.back() }
      ]);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Impossibile aggiornare l\'annuncio');
    } finally {
      setSaving(false);
    }
  }

  async function pickImage() {
    if (images.length >= 5) {
      Alert.alert('Limite raggiunto', 'Puoi caricare massimo 5 foto');
      return;
    }

    Alert.alert('Aggiungi Foto', 'Come vuoi aggiungere la foto?', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Scatta Foto', onPress: takePhoto },
      { text: 'Scegli dalla Libreria', onPress: chooseFromLibrary },
    ]);
  }

  async function takePhoto() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showPermissionAlert('Permesso necessario', 'Serve accesso alla fotocamera per scattare foto');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      const base64Image = `data:image/jpeg;base64,${result.assets[0].base64}`;
      setImages([...images, base64Image]);
    }
  }

  async function chooseFromLibrary() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showPermissionAlert('Permesso necessario', 'Serve accesso alla galleria per aggiungere foto');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      const base64Image = `data:image/jpeg;base64,${result.assets[0].base64}`;
      setImages([...images, base64Image]);
    }
  }

  function removeImage(index: number) {
    setImages(images.filter((_, i) => i !== index));
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView 
        style={{ flex: 1 }} 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.headerBtn}>
            <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Modifica Annuncio</Text>
          <TouchableOpacity 
            onPress={handleSave} 
            style={[styles.headerBtn, styles.saveBtn]}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color={COLORS.text.inverse} />
            ) : (
              <Check size={22} color={COLORS.text.inverse} strokeWidth={2} />
            )}
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          {/* Images */}
          <Text style={styles.label}>Foto ({images.length}/5)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imagesRow}>
            {images.map((img, index) => (
              <View key={index} style={styles.imageContainer}>
                <Image source={{ uri: img }} style={styles.imagePreview} />
                <TouchableOpacity 
                  style={styles.removeImageBtn}
                  onPress={() => removeImage(index)}
                >
                  <X size={16} color={COLORS.text.inverse} strokeWidth={2} />
                </TouchableOpacity>
              </View>
            ))}
            {images.length < 5 && (
              <TouchableOpacity style={styles.addImageBtn} onPress={pickImage}>
                <Camera size={24} color={COLORS.text.muted} strokeWidth={1.5} />
                <Text style={styles.addImageText}>Aggiungi</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Title */}
          <Text style={styles.label}>Titolo</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="Es: iPhone 13 Pro"
            placeholderTextColor={COLORS.text.muted}
          />

          {/* Description */}
          <Text style={styles.label}>Descrizione</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            value={description}
            onChangeText={setDescription}
            placeholder="Descrivi il tuo oggetto..."
            placeholderTextColor={COLORS.text.muted}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />

          {/* Price */}
          <Text style={styles.label}>Prezzo (€)</Text>
          <TextInput
            style={styles.input}
            value={price}
            onChangeText={setPrice}
            placeholder="0.00"
            placeholderTextColor={COLORS.text.muted}
            keyboardType="decimal-pad"
          />
          <Text style={styles.priceHint}>Incassi tutto il prezzo. Chi compra paga in più 0,50 € + 3% di protezione acquisti. {PAYOUT_NOTE}</Text>

          {/* Category */}
          <Text style={styles.label}>Categoria</Text>
          <View style={styles.optionsRow}>
            {CATEGORIES.map(cat => (
              <TouchableOpacity
                key={cat}
                style={[styles.optionBtn, category === cat && styles.optionBtnActive]}
                onPress={() => setCategory(cat)}
              >
                <Text style={[styles.optionText, category === cat && styles.optionTextActive]}>
                  {cat}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Condition */}
          <Text style={styles.label}>Condizione</Text>
          <View style={styles.optionsRow}>
            {CONDITIONS.map(cond => (
              <TouchableOpacity
                key={cond}
                style={[styles.optionBtn, condition === cond && styles.optionBtnActive]}
                onPress={() => setCondition(cond)}
              >
                <Text style={[styles.optionText, condition === cond && styles.optionTextActive]}>
                  {cond}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Consegna</Text>
          <DeliveryFields value={delivery} onChange={setDelivery} />

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border.light,
  },
  headerBtn: {
    padding: SPACING.sm,
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: FONTS.bodyBold,
    color: COLORS.text.primary,
  },
  saveBtn: {
    backgroundColor: COLORS.brand.primary,
    borderRadius: RADIUS.full,
    padding: SPACING.sm,
  },
  scroll: {
    padding: SPACING.lg,
  },
  priceHint: { fontSize: 12, lineHeight: 17, color: COLORS.text.secondary, marginTop: SPACING.xs, marginBottom: SPACING.md },
  label: {
    fontSize: 14,
    fontFamily: FONTS.bodySemiBold,
    color: COLORS.text.secondary,
    marginBottom: SPACING.sm,
    marginTop: SPACING.md,
  },
  input: {
    backgroundColor: COLORS.bg.secondary,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    fontSize: 16,
    fontFamily: FONTS.body,
    color: COLORS.text.primary,
    borderWidth: 1,
    borderColor: COLORS.border.light,
  },
  textArea: {
    minHeight: 100,
    paddingTop: SPACING.md,
  },
  optionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  optionBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.bg.secondary,
    borderWidth: 1,
    borderColor: COLORS.border.light,
  },
  optionBtnActive: {
    backgroundColor: COLORS.brand.primary,
    borderColor: COLORS.brand.primary,
  },
  optionText: {
    fontSize: 13,
    fontFamily: FONTS.bodySemiBold,
    color: COLORS.text.secondary,
  },
  optionTextActive: {
    color: COLORS.text.inverse,
  },
  imagesRow: {
    flexDirection: 'row',
    marginBottom: SPACING.md,
  },
  imageContainer: {
    marginRight: SPACING.sm,
    position: 'relative',
  },
  imagePreview: {
    width: 80,
    height: 80,
    borderRadius: RADIUS.md,
  },
  removeImageBtn: {
    position: 'absolute',
    top: -8,
    right: -8,
    backgroundColor: COLORS.status.error,
    borderRadius: RADIUS.full,
    padding: 4,
  },
  addImageBtn: {
    width: 80,
    height: 80,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.bg.secondary,
    borderWidth: 1,
    borderColor: COLORS.border.light,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addImageText: {
    fontSize: 11,
    fontFamily: FONTS.body,
    color: COLORS.text.muted,
    marginTop: 4,
  },
});