import React from 'react';
import { DecisionPolicy } from '../types';

interface DecisionBadgeProps {
  decision: DecisionPolicy | string;
  size?: 'sm' | 'md' | 'lg';
}

const CONFIG: Record<string, { style: string; label: string }> = {
  ALLOW: {
    style: 'bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/40',
    label: 'ALLOW',
  },
  REVIEW: {
    style: 'bg-[#fff4ce] text-[#854d0e] border border-[#ffe071]',
    label: 'MANUAL REVIEW',
  },
  BLOCK: {
    style: 'bg-[#e74a44] text-white border border-[#ba2c2a]',
    label: 'BLOCK / FREEZE',
  },
};

export const DecisionBadge: React.FC<DecisionBadgeProps> = ({ decision, size = 'md' }) => {
  const normalized = (decision || 'ALLOW').toUpperCase();
  const entry = CONFIG[normalized] || {
    style: 'bg-[#ebebeb] text-[#4d4d4d] border border-[#dedede]',
    label: normalized,
  };

  const sizeClasses = {
    sm: 'text-[11px] px-2.5 py-0.5',
    md: 'text-xs px-3 py-0.5',
    lg: 'text-xs px-3.5 py-1',
  }[size];

  return (
    <span className={`inline-flex items-center rounded-[5px] font-mono font-bold uppercase ${entry.style} ${sizeClasses}`}>
      {entry.label}
    </span>
  );
};
