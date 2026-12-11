import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { formatInr, formatShortDate, mobileApi } from '../api/client';
import {
  DetectBadge,
  StatusBadge,
  U21Badge,
  U21Button,
  U21Card,
  U21SectionHeader,
} from '../components/Unit21UI';
import { Colors, Fonts, FRAUD_CATEGORIES, Radii } from '../theme/tokens';
import {
  AttachedProof,
  ComplaintItem,
  CustomerProfile,
  TransactionItem,
} from '../types';

interface FileComplaintScreenProps {
  profile: CustomerProfile;
  initialCategory?: string;
  onSubmitted: (complaint: ComplaintItem) => void;
  onViewTracking: (complaint: ComplaintItem) => void;
}

export const FileComplaintScreen: React.FC<FileComplaintScreenProps> = ({
  profile,
  initialCategory,
  onSubmitted,
  onViewTracking,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Transaction selection
  const [mode, setMode] = useState<'ledger' | 'manual'>('ledger');
  const [txnSearch, setTxnSearch] = useState('');
  const [txns, setTxns] = useState<TransactionItem[]>([]);
  const [loadingTxns, setLoadingTxns] = useState(true);
  const [txnError, setTxnError] = useState<string | null>(null);
  const [selectedTxn, setSelectedTxn] = useState<TransactionItem | null>(null);
  const [manualUtr, setManualUtr] = useState('');
  const [manualAmount, setManualAmount] = useState('');

  // Step 2: Incident details & attachments
  const [category, setCategory] = useState(initialCategory || 'UPI_FRAUD');
  const [complainantName, setComplainantName] = useState(profile.name);
  const [complainantAccount, setComplainantAccount] = useState(profile.accountId);
  const [contactPhone, setContactPhone] = useState(profile.phone);
  const [ncrpRef, setNcrpRef] = useState('');
  const [description, setDescription] = useState('');
  const [proofs, setProofs] = useState<AttachedProof[]>([]);

  // Step 3: Submission & receipt
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ComplaintItem | null>(null);
  const [uploadedHashes, setUploadedHashes] = useState<Array<{ id: string; name: string; hash: string }>>([]);

  useEffect(() => {
    if (initialCategory) setCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    setComplainantName(profile.name);
    setComplainantAccount(profile.accountId);
    setContactPhone(profile.phone);
  }, [profile]);

  const loadTransactions = useCallback(async (q?: string) => {
    setLoadingTxns(true);
    setTxnError(null);
    try {
      const res = await mobileApi.getTransactions({ search: q?.trim() || undefined, limit: 20 });
      setTxns(res.transactions || []);
    } catch (err) {
      setTxnError(err instanceof Error ? err.message : String(err));
      setTxns([]);
    } finally {
      setLoadingTxns(false);
    }
  }, []);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const handlePickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      setProofs((prev) => [
        ...prev,
        {
          uri: a.uri,
          name: a.fileName || `screenshot_${Date.now()}.jpg`,
          mimeType: a.mimeType || 'image/jpeg',
          size: a.fileSize,
        },
      ]);
    }
  };

  const handlePickDocument = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*', 'text/plain'],
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const a = res.assets[0];
      setProofs((prev) => [
        ...prev,
        {
          uri: a.uri,
          name: a.name || `document_${Date.now()}.pdf`,
          mimeType: a.mimeType || 'application/pdf',
          size: a.size,
        },
      ]);
    }
  };

  const removeProof = (idx: number) => {
    setProofs((prev) => prev.filter((_, i) => i !== idx));
  };

  const canProceedStep1 =
    (mode === 'ledger' && selectedTxn !== null) ||
    (mode === 'manual' && manualUtr.trim().length >= 3 && manualAmount.trim().length > 0);

  const canProceedStep2 =
    complainantName.trim().length >= 2 && description.trim().length >= 10;

  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const evidenceIds: string[] = [];
      const hashes: Array<{ id: string; name: string; hash: string }> = [];

      // Upload attached evidence files to SHA-256 Digital Evidence Vault first
      for (const proof of proofs) {
        const up = await mobileApi.uploadEvidence(proof, {
          accountId: selectedTxn?.sender_account_id || complainantAccount || undefined,
          txnId: selectedTxn?.txn_id || undefined,
          description: `Mobile complaint attachment (${category})`,
          tags: `complaint,mobile,${category.toLowerCase()}`,
        });
        evidenceIds.push(up.evidence_id);
        hashes.push({ id: up.evidence_id, name: up.filename, hash: up.sha256_hash });
      }

      const created = await mobileApi.fileComplaint({
        complainant_name: complainantName.trim(),
        complainant_account_id:
          selectedTxn?.sender_account_id || complainantAccount.trim() || undefined,
        contact_phone: contactPhone.trim() || undefined,
        category,
        txn_id: mode === 'ledger' ? selectedTxn?.txn_id : undefined,
        payment_reference:
          mode === 'ledger'
            ? selectedTxn?.payment_reference || undefined
            : manualUtr.trim() || undefined,
        amount_disputed:
          mode === 'ledger'
            ? selectedTxn?.amount
            : manualAmount.trim() || undefined,
        ncrp_reference: ncrpRef.trim() || undefined,
        description: description.trim(),
        evidence_ids: evidenceIds,
        trigger_detect_reeval: true,
      });

      setUploadedHashes(hashes);
      setReceipt(created);
      onSubmitted(created);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const resetWizard = () => {
    setReceipt(null);
    setUploadedHashes([]);
    setSelectedTxn(null);
    setManualUtr('');
    setManualAmount('');
    setNcrpRef('');
    setDescription('');
    setProofs([]);
    setSubmitError(null);
    setStep(1);
  };

  // Official Receipt Screen after successful submission
  if (receipt) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
        <U21Card dark topAccent={Colors.emerald} style={styles.receiptHero}>
          <View style={styles.receiptIconCircle}>
            <Feather name="check" size={24} color={Colors.white} />
          </View>
          <Text style={styles.receiptEyebrow}>OFFICIAL COMPLAINT ACKNOWLEDGEMENT</Text>
          <Text style={styles.receiptId}>{receipt.complaint_id}</Text>
          <Text style={styles.receiptSub}>
            Logged in Susheva Bank SentinelGraph · Tamper-evident audit record committed.
          </Text>
          <View style={styles.receiptBadgeRow}>
            <StatusBadge status={receipt.status} />
            <DetectBadge priority={receipt.detect_priority} score={receipt.detect_score} />
          </View>
        </U21Card>

        <U21Card style={styles.receiptDetailsCard}>
          <Text style={styles.cardSectionTitle}>COMPLAINT SUMMARY</Text>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>CATEGORY</Text>
            <Text style={styles.kvVal}>{receipt.category.replace(/_/g, ' ')}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>DISPUTED AMOUNT</Text>
            <Text style={[styles.kvVal, { color: Colors.primary600 }]}>
              {formatInr(receipt.amount_disputed)}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>LINKED TXN</Text>
            <Text style={styles.kvVal}>{receipt.txn_id || receipt.payment_reference || 'Manual ref'}</Text>
          </View>
          {receipt.counterparty_account_id && (
            <View style={styles.kvRow}>
              <Text style={styles.kvKey}>COUNTERPARTY</Text>
              <Text style={styles.kvVal}>{receipt.counterparty_account_id}</Text>
            </View>
          )}
          <View style={styles.kvRow}>
            <Text style={styles.kvKey}>LEDGER LINK</Text>
            <U21Badge
              label={receipt.linked_to_ledger ? 'AUTHORITATIVE LINK' : 'PENDING RECONCILIATION'}
              tone={receipt.linked_to_ledger ? 'cyan' : 'amber'}
            />
          </View>

          <View style={styles.hashBox}>
            <Text style={styles.hashLabel}>SHA-256 RECEIPT FINGERPRINT</Text>
            <Text style={styles.hashValue}>{receipt.receipt_hash}</Text>
          </View>

          {uploadedHashes.length > 0 && (
            <View style={styles.hashBox}>
              <Text style={styles.hashLabel}>EVIDENCE VAULT FILES ({uploadedHashes.length})</Text>
              {uploadedHashes.map((u) => (
                <Text key={u.id} style={styles.hashValue}>
                  {u.id} · {u.name} ({u.hash.slice(0, 16)}…)
                </Text>
              ))}
            </View>
          )}
        </U21Card>

        <View style={styles.actionRow}>
          <View style={{ flex: 1 }}>
            <U21Button
              label="Track Status"
              icon="activity"
              variant="accent"
              fullWidth
              onPress={() => onViewTracking(receipt)}
            />
          </View>
          <View style={{ flex: 1 }}>
            <U21Button
              label="File Another"
              icon="plus"
              variant="outline"
              fullWidth
              onPress={resetWizard}
            />
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <U21SectionHeader
        eyebrow="SUSHEVA BANK · FRAUD INTAKE WIZARD"
        title="File a Complaint"
        subtitle="Select the disputed transaction, describe the incident, and attach proof."
      />

      {/* 3-Step Visual Stepper */}
      <View style={styles.stepperRow}>
        {[
          { num: 1 as const, label: 'Transaction' },
          { num: 2 as const, label: 'Details & Proof' },
          { num: 3 as const, label: 'Review' },
        ].map((s) => {
          const active = step === s.num;
          const done = step > s.num;
          return (
            <Pressable
              key={s.num}
              onPress={() => {
                if (s.num < step) setStep(s.num);
              }}
              style={[
                styles.stepChip,
                active && styles.stepChipActive,
                done && styles.stepChipDone,
              ]}
            >
              <View
                style={[
                  styles.stepNum,
                  active && { backgroundColor: Colors.primary500 },
                  done && { backgroundColor: Colors.emerald },
                ]}
              >
                {done ? (
                  <Feather name="check" size={11} color={Colors.white} />
                ) : (
                  <Text style={[styles.stepNumText, (active || done) && { color: Colors.white }]}>
                    {s.num}
                  </Text>
                )}
              </View>
              <Text
                style={[
                  styles.stepLabel,
                  active && { color: Colors.ink },
                  done && { color: Colors.emeraldText },
                ]}
              >
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* STEP 1: SELECT TRANSACTION */}
      {step === 1 && (
        <View style={styles.stepBody}>
          {/* Segmented Mode Toggle */}
          <View style={styles.segmented}>
            <Pressable
              onPress={() => setMode('ledger')}
              style={[styles.segTab, mode === 'ledger' && styles.segTabActive]}
            >
              <Text style={[styles.segText, mode === 'ledger' && styles.segTextActive]}>
                PICK FROM STATEMENT
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMode('manual')}
              style={[styles.segTab, mode === 'manual' && styles.segTabActive]}
            >
              <Text style={[styles.segText, mode === 'manual' && styles.segTextActive]}>
                MANUAL UTR / REF
              </Text>
            </Pressable>
          </View>

          {mode === 'ledger' ? (
            <U21Card style={styles.cardGap}>
              <View style={styles.searchRow}>
                <Feather name="search" size={15} color={Colors.textSubtle} />
                <TextInput
                  value={txnSearch}
                  onChangeText={setTxnSearch}
                  onSubmitEditing={() => loadTransactions(txnSearch)}
                  placeholder="Search TXN ID, Account, or UTR…"
                  placeholderTextColor={Colors.textSubtle}
                  style={styles.searchInput}
                />
                <Pressable onPress={() => loadTransactions(txnSearch)} style={styles.searchGoBtn}>
                  <Text style={styles.searchGoText}>FIND</Text>
                </Pressable>
              </View>

              {loadingTxns ? (
                <View style={styles.centerPad}>
                  <ActivityIndicator color={Colors.accent500} />
                  <Text style={styles.mutedMono}>Loading Susheva Bank ledger…</Text>
                </View>
              ) : txnError ? (
                <View style={styles.errBox}>
                  <Text style={styles.errText}>Could not load ledger: {txnError}</Text>
                </View>
              ) : txns.length === 0 ? (
                <Text style={styles.mutedMono}>No transactions matched. Try Manual UTR mode.</Text>
              ) : (
                <View style={styles.txnList}>
                  {txns.map((t) => {
                    const isSel = selectedTxn?.txn_id === t.txn_id;
                    return (
                      <Pressable
                        key={t.txn_id}
                        onPress={() => {
                          setSelectedTxn(t);
                          setComplainantAccount(t.sender_account_id);
                        }}
                        style={[styles.txnRow, isSel && styles.txnRowSelected]}
                      >
                        <View style={styles.txnTop}>
                          <View style={styles.txnLeft}>
                            <Text style={styles.txnId}>{t.txn_id}</Text>
                            <U21Badge label={t.txn_type || 'UPI'} tone={isSel ? 'coral' : 'cyan'} />
                          </View>
                          <Text style={styles.txnAmt}>{formatInr(t.amount)}</Text>
                        </View>
                        <Text style={styles.txnRoute} numberOfLines={1}>
                          {t.sender_account_id} → {t.receiver_account_id}
                        </Text>
                        <View style={styles.txnBottom}>
                          <Text style={styles.txnMeta}>{t.payment_reference || t.source_institution}</Text>
                          <Text style={styles.txnMeta}>{formatShortDate(t.timestamp)}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </U21Card>
          ) : (
            <U21Card style={styles.cardGap}>
              <Text style={styles.fieldLabel}>UTR / PAYMENT REFERENCE *</Text>
              <TextInput
                value={manualUtr}
                onChangeText={setManualUtr}
                placeholder="e.g. UTR429881726354"
                placeholderTextColor={Colors.textSubtle}
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>DISPUTED AMOUNT (INR) *</Text>
              <TextInput
                value={manualAmount}
                onChangeText={setManualAmount}
                keyboardType="decimal-pad"
                placeholder="e.g. 24500.00"
                placeholderTextColor={Colors.textSubtle}
                style={styles.input}
              />
            </U21Card>
          )}

          <U21Button
            label="Continue to Incident Details"
            icon="arrow-right"
            variant="primary"
            fullWidth
            disabled={!canProceedStep1}
            onPress={() => setStep(2)}
          />
        </View>
      )}

      {/* STEP 2: INCIDENT DETAILS & PROOF */}
      {step === 2 && (
        <View style={styles.stepBody}>
          <U21Card style={styles.cardGap}>
            <Text style={styles.fieldLabel}>FRAUD / DISPUTE CATEGORY *</Text>
            <View style={styles.catChipWrap}>
              {FRAUD_CATEGORIES.map((c) => {
                const active = category === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCategory(c.id)}
                    style={[
                      styles.catChip,
                      active && { backgroundColor: Colors.darkSurface, borderColor: Colors.darkSurface },
                    ]}
                  >
                    <Feather
                      name={c.icon}
                      size={12}
                      color={active ? Colors.accent300 : Colors.textSecondary}
                    />
                    <Text style={[styles.catChipText, active && { color: Colors.white }]}>
                      {c.short}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>YOUR FULL NAME *</Text>
            <TextInput
              value={complainantName}
              onChangeText={setComplainantName}
              placeholder="Account holder name"
              placeholderTextColor={Colors.textSubtle}
              style={styles.input}
            />

            <View style={styles.twoCol}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.fieldLabel}>ACCOUNT ID</Text>
                <TextInput
                  value={complainantAccount}
                  onChangeText={setComplainantAccount}
                  placeholder="ACC_..."
                  placeholderTextColor={Colors.textSubtle}
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.fieldLabel}>PHONE</Text>
                <TextInput
                  value={contactPhone}
                  onChangeText={setContactPhone}
                  keyboardType="phone-pad"
                  placeholder="+91 ..."
                  placeholderTextColor={Colors.textSubtle}
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.fieldLabel}>NCRP 1930 ACKNOWLEDGEMENT # (OPTIONAL)</Text>
            <TextInput
              value={ncrpRef}
              onChangeText={setNcrpRef}
              placeholder="e.g. NCRP-2026-1930-88412"
              placeholderTextColor={Colors.textSubtle}
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>WHAT HAPPENED? (MIN 10 CHARS) *</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              placeholder="Describe how the transaction occurred (caller claims, UPI collect link, unauthorized OTP, etc.)…"
              placeholderTextColor={Colors.textSubtle}
              style={[styles.input, styles.textArea]}
            />
          </U21Card>

          {/* Evidence Vault Proof Attachments */}
          <U21Card topAccent={Colors.accent500} style={styles.cardGap}>
            <View style={styles.proofHeader}>
              <Text style={styles.cardSectionTitle}>SUPPORTING PROOF (SHA-256 VAULT)</Text>
              <U21Badge label={`${proofs.length} FILE(S)`} tone="cyan" />
            </View>
            <Text style={styles.mutedSans}>
              Attach UPI payment screenshots, bank SMS, or NCRP receipt. Files are cryptographically hashed on upload.
            </Text>

            <View style={styles.actionRow}>
              <View style={{ flex: 1 }}>
                <U21Button
                  label="Screenshot"
                  icon="image"
                  variant="outline"
                  compact
                  fullWidth
                  onPress={handlePickImage}
                />
              </View>
              <View style={{ flex: 1 }}>
                <U21Button
                  label="PDF / File"
                  icon="paperclip"
                  variant="outline"
                  compact
                  fullWidth
                  onPress={handlePickDocument}
                />
              </View>
            </View>

            {proofs.map((p, idx) => (
              <View key={`${p.name}-${idx}`} style={styles.proofRow}>
                <Feather name="file" size={14} color={Colors.accent600} />
                <Text style={styles.proofName} numberOfLines={1}>
                  {p.name}
                </Text>
                <Pressable onPress={() => removeProof(idx)}>
                  <Feather name="x" size={15} color={Colors.primary500} />
                </Pressable>
              </View>
            ))}
          </U21Card>

          <View style={styles.actionRow}>
            <View style={{ flex: 1 }}>
              <U21Button label="Back" icon="arrow-left" variant="outline" fullWidth onPress={() => setStep(1)} />
            </View>
            <View style={{ flex: 2 }}>
              <U21Button
                label="Review Complaint"
                icon="arrow-right"
                variant="primary"
                fullWidth
                disabled={!canProceedStep2}
                onPress={() => setStep(3)}
              />
            </View>
          </View>
        </View>
      )}

      {/* STEP 3: REVIEW & SUBMIT */}
      {step === 3 && (
        <View style={styles.stepBody}>
          <U21Card dark topAccent={Colors.primary500} style={styles.cardGap}>
            <Text style={styles.reviewEyebrow}>FINAL REVIEW BEFORE SUBMISSION</Text>
            <Text style={styles.reviewAmount}>
              {formatInr(mode === 'ledger' ? selectedTxn?.amount : manualAmount)}
            </Text>
            <Text style={styles.reviewSub}>
              {category.replace(/_/g, ' ')} ·{' '}
              {mode === 'ledger' ? selectedTxn?.txn_id : `Manual Ref: ${manualUtr}`}
            </Text>
          </U21Card>

          <U21Card style={styles.cardGap}>
            <View style={styles.kvRow}>
              <Text style={styles.kvKey}>COMPLAINANT</Text>
              <Text style={styles.kvVal}>{complainantName}</Text>
            </View>
            <View style={styles.kvRow}>
              <Text style={styles.kvKey}>ACCOUNT</Text>
              <Text style={styles.kvVal}>{complainantAccount || '—'}</Text>
            </View>
            {mode === 'ledger' && selectedTxn && (
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>COUNTERPARTY</Text>
                <Text style={styles.kvVal}>{selectedTxn.receiver_account_id}</Text>
              </View>
            )}
            {ncrpRef.trim() ? (
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>NCRP REF</Text>
                <Text style={styles.kvVal}>{ncrpRef.trim()}</Text>
              </View>
            ) : null}
            <View style={styles.kvRow}>
              <Text style={styles.kvKey}>ATTACHMENTS</Text>
              <Text style={styles.kvVal}>{proofs.length} file(s)</Text>
            </View>

            <View style={styles.descPreview}>
              <Text style={styles.hashLabel}>INCIDENT NARRATIVE</Text>
              <Text style={styles.descText}>{description}</Text>
            </View>
          </U21Card>

          <View style={styles.noticeBox}>
            <Feather name="info" size={14} color={Colors.accent700} />
            <Text style={styles.noticeText}>
              Filing logs an authoritative complaint record and triggers SentinelGraph DETECT priority evaluation. It does not automatically freeze counterparty funds without authorized AML review.
            </Text>
          </View>

          {submitError && (
            <View style={styles.errBox}>
              <Text style={styles.errText}>Submission failed: {submitError}</Text>
            </View>
          )}

          <View style={styles.actionRow}>
            <View style={{ flex: 1 }}>
              <U21Button
                label="Edit"
                icon="arrow-left"
                variant="outline"
                disabled={submitting}
                fullWidth
                onPress={() => setStep(2)}
              />
            </View>
            <View style={{ flex: 2 }}>
              <U21Button
                label={submitting ? 'Submitting…' : 'Submit Complaint'}
                icon="send"
                variant="primary"
                loading={submitting}
                fullWidth
                onPress={handleSubmit}
              />
            </View>
          </View>
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: Colors.canvas },
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  stepperRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stepChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  stepChipActive: {
    borderColor: Colors.primary500,
    backgroundColor: Colors.primary50,
  },
  stepChipDone: {
    borderColor: Colors.emerald,
    backgroundColor: Colors.emeraldBg,
  },
  stepNum: {
    width: 19,
    height: 19,
    borderRadius: 5,
    backgroundColor: Colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.textSecondary,
  },
  stepLabel: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.textMuted,
    flexShrink: 1,
  },
  stepBody: { gap: 14 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.muted,
    padding: 4,
    borderRadius: 8,
    gap: 4,
  },
  segTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radii.control,
    alignItems: 'center',
  },
  segTabActive: {
    backgroundColor: Colors.card,
  },
  segText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10.5,
    color: Colors.textMuted,
  },
  segTextActive: {
    color: Colors.ink,
  },
  cardGap: { gap: 10 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    backgroundColor: Colors.canvas,
  },
  searchInput: {
    flex: 1,
    fontFamily: Fonts.monoRegular,
    fontSize: 12,
    color: Colors.ink,
    paddingVertical: 6,
  },
  searchGoBtn: {
    backgroundColor: Colors.darkSurface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.badge,
  },
  searchGoText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.white,
  },
  centerPad: {
    paddingVertical: 20,
    alignItems: 'center',
    gap: 8,
  },
  mutedMono: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.textSubtle,
    textAlign: 'center',
  },
  mutedSans: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12,
    color: Colors.textMuted,
    lineHeight: 17,
  },
  txnList: { gap: 8 },
  txnRow: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.panel,
    padding: 12,
    backgroundColor: Colors.card,
    gap: 4,
  },
  txnRowSelected: {
    borderColor: Colors.primary500,
    backgroundColor: Colors.primary50,
    borderWidth: 1.5,
  },
  txnTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  txnLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  txnId: {
    fontFamily: Fonts.monoBold,
    fontSize: 12,
    color: Colors.ink,
  },
  txnAmt: {
    fontFamily: Fonts.monoBold,
    fontSize: 13.5,
    color: Colors.ink,
  },
  txnRoute: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.textSecondary,
  },
  txnBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  txnMeta: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10,
    color: Colors.textSubtle,
  },
  fieldLabel: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.textMuted,
    letterSpacing: 0.4,
    marginTop: 2,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    backgroundColor: Colors.card,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: Fonts.monoRegular,
    fontSize: 12.5,
    color: Colors.ink,
  },
  textArea: {
    minHeight: 96,
    fontFamily: Fonts.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  catChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
  },
  catChipText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10.5,
    color: Colors.textSecondary,
  },
  proofHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardSectionTitle: {
    fontFamily: Fonts.monoBold,
    fontSize: 11,
    color: Colors.ink,
    letterSpacing: 0.5,
  },
  proofRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 9,
    borderRadius: Radii.control,
    borderWidth: 1,
    borderColor: Colors.accent100,
    backgroundColor: Colors.accent50,
  },
  proofName: {
    flex: 1,
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.accent700,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  reviewEyebrow: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.accent300,
    letterSpacing: 0.7,
  },
  reviewAmount: {
    fontFamily: Fonts.sansBold,
    fontSize: 28,
    color: Colors.white,
  },
  reviewSub: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11.5,
    color: '#c7c7c7',
  },
  kvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    fontSize: 12,
    color: Colors.ink,
    flexShrink: 1,
    textAlign: 'right',
  },
  descPreview: {
    backgroundColor: Colors.canvas,
    borderRadius: Radii.panel,
    padding: 12,
    gap: 4,
    marginTop: 4,
  },
  descText: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12.5,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: Radii.panel,
    backgroundColor: Colors.accent50,
    borderWidth: 1,
    borderColor: Colors.accent100,
  },
  noticeText: {
    flex: 1,
    fontFamily: Fonts.monoRegular,
    fontSize: 10.5,
    color: Colors.accent700,
    lineHeight: 15,
  },
  errBox: {
    padding: 10,
    borderRadius: Radii.control,
    backgroundColor: Colors.primary50,
    borderWidth: 1,
    borderColor: Colors.primary200,
  },
  errText: {
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.primary700,
  },
  receiptHero: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 22,
  },
  receiptIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptEyebrow: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    color: Colors.accent300,
    letterSpacing: 0.7,
    marginTop: 4,
  },
  receiptId: {
    fontFamily: Fonts.monoBold,
    fontSize: 22,
    color: Colors.white,
  },
  receiptSub: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12,
    color: '#c7c7c7',
    textAlign: 'center',
  },
  receiptBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  receiptDetailsCard: {
    gap: 8,
  },
  hashBox: {
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    padding: 10,
    gap: 4,
    marginTop: 4,
  },
  hashLabel: {
    fontFamily: Fonts.monoBold,
    fontSize: 9.5,
    color: Colors.textSubtle,
    letterSpacing: 0.5,
  },
  hashValue: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10.5,
    color: Colors.ink,
  },
});
