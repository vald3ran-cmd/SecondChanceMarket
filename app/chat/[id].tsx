import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ActivityIndicator
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Send } from 'lucide-react-native';
import { Watermark } from '../../src/components/Watermark';
import { useAuth } from '../../src/auth';
import { api } from '../../src/api';
import { COLORS, SPACING, RADIUS, SHADOW } from '../../src/theme';

type Message = {
  id: string;
  sender_id: string;
  sender_name: string;
  text: string;
  created_at: string;
};

type ChatData = {
  id: string;
  listing_title: string;
  buyer_id: string;
  buyer_name: string;
  seller_id: string;
  seller_name: string;
  messages: Message[];
};

export default function ChatDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const [chat, setChat] = useState<ChatData | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  const loadChat = useCallback(async () => {
    try {
      const data = await api.getChat(id!);
      setChat(data);
      setMessages(data.messages || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { loadChat(); }, [loadChat]);

  // Poll for new messages
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const data = await api.getChat(id!);
        setMessages(data.messages || []);
      } catch {}
    }, 5000);
    return () => clearInterval(interval);
  }, [id]);

  async function handleSend() {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const msg = await api.sendMessage(id!, text.trim());
      setMessages(prev => [...prev, msg]);
      setText('');
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    } catch (e) {
      console.error(e);
    } finally {
      setSending(false);
    }
  }

  const otherName = chat
    ? (chat.buyer_id === user?.id ? chat.seller_name : chat.buyer_name)
    : '';

  function renderMessage({ item }: { item: Message }) {
    const isMe = item.sender_id === user?.id;
    const isSystem = item.sender_id === 'system';

    if (isSystem) {
      return (
        <View testID={`msg-system-${item.id}`} style={styles.systemMsg}>
          <Text style={styles.systemMsgText}>{item.text}</Text>
        </View>
      );
    }

    return (
      <View
        testID={`msg-${item.id}`}
        style={[styles.msgRow, isMe ? styles.msgRowRight : styles.msgRowLeft]}
      >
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
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity testID="chat-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <View style={styles.headerInfo}>
          <Text style={styles.headerName}>{otherName}</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>{chat?.listing_title}</Text>
        </View>
      </View>

      {/* Messages */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        <FlatList
          ref={flatListRef}
          testID="messages-list"
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messagesList}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
        />

        {/* Input */}
        <View style={styles.inputBar}>
          <TextInput
            testID="chat-input"
            style={styles.textInput}
            placeholder="Scrivi un messaggio..."
            placeholderTextColor={COLORS.text.muted}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={500}
          />
          <TouchableOpacity
            testID="send-message-btn"
            style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.4 }]}
            onPress={handleSend}
            disabled={!text.trim() || sending}
          >
            <Send size={18} color={COLORS.text.inverse} strokeWidth={1.5} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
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
  messagesList: { padding: SPACING.md, paddingBottom: SPACING.md },
  systemMsg: {
    alignSelf: 'center', backgroundColor: COLORS.brand.primary + '15',
    borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    marginVertical: SPACING.sm, maxWidth: '80%',
  },
  systemMsgText: { fontSize: 13, color: COLORS.brand.primaryDark, textAlign: 'center', fontStyle: 'italic' },
  msgRow: { marginBottom: SPACING.sm },
  msgRowLeft: { alignItems: 'flex-start' },
  msgRowRight: { alignItems: 'flex-end' },
  msgBubble: {
    maxWidth: '78%', borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
  },
  msgBubbleMe: {
    backgroundColor: COLORS.brand.primary,
    borderBottomRightRadius: SPACING.xs,
  },
  msgBubbleOther: {
    backgroundColor: COLORS.bg.secondary,
    borderBottomLeftRadius: SPACING.xs,
    borderWidth: 1, borderColor: COLORS.border.light,
  },
  msgSender: { fontSize: 11, color: COLORS.brand.primary, fontWeight: '600', marginBottom: 2 },
  msgText: { fontSize: 15, color: COLORS.text.primary, lineHeight: 20 },
  msgTime: { fontSize: 10, color: COLORS.text.muted, marginTop: SPACING.xs, alignSelf: 'flex-end' },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border.light,
    backgroundColor: COLORS.bg.primary,
  },
  textInput: {
    flex: 1, backgroundColor: COLORS.bg.secondary,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    fontSize: 15, color: COLORS.text.primary,
    maxHeight: 100, minHeight: 44,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: COLORS.brand.primary,
    justifyContent: 'center', alignItems: 'center',
  },
});
