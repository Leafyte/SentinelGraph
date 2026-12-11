export interface TransactionItem {
  txn_id: string;
  sender_account_id: string;
  receiver_account_id: string;
  amount: string;
  currency: string;
  txn_type: string;
  channel: string;
  timestamp: string | null;
  payment_reference: string | null;
  source_institution: string;
  txn_status: string;
  source_dataset: string;
}

export interface TrackingStep {
  key: string;
  label: string;
  completed: boolean;
  detail: string;
}

export interface ComplaintItem {
  complaint_id: string;
  status: 'SUBMITTED' | 'LINKED_TO_DETECT' | 'UNDER_INVESTIGATION' | 'CASE_OPENED' | string;
  category: string;
  complainant_name: string;
  complainant_account_id: string | null;
  contact_phone?: string | null;
  source_system: string;
  ncrp_reference: string | null;
  txn_id: string | null;
  payment_reference: string | null;
  amount_disputed: string | null;
  counterparty_account_id: string | null;
  description: string;
  reported_at: string;
  created_at: string;
  linked_to_ledger: boolean;
  evidence_ids?: string[];
  evidence_count: number;
  detect_priority: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  detect_score: number | null;
  linked_case_id: string | null;
  receipt_hash: string;
  tracking_steps: TrackingStep[];
}

export interface FileComplaintPayload {
  complainant_name: string;
  complainant_account_id?: string;
  contact_phone?: string;
  category: string;
  txn_id?: string;
  payment_reference?: string;
  amount_disputed?: string;
  ncrp_reference?: string;
  description: string;
  evidence_ids?: string[];
  trigger_detect_reeval?: boolean;
}

export interface AttachedProof {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

export interface CustomerProfile {
  name: string;
  accountId: string;
  phone: string;
  branch: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  data_ready?: boolean;
  llm_provider?: string;
}
