import React from 'react';
import { DetectPriorityBand, DetectRuleStatus } from '../types';

/** Unit21 Woblo DETECT Priority Badge (LOW 0-34, MEDIUM 35-64, HIGH 65-100). */
export const DetectPriorityBadge: React.FC<{
  priority: DetectPriorityBand | string;
  score?: number;
  size?: 'sm' | 'md';
}> = ({ priority, score, size = 'md' }) => {
  const norm = (priority || 'LOW').toUpperCase();
  const styles: Record<string, { cls: string; dot: string }> = {
    HIGH: { cls: 'bg-[#e74a44] text-white border border-[#ba2c2a]', dot: 'bg-white' },
    MEDIUM: { cls: 'bg-[#fff4ce] text-[#854d0e] border border-[#ffe071]', dot: 'bg-[#f59e0b]' },
    LOW: { cls: 'bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/40', dot: 'bg-[#15be74]' },
  };
  const s = styles[norm] || styles.LOW;
  const pad = size === 'sm' ? 'text-[10px] px-2 py-0.5' : 'text-xs px-2.5 py-0.5';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-[5px] font-mono font-bold uppercase whitespace-nowrap ${s.cls} ${pad}`}>
      <span className={`h-1.5 w-1.5 rounded-full inline-block ${s.dot}`} aria-hidden="true" />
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
    MATCHED: { label: 'MATCHED', cls: 'bg-[#e74a44] text-white border border-[#ba2c2a]' },
    NOT_MATCHED: { label: 'NOT MATCHED', cls: 'bg-[#f5f5f5] text-[#696969] border border-[#dedede]' },
    INSUFFICIENT_EVIDENCE: { label: 'INSUFF. EVIDENCE', cls: 'bg-[#fff4ce] text-[#854d0e] border border-[#ffe071]' },
    INSUFFICIENT_HISTORY: { label: 'INSUFF. HISTORY', cls: 'bg-[#fff4ce] text-[#854d0e] border border-[#ffe071]' },
  };
  const cfg = map[norm] || map.NOT_MATCHED;
  return (
    <span className={`inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap ${cfg.cls}`}>
      <span>{cfg.label}</span>
      {points !== undefined && <span className="tabular-nums">· +{points}</span>}
    </span>
  );
};

export const VerifyAssessmentBadge: React.FC<{ assessment?: string | null }> = ({ assessment }) => {
  if (!assessment || assessment === 'PENDING_ASSESSMENT') {
    return (
      <span className="inline-flex items-center rounded-[5px] px-2 py-0.5 font-mono text-[10px] font-bold uppercase border border-[#dedede] bg-[#ebebeb] text-[#696969]">
        PENDING ASSESSMENT
      </span>
    );
  }
  const map: Record<string, { label: string; cls: string }> = {
    LEGITIMATE_ACTIVITY_SUPPORTED: { label: 'Legitimate Activity', cls: 'bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/40' },
    SUSPECTED_KNOWING_MULE_ACTIVITY: { label: 'Suspected Knowing Mule', cls: 'bg-[#e74a44] text-white border border-[#ba2c2a]' },
    SUSPECTED_UNWITTING_MULE_ACTIVITY: { label: 'Suspected Unwitting Mule', cls: 'bg-[#ffece8] text-[#ba2c2a] border border-[#ffccc4]' },
    SUSPECTED_ACCOUNT_COMPROMISE: { label: 'Suspected Compromise', cls: 'bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]' },
    INSUFFICIENT_EVIDENCE: { label: 'Insufficient Evidence', cls: 'bg-[#fff4ce] text-[#854d0e] border border-[#ffe071]' },
  };
  const cfg = map[assessment] || { label: assessment.replace(/_/g, ' '), cls: 'bg-[#f5f5f5] text-[#4d4d4d] border border-[#dedede]' };
  return (
    <span className={`inline-flex items-center rounded-[5px] px-2 py-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
};
