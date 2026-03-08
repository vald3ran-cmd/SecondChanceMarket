import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, Image, KeyboardAvoidingView, Platform, Alert
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Send, Euro, Clock, Check, User } from 'lucide-react-native';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { api } from '../src/api';
import { useAuth } from '../src/auth';

type Message = {
  id: string;
  sender_id: string;
  sender_name: string;
  is_operator: boolean;
  text: string;
  created_at: string;
};

type Valuation = {
  id: string;
  category: string;
  dating: string;
  condition: string;
  description: string;
  brand: string;
  status: string;
  estimated_value: number | null;
  operator_notes: string;
  images: string[];
  messages: Message[];
  created_at: string;
};

export default function ValuationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const [valuation, setValuation] = useState<Valuation | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    loadValuation();
  }, [id]);

  async function loadValuation() {
    try {
      const data = await api.getValuation(id!);
      setValuation(data);
    } catch (e: any) {
      Alert.alert('Errore', e.message);
      router.back();
    } finally {
      setLoading(false);
    }
  }

  async function handleSend() {
    if (!message.trim()) return;
    setSending(true);
    try {
      await api.sendValuationMessage(id!, message.trim());
      setMessage('');
      loadValuation();
      setTimeout(() => scrollRef.current?.scrollToEnd(), 100);
    } catch (e: any) {
      Alert.alert('Errore', e.message);
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenBackground />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.brand.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (!valuation) return null;

  const isCompleted = valuation.status === 'completed';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Dettaglio Valutazione</Text>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
        keyboardVerticalOffset={90}
      >
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll}>
          {/* Images */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imagesScroll}>
            {valuation.images.map((img, i) => (
              <Image key={i} source={{ uri: img }} style={styles.image} />
            ))}
          </ScrollView>

          {/* Info */}
          <View style={styles.infoCard}>
            <Text style={styles.category}>{valuation.category}</Text>
            {valuation.brand && <Text style={styles.brand}>{valuation.brand}</Text>}
            <Text style={styles.description}>{valuation.description}</Text>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Datazione:</Text>
              <Text style={styles.metaValue}>{valuation.dating}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Condizioni:</Text>
              <Text style={styles.metaValue}>{valuation.condition}</Text>
            </View>
          </View>

          {/* Result */}
          {isCompleted && valuation.estimated_value && (
            <View style={styles.resultCard}>
              <View style={styles.resultHeader}>
                <Check size={24} color={COLORS.status.success} strokeWidth={2} />
                <Text style={styles.resultTitle}>Valutazione Completata</Text>
              </View>
              <View style={styles.valueBox}>
                <Euro size={28} color={COLORS.brand.primary} strokeWidth={2} />
                <Text style={styles.valueAmount}>{valuation.estimated_value.toFixed(2)}</Text>
              </View>
              {valuation.operator_notes && (
                <Text style={styles.operatorNotes}>{valuation.operator_notes}</Text>
              )}
            </View>
          )}

          {!isCompleted && (
            <View style={styles.pendingCard}>
              <Clock size={20} color={COLORS.brand.accent} strokeWidth={1.5} />
              <Text style={styles.pendingText}>In attesa di valutazione da parte di un operatore</Text>
            </View>
          )}

          {/* Chat */}
          <Text style={styles.chatTitle}>Chat con Operatore</Text>
          {valuation.messages.length === 0 ? (
            <Text style={styles.noMessages}>Nessun messaggio ancora. Scrivi per chiedere informazioni.</Text>
          ) : (
            valuation.messages.map(msg => (
              <View
                key={msg.id}
                style={[
                  styles.messageBubble,
                  msg.sender_id === user?.id ? styles.myMessage : styles.otherMessage
                ]}
              >
                {msg.is_operator && (
                  <View style={styles.operatorBadge}>
                    <User size={10} color={COLORS.text.inverse} />
                    <Text style={styles.operatorBadgeText}>Operatore</Text>
                  </View>
                )}
                <Text style={[
                  styles.messageText,
                  msg.sender_id === user?.id && { color: COLORS.text.inverse }
                ]}>{msg.text}</Text>
                <Text style={[
                  styles.messageTime,
                  msg.sender_id === user?.id && { color: 'rgba(255,255,255,0.7)' }
                ]}>
                  {new Date(msg.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
            ))
          )}
        </ScrollView>

        {/* Input */}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.input}
            placeholder="Scrivi un messaggio..."
            placeholderTextColor={COLORS.text.muted}
            value={message}
            onChangeText={setMessage}
            multiline
          />
          <TouchableOpacity
            style={[styles.sendBtn, !message.trim() && { opacity: 0.5 }]}
            onPress={handleSend}
            disabled={!message.trim() || sending}
          >
            {sending ? (
              <ActivityIndicator size="small" color={COLORS.text.inverse} />
            ) : (
              <Send size={20} color={COLORS.text.inverse} strokeWidth={2} />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  backBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  scroll: { padding: SPACING.md, paddingBottom: 100 },
  imagesScroll: { marginBottom: SPACING.md },
  image: { width: 120, height: 120, borderRadius: RADIUS.md, marginRight: SPACING.sm },
  infoCard: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  category: { fontSize: 12, fontFamily: FONTS.bodySemiBold, color: COLORS.brand.primary, textTransform: 'uppercase' },
  brand: { fontSize: 14, color: COLORS.text.secondary, marginTop: 2 },
  description: { fontSize: 15, color: COLORS.text.primary, marginTop: SPACING.sm, lineHeight: 22 },
  metaRow: { flexDirection: 'row', marginTop: SPACING.xs },
  metaLabel: { fontSize: 13, color: COLORS.text.muted, width: 90 },
  metaValue: { fontSize: 13, color: COLORS.text.primary, flex: 1 },
  resultCard: {
    backgroundColor: COLORS.status.success + '10', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.status.success + '30',
  },
  resultHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  resultTitle: { fontSize: 16, fontFamily: FONTS.bodyBold, color: COLORS.status.success },
  valueBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: SPACING.sm, marginVertical: SPACING.md,
  },
  valueAmount: { fontSize: 36, fontFamily: FONTS.heading, color: COLORS.brand.primary },
  operatorNotes: { fontSize: 14, color: COLORS.text.secondary, fontStyle: 'italic' },
  pendingCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.brand.accent + '15', borderRadius: RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  pendingText: { flex: 1, fontSize: 14, color: COLORS.text.secondary },
  chatTitle: {
    fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary,
    textTransform: 'uppercase', marginBottom: SPACING.sm, marginTop: SPACING.md,
  },
  noMessages: { fontSize: 14, color: COLORS.text.muted, fontStyle: 'italic' },
  messageBubble: {
    maxWidth: '80%', padding: SPACING.sm, borderRadius: RADIUS.md,
    marginBottom: SPACING.sm,
  },
  myMessage: {
    backgroundColor: COLORS.brand.primary, alignSelf: 'flex-end',
    borderBottomRightRadius: 4,
  },
  otherMessage: {
    backgroundColor: COLORS.bg.secondary, alignSelf: 'flex-start',
    borderBottomLeftRadius: 4, borderWidth: 1, borderColor: COLORS.border.light,
  },
  operatorBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full,
    paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start',
    marginBottom: 4,
  },
  operatorBadgeText: { fontSize: 9, color: COLORS.text.inverse, fontWeight: '600' },
  messageText: { fontSize: 14, color: COLORS.text.primary },
  messageTime: { fontSize: 10, color: COLORS.text.muted, marginTop: 4, alignSelf: 'flex-end' },
  inputContainer: {
    flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.sm,
    padding: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border.light,
    backgroundColor: COLORS.bg.primary,
  },
  input: {
    flex: 1, backgroundColor: 'rgba(255,255,240,0.85)', borderRadius: RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 10,
    fontSize: 15, maxHeight: 100,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.brand.primary,
    justifyContent: 'center', alignItems: 'center',
  },
});
