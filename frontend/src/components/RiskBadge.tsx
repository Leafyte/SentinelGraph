import React from 'react';
import { RiskBand } from '../types';

interface RiskBadgeProps {
  band: RiskBand | string;
  score?: number;
  size?: 'sm' | 'md' | 'lg';
}

const BAND_CONFIG: Record<string, { classes: string; dot: string }> = {
  CRITICAL: { classes: 'bg-[#fce2e8] text-[#1f5757] border-2 border-[#1f5757] shadow-brutal-sm', dot: 'bg-[#1f5757]' },
  HIGH: { classes: 'bg-[#edcbf6] text-[#1f5757] border-2 border-[#1f5757]', dot: 'bg-[#1f5757]' },
  MEDIUM: { classes: 'bg-[#d8c7fa] text-[#1f5757] border-2 border-dashed border-[#1f5757]', dot: 'bg-[#1f5757]' },
  LOW: { classes: 'bg-[#d9f4cd] text-[#1f5757] border-2 border-[#1f5757]', dot: 'bg-[#5cfbb0] border border-[#1f5757]' },
};

export const RiskBadge: React.FC<RiskBadgeProps> = ({ band, score, size = 'md' }) => {
  const normalized = (band || 'LOW').toUpperCase();
  const cfg = BAND_CONFIG[normalized] || { classes: 'bg-[#c2dcff] text-[#1f5757] border border-[#1f5757]', dot: 'bg-[#1f5757]' };

  const sizeClasses = {
    sm: 'text-[11px] px-2.5 py-0.5',
    md: 'text-xs px-3 py-0.5',
    lg: 'text-xs px-3.5 py-1',
  }[size];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-mono tabular-nums font-bold uppercase whitespace-nowrap ${cfg.classes} ${sizeClasses}`}
    >
      <span className={`h-2 w-2 rounded-full inline-block ${cfg.dot}`} aria-hidden="true" />
      <span>{normalized}</span>
      {score !== undefined && <span>({score.toFixed(1)})</span>}
    </span>
  );
};
