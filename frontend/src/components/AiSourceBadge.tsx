import React from 'react';

interface AiSourceBadgeProps {
  mode?: string | null;
  label?: string;
  inverted?: boolean;
}

/**
 * Unit21 Woblo AI Provenance Badge:
 * - LLM           -> Unit21 Cyan (#009bbe / #b1f8ff)
 * - ML MODEL      -> Deep Navy (#102e44) + #46daff
 * - FACT CHECKER  -> Emerald (#15be74)
 * - FALLBACK      -> Warm Cream (#fff4ce) + neutral ink
 */
export const AiSourceBadge: React.FC<AiSourceBadgeProps> = ({ mode, label, inverted = false }) => {
  const m = (mode || 'fallback').toLowerCase();
  let text = label;
  if (!text) {
    if (m === 'llm' || m === 'cached' || m === 'groq' || m === 'anthropic' || m === 'openai_compatible' || m === 'live_groq') {
      text = 'LLM';
    } else if (m.includes('ml')) {
      text = 'ML MODEL';
    } else if (m === 'deterministic' || m === 'fact_checker' || m === 'rules') {
      text = 'DETERMINISTIC';
    } else {
      text = 'FALLBACK';
    }
  }

  const colorMap: Record<string, string> = {
    LLM: 'bg-[#009bbe] text-white border-[#007795]',
    'ML MODEL': 'bg-[#102e44] text-[#46daff] border-[#102e44]',
    'FACT CHECKER': 'bg-[#15be74]/15 text-[#0d7a4a] border-[#15be74]/40',
    DETERMINISTIC: 'bg-[#15be74]/15 text-[#0d7a4a] border-[#15be74]/40',
    FALLBACK: 'bg-[#fff4ce] text-[#696969] border-[#ffe071]',
  };

  const styleClass = inverted
    ? text === 'LLM'
      ? 'bg-[#009bbe] text-white border-[#46daff]'
      : 'bg-[#1b1b1b] text-[#46daff] border-[#333333]'
    : colorMap[text] || 'bg-[#ebebeb] text-[#4d4d4d] border-[#dedede]';

  return (
    <span
      className={`inline-flex items-center font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-[5px] border ${styleClass}`}
      title={`Output provenance: ${text} (raw mode: ${mode || 'fallback'})`}
    >
      {text}
    </span>
  );
};
