import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors, Fonts, Radii, Shadow, STATUS_META } from '../theme/tokens';

export const U21Card: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  topAccent?: string;
  dark?: boolean;
}> = ({ children, style, topAccent, dark }) => (
  <View
    style={[
      styles.card,
      dark && styles.cardDark,
      topAccent ? { borderTopWidth: 4, borderTopColor: topAccent } : null,
      style,
    ]}
  >
    {children}
  </View>
);

type BadgeTone = 'coral' | 'cyan' | 'emerald' | 'amber' | 'dark' | 'neutral';

const BADGE_STYLES: Record<BadgeTone, { bg: string; border: string; text: string }> = {
  coral: { bg: Colors.primary50, border: Colors.primary200, text: Colors.primary700 },
  cyan: { bg: Colors.accent50, border: Colors.accent100, text: Colors.accent700 },
  emerald: { bg: Colors.emeraldBg, border: Colors.emerald, text: Colors.emeraldText },
  amber: { bg: Colors.cream, border: Colors.amberBorder, text: Colors.amberText },
  dark: { bg: Colors.darkSurface, border: Colors.darkBorder, text: Colors.white },
  neutral: { bg: Colors.muted, border: Colors.border, text: Colors.textSecondary },
};

export const U21Badge: React.FC<{
  label: string;
  tone?: BadgeTone;
  solid?: boolean;
}> = ({ label, tone = 'neutral', solid }) => {
  const palette = BADGE_STYLES[tone];
  const bg = solid
    ? tone === 'coral'
      ? Colors.primary500
      : tone === 'cyan'
        ? Colors.accent500
        : tone === 'emerald'
          ? Colors.emerald
          : Colors.darkSurface
    : palette.bg;
  const text = solid ? Colors.white : palette.text;
  const border = solid ? bg : palette.border;

  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: border }]}>
      <Text style={[styles.badgeText, { color: text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const meta = STATUS_META[status] || STATUS_META.SUBMITTED;
  return (
    <View style={[styles.badge, { backgroundColor: meta.bg, borderColor: meta.border }]}>
      <Text style={[styles.badgeText, { color: meta.text }]} numberOfLines={1}>
        {meta.label}
      </Text>
    </View>
  );
};

export const DetectBadge: React.FC<{ priority?: string | null; score?: number | null }> = ({
  priority,
  score,
}) => {
  if (!priority) return null;
  const p = priority.toUpperCase();
  const tone: BadgeTone = p === 'HIGH' ? 'coral' : p === 'MEDIUM' ? 'amber' : 'emerald';
  const label = score !== null && score !== undefined ? `DETECT ${p} · ${score}` : `DETECT ${p}`;
  return <U21Badge label={label} tone={tone} solid={p === 'HIGH'} />;
};

type ButtonVariant = 'primary' | 'accent' | 'dark' | 'emerald' | 'outline';

export const U21Button: React.FC<{
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: keyof typeof Feather.glyphMap;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  compact?: boolean;
}> = ({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  loading,
  fullWidth,
  compact,
}) => {
  const bg =
    variant === 'primary'
      ? Colors.primary500
      : variant === 'accent'
        ? Colors.accent500
        : variant === 'emerald'
          ? Colors.emerald
          : variant === 'dark'
            ? Colors.darkSurface
            : Colors.card;
  const textColor = variant === 'outline' ? Colors.ink : Colors.white;
  const borderColor = variant === 'outline' ? Colors.border : bg;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        fullWidth && styles.buttonFull,
        { backgroundColor: bg, borderColor, opacity: disabled || loading ? 0.45 : pressed ? 0.85 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <>
          {icon && <Feather name={icon} size={compact ? 13 : 15} color={textColor} />}
          <Text style={[styles.buttonText, compact && styles.buttonTextCompact, { color: textColor }]}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
};

export const U21SectionHeader: React.FC<{
  eyebrow: string;
  title: string;
  subtitle?: string;
}> = ({ eyebrow, title, subtitle }) => (
  <View style={styles.sectionHeader}>
    <View style={styles.eyebrowPill}>
      <Text style={styles.eyebrowText}>{eyebrow}</Text>
    </View>
    <Text style={styles.sectionTitle}>{title}</Text>
    {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
  </View>
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.card,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
    ...Shadow.card,
  },
  cardDark: {
    backgroundColor: Colors.darkSurface,
    borderColor: Colors.darkBorder,
    ...Shadow.elevated,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.badge,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: Radii.control,
    borderWidth: 1,
  },
  buttonCompact: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonFull: {
    width: '100%',
  },
  buttonText: {
    fontFamily: Fonts.monoBold,
    fontSize: 12,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  buttonTextCompact: {
    fontSize: 11,
  },
  sectionHeader: {
    gap: 4,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  eyebrowPill: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.accent50,
    borderColor: Colors.accent100,
    borderWidth: 1,
    borderRadius: Radii.badge,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 4,
  },
  eyebrowText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: Colors.accent700,
    textTransform: 'uppercase',
  },
  sectionTitle: {
    fontFamily: Fonts.sansBold,
    fontSize: 22,
    color: Colors.ink,
    letterSpacing: -0.4,
  },
  sectionSubtitle: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.textMuted,
    lineHeight: 16,
  },
});
