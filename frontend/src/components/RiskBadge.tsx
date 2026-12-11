import React from 'react';
import { RiskBand } from '../types';

interface RiskBadgeProps {
  band: RiskBand | string;
  score?: number;
  size?: 'sm' | 'md' | 'lg';
}

const BAND_CONFIG: Record<string, { classes: string; dot: string }> = {
  CRITICAL: { classes: 'bg-[#ffece8] text-[#ba2c2a] border border-[#ffccc4]', dot: 'bg-[#e74a44]' },
  HIGH: { classes: 'bg-[#ffdfd9] text-[#920d13] border border-[#ffa99e]', dot: 'bg-[#ff6158]' },
  MEDIUM: { classes: 'bg-[#fff4ce] text-[#854d0e] border border-[#ffe071]', dot: 'bg-[#f59e0b]' },
  LOW: { classes: 'bg-[#15be74]/15 text-[#0d7a4a] border border-[#15be74]/40', dot: 'bg-[#15be74]' },
};

export const RiskBadge: React.FC<RiskBadgeProps> = ({ band, score, size = 'md' }) => {
  const normalized = (band || 'LOW').toUpperCase();
  const cfg = BAND_CONFIG[normalized] || { classes: 'bg-[#ebebeb] text-[#4d4d4d] border border-[#dedede]', dot: 'bg-[#898989]' };

  const sizeClasses = {
    sm: 'text-[11px] px-2 py-0.5',
    md: 'text-xs px-2.5 py-0.5',
    lg: 'text-xs px-3 py-1',
  }[size];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] font-mono tabular-nums font-bold uppercase whitespace-nowrap ${cfg.classes} ${sizeClasses}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full inline-block ${cfg.dot}`} aria-hidden="true" />
      <span>{normalized}</span>
      {score !== undefined && <span>({score.toFixed(1)})</span>}
    </span>
  );
};
