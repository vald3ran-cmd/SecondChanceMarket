import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SearchScope } from '../searchArea';
import { COLORS, FONTS, RADIUS, SPACING } from '../theme';

const OPTIONS: { value: SearchScope; label: string }[] = [
  { value: 'near', label: 'Più vicini' },
  { value: 'italy', label: 'Tutta Italia' },
];

type Props = { scope: SearchScope; onChange: (scope: SearchScope) => void; locating?: boolean };

export function ScopeToggle({ scope, onChange, locating }: Props) {
  return (
    <View style={styles.wrap}>
      {OPTIONS.map(({ value, label }) => {
        const active = scope === value;
        return (
          <TouchableOpacity
            key={value}
            testID={`scope-${value}`}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.option, active && styles.optionActive]}
            onPress={() => onChange(value)}
            disabled={locating}
          >
            {locating && value === 'near'
              ? <ActivityIndicator size="small" color={COLORS.brand.primary} />
              : <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row', padding: 4, marginBottom: SPACING.md,
    backgroundColor: COLORS.bg.tertiary, borderRadius: RADIUS.full,
  },
  option: { flex: 1, minHeight: 40, justifyContent: 'center', alignItems: 'center', borderRadius: RADIUS.full },
  optionActive: { backgroundColor: COLORS.brand.primaryDark },
  label: { fontSize: 14, fontFamily: FONTS.bodySemiBold, color: COLORS.text.secondary },
  labelActive: { color: COLORS.text.inverse },
});
