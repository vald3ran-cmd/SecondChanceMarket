import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Check, Handshake, Truck } from 'lucide-react-native';
import { DeliveryForm } from '../delivery';
import { COLORS, FONTS, RADIUS, SPACING } from '../theme';

type Props = { value: DeliveryForm; onChange: (value: DeliveryForm) => void };

/** "Consegna" section used when publishing and editing a listing. */
export function DeliveryFields({ value, onChange }: Props) {
  function option(key: 'pickup' | 'shipping', label: string, hint: string, Icon: typeof Truck) {
    const active = value[key];
    return (
      <TouchableOpacity
        testID={`delivery-${key}`}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: active }}
        style={[styles.option, active && styles.optionActive]}
        onPress={() => onChange({ ...value, [key]: !active })}
      >
        <Icon size={20} color={COLORS.brand.primaryDark} strokeWidth={1.6} />
        <View style={styles.flex}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.hint}>{hint}</Text>
        </View>
        <View style={[styles.box, active && styles.boxActive]}>
          {active && <Check size={14} color={COLORS.text.inverse} strokeWidth={3} />}
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.wrap}>
      {option('pickup', 'Ritiro di persona', 'Vi accordate in chat su luogo e ora', Handshake)}
      {option('shipping', 'Spedizione in Italia', 'Spedisci tu, con un corriere tracciato', Truck)}
      {value.shipping && (
        <>
          <TextInput
            testID="shipping-price-input"
            accessibilityLabel="Costo di spedizione in euro"
            style={styles.input}
            placeholder="Costo di spedizione in €, es. 6,90"
            placeholderTextColor={COLORS.text.secondary}
            value={value.shippingPrice}
            onChangeText={shippingPrice => onChange({ ...value, shippingPrice })}
            keyboardType="decimal-pad"
          />
          <Text style={styles.hint}>
            Lo paga chi compra e lo ricevi insieme al prezzo. Scrivi 0 se la spedizione la offri tu.
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: SPACING.sm, marginBottom: SPACING.md },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md, padding: SPACING.md,
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border.light,
  },
  optionActive: { borderColor: COLORS.brand.primary, backgroundColor: COLORS.brand.primary + '12' },
  label: { fontSize: 15, fontFamily: FONTS.bodySemiBold, color: COLORS.text.primary },
  hint: { fontSize: 12, lineHeight: 17, fontFamily: FONTS.body, color: COLORS.text.secondary },
  box: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: COLORS.brand.primary,
    justifyContent: 'center', alignItems: 'center',
  },
  boxActive: { backgroundColor: COLORS.brand.primaryDark, borderColor: COLORS.brand.primaryDark },
  input: {
    backgroundColor: COLORS.bg.secondary, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border.light,
    paddingHorizontal: SPACING.md, paddingVertical: 14, fontSize: 16, color: COLORS.text.primary,
  },
});
