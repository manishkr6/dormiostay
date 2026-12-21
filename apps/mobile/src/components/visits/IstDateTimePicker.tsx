import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Calendar, Clock } from 'lucide-react-native';
import {
  allowedIstDates,
  formatIstClockLabel,
  IST_QUICK_TIMES,
  useNow,
} from '../../lib/visit-form';
import { tokens as t } from '../../theme';

export interface IstDateTimePickerProps {
  date: string;
  time: string;
  onChangeDate: (date: string) => void;
  onChangeTime: (time: string) => void;
  dateError?: string | undefined;
  timeError?: string | undefined;
  disabled?: boolean | undefined;
}

export function IstDateTimePicker({
  date,
  time,
  onChangeDate,
  onChangeTime,
  dateError,
  timeError,
  disabled = false,
}: IstDateTimePickerProps) {
  const now = useNow();
  const dateOptions = useMemo(() => allowedIstDates(now), [now]);

  const parsed = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  const hour = parsed ? Number(parsed[1]) : 10;
  const minute = parsed ? Number(parsed[2]) : 0;

  const setClock = (h: number, m: number) => {
    const nh = ((h % 24) + 24) % 24;
    const nm = ((m % 60) + 60) % 60;
    onChangeTime(`${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`);
  };

  return (
    <View style={styles.container}>
      <View style={styles.labelRow}>
        <Calendar size={15} color={t.colors.indigo} accessible={false} />
        <Text style={styles.label}>Date (IST · next 30 days)</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {dateOptions.map((opt) => {
          const selected = opt.value === date;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              accessibilityLabel={`Select date ${opt.label}`}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => onChangeDate(opt.value)}
              style={[
                styles.chip,
                selected && styles.chipSelected,
                dateError && !selected && styles.chipErrorBorder,
              ]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {dateError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {dateError}
        </Text>
      ) : null}

      <View style={styles.labelRow}>
        <Clock size={15} color={t.colors.indigo} accessible={false} />
        <Text style={styles.label}>Time ({formatIstClockLabel(time)})</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {IST_QUICK_TIMES.map((slot) => {
          const selected = slot.value === time;
          return (
            <Pressable
              key={slot.value}
              accessibilityRole="button"
              accessibilityLabel={`Select time ${slot.label} IST`}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => onChangeTime(slot.value)}
              style={[styles.chip, selected && styles.chipSelected]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {slot.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.stepperRow}>
        <View style={styles.stepperGroup}>
          <Text style={styles.stepperCaption}>Hour</Text>
          <View style={styles.stepperControls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease hour"
              disabled={disabled}
              onPress={() => setClock(hour - 1, minute)}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>−</Text>
            </Pressable>
            <Text style={styles.stepValue}>{String(hour).padStart(2, '0')}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase hour"
              disabled={disabled}
              onPress={() => setClock(hour + 1, minute)}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>+</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.stepperGroup}>
          <Text style={styles.stepperCaption}>Minute</Text>
          <View style={styles.stepperControls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease minutes"
              disabled={disabled}
              onPress={() => setClock(hour, minute - 15)}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>−</Text>
            </Pressable>
            <Text style={styles.stepValue}>{String(minute).padStart(2, '0')}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase minutes"
              disabled={disabled}
              onPress={() => setClock(hour, minute + 15)}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>+</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {timeError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {timeError}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: t.spacing.xs },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  label: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.indigo },
  chipRow: { gap: 8, paddingVertical: 4 },
  chip: {
    minHeight: t.target,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
    justifyContent: 'center',
  },
  chipSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.lavender,
  },
  chipErrorBorder: { borderColor: t.colors.error },
  chipText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.charcoal },
  chipTextSelected: { color: t.colors.indigo, fontFamily: t.fonts.bold },
  stepperRow: { flexDirection: 'row', gap: t.spacing.md, marginTop: 2 },
  stepperGroup: { flex: 1, gap: 4 },
  stepperCaption: { fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: t.target,
    height: t.target,
    borderRadius: t.radius.small,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontFamily: t.fonts.bold, fontSize: 18, color: t.colors.indigo },
  stepValue: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.charcoal,
  },
  errorText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.errorText },
});
