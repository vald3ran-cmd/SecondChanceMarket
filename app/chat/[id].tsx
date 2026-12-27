import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity, KeyboardAvoidingView,
  Platform, ActivityIndicator, Alert, Modal, AppState
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Send, PackageCheck, ShieldAlert, CircleCheck, Star, X, MoreHorizontal } from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { ShipmentModal } from '../../src/components/ShipmentModal';
import { Delivery } from '../../src/delivery';
import { euro } from '../../src/checkout';
import { showSafetyMenu } from '../../src/safety';
import { COLORS, SPACING, RADIUS, SHADOW } from '../../src/theme';

type Message = {
  id: string;
  sender_id: string;
  sender_name: string;
  text: string;
  created_at: string;
  type?: 'offer' | 'offer_update';
};

type Address = { name: string; phone: string; line1: string; line2: string; postal_code: string; city: string; state: string };

type Transaction = {
  id: string; role: 'buyer' | 'seller'; payout_status: string; price: number; seller_net: number;
  auto_release_at?: string; auto_release_days: number;
  delivery?: Delivery; can_ship?: boolean; carrier?: string; tracking_code?: string; shipping_address?: Address | null;
  can_hand_over: boolean; can_confirm: boolean; can_dispute: boolean;
};

type ChatData = {
  id: string;
  listing_id: string;
  listing_title: string;
  listing_status?: string;
  listing_price?: number;
  buyer_id: string;
  buyer_name: string;
  seller_id: string;
  seller_name: string;
  messages: Message[];
  transaction?: Transaction | null;
  blocked_by_me?: boolean;
};

const DISPUTE_REASONS = [
  'Non ho ricevuto l\'oggetto',
  'L\'oggetto non è come descritto',
  'L\'oggetto è danneggiato o non funziona',
  'Altro',
];

function day(iso?: string) {
  return iso ? new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : '';
}

/** "il 5 gennaio", "l'8 gennaio" */
function theDay(iso?: string) {
  const text = day(iso);
  return /^(8|11) /.test(text) ? `l'${text}` : `il ${text}`;
}

export default function ChatDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const [chat, setChat] = useState<ChatData | null>(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [shipVisible, setShipVisible] = useState(false);
  const [disputeVisible, setDisputeVisible] = useState(false);
  const [disputeReason, setDisputeReason] = useState(DISPUTE_REASONS[0]);
  const [disputeText, setDisputeText] = useState('');
  const flatListRef = useRef<FlatList>(null);

  const loadChat = useCallback(async () => {
    try {
      const data = await api.getChat(id!);
      setChat(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { loadChat(); }, [loadChat]);

  // New messages every 5 seconds while the screen is open and the app in foreground
  useEffect(() => {
    let active = AppState.currentState === 'active';
    const sub = AppState.addEventListener('change', st => { active = st === 'active'; if (active) loadChat(); });
    const interval = setInterval(() => { if (active) loadChat(); }, 5000);
    return () => { clearInterval(interval); sub.remove(); };
  }, [loadChat]);

  async function handleSend() {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const msg = await api.sendMessage(id!, text.trim());
      setChat(prev => prev ? { ...prev, messages: [...prev.messages, msg] } : prev);
      setText('');
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Messaggio non inviato');
    } finally {
      setSending(false);
    }
  }

  async function run(key: string, action: () => Promise<any>, done?: string) {
    setBusy(key);
    try {
      await action();
      await loadChat();
      if (done) Alert.alert('Fatto', done);
    } catch (e: any) {
      Alert.alert('Errore', e.message || 'Operazione non riuscita');
    } finally {
      setBusy(null);
    }
  }

  function confirmHandOver(tx: Transaction) {
    Alert.alert('Oggetto consegnato?',
      `Conferma solo se hai già consegnato l'oggetto. L'acquirente avrà ${tx.auto_release_days} giorni per confermare o segnalare un problema; poi il pagamento ti arriva in automatico.`,
      [{ text: 'Annulla', style: 'cancel' },
       { text: 'Sì, consegnato', onPress: () => run('handover', () => api.handOver(tx.id)) }]);
  }

  function confirmPickup(tx: Transaction) {
    Alert.alert(tx.delivery === 'shipping' ? 'Hai ricevuto il pacco?' : 'Confermi il ritiro?',
      'Conferma solo se hai l\'oggetto ed è come descritto: il pagamento passa subito al venditore e non potrai più contestare.',
      [{ text: 'Annulla', style: 'cancel' },
       { text: 'Sì, tutto ok', onPress: () => run('confirm', () => api.confirmPickup(tx.id), 'Grazie! Il venditore riceverà il pagamento.') }]);
  }

  function sendShipment(carrier: string, code: string) {
    const tx = chat?.transaction;
    setShipVisible(false);
    if (tx) run('ship', () => api.shipParcel(tx.id, carrier, code));
  }

  async function sendDispute() {
    const tx = chat?.transaction;
    if (!tx) return;
    setDisputeVisible(false);
    await run('dispute', () => api.openDispute(tx.id, disputeReason, disputeText.trim()),
      'Segnalazione inviata. Il pagamento resta bloccato e lo staff vi contatterà.');
    setDisputeText('');
  }

  const otherName = chat ? (chat.buyer_id === user?.id ? chat.seller_name : chat.buyer_name) : '';
  // Offers have their own page
  const messages = (chat?.messages || []).filter(m => m.type !== 'offer' && m.type !== 'offer_update');

  function renderMessage({ item }: { item: Message }) {
    const isMe = item.sender_id === user?.id;
    if (item.sender_id === 'system') {
      return (
        <View testID={`msg-system-${item.id}`} style={styles.systemMsg}>
          <Text style={styles.systemMsgText}>{item.text}</Text>
        </View>
      );
    }
    return (
      <View testID={`msg-${item.id}`} style={[styles.msgRow, isMe ? styles.msgRowRight : styles.msgRowLeft]}>
        <View style={[styles.msgBubble, isMe ? styles.msgBubbleMe : styles.msgBubbleOther]}>
          {!isMe && <Text style={styles.msgSender}>{item.sender_name}</Text>}
          <Text style={[styles.msgText, isMe && { color: COLORS.text.inverse }]}>{item.text}</Text>
          <Text style={[styles.msgTime, isMe && { color: COLORS.text.inverse + '80' }]}>
            {new Date(item.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </View>
      </View>
    );
  }

  function renderSalePanel() {
    const tx = chat?.transaction;
    if (!tx) return null;
    const seller = tx.role === 'seller';
    const ships = tx.delivery === 'shipping';
    const address = tx.shipping_address;
    let icon = <PackageCheck size={18} color={COLORS.brand.primary} strokeWidth={1.8} />;
    let title = '';
    let body = '';
    switch (tx.payout_status) {
      case 'held':
        title = seller ? 'Pagamento ricevuto, in custodia' : 'Hai pagato: soldi in custodia';
        body = ships ? (seller
          ? `Spedisci con un corriere tracciato e premi "Ho spedito". Riceverai ${euro(tx.seller_net)}, spedizione compresa, quando il pacco è arrivato.`
          : 'Il venditore prepara il pacco. Se non spedisce o qualcosa non va, segnalalo: riceve i soldi solo quando è tutto a posto.') : seller
          ? `Consegna l'oggetto e premi "Ho consegnato". Riceverai ${euro(tx.seller_net)} quando l'acquirente conferma.`
          : 'Quando hai l\'oggetto, conferma il ritiro. Se qualcosa non va, segnalalo: il venditore non riceve i soldi finché non è tutto a posto.';
        break;
      case 'handed_over':
      case 'releasing':
        title = seller ? (ships ? 'Pacco spedito' : 'In attesa della conferma dell\'acquirente') : ships ? 'Il tuo pacco è partito' : 'Il venditore dice di averti consegnato l\'oggetto';
        body = seller
          ? `Se l'acquirente non risponde, il pagamento si sblocca da solo ${theDay(tx.auto_release_at)}.`
          : `${ships ? 'Quando arriva controllalo, poi conferma' : 'Conferma il ritiro'} o segnala un problema entro ${theDay(tx.auto_release_at)}: dopo, il pagamento passa in automatico al venditore.`;
        break;
      case 'disputed':
        icon = <ShieldAlert size={18} color={COLORS.status.error} strokeWidth={1.8} />;
        title = 'Problema segnalato';
        body = 'Il pagamento è bloccato. Lo staff di Second Chance Market vi contatterà per risolvere.';
        break;
      case 'refunded':
        icon = <ShieldAlert size={18} color={COLORS.text.secondary} strokeWidth={1.8} />;
        title = 'Vendita annullata';
        body = 'L\'acquirente è stato rimborsato.';
        break;
      default:
        icon = <CircleCheck size={18} color={COLORS.status.success} strokeWidth={1.8} />;
        title = 'Vendita conclusa';
        body = seller ? `${euro(tx.seller_net)} sono nel tuo saldo. Li trasferisci in banca da Profilo, Incassi e pagamenti.` : 'Grazie per aver usato Second Chance Market!';
    }
    const done = ['released', 'transferred', 'paid_manually', 'to_pay'].includes(tx.payout_status);
    return (
      <View style={styles.salePanel}>
        <View style={styles.salePanelHead}>{icon}<Text style={styles.salePanelTitle}>{title}</Text></View>
        <Text style={styles.salePanelText}>{body}</Text>
        {ships && !!tx.tracking_code && (
          <Text testID="tracking" selectable style={styles.saleDetail}>{tx.carrier}: {tx.tracking_code}</Text>
        )}
        {tx.can_ship && (address ? (
          <Text testID="ship-address" selectable style={styles.saleDetail}>
            {[address.name, [address.line1, address.line2].filter(Boolean).join(', '),
              `${address.postal_code} ${address.city}${address.state ? ` (${address.state})` : ''}`,
              address.phone && `Tel. ${address.phone}`].filter(Boolean).join('\n')}
          </Text>
        ) : <Text style={styles.salePanelText}>Chiedi l&apos;indirizzo in chat: non è arrivato con il pagamento.</Text>)}
        <View style={styles.offerActions}>
          {tx.can_hand_over && (
            <TouchableOpacity testID="handover-btn" style={styles.smallBtn} disabled={!!busy} onPress={() => confirmHandOver(tx)}>
              {busy === 'handover' ? <ActivityIndicator color={COLORS.text.inverse} /> : <Text style={styles.smallBtnText}>Ho consegnato</Text>}
            </TouchableOpacity>
          )}
          {tx.can_ship && (
            <TouchableOpacity testID="ship-btn" style={styles.smallBtn} disabled={!!busy} onPress={() => setShipVisible(true)}>
              {busy === 'ship' ? <ActivityIndicator color={COLORS.text.inverse} /> : <Text style={styles.smallBtnText}>Ho spedito</Text>}
            </TouchableOpacity>
          )}
          {tx.can_dispute && (
            <TouchableOpacity testID="dispute-btn" style={[styles.smallBtn, styles.smallBtnOutline]} disabled={!!busy}
              onPress={() => setDisputeVisible(true)}>
              <Text style={styles.smallBtnOutlineText}>Segnala un problema</Text>
            </TouchableOpacity>
          )}
          {tx.can_confirm && (
            <TouchableOpacity testID="confirm-pickup-btn" style={styles.smallBtn} disabled={!!busy} onPress={() => confirmPickup(tx)}>
              {busy === 'confirm' ? <ActivityIndicator color={COLORS.text.inverse} /> : <Text style={styles.smallBtnText}>{ships ? 'Ho ricevuto, tutto ok' : 'Ho ritirato, tutto ok'}</Text>}
            </TouchableOpacity>
          )}
          {done && (
            <TouchableOpacity style={[styles.smallBtn, styles.smallBtnOutline]}
              onPress={() => router.push(`/rate-transaction?transactionId=${tx.id}&otherUserName=${encodeURIComponent(otherName)}`)}>
              <Star size={14} color={COLORS.brand.primary} strokeWidth={1.8} />
              <Text style={styles.smallBtnOutlineText}>Lascia una recensione</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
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
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Watermark />
      <View style={styles.header}>
        <TouchableOpacity testID="chat-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.headerInfo} onPress={() => chat && router.push(`/listing/${chat.listing_id}`)}>
          <Text style={styles.headerName}>{otherName}</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {chat?.listing_title}{chat?.listing_price != null && !chat?.transaction ? ` · ${euro(chat.listing_price)}` : ''}
          </Text>
        </TouchableOpacity>
        {chat && (
          <TouchableOpacity
            testID="chat-more-btn"
            accessibilityLabel="Segnala o blocca"
            style={styles.backBtn}
            onPress={() => {
              const otherId = chat.buyer_id === user?.id ? chat.seller_id : chat.buyer_id;
              showSafetyMenu(router, {
                userId: otherId,
                name: otherName,
                report: { type: 'user', id: otherId },
                blocked: chat.blocked_by_me,
                onChange: () => { loadChat(); },
              });
            }}
          >
            <MoreHorizontal size={22} color={COLORS.text.primary} strokeWidth={1.5} />
          </TouchableOpacity>
        )}
      </View>

      {renderSalePanel()}
      {chat && !chat.transaction && (
        <Text style={styles.safetyNote}>
          Paga sempre nell'app: solo così i soldi restano in custodia fino alla consegna e puoi segnalare un problema.
        </Text>
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
        <FlatList
          ref={flatListRef}
          testID="messages-list"
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messagesList}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              Scrivi a {otherName} per chiedere informazioni o accordarvi sulla consegna.
            </Text>
          }
        />

        {chat?.blocked_by_me ? (
          <Text style={styles.safetyNote}>Hai bloccato questa persona: per scriverle, sbloccala dal menu in alto.</Text>
        ) : <View style={styles.inputBar}>
          <TextInput
            testID="chat-input"
            style={styles.textInput}
            placeholder="Scrivi un messaggio..."
            placeholderTextColor={COLORS.text.muted}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2000}
          />
          <TouchableOpacity
            testID="send-message-btn"
            style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.4 }]}
            onPress={handleSend}
            disabled={!text.trim() || sending}
          >
            <Send size={18} color={COLORS.text.inverse} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>}
      </KeyboardAvoidingView>

      <ShipmentModal visible={shipVisible} onClose={() => setShipVisible(false)} onSend={sendShipment} />

      <Modal visible={disputeVisible} transparent animationType="slide" onRequestClose={() => setDisputeVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Segnala un problema</Text>
              <TouchableOpacity onPress={() => setDisputeVisible(false)} style={{ padding: SPACING.xs }}>
                <X size={20} color={COLORS.text.secondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalText}>Il pagamento resterà bloccato finché lo staff non verifica.</Text>
            {DISPUTE_REASONS.map(r => (
              <TouchableOpacity key={r} style={[styles.reason, disputeReason === r && styles.reasonActive]} onPress={() => setDisputeReason(r)}>
                <Text style={[styles.reasonText, disputeReason === r && { color: COLORS.text.inverse }]}>{r}</Text>
              </TouchableOpacity>
            ))}
            <TextInput
              style={styles.disputeInput}
              placeholder="Descrivi cosa è successo"
              placeholderTextColor={COLORS.text.muted}
              value={disputeText}
              onChangeText={setDisputeText}
              multiline
              maxLength={2000}
            />
            <TouchableOpacity style={[styles.smallBtn, { backgroundColor: COLORS.status.error, paddingVertical: 14 }]} onPress={sendDispute}>
              <Text style={styles.smallBtnText}>Invia segnalazione</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  flex: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
    backgroundColor: COLORS.bg.primary,
  },
  backBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerInfo: { flex: 1, marginLeft: SPACING.sm },
  headerName: { fontSize: 16, fontWeight: '700', color: COLORS.text.primary },
  headerTitle: { fontSize: 12, color: COLORS.brand.primary },
  salePanel: {
    margin: SPACING.md, marginBottom: 0, padding: SPACING.md, borderRadius: RADIUS.md,
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.border.light, ...SHADOW.soft,
  },
  safetyNote: {
    margin: SPACING.md, marginBottom: 0, padding: SPACING.sm, borderRadius: RADIUS.sm, textAlign: 'center',
    backgroundColor: COLORS.brand.primary + '15', color: COLORS.brand.primaryDark, fontSize: 12, lineHeight: 17,
  },
  salePanelHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  salePanelTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text.primary, flex: 1 },
  salePanelText: { fontSize: 13, color: COLORS.text.secondary, marginTop: 6, lineHeight: 19 },
  saleDetail: {
    fontSize: 14, lineHeight: 20, fontWeight: '600', color: COLORS.text.primary, marginTop: SPACING.sm,
    padding: SPACING.sm, borderRadius: RADIUS.sm, backgroundColor: COLORS.brand.primary + '12',
  },
  messagesList: { padding: SPACING.md, paddingBottom: SPACING.md, flexGrow: 1 },
  emptyText: { textAlign: 'center', color: COLORS.text.secondary, marginTop: SPACING.xl, paddingHorizontal: SPACING.lg },
  systemMsg: {
    alignSelf: 'center', backgroundColor: COLORS.brand.primary + '15',
    borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    marginVertical: SPACING.sm, maxWidth: '85%',
  },
  systemMsgText: { fontSize: 13, color: COLORS.brand.primaryDark, textAlign: 'center', fontStyle: 'italic' },
  msgRow: { marginBottom: SPACING.sm },
  msgRowLeft: { alignItems: 'flex-start' },
  msgRowRight: { alignItems: 'flex-end' },
  msgBubble: { maxWidth: '78%', borderRadius: RADIUS.lg, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  msgBubbleMe: { backgroundColor: COLORS.brand.primary, borderBottomRightRadius: SPACING.xs },
  msgBubbleOther: {
    backgroundColor: COLORS.bg.secondary, borderBottomLeftRadius: SPACING.xs,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  msgSender: { fontSize: 11, color: COLORS.brand.primary, fontWeight: '600', marginBottom: 2 },
  msgText: { fontSize: 15, color: COLORS.text.primary, lineHeight: 20 },
  msgTime: { fontSize: 10, color: COLORS.text.muted, marginTop: SPACING.xs, alignSelf: 'flex-end' },
  offerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm },
  smallBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingHorizontal: SPACING.md, paddingVertical: 10,
  },
  smallBtnText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 13 },
  smallBtnOutline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: COLORS.brand.primary },
  smallBtnOutlineText: { color: COLORS.brand.primary, fontWeight: '700', fontSize: 13 },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border.light, backgroundColor: COLORS.bg.primary,
  },
  textInput: {
    flex: 1, backgroundColor: COLORS.bg.secondary,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    fontSize: 15, color: COLORS.text.primary, maxHeight: 100, minHeight: 44,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.brand.primary, justifyContent: 'center', alignItems: 'center' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  modalCard: {
    backgroundColor: COLORS.bg.primary, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg,
    padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.sm,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text.primary },
  modalText: { fontSize: 14, color: COLORS.text.secondary, lineHeight: 20 },
  reason: { borderWidth: 1, borderColor: COLORS.border.medium, borderRadius: RADIUS.md, padding: SPACING.sm + 2 },
  reasonActive: { backgroundColor: COLORS.brand.primary, borderColor: COLORS.brand.primary },
  reasonText: { fontSize: 14, color: COLORS.text.primary },
  disputeInput: {
    minHeight: 80, borderWidth: 1, borderColor: COLORS.border.medium, borderRadius: RADIUS.md,
    padding: SPACING.sm + 2, fontSize: 14, color: COLORS.text.primary, textAlignVertical: 'top',
  },
});
