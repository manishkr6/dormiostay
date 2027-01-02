import type { TextStyle } from 'react-native';

/** Colours of the host application, the same as on the Web. */
export const host = {
  card: '#FFFFFF',
  border: '#E8E6F2',
  heading: '#1E1B4B',
  indigo: '#312E81',
  text: '#171923',
  muted: '#5B6275',
  violet: '#6D4AFF',
  violetPressed: '#5631E6',
  violetText: '#5B3AE0',
  pillBg: '#EEF2FF',
  pillPressed: '#E0E7FF',
  pillBorder: '#C7D2FE',
  cardBorder: '#E8E6F2',
  lavender: '#F5F3FF',
  lavenderStrong: '#EDE9FE',
  lavenderLine: '#C4B5FD',
  outline: '#D8D4E8',
  fieldBorder: '#DCD9E8',
  readOnly: '#F6F6FB',
  required: '#B91C1C',
} as const;

export type HostTone = 'neutral' | 'draft' | 'submitted' | 'warning' | 'error' | 'success';

export const tones: Record<
  HostTone,
  { background: string; border: string; text: string; accent: string }
> = {
  neutral: { background: '#F3F2F6', border: '#DCD9E4', text: '#4B465E', accent: '#4B465E' },
  draft: { background: '#F2EEFF', border: '#D8CEFE', text: '#562AD9', accent: '#6D4AFF' },
  submitted: { background: '#ECEBFF', border: '#C7C4F7', text: '#312E81', accent: '#312E81' },
  warning: { background: '#FFF8E7', border: '#F5D08A', text: '#78480A', accent: '#D97706' },
  error: { background: '#FEF2F2', border: '#F5C2C2', text: '#7F1D1D', accent: '#B91C1C' },
  success: { background: '#ECFDF5', border: '#A7F3D0', text: '#065F46', accent: '#059669' },
};

/** Digits of equal width, so that counters do not shift while they change. */
export const tabular: TextStyle = { fontVariant: ['tabular-nums'] };
