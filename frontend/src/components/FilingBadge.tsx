import React from 'react';
import { TIER_SHORT } from '../labels';

/** Unit21 Woblo Filing Decision Badge. */
export const FilingBadge: React.FC<{ decision?: string | null; tier?: string | null }> = ({ decision, tier }) => {
  if (decision === 'FILE_STR') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[5px] bg-[#e74a44] text-white font-mono text-[11px] font-bold uppercase whitespace-nowrap">
        <span className="h-1.5 w-1.5 rounded-full bg-white inline-block" />
        FILE STR{tier ? ` · ${TIER_SHORT[tier] ?? tier}` : ''}
      </span>
    );
  }
  if (decision === 'NO_FILE') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[5px] border border-[#15be74]/40 bg-[#15be74]/10 text-[#0d7a4a] font-mono text-[11px] font-bold uppercase whitespace-nowrap">
        <span className="h-1.5 w-1.5 rounded-full bg-[#15be74] inline-block" />
        NO STR · MEMO
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-[5px] border border-[#dedede] bg-[#ebebeb] text-[#696969] font-mono text-[11px] font-bold uppercase whitespace-nowrap">
      PENDING
    </span>
  );
};
