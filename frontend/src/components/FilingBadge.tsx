import React from 'react';
import { TIER_SHORT } from '../labels';

/** Pastel + deep teal neo-brutalist filing recommendation pill badge. */
export const FilingBadge: React.FC<{ decision?: string | null; tier?: string | null }> = ({ decision, tier }) => {
  if (decision === 'FILE_STR') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#1f5757] text-[#fce2e8] font-mono text-[11px] font-bold uppercase whitespace-nowrap">
        <span className="h-2 w-2 rounded-full bg-[#5cfbb0] inline-block" />
        FILE STR{tier ? ` · ${TIER_SHORT[tier] ?? tier}` : ''}
      </span>
    );
  }
  if (decision === 'NO_FILE') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#d9f4cd] text-[#1f5757] font-mono text-[11px] font-bold uppercase whitespace-nowrap">
        <span className="h-2 w-2 rounded-full border-2 border-[#1f5757] bg-[#5cfbb0] inline-block" />
        NO STR · MEMO
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-3 py-0.5 rounded-full border-2 border-dashed border-[#1f5757] bg-[#e2cbf6] text-[#1f5757] font-mono text-[11px] font-bold uppercase whitespace-nowrap">
      PENDING
    </span>
  );
};
