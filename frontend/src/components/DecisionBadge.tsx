import React from 'react';
import { DecisionPolicy } from '../types';

interface DecisionBadgeProps {
  decision: DecisionPolicy | string;
  size?: 'sm' | 'md' | 'lg';
}

const CONFIG: Record<string, { style: string; label: string }> = {
  ALLOW: {
    style: 'bg-[#c2ffe1] text-[#1f5757] border-2 border-[#1f5757]',
    label: 'ALLOW',
  },
  REVIEW: {
    style: 'bg-[#d8c7fa] text-[#1f5757] border-2 border-dashed border-[#1f5757]',
    label: 'MANUAL REVIEW',
  },
  BLOCK: {
    style: 'bg-[#fce2e8] text-[#1f5757] border-2 border-[#1f5757] shadow-brutal-sm',
    label: 'BLOCK / FREEZE',
  },
};

export const DecisionBadge: React.FC<DecisionBadgeProps> = ({ decision, size = 'md' }) => {
  const normalized = (decision || 'ALLOW').toUpperCase();
  const entry = CONFIG[normalized] || {
    style: 'bg-[#c2dcff] text-[#1f5757] border-2 border-[#1f5757]',
    label: normalized,
  };

  const sizeClasses = {
    sm: 'text-[11px] px-3 py-0.5',
    md: 'text-xs px-3.5 py-1',
    lg: 'text-xs px-4 py-1.5',
  }[size];

  return (
    <span className={`inline-flex items-center rounded-full font-mono font-bold uppercase ${entry.style} ${sizeClasses}`}>
      {entry.label}
    </span>
  );
};
