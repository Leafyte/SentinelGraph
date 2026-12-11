import React from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { formatInr, formatShortDate } from '../api/client';
import {
  DetectBadge,
  StatusBadge,
  U21Badge,
  U21Button,
  U21Card,
} from '../components/Unit21UI';
import { Colors, Fonts, FRAUD_CATEGORIES, Radii } from '../theme/tokens';
import { ComplaintItem, CustomerProfile } from '../types';

interface HomeScreenProps {
  profile: CustomerProfile;
  complaints: ComplaintItem[];
  refreshing: boolean;
  online: boolean;
  connectionError?: string | null;
  onRefresh: () => void;
  onStartFiling: (categoryId?: string) => void;
  onOpenTracking: () => void;
  onSelectComplaint: (item: ComplaintItem) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile,
  complaints,
  refreshing,
  online,
  connectionError,
  onRefresh,
  onStartFiling,
  onOpenTracking,
  onSelectComplaint,
}) => {
  const totalFiled = complaints.length;
  const detectLinked = complaints.filter((c) => c.linked_to_ledger).length;
  const inReview = complaints.filter(
    (c) => c.status === 'UNDER_INVESTIGATION' || c.status === 'CASE_OPENED',
  ).length;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.accent500} />
      }
    >
      {/* Executive Dark Hero Card */}
      <U21Card dark topAccent={Colors.primary500} style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View style={styles.heroEyebrow}>
            <Feather name="shield" size={11} color={Colors.accent300} />
            <Text style={styles.heroEyebrowText}>24×7 FRAUD &amp; DISPUTE INTAKE</Text>
          </View>
          <Text style={styles.heroAcc}>{profile.accountId}</Text>
        </View>

        <Text style={styles.heroTitle}>Report a suspicious transaction in 60 seconds.</Text>
        <Text style={styles.heroSubtitle}>
          Direct authoritative link into Susheva Bank&apos;s SentinelGraph DETECT triage engine and SHA-256 Evidence Vault.
        </Text>

        <View style={styles.heroCtaRow}>
          <U21Button
            label="File a Complaint"
            icon="plus-circle"
            variant="primary"
            fullWidth
            onPress={() => onStartFiling()}
          />
        </View>
      </U21Card>

      {!online && (
        <View style={styles.offlineBanner}>
          <Feather name="wifi-off" size={14} color={Colors.primary700} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.offlineText}>
              {connectionError
                ? `Backend unreachable (${connectionError}). Tap Retry or open Server tab.`
                : 'Backend unreachable. Open the Server tab to verify your FastAPI LAN URL.'}
            </Text>
          </View>
          <Pressable onPress={onRefresh} style={styles.retryBtn}>
            <Text style={styles.retryText}>RETRY</Text>
          </Pressable>
        </View>
      )}

      {/* 3-Column KPI Strip (mirrors web top-accented cards) */}
      <View style={styles.kpiRow}>
        <U21Card topAccent={Colors.navy} style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>FILED</Text>
          <Text style={styles.kpiValue}>{totalFiled}</Text>
          <Text style={styles.kpiHint}>Total reports</Text>
        </U21Card>
        <U21Card topAccent={Colors.accent500} style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>DETECT</Text>
          <Text style={[styles.kpiValue, { color: Colors.accent600 }]}>{detectLinked}</Text>
          <Text style={styles.kpiHint}>Ledger linked</Text>
        </U21Card>
        <U21Card topAccent={Colors.emerald} style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>ACTIVE</Text>
          <Text style={[styles.kpiValue, { color: Colors.emeraldText }]}>{inReview}</Text>
          <Text style={styles.kpiHint}>In AML review</Text>
        </U21Card>
      </View>

      {/* Quick-Report Fraud Categories */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeadingRow}>
          <Text style={styles.sectionHeading}>QUICK-REPORT BY INCIDENT TYPE</Text>
          <Text style={styles.sectionMeta}>TAP TO FILE</Text>
        </View>

        <View style={styles.categoryGrid}>
          {FRAUD_CATEGORIES.map((cat) => (
            <Pressable
              key={cat.id}
              onPress={() => onStartFiling(cat.id)}
              style={({ pressed }) => [
                styles.catTile,
                { borderTopColor: cat.accent, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <View style={[styles.catIconBox, { backgroundColor: `${cat.accent}18` }]}>
                <Feather name={cat.icon} size={17} color={cat.accent} />
              </View>
              <Text style={styles.catLabel}>{cat.short}</Text>
              <Text style={styles.catHint} numberOfLines={2}>
                {cat.hint}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Recent Complaints Preview */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeadingRow}>
          <Text style={styles.sectionHeading}>RECENT COMPLAINTS ({complaints.length})</Text>
          <Pressable onPress={onOpenTracking}>
            <Text style={styles.viewAllLink}>VIEW ALL →</Text>
          </Pressable>
        </View>

        {complaints.length === 0 ? (
          <U21Card style={styles.emptyCard}>
            <Feather name="file-text" size={22} color={Colors.textSubtle} />
            <Text style={styles.emptyTitle}>No complaints filed yet</Text>
            <Text style={styles.emptySub}>
              Report any unauthorized UPI debit, phishing link, or disputed transfer above to receive an instant SHA-256 receipt.
            </Text>
          </U21Card>
        ) : (
          complaints.slice(0, 3).map((item) => (
            <Pressable
              key={item.complaint_id}
              onPress={() => onSelectComplaint(item)}
              style={({ pressed }) => [{ opacity: pressed ? 0.9 : 1 }]}
            >
              <U21Card style={styles.recentCard}>
                <View style={styles.recentTop}>
                  <Text style={styles.recentId}>{item.complaint_id}</Text>
                  <StatusBadge status={item.status} />
                </View>
                <View style={styles.recentMid}>
                  <Text style={styles.recentAmount}>{formatInr(item.amount_disputed)}</Text>
                  <Text style={styles.recentDate}>{formatShortDate(item.created_at)}</Text>
                </View>
                <View style={styles.recentBadges}>
                  <U21Badge label={item.category.replace(/_/g, ' ')} tone="neutral" />
                  {item.txn_id ? <U21Badge label={item.txn_id} tone="cyan" /> : null}
                  <DetectBadge priority={item.detect_priority} score={item.detect_score} />
                </View>
              </U21Card>
            </Pressable>
          ))
        )}
      </View>

      {/* National Cyber Crime Helpline 1930 Banner */}
      <View style={styles.helplineBanner}>
        <View style={styles.helplineIcon}>
          <Feather name="phone-call" size={16} color={Colors.amberText} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.helplineTitle}>GOLDEN HOUR · DIAL 1930 (NCRP)</Text>
          <Text style={styles.helplineSub}>
            For active cyber fraud, also report on cybercrime.gov.in and enter your NCRP Acknowledgement ID when filing here.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  container: {
    padding: 16,
    gap: 16,
    paddingBottom: 28,
  },
  heroCard: {
    gap: 10,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroEyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroEyebrowText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.accent300,
    letterSpacing: 0.7,
  },
  heroAcc: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10,
    color: Colors.textSubtle,
  },
  heroTitle: {
    fontFamily: Fonts.sansBold,
    fontSize: 20,
    lineHeight: 26,
    color: Colors.white,
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#c7c7c7',
  },
  heroCtaRow: {
    marginTop: 4,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.primary50,
    borderColor: Colors.primary200,
    borderWidth: 1,
    borderRadius: Radii.panel,
    padding: 12,
  },
  offlineText: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10.5,
    color: Colors.primary700,
    lineHeight: 15,
  },
  retryBtn: {
    backgroundColor: Colors.primary500,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.badge,
  },
  retryText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.white,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    padding: 12,
    gap: 2,
  },
  kpiLabel: {
    fontFamily: Fonts.monoBold,
    fontSize: 9.5,
    color: Colors.textSubtle,
    letterSpacing: 0.6,
  },
  kpiValue: {
    fontFamily: Fonts.sansBold,
    fontSize: 24,
    color: Colors.ink,
    marginTop: 2,
  },
  kpiHint: {
    fontFamily: Fonts.monoRegular,
    fontSize: 9.5,
    color: Colors.textMuted,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionHeading: {
    fontFamily: Fonts.monoBold,
    fontSize: 11,
    color: Colors.textSecondary,
    letterSpacing: 0.6,
  },
  sectionMeta: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10,
    color: Colors.textSubtle,
  },
  viewAllLink: {
    fontFamily: Fonts.monoBold,
    fontSize: 10.5,
    color: Colors.accent600,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  catTile: {
    width: '48.3%',
    backgroundColor: Colors.card,
    borderRadius: Radii.panel,
    borderWidth: 1,
    borderColor: Colors.border,
    borderTopWidth: 3,
    padding: 12,
    gap: 6,
  },
  catIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catLabel: {
    fontFamily: Fonts.sansBold,
    fontSize: 13.5,
    color: Colors.ink,
  },
  catHint: {
    fontFamily: Fonts.sansRegular,
    fontSize: 11,
    lineHeight: 15,
    color: Colors.textMuted,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 6,
  },
  emptyTitle: {
    fontFamily: Fonts.sansBold,
    fontSize: 14,
    color: Colors.ink,
    marginTop: 4,
  },
  emptySub: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 17,
  },
  recentCard: {
    gap: 8,
    padding: 14,
  },
  recentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recentId: {
    fontFamily: Fonts.monoBold,
    fontSize: 13,
    color: Colors.ink,
  },
  recentMid: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  recentAmount: {
    fontFamily: Fonts.sansBold,
    fontSize: 17,
    color: Colors.ink,
  },
  recentDate: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10.5,
    color: Colors.textSubtle,
  },
  recentBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  helplineBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.cream,
    borderColor: Colors.amberBorder,
    borderWidth: 1,
    borderRadius: Radii.panel,
    padding: 12,
  },
  helplineIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: 'rgba(245,158,11,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helplineTitle: {
    fontFamily: Fonts.monoBold,
    fontSize: 10.5,
    color: Colors.amberText,
    letterSpacing: 0.4,
  },
  helplineSub: {
    fontFamily: Fonts.sansRegular,
    fontSize: 11.5,
    color: Colors.amberText,
    lineHeight: 16,
    marginTop: 2,
  },
});
