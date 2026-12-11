import React from 'react';
import { DetectPriorityBand, DetectRuleStatus } from '../types';

/** Distinct DETECT Priority Badge (LOW 0-34, MEDIUM 35-64, HIGH 65-100) — never conflated with AML RiskBadge. */
export const DetectPriorityBadge: React.FC<{
  priority: DetectPriorityBand | string;
  score?: number;
  size?: 'sm' | 'md';
}> = ({ priority, score, size = 'md' }) => {
  const norm = (priority || 'LOW').toUpperCase();
  const styles: Record<string, { cls: string; dot: string }> = {
    HIGH: { cls: 'bg-black text-white border-2 border-black shadow-[2px_2px_0px_#000]', dot: 'bg-white' },
    MEDIUM: { cls: 'bg-white text-black border-2 border-black bw-dots', dot: 'bg-black' },
    LOW: { cls: 'bg-white text-black border-2 border-dashed border-black', dot: 'border-2 border-black bg-white' },
  };
  const s = styles[norm] || styles.LOW;
  const pad = size === 'sm' ? 'text-[10px] px-2.5 py-0.5' : 'text-xs px-3 py-1';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-mono font-bold uppercase whitespace-nowrap ${s.cls} ${pad}`}>
      <span className={`h-2 w-2 rounded-full inline-block ${s.dot}`} aria-hidden="true" />
      <span>{norm}</span>
      {score !== undefined && <span className="tabular-nums">({score}/100)</span>}
    </span>
  );
};

export const DetectRuleStatusPill: React.FC<{ status: DetectRuleStatus | string; points?: number }> = ({
  status,
  points,
}) => {
  const norm = (status || 'NOT_MATCHED').toUpperCase();
  const map: Record<string, { label: string; cls: string }> = {
    MATCHED: { label: 'MATCHED', cls: 'bg-black text-white border-2 border-black' },
    NOT_MATCHED: { label: 'NOT MATCHED', cls: 'bg-white text-black border border-black' },
    INSUFFICIENT_EVIDENCE: { label: 'INSUFF. EVIDENCE', cls: 'bg-white text-black border-2 border-dashed border-black' },
    INSUFFICIENT_HISTORY: { label: 'INSUFF. HISTORY', cls: 'bg-white text-black border-2 border-dashed border-black' },
  };
  const cfg = map[norm] || map.NOT_MATCHED;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap ${cfg.cls}`}>
      <span>{cfg.label}</span>
      {points !== undefined && <span className="tabular-nums">· +{points}</span>}
    </span>
  );
};

export const VerifyAssessmentBadge: React.FC<{ assessment?: string | null }> = ({ assessment }) => {
  if (!assessment || assessment === 'PENDING_ASSESSMENT') {
    return (
      <span className="inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase border border-dashed border-black bg-white text-black">
        PENDING ASSESSMENT
      </span>
    );
  }
  const map: Record<string, { label: string; cls: string }> = {
    LEGITIMATE_ACTIVITY_SUPPORTED: { label: 'Legitimate Activity Supported', cls: 'bg-white text-black border-2 border-black' },
    SUSPECTED_KNOWING_MULE_ACTIVITY: { label: 'Suspected Knowing Mule', cls: 'bg-black text-white border-2 border-black' },
    SUSPECTED_UNWITTING_MULE_ACTIVITY: { label: 'Suspected Unwitting Mule', cls: 'bg-white text-black border-2 border-black shadow-[2px_2px_0px_#000]' },
    SUSPECTED_ACCOUNT_COMPROMISE: { label: 'Suspected Account Compromise', cls: 'bg-white text-black border-2 border-black bw-hatch' },
    INSUFFICIENT_EVIDENCE: { label: 'Insufficient Evidence', cls: 'bg-white text-black border-2 border-dashed border-black' },
  };
  const cfg = map[assessment] || { label: assessment.replace(/_/g, ' '), cls: 'bg-white text-black border border-black' };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
};
