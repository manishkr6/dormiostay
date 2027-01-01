import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Calendar, ChevronLeft, ChevronRight, Clock, Moon, Sun, Sunset } from 'lucide-react-native';
import {
  allowedIstDates,
  formatIstClockLabel,
  IST_QUICK_TIMES,
  useNow,
  type IstDateOption,
} from '../../lib/visit-form';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

interface CalendarMonth {
  key: string;
  year: number;
  month: number; // 0-indexed
  label: string;
}

function monthKeyOf(dateIso: string): string {
  return dateIso.slice(0, 7);
}

function buildMonthCells(
  year: number,
  month: number,
  allowedByDate: Map<string, IstDateOption>,
): Array<{ key: string; day: number | null; option: IstDateOption | null; iso: string | null }> {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: Array<{
    key: string;
    day: number | null;
    option: IstDateOption | null;
    iso: string | null;
  }> = [];

  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push({ key: `pad-start-${i}`, day: null, option: null, iso: null });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ key: iso, day, option: allowedByDate.get(iso) ?? null, iso });
  }
  const trailing = (7 - (cells.length % 7)) % 7;
  for (let i = 0; i < trailing; i += 1) {
    cells.push({ key: `pad-end-${i}`, day: null, option: null, iso: null });
  }
  return cells;
}

export interface IstDateTimePickerProps {
  date: string;
  time: string;
  onChangeDate: (date: string) => void;
  onChangeTime: (time: string) => void;
  dateError?: string | undefined;
  timeError?: string | undefined;
  disabled?: boolean | undefined;
}

const TIME_GROUPS = [
  {
    key: 'morning',
    label: 'Morning',
    icon: Sun,
    iconColor: '#d97706',
    slots: IST_QUICK_TIMES.filter((s) => Number(s.value.slice(0, 2)) < 13),
  },
  {
    key: 'afternoon',
    label: 'Afternoon',
    icon: Sunset,
    iconColor: '#ea580c',
    slots: IST_QUICK_TIMES.filter((s) => {
      const h = Number(s.value.slice(0, 2));
      return h >= 13 && h < 18;
    }),
  },
  {
    key: 'evening',
    label: 'Evening',
    icon: Moon,
    iconColor: t.colors.violetPressed,
    slots: IST_QUICK_TIMES.filter((s) => Number(s.value.slice(0, 2)) >= 18),
  },
] as const;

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
  const todayIso = dateOptions[0]?.value ?? '';

  const allowedByDate = useMemo(() => {
    const map = new Map<string, IstDateOption>();
    for (const opt of dateOptions) {
      map.set(opt.value, opt);
    }
    return map;
  }, [dateOptions]);

  const months = useMemo<CalendarMonth[]>(() => {
    const seen = new Set<string>();
    const list: CalendarMonth[] = [];
    for (const opt of dateOptions) {
      const key = monthKeyOf(opt.value);
      if (seen.has(key)) continue;
      seen.add(key);
      const [yStr, mStr] = key.split('-');
      const year = Number(yStr);
      const month = Number(mStr) - 1;
      list.push({ key, year, month, label: `${FULL_MONTHS[month]} ${year}` });
    }
    return list;
  }, [dateOptions]);

  const selectedMonthIdx = Math.max(
    0,
    months.findIndex((m) => m.key === monthKeyOf(date)),
  );
  const [viewedMonthKey, setViewedMonthKey] = useState<string | null>(null);
  const activeMonthIdx = useMemo(() => {
    if (viewedMonthKey) {
      const found = months.findIndex((m) => m.key === viewedMonthKey);
      if (found >= 0) return found;
    }
    return selectedMonthIdx;
  }, [months, selectedMonthIdx, viewedMonthKey]);

  const activeMonth = months[activeMonthIdx] ?? months[0];
  const cells = useMemo(
    () => (activeMonth ? buildMonthCells(activeMonth.year, activeMonth.month, allowedByDate) : []),
    [activeMonth, allowedByDate],
  );

  const parsed = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  const hour = parsed ? Number(parsed[1]) : 10;
  const minute = parsed ? Number(parsed[2]) : 0;

  const setClock = (h: number, m: number) => {
    const nh = ((h % 24) + 24) % 24;
    const nm = ((m % 60) + 60) % 60;
    onChangeTime(`${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`);
  };

  const selectedDateLabel = allowedByDate.get(date)?.label ?? date;
  const canPrev = activeMonthIdx > 0;
  const canNext = activeMonthIdx < months.length - 1;

  return (
    <View style={styles.container}>
      {/* Live selected date & time summary strip */}
      <View style={styles.selectedStrip}>
        <Calendar size={14} color={t.colors.violetPressed} accessible={false} />
        <Text style={styles.selectedStripText} numberOfLines={1}>
          {`${selectedDateLabel} · ${formatIstClockLabel(time)}`}
        </Text>
      </View>

      {/* Interactive Month Calendar */}
      <View style={[styles.sectionBlock, dateError ? styles.sectionError : null]}>
        <View style={styles.calendarHeader}>
          <View style={styles.labelRow}>
            <View style={styles.iconWell}>
              <Calendar size={15} color={t.colors.violetPressed} accessible={false} />
            </View>
            <View>
              <Text style={styles.sectionTitle}>Choose date</Text>
              <Text style={styles.sectionHint}>IST · next 30 days</Text>
            </View>
          </View>

          {activeMonth ? (
            <View style={styles.monthNav}>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                accessibilityState={{ disabled: !canPrev }}
                disabled={!canPrev}
                onPress={() => setViewedMonthKey(months[activeMonthIdx - 1]?.key ?? null)}
                style={[styles.monthBtn, !canPrev && styles.monthBtnDisabled]}
                pressedStyle={styles.pressed}
              >
                <ChevronLeft size={17} color={t.colors.navy} accessible={false} />
              </StyledPressable>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                accessibilityState={{ disabled: !canNext }}
                disabled={!canNext}
                onPress={() => setViewedMonthKey(months[activeMonthIdx + 1]?.key ?? null)}
                style={[styles.monthBtn, !canNext && styles.monthBtnDisabled]}
                pressedStyle={styles.pressed}
              >
                <ChevronRight size={17} color={t.colors.navy} accessible={false} />
              </StyledPressable>
            </View>
          ) : null}
        </View>

        {activeMonth ? <Text style={styles.monthLabel}>{activeMonth.label}</Text> : null}

        <View style={styles.weekdayRow} accessibilityElementsHidden importantForAccessibility="no">
          {DAY_HEADERS.map((label) => (
            <Text key={label} style={styles.weekdayText}>
              {label}
            </Text>
          ))}
        </View>

        <View style={styles.grid}>
          {cells.map((cell) => {
            if (!cell.day || !cell.iso) {
              return <View key={cell.key} style={styles.dayCellEmpty} />;
            }
            const opt = cell.option;
            const isSelected = cell.iso === date;
            const isToday = cell.iso === todayIso;
            const isDisabled = disabled || opt === null;

            if (!opt) {
              return (
                <View key={cell.key} style={styles.dayCellDisabled}>
                  <Text style={styles.dayTextDisabled}>{cell.day}</Text>
                </View>
              );
            }

            return (
              <StyledPressable
                key={cell.key}
                accessibilityRole="button"
                accessibilityLabel={`Select date ${opt.label}`}
                accessibilityState={{ selected: isSelected, disabled: isDisabled }}
                disabled={isDisabled}
                onPress={() => onChangeDate(opt.value)}
                style={styles.dayCell}
                pressedStyle={styles.dayCellPressed}
              >
                <View
                  style={[
                    styles.dayCircle,
                    isToday && !isSelected && styles.dayCircleToday,
                    isSelected && styles.dayCircleSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      isToday && !isSelected && styles.dayTextToday,
                      isSelected && styles.dayTextSelected,
                    ]}
                  >
                    {cell.day}
                  </Text>
                </View>
                {isToday && !isSelected ? <View style={styles.todayDot} /> : null}
              </StyledPressable>
            );
          })}
        </View>

        {dateError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {dateError}
          </Text>
        ) : null}
      </View>

      {/* Divider between calendar and time selector */}
      <View style={styles.divider} />

      {/* Modern grouped time slot selector */}
      <View style={styles.sectionBlock}>
        <View style={styles.labelRow}>
          <View style={[styles.iconWell, { backgroundColor: t.colors.warningBg }]}>
            <Clock size={15} color={t.colors.warningText} accessible={false} />
          </View>
          <View>
            <Text style={styles.sectionTitle}>Choose time</Text>
            <Text style={styles.sectionHint}>{formatIstClockLabel(time)}</Text>
          </View>
        </View>

        <View style={styles.timeGroups}>
          {TIME_GROUPS.map((group) => {
            const GroupIcon = group.icon;
            return (
              <View key={group.key} style={styles.timeGroup}>
                <View style={styles.groupLabelRow}>
                  <GroupIcon size={13} color={group.iconColor} accessible={false} />
                  <Text style={styles.groupLabel}>{group.label}</Text>
                </View>
                <View style={styles.slotGrid}>
                  {group.slots.map((slot) => {
                    const selected = slot.value === time;
                    return (
                      <StyledPressable
                        key={slot.value}
                        accessibilityRole="button"
                        accessibilityLabel={`Select time ${slot.label} IST`}
                        accessibilityState={{ selected, disabled }}
                        disabled={disabled}
                        onPress={() => onChangeTime(slot.value)}
                        style={[
                          styles.slotPill,
                          selected && styles.slotPillSelected,
                          disabled && styles.disabled,
                        ]}
                        pressedStyle={styles.pressed}
                      >
                        <Text
                          style={[styles.slotText, selected && styles.slotTextSelected]}
                          numberOfLines={1}
                        >
                          {slot.label}
                        </Text>
                      </StyledPressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>

        {/* Fine-tune custom time stepper */}
        <View style={styles.stepperCard}>
          <Text style={styles.stepperHeading}>Custom time (15-min steps)</Text>
          <View style={styles.stepperRow}>
            <View style={styles.stepperGroup}>
              <Text style={styles.stepperCaption}>Hour</Text>
              <View style={styles.stepperControls}>
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease hour"
                  disabled={disabled}
                  onPress={() => setClock(hour - 1, minute)}
                  style={[styles.stepBtn, disabled && styles.disabled]}
                  pressedStyle={styles.stepBtnPressed}
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </StyledPressable>
                <Text style={styles.stepValue}>{String(hour).padStart(2, '0')}</Text>
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase hour"
                  disabled={disabled}
                  onPress={() => setClock(hour + 1, minute)}
                  style={[styles.stepBtn, disabled && styles.disabled]}
                  pressedStyle={styles.stepBtnPressed}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </StyledPressable>
              </View>
            </View>

            <View style={styles.stepperDivider} />

            <View style={styles.stepperGroup}>
              <Text style={styles.stepperCaption}>Minute</Text>
              <View style={styles.stepperControls}>
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease minutes"
                  disabled={disabled}
                  onPress={() => setClock(hour, minute - 15)}
                  style={[styles.stepBtn, disabled && styles.disabled]}
                  pressedStyle={styles.stepBtnPressed}
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </StyledPressable>
                <Text style={styles.stepValue}>{String(minute).padStart(2, '0')}</Text>
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase minutes"
                  disabled={disabled}
                  onPress={() => setClock(hour, minute + 15)}
                  style={[styles.stepBtn, disabled && styles.disabled]}
                  pressedStyle={styles.stepBtnPressed}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </StyledPressable>
              </View>
            </View>
          </View>
        </View>

        {timeError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {timeError}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.5 },
  selectedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.pastelPurple,
    borderWidth: 1,
    borderColor: '#dfd8f8',
  },
  selectedStripText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.violetPressed,
    fontVariant: ['tabular-nums'],
  },
  sectionBlock: { gap: 10 },
  sectionError: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    padding: 8,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  iconWell: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 19,
    color: t.colors.navy,
  },
  sectionHint: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
  },
  monthNav: { flexDirection: 'row', gap: 6 },
  monthBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f3f1fa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthBtnDisabled: { opacity: 0.35 },
  monthLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    color: t.colors.navy,
    textAlign: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  weekdayText: {
    width: '14.285%',
    textAlign: 'center',
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 15,
    color: t.colors.slate,
    textTransform: 'uppercase',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCellEmpty: {
    width: '14.285%',
    minHeight: t.target,
  },
  dayCellDisabled: {
    width: '14.285%',
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTextDisabled: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    color: '#cbd5e1',
  },
  dayCell: {
    width: '14.285%',
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCellPressed: { opacity: 0.7 },
  dayCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleToday: {
    borderWidth: 1.5,
    borderColor: '#c4b5fd',
    backgroundColor: '#f7f5ff',
  },
  dayCircleSelected: {
    backgroundColor: t.colors.violet,
    shadowColor: t.colors.violet,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 3,
  },
  dayText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 18,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  dayTextToday: {
    color: t.colors.violetPressed,
  },
  dayTextSelected: {
    color: t.colors.surface,
  },
  todayDot: {
    position: 'absolute',
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: t.colors.violet,
  },
  divider: {
    height: 1,
    backgroundColor: '#f0eef6',
    marginVertical: 2,
  },
  timeGroups: { gap: 10 },
  timeGroup: { gap: 6 },
  groupLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  groupLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  slotPill: {
    minHeight: t.target,
    minWidth: '29%',
    flexGrow: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e4e2ef',
    backgroundColor: '#f8f8fc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotPillSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  slotText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  slotTextSelected: {
    color: t.colors.surface,
  },
  stepperCard: {
    gap: 8,
    padding: 11,
    borderRadius: 14,
    backgroundColor: '#f8f7fd',
    borderWidth: 1,
    borderColor: '#ebe8f5',
  },
  stepperHeading: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
    textAlign: 'center',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepperDivider: {
    width: 1,
    height: 44,
    backgroundColor: '#e4e1f0',
  },
  stepperGroup: { flex: 1, alignItems: 'center', gap: 5 },
  stepperCaption: { fontFamily: t.fonts.bold, fontSize: 11.5, color: t.colors.slate },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: t.target,
    height: t.target,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ddd8f2',
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnPressed: {
    backgroundColor: t.colors.lavender,
  },
  stepBtnText: { fontFamily: t.fonts.bold, fontSize: 20, color: t.colors.violetPressed },
  stepValue: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  errorText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.errorText },
});
