/**
 * Unit21 Woblo Design System Tokens for React Native / Expo.
 * Mirrors `frontend/src/design-system.css` 1:1 so the mobile complaint portal
 * shares the exact typography, colors, borders, and surface hierarchy of the web app.
 */

export const Colors = {
  // Canvas & Surfaces
  canvas: '#f5f5f5',
  card: '#ffffff',
  muted: '#ebebeb',
  border: '#dedede',
  darkSurface: '#070707',
  darkSurfaceElevated: '#1b1b1b',
  darkBorder: '#333333',

  // Brand Primary (Coral-Red)
  primary50: '#ffece8',
  primary100: '#ffdfd9',
  primary200: '#ffccc4',
  primary400: '#ff6158',
  primary500: '#e74a44',
  primary600: '#ba2c2a',
  primary700: '#920d13',

  // Brand Secondary / Accent (Unit21 Cyan-Teal)
  accent50: '#f0fbfe',
  accent100: '#b1f8ff',
  accent300: '#46daff',
  accent500: '#009bbe',
  accent600: '#007795',
  accent700: '#005870',

  // Tertiary & Semantic
  navy: '#102e44',
  emerald: '#15be74',
  emeraldBg: '#e8faf1',
  emeraldText: '#0d7a4a',
  amber: '#f59e0b',
  cream: '#fff4ce',
  amberBorder: '#fde68a',
  amberText: '#854d0e',
  violet: '#d5bdff',
  azure: '#0c8ce9',

  // Text Neutrals
  ink: '#070707',
  textSecondary: '#4d4d4d',
  textMuted: '#696969',
  textSubtle: '#898989',
  white: '#ffffff',
} as const;

export const Fonts = {
  sansRegular: 'DMSans_400Regular',
  sansMedium: 'DMSans_500Medium',
  sansSemiBold: 'DMSans_500Medium',
  sansBold: 'DMSans_700Bold',
  monoRegular: 'SpaceMono_400Regular',
  monoBold: 'SpaceMono_700Bold',
} as const;

export const Radii = {
  badge: 5,
  control: 6,
  panel: 12,
  card: 16,
  pill: 999,
} as const;

export const Shadow = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  elevated: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 5,
  },
} as const;

export interface FraudCategoryMeta {
  id: string;
  label: string;
  short: string;
  icon: 'smartphone' | 'credit-card' | 'shield-off' | 'trending-down' | 'user-x' | 'shopping-bag';
  accent: string;
  hint: string;
}

export const FRAUD_CATEGORIES: FraudCategoryMeta[] = [
  {
    id: 'UPI_FRAUD',
    label: 'UPI / QR Collect Fraud',
    short: 'UPI Fraud',
    icon: 'smartphone',
    accent: Colors.primary500,
    hint: 'Deceptive UPI collect request, fake QR code, or VPA scam',
  },
  {
    id: 'UNAUTHORIZED_DEBIT',
    label: 'Unauthorized Debit / ATO',
    short: 'Unauth. Debit',
    icon: 'credit-card',
    accent: Colors.navy,
    hint: 'Account takeover or debit made without your authorization',
  },
  {
    id: 'PHISHING_SCAM',
    label: 'Phishing / KYC Link Scam',
    short: 'Phishing',
    icon: 'shield-off',
    accent: Colors.amber,
    hint: 'Fake SMS, KYC update link, or remote screen-sharing app',
  },
  {
    id: 'INVESTMENT_SCAM',
    label: 'Investment / Task Scam',
    short: 'Investment',
    icon: 'trending-down',
    accent: Colors.accent500,
    hint: 'Fake trading app, Telegram task scam, or guaranteed returns',
  },
  {
    id: 'IMPERSONATION',
    label: 'Bank / Official Impersonation',
    short: 'Impersonation',
    icon: 'user-x',
    accent: Colors.primary600,
    hint: 'Caller posing as bank staff, police, courier, or regulator',
  },
  {
    id: 'MERCHANT_DISPUTE',
    label: 'Merchant / Non-Delivery',
    short: 'Merchant',
    icon: 'shopping-bag',
    accent: Colors.emerald,
    hint: 'Paid a merchant or vendor who failed to deliver goods/services',
  },
];

export const STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  SUBMITTED: {
    label: 'SUBMITTED',
    bg: Colors.muted,
    text: Colors.textSecondary,
    border: Colors.border,
  },
  LINKED_TO_DETECT: {
    label: 'DETECT LINKED',
    bg: Colors.accent50,
    text: Colors.accent700,
    border: Colors.accent100,
  },
  UNDER_INVESTIGATION: {
    label: 'IN REVIEW',
    bg: Colors.cream,
    text: Colors.amberText,
    border: Colors.amberBorder,
  },
  CASE_OPENED: {
    label: 'CASE OPENED',
    bg: Colors.emeraldBg,
    text: Colors.emeraldText,
    border: Colors.emerald,
  },
};
