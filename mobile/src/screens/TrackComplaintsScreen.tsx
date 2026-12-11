import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
  U21SectionHeader,
} from '../components/Unit21UI';
import { Colors, Fonts, Radii } from '../theme/tokens';
import { ComplaintItem } from '../types';

interface TrackComplaintsScreenProps {
  complaints: ComplaintItem[];
  refreshing: boolean;
  onRefresh: () => void;
  selectedComplaint: ComplaintItem | null;
  onSelectComplaint: (item: ComplaintItem | null) => void;
  onStartFiling: () => void;
}

const STATUS_FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'LINKED_TO_DETECT', label: 'DETECT Linked' },
  { key: 'UNDER_INVESTIGATION', label: 'In Review' },
  { key: 'CASE_OPENED', label: 'Case Opened' },
  { key: 'SUBMITTED', label: 'Submitted' },
];

export const TrackComplaintsScreen: React.FC<TrackComplaintsScreenProps> = ({
  complaints,
  refreshing,
  onRefresh,
  selectedComplaint,
  onSelectComplaint,
  onStartFiling,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return complaints.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.complaint_id.toLowerCase().includes(q) ||
        (c.txn_id || '').toLowerCase().includes(q) ||
        (c.category || '').toLowerCase().includes(q) ||
        (c.complainant_name || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
      );
    });
  }, [complaints, search, statusFilter]);

  return (
    <View style={{ flex: 1, backgroundColor: Colors.canvas }}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.accent500} />
        }
      >
        <U21SectionHeader
          eyebrow="LIVE TRACKING · SHA-256 RECEIPTS"
          title="My Complaints"
          subtitle="Tap any filed complaint to inspect its live DETECT triage & investigation stages."
        />

        {/* Search Input */}
        <View style={styles.searchBar}>
          <Feather name="search" size={15} color={Colors.textSubtle} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search CMP ID, TXN ID, category…"
            placeholderTextColor={Colors.textSubtle}
            style={styles.searchInput}
          />
          {search.length > 0 && (
            <Pressable onPress={() => setSearch('')}>
              <Feather name="x" size={15} color={Colors.textSubtle} />
            </Pressable>
          )}
        </View>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setStatusFilter(f.key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Complaint Cards */}
        {filtered.length === 0 ? (
          <U21Card style={styles.emptyCard}>
            <Feather name="inbox" size={24} color={Colors.textSubtle} />
            <Text style={styles.emptyTitle}>No complaints match this view</Text>
            <Text style={styles.emptySub}>
              File a new fraud complaint to link it into SentinelGraph DETECT and track it live here.
            </Text>
            <View style={{ marginTop: 8 }}>
              <U21Button label="File a Complaint" icon="plus" variant="primary" compact onPress={onStartFiling} />
            </View>
          </U21Card>
        ) : (
          filtered.map((item) => {
            const doneCount = item.tracking_steps.filter((s) => s.completed).length;
            const pct = Math.round((doneCount / Math.max(1, item.tracking_steps.length)) * 100);
            return (
              <Pressable
                key={item.complaint_id}
                onPress={() => onSelectComplaint(item)}
                style={({ pressed }) => [{ opacity: pressed ? 0.9 : 1 }]}
              >
                <U21Card
                  topAccent={
                    item.detect_priority === 'HIGH'
                      ? Colors.primary500
                      : item.linked_to_ledger
                        ? Colors.accent500
                        : Colors.border
                  }
                  style={styles.itemCard}
                >
                  <View style={styles.itemTop}>
                    <View>
                      <Text style={styles.itemId}>{item.complaint_id}</Text>
                      <Text style={styles.itemDate}>{formatShortDate(item.created_at)}</Text>
                    </View>
                    <StatusBadge status={item.status} />
                  </View>

                  <View style={styles.itemMid}>
                    <Text style={styles.itemAmount}>{formatInr(item.amount_disputed)}</Text>
                    <Text style={styles.itemTxn}>{item.txn_id || item.payment_reference || 'Manual'}</Text>
                  </View>

                  <Text style={styles.itemDesc} numberOfLines={2}>
                    {item.description}
                  </Text>

                  {/* Visual Progress Bar */}
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${pct}%` }]} />
                  </View>

                  <View style={styles.itemFooter}>
                    <View style={styles.badgeWrap}>
                      <U21Badge label={item.category.replace(/_/g, ' ')} tone="neutral" />
                      <DetectBadge priority={item.detect_priority} score={item.detect_score} />
                    </View>
                    <Feather name="chevron-right" size={16} color={Colors.textSubtle} />
                  </View>
                </U21Card>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {/* Complaint Receipt & Live Timeline Detail Modal */}
      <Modal
        visible={selectedComplaint !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => onSelectComplaint(null)}
      >
        {selectedComplaint && (
          <View style={styles.modalWrap}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>COMPLAINT RECEIPT &amp; TIMELINE</Text>
                <Text style={styles.modalTitle}>{selectedComplaint.complaint_id}</Text>
              </View>
              <Pressable onPress={() => onSelectComplaint(null)} style={styles.modalClose}>
                <Feather name="x" size={18} color={Colors.white} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody}>
              <U21Card topAccent={Colors.primary500} style={{ gap: 10 }}>
                <View style={styles.itemTop}>
                  <Text style={styles.modalAmount}>{formatInr(selectedComplaint.amount_disputed)}</Text>
                  <StatusBadge status={selectedComplaint.status} />
                </View>
                <View style={styles.badgeWrap}>
                  <U21Badge label={selectedComplaint.category.replace(/_/g, ' ')} tone="neutral" />
                  {selectedComplaint.txn_id ? <U21Badge label={selectedComplaint.txn_id} tone="cyan" /> : null}
                  <DetectBadge
                    priority={selectedComplaint.detect_priority}
                    score={selectedComplaint.detect_score}
                  />
                </View>
                <Text style={styles.modalDesc}>{selectedComplaint.description}</Text>
              </U21Card>

              {/* 4-Stage Visual Investigation Timeline */}
              <U21Card style={{ gap: 12 }}>
                <Text style={styles.timelineHeader}>LIVE INVESTIGATION PROGRESS</Text>
                {selectedComplaint.tracking_steps.map((st, idx) => {
                  const isLast = idx === selectedComplaint.tracking_steps.length - 1;
                  return (
                    <View key={st.key} style={styles.timelineRow}>
                      <View style={styles.timelineRail}>
                        <View
                          style={[
                            styles.timelineDot,
                            st.completed ? styles.timelineDotDone : styles.timelineDotPending,
                          ]}
                        >
                          {st.completed && <Feather name="check" size={10} color={Colors.white} />}
                        </View>
                        {!isLast && (
                          <View
                            style={[
                              styles.timelineLine,
                              st.completed && { backgroundColor: Colors.emerald },
                            ]}
                          />
                        )}
                      </View>
                      <View style={{ flex: 1, paddingBottom: isLast ? 0 : 14 }}>
                        <Text style={styles.timelineLabel}>{st.label}</Text>
                        <Text style={styles.timelineDetail}>{st.detail}</Text>
                      </View>
                    </View>
                  );
                })}
              </U21Card>

              {/* Provenance Metadata */}
              <U21Card style={{ gap: 6 }}>
                <Text style={styles.timelineHeader}>RECORD PROVENANCE</Text>
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>COMPLAINANT</Text>
                  <Text style={styles.kvVal}>{selectedComplaint.complainant_name}</Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>ACCOUNT</Text>
                  <Text style={styles.kvVal}>{selectedComplaint.complainant_account_id || '—'}</Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>COUNTERPARTY</Text>
                  <Text style={styles.kvVal}>{selectedComplaint.counterparty_account_id || '—'}</Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>NCRP REF</Text>
                  <Text style={styles.kvVal}>{selectedComplaint.ncrp_reference || 'Not provided'}</Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>EVIDENCE VAULT</Text>
                  <Text style={styles.kvVal}>{selectedComplaint.evidence_count} file(s)</Text>
                </View>
                <View style={styles.hashBox}>
                  <Text style={styles.hashLabel}>SHA-256 RECEIPT HASH</Text>
                  <Text style={styles.hashVal}>{selectedComplaint.receipt_hash}</Text>
                </View>
              </U21Card>
            </ScrollView>
          </View>
        )}
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: { padding: 16, gap: 12, paddingBottom: 28 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: Fonts.monoRegular,
    fontSize: 12,
    color: Colors.ink,
  },
  filterRow: {
    gap: 6,
    paddingVertical: 2,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  filterPillActive: {
    backgroundColor: Colors.darkSurface,
    borderColor: Colors.darkSurface,
  },
  filterText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10.5,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
  },
  filterTextActive: {
    color: Colors.white,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 6,
  },
  emptyTitle: {
    fontFamily: Fonts.sansBold,
    fontSize: 15,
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
  itemCard: { gap: 8, padding: 14 },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemId: {
    fontFamily: Fonts.monoBold,
    fontSize: 13,
    color: Colors.ink,
  },
  itemDate: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10,
    color: Colors.textSubtle,
    marginTop: 1,
  },
  itemMid: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  itemAmount: {
    fontFamily: Fonts.sansBold,
    fontSize: 18,
    color: Colors.ink,
  },
  itemTxn: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.accent700,
  },
  itemDesc: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12,
    color: Colors.textMuted,
    lineHeight: 17,
  },
  progressTrack: {
    height: 4,
    borderRadius: 4,
    backgroundColor: Colors.muted,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.accent500,
    borderRadius: 4,
  },
  itemFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  modalWrap: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  modalHeader: {
    backgroundColor: Colors.darkSurface,
    paddingHorizontal: 16,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalEyebrow: {
    fontFamily: Fonts.monoBold,
    fontSize: 9.5,
    color: Colors.accent300,
    letterSpacing: 0.7,
  },
  modalTitle: {
    fontFamily: Fonts.monoBold,
    fontSize: 18,
    color: Colors.white,
    marginTop: 2,
  },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.darkBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: 16,
    gap: 14,
    paddingBottom: 36,
  },
  modalAmount: {
    fontFamily: Fonts.sansBold,
    fontSize: 22,
    color: Colors.ink,
  },
  modalDesc: {
    fontFamily: Fonts.sansRegular,
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 19,
  },
  timelineHeader: {
    fontFamily: Fonts.monoBold,
    fontSize: 10.5,
    color: Colors.textSecondary,
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: 12,
  },
  timelineRail: {
    alignItems: 'center',
    width: 20,
  },
  timelineDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDotDone: {
    backgroundColor: Colors.emerald,
  },
  timelineDotPending: {
    backgroundColor: Colors.muted,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  timelineLine: {
    width: 2,
    flex: 1,
    backgroundColor: Colors.border,
    marginVertical: 2,
  },
  timelineLabel: {
    fontFamily: Fonts.sansBold,
    fontSize: 13,
    color: Colors.ink,
  },
  timelineDetail: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 2,
    lineHeight: 15,
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.muted,
  },
  kvKey: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.textSubtle,
  },
  kvVal: {
    fontFamily: Fonts.monoBold,
    fontSize: 11.5,
    color: Colors.ink,
  },
  hashBox: {
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    padding: 10,
    gap: 3,
    marginTop: 6,
  },
  hashLabel: {
    fontFamily: Fonts.monoBold,
    fontSize: 9.5,
    color: Colors.textSubtle,
  },
  hashVal: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10,
    color: Colors.ink,
  },
});
