import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { X } from 'lucide-react-native';
import { COLORS, RADIUS, SPACING } from '../theme';

const CARRIERS = ['Poste Italiane', 'BRT', 'GLS', 'DHL', 'SDA', 'InPost', 'UPS', 'FedEx'];

type Props = { visible: boolean; onClose: () => void; onSend: (carrier: string, code: string) => void };

/** The seller says who carries the parcel and its tracking code. */
export function ShipmentModal({ visible, onClose, onSend }: Props) {
  const [carrier, setCarrier] = useState('');
  const [code, setCode] = useState('');
  const ready = !!carrier && code.replace(/\s/g, '').length >= 5;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Hai spedito il pacco?</Text>
            <TouchableOpacity accessibilityLabel="Chiudi" onPress={onClose} style={styles.close}>
              <X size={20} color={COLORS.text.secondary} />
            </TouchableOpacity>
          </View>
          <Text style={styles.text}>Scegli il corriere e scrivi il codice di tracciamento: chi compra lo vede in chat.</Text>
          <View style={styles.carriers}>
            {CARRIERS.map(name => (
              <TouchableOpacity key={name} style={[styles.chip, carrier === name && styles.chipActive]} onPress={() => setCarrier(name)}>
                <Text style={[styles.chipText, carrier === name && styles.chipTextActive]}>{name}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            testID="tracking-input"
            style={styles.input}
            placeholder="Codice di tracciamento"
            placeholderTextColor={COLORS.text.secondary}
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={60}
          />
          <TouchableOpacity testID="send-shipment-btn" style={[styles.button, !ready && styles.disabled]} disabled={!ready}
            onPress={() => onSend(carrier, code)}>
            <Text style={styles.buttonText}>Conferma spedizione</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  card: {
    backgroundColor: COLORS.bg.primary, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg,
    padding: SPACING.lg, paddingBottom: SPACING.xl, gap: SPACING.md,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  close: { padding: SPACING.sm },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.text.primary },
  text: { fontSize: 14, color: COLORS.text.secondary, lineHeight: 20 },
  carriers: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  chip: { borderWidth: 1, borderColor: COLORS.border.medium, borderRadius: RADIUS.full, paddingHorizontal: SPACING.md, paddingVertical: 10 },
  chipActive: { backgroundColor: COLORS.brand.primaryDark, borderColor: COLORS.brand.primaryDark },
  chipText: { fontSize: 14, color: COLORS.text.primary },
  chipTextActive: { color: COLORS.text.inverse },
  input: {
    borderWidth: 1, borderColor: COLORS.border.medium, borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md, paddingVertical: 14, fontSize: 16, color: COLORS.text.primary,
  },
  button: { backgroundColor: COLORS.brand.primary, borderRadius: RADIUS.full, paddingVertical: 14, alignItems: 'center' },
  disabled: { opacity: 0.45 },
  buttonText: { color: COLORS.text.inverse, fontWeight: '700', fontSize: 15 },
});
