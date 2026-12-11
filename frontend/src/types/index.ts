export type RiskBand = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type DecisionPolicy = 'ALLOW' | 'REVIEW' | 'BLOCK';
export type AlertSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type AlertStatus = 'PENDING' | 'TRIAGED' | 'INVESTIGATING' | 'CLOSED' | 'ESCALATED';

export interface Alert {
  id: number;
  alert_id: string;
  entity_type: string;
  entity_id: string;
  alert_type: string;
  severity: AlertSeverity;
  raw_score: number;
  priority_rank: number;
  status: AlertStatus;
  trigger_reason: string;
  features_json?: Record<string, any>;
  split_type: 'TRAIN' | 'TEST';
  created_at: string;
  triaged_at?: string;
}

export interface AgentStep {
  agent_name: string;
  action: string;
  status: string;
  duration_ms: number;
  summary: string;
  details: Record<string, any>;
  timestamp: string;
}

export interface HypothesisItem {
  id: number;
  hypothesis_id: string;
  title: string;
  description: string;
  probability: number;
  status: 'SUPPORTED' | 'REFUTED' | 'INCONCLUSIVE';
  corroborating_evidence?: string[];
  contradicting_evidence?: string[];
}

export interface AuditLogRow {
  id: number;
  case_id?: string;
  alert_id?: string;
  actor: string;
  action_type: string;
  description: string;
  input_payload?: Record<string, any>;
  output_payload?: Record<string, any>;
  execution_time_ms: number;
  verification_hash: string;
  prev_hash?: string;
  timestamp: string;
}

export interface InvestigatorFeedbackItem {
  id: number;
  case_id: string;
  investigator_id: string;
  feedback_type: string;
  notes: string;
  adjusted_decision?: string;
  created_at: string;
}

export interface InvestigationCaseDetail {
  id: number;
  case_id: string;
  alert_id: string;
  planner_mode: 'static' | 'adaptive';
  status: string;
  iterations_count: number;
  final_risk_score: number;
  final_risk_band: RiskBand;
  final_decision: DecisionPolicy;
  filing_decision?: 'FILE_STR' | 'NO_FILE' | null;
  filing_tier?: string | null;
  report_status?: string | null;
  subject_name?: string | null;
  headline?: string | null;
  analyst_review?: string | null;
  ai_confidence?: number | null;
  verified_claims?: number;
  total_claims?: number;
  file_by_date?: string | null;
  ai_mode?: string | null;
  origin_txn_id?: string | null;
  decision_rationale?: string;
  created_at: string;
  completed_at?: string;
  plan_json?: Record<string, any>;
  hypotheses_json?: any[];
  subagent_evidence_json?: Record<string, any>;
  reasoning_json?: Record<string, any>;
  sar_report_text?: string;
  sar_narrative_json?: Record<string, any>;
  agent_trail_json?: AgentStep[];
  hypotheses: HypothesisItem[];
  audit_logs: AuditLogRow[];
  feedback: InvestigatorFeedbackItem[];
}

export interface InvestigationCaseSummary {
  id: number;
  case_id: string;
  alert_id?: string | null;
  title?: string | null;
  priority?: string | null;
  assigned_to?: string | null;
  complaint_ref?: string | null;
  reported_loss_amount?: string | null;
  origin_txn_id?: string | null;
  fiu_workflow_status?: string | null;
  planner_mode: string;
  status: string;
  iterations_count: number;
  final_risk_score: number;
  final_risk_band: RiskBand;
  final_decision: DecisionPolicy;
  filing_decision?: 'FILE_STR' | 'NO_FILE' | null;
  filing_tier?: string | null;
  report_status?: string | null;
  subject_name?: string | null;
  headline?: string | null;
  analyst_review?: string | null;
  ai_confidence?: number | null;
  verified_claims?: number;
  total_claims?: number;
  file_by_date?: string | null;
  ai_mode?: string | null;
  decision_rationale?: string;
  created_at: string;
  completed_at?: string;
}

export interface AutoQueueStatus {
  concurrency_limit: number;
  queued: number;
  running: number;
  completed: number;
  failed: number;
  active_total: number;
  recent_jobs: Array<{
    job_id: string;
    alert_id: string;
    case_id?: string | null;
    status: string;
    error?: string | null;
    enqueued_at?: string;
    completed_at?: string | null;
  }>;
}

export interface EvaluationMetric {
  run_id: string;
  timestamp: string;
  split_type: string;
  total_samples: number;
  true_positives: number;
  false_positives: number;
  true_negatives: number;
  false_negatives: number;
  precision_score: number;
  recall_score: number;
  f1_score: number;
  accuracy_score: number;
  roc_auc: number;
  confusion_matrix_json: {
    true_positives: number;
    false_positives: number;
    true_negatives: number;
    false_negatives: number;
  };
  classification_report_json: Record<string, any>;
  metrics_json?: EvaluationStages;
  dataset_name?: string;
}

export interface EvaluationStages {
  dataset: string;
  split: string;
  runtime_seconds: number;
  ground_truth: string;
  detection: {
    alerts_evaluated: number;
    alert_precision: number;
    controlled_accounts: number;
    controlled_account_coverage: number;
    by_alert_type: Record<string, { alerts: number; true_suspicious: number; precision: number }>;
  };
  filing: {
    cases_investigated: number;
    confusion: { true_positives: number; false_positives: number; false_negatives: number; true_negatives: number };
    precision: number;
    recall: number;
    f1: number;
    accuracy: number;
    risk_score_roc_auc: number;
    alert_reduction_rate: number;
    hard_negative_cases: number;
    hard_negative_false_file_rate: number;
    tier_distribution: Record<string, number>;
    avg_seconds_per_case: number;
    by_alert_type: Record<string, { cases: number; filed: number; true_suspicious: number; correct: number }>;
  };
  fact_check: {
    genuine_reports: number;
    mean_grounding_rate: number;
    genuine_reports_ready: number;
    mean_completeness_5w1h: number;
    corrupted_reports_tested: number;
    corruption_catch_rate: number;
    catch_rate_by_corruption: Record<string, number>;
  };
  ablation?: {
    dataset: string;
    split: string;
    seed: number;
    cases_per_stage: number;
    llm_provider: string;
    llm_model: string;
    ml_model_version?: string;
    runtime_seconds: number;
    stages: Array<{
      mode: string;
      label: string;
      cases_evaluated: number;
      detection_precision: number;
      detection_recall: number;
      detection_f1: number;
      filing_precision: number;
      filing_recall: number;
      filing_f1: number;
      closed_with_written_reason_rate: number;
      corrupted_claims_tested: number;
      hallucinations_caught: number;
      hallucination_catch_rate: number;
      avg_investigation_seconds: number;
      avg_llm_cost_usd: number;
      confusion?: { tp: number; fp: number; fn: number; tn: number };
    }>;
  };
}

export interface AlertStatsSummary {
  total_alerts: number;
  pending_alerts: number;
  triaged_alerts: number;
  investigating_alerts: number;
  closed_alerts: number;
  escalated_alerts: number;
  total_customers: number;
  total_transactions: number;
  fraud_transactions: number;
  total_cases_investigated: number;
  alert_type_breakdown: Record<string, number>;
  severity_breakdown: Record<string, number>;
}

export interface EntityProfile {
  customer: null | { customer_id: string; full_name: string; risk_tier: string; kyc_status: string; occupation: string; country: string; is_pep: boolean; is_sanctioned: boolean };
  accounts: Array<{ account_id: string; account_type: string; balance: number; currency: string; status: string; opened_at?: string }>;
  transactions: Array<{ txn_id: string; sender_account_id: string; receiver_account_id: string; amount: number; currency: string; txn_type: string; channel: string; timestamp?: string }>;
  transaction_count: number;
  transactions_truncated: boolean;
  alerts: Array<{ alert_id: string; entity_id: string; alert_type: string; severity: string; status: string; trigger_reason: string; created_at?: string }>;
  cases: Array<{ case_id: string; alert_id: string; status: string; risk_band: string; decision: string; created_at?: string }>;
  network: {
    nodes?: Array<{ id: string; label: string; customer_id: string; risk_tier: string; is_pep: boolean; is_sanctioned: boolean; is_target: boolean }>;
    edges?: Array<{ source: string; target: string; amount: number; count: number; txn_type: string }>;
    total_counterparties?: number; high_risk_connections_count?: number; shortest_path_to_watchlist?: string;
  };
}

// ---------------------------------------------------------------------------
// SentinelGraph DETECT & VERIFY Types
// ---------------------------------------------------------------------------

export type DetectPriorityBand = 'LOW' | 'MEDIUM' | 'HIGH';
export type DetectRuleStatus = 'MATCHED' | 'NOT_MATCHED' | 'INSUFFICIENT_EVIDENCE' | 'INSUFFICIENT_HISTORY';
export type VerifyWorkflowStatus =
  | 'OPEN'
  | 'EVIDENCE_COLLECTION'
  | 'UNDER_REVIEW'
  | 'PENDING_INFORMATION'
  | 'REVIEW_COMPLETED';
export type VerifyAssessment =
  | 'LEGITIMATE_ACTIVITY_SUPPORTED'
  | 'SUSPECTED_KNOWING_MULE_ACTIVITY'
  | 'SUSPECTED_UNWITTING_MULE_ACTIVITY'
  | 'SUSPECTED_ACCOUNT_COMPROMISE'
  | 'INSUFFICIENT_EVIDENCE';
export type VerifyCheckType =
  | 'SOURCE_OF_FUNDS'
  | 'CUSTOMER_KYC_PROFILE'
  | 'DEVICE_ACCOUNT_ACCESS'
  | 'TRANSACTION_PURPOSE'
  | 'ACCOUNT_HOLDER_INVOLVEMENT';
export type VerifyCheckStatus =
  | 'NOT_REVIEWED'
  | 'EVIDENCE_UNAVAILABLE'
  | 'EVIDENCE_SUPPORTS_EXPLANATION'
  | 'EVIDENCE_RAISES_CONCERNS'
  | 'CONFLICTING_EVIDENCE';

export interface DetectSummary {
  dataset_scope: string;
  available_scopes: string[];
  rule_config_version: string;
  score_source: string;
  evaluated_at: string | null;
  accounts_evaluated: number;
  high_priority_accounts: number;
  medium_priority_accounts: number;
  low_priority_accounts: number;
  accounts_with_insufficient_evidence: number;
  accounts_with_insufficient_history: number;
  dataset_coverage: {
    complete_covered_ist_days: number;
    earliest_covered_ist_date: string | null;
    latest_covered_ist_date: string | null;
    authoritative_complaint_links: number;
    distinct_authoritative_complaints: number;
  };
  weights: {
    complaint_convergence: number;
    rapid_outflow: number;
    frequency_spike: number;
    multi_sender_outflow: number;
  };
  priority_bands: Record<DetectPriorityBand, string>;
  is_synthetic: boolean;
  disclaimer: string;
}

export interface DetectAccountSummary {
  evaluation_id: string;
  run_id: string;
  account_id: string;
  customer_id?: string | null;
  holder_name?: string | null;
  account_type?: string | null;
  dataset_scope: string;
  rule_config_version: string;
  evaluated_at: string;
  total_score: number;
  priority_band: DetectPriorityBand;
  complaint_convergence_status: DetectRuleStatus;
  complaint_convergence_points: number;
  rapid_outflow_status: DetectRuleStatus;
  rapid_outflow_points: number;
  frequency_spike_status: DetectRuleStatus;
  frequency_spike_points: number;
  multi_sender_outflow_status: DetectRuleStatus;
  multi_sender_outflow_points: number;
  data_sufficiency: string;
  verification_status?: VerifyWorkflowStatus | null;
  verification_id?: string | null;
  verification_assessment?: VerifyAssessment | null;
  is_synthetic: boolean;
  score_source: string;
}

export interface DetectAccountDetail extends DetectAccountSummary {
  rule_results: {
    complaint_convergence: Record<string, any>;
    rapid_outflow: Record<string, any>;
    frequency_spike: Record<string, any>;
    multi_sender_outflow: Record<string, any>;
  };
  supporting_txn_ids: string[];
  supporting_complaint_ids: string[];
  registry_context: {
    flagged: boolean;
    flag_count: number;
    entries: Array<Record<string, any>>;
    detect_points_contributed: number;
    note?: string;
  };
  volume_context: {
    incoming_count: number;
    outgoing_count: number;
    total_completed_count: number;
    incoming_volume_inr: string;
    outgoing_volume_inr: string;
    total_volume_inr: string;
    detect_points_contributed: number;
    note?: string;
  };
  input_fingerprint?: string | null;
  disclaimer: string;
}

export interface VerificationEvidenceCheckItem {
  check_type: VerifyCheckType;
  status: VerifyCheckStatus;
  notes?: string | null;
  evidence_refs: string[];
  supporting_txn_ids: string[];
  structured_data: Record<string, any>;
  updated_by?: string | null;
  updated_at: string;
}

export interface VerificationHistoryEntry {
  id: number;
  action_type: string;
  previous_status?: string | null;
  new_status?: string | null;
  previous_assessment?: string | null;
  new_assessment?: string | null;
  justification?: string | null;
  details: Record<string, any>;
  actor: string;
  actor_role: string;
  timestamp: string;
}

export interface VerificationReviewSummary {
  verification_id: string;
  account_id: string;
  detect_evaluation_id: string;
  case_id?: string | null;
  dataset_scope: string;
  original_detect_score: number;
  original_detect_priority: DetectPriorityBand;
  workflow_status: VerifyWorkflowStatus;
  assessment?: VerifyAssessment | null;
  assigned_investigator?: string | null;
  linked_evidence_count: number;
  checks_reviewed_count: number;
  total_checks_count: number;
  is_synthetic: boolean;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
  completed_by?: string | null;
  assessment_source: string;
}

export interface VerificationReviewDetail extends VerificationReviewSummary {
  assessment_justification?: string | null;
  reviewer_observations?: string | null;
  limitations?: string | null;
  linked_evidence_ids: string[];
  supporting_txn_ids: string[];
  kyc_profile_assessment?: string | null;
  involvement_findings: Record<string, any>;
  detect_evaluation?: DetectAccountDetail | null;
  comparison: {
    detect_label: string;
    detect_score: number;
    detect_priority: DetectPriorityBand;
    verify_label: string;
    verify_assessment: string;
    workflow_status: VerifyWorkflowStatus;
    immutability_notice: string;
  };
  components: {
    source_of_funds: Record<string, any>;
    customer_kyc_profile: Record<string, any>;
    device_account_access: Record<string, any>;
    transaction_purpose: {
      linked_evidence: Array<Record<string, any>>;
      integrity_disclaimer: string;
    };
    account_holder_involvement: {
      findings: Record<string, any>;
      allowed_assessments: VerifyAssessment[];
      human_review_policy: string;
    };
  };
  evidence_checks: VerificationEvidenceCheckItem[];
  linked_case?: {
    case_id: string;
    title: string;
    status: string;
    priority: string;
    assigned_to?: string | null;
    tasks_count: number;
    comments_count: number;
  } | null;
  decision_history: VerificationHistoryEntry[];
}
