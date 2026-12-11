import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { AgentStep } from '../types';

interface AgentTrailCardProps {
  step: AgentStep;
  stepIndex: number;
}

export const AgentTrailCard: React.FC<AgentTrailCardProps> = ({ step, stepIndex }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border-b border-[#ebebeb] last:border-b-0 bg-white">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full text-left px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-[#f5f5f5]/70 transition-colors group"
        aria-expanded={expanded}
      >
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 h-6 w-6 rounded-[6px] border border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d] flex items-center justify-center shrink-0 group-hover:border-[#009bbe] group-hover:text-[#007795]">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
          <span className="font-mono text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-[5px] bg-[#070707] text-white shrink-0 mt-0.5">
            {String(stepIndex + 1).padStart(2, '0')}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-bold text-[#070707]">{step.agent_name}</span>
              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]">
                {step.action}
              </span>
            </div>
            <p className="text-xs text-[#696969] mt-1 leading-relaxed">{step.summary}</p>
          </div>
        </div>

        <div className="shrink-0 pt-0.5">
          <span className="text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#4d4d4d]">
            {step.duration_ms} ms
          </span>
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-4 pl-14 bg-[#f5f5f5]/40 border-t border-[#ebebeb]">
          <div className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#696969]">
            <span>TIMESTAMP: {step.timestamp}</span>
            <span className="px-2 py-0.5 rounded-[5px] bg-[#15be74]/15 text-[#0d7a4a] font-bold">
              STATUS: {step.status}
            </span>
          </div>
          <pre className="p-4 bg-[#070707] text-[#f5f5f5] rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed">
            {JSON.stringify(step.details, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};
