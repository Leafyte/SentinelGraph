import React from 'react';

interface AiSourceBadgeProps {
  mode?: string | null;
  label?: string;
  inverted?: boolean;
}

/**
 * Explicitly labels the provenance of every AI output with semantic pastel colors:
 * - LLM          -> neo-mint (#5cfbb0)
 * - ML MODEL     -> periwinkle (#c2cdff)
 * - DETERMINISTIC -> ice aqua (#c2f6ff)
 * - FALLBACK     -> orchid (#edcbf6)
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

  const isDashed = text === 'FALLBACK';
  const colorMap: Record<string, string> = {
    LLM: 'bg-[#5cfbb0] text-[#1f5757] border-[#1f5757]',
    'ML MODEL': 'bg-[#c2cdff] text-[#1f5757] border-[#1f5757]',
    'FACT CHECKER': 'bg-[#c2f6ff] text-[#1f5757] border-[#1f5757]',
    DETERMINISTIC: 'bg-[#c2f6ff] text-[#1f5757] border-[#1f5757]',
    FALLBACK: 'bg-[#edcbf6] text-[#1f5757] border-[#1f5757]',
  };

  const styleClass = inverted
    ? text === 'LLM'
      ? 'bg-[#5cfbb0] text-[#1f5757] border-[#5cfbb0]'
      : 'bg-[#c2f6ff] text-[#1f5757] border-[#c2f6ff]'
    : colorMap[text] || 'bg-[#d8c7fa] text-[#1f5757] border-[#1f5757]';

  return (
    <span
      className={`inline-flex items-center font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border-2 ${
        isDashed ? 'border-dashed' : 'border-solid'
      } ${styleClass}`}
      title={`Output provenance: ${text} (raw mode: ${mode || 'fallback'})`}
    >
      {text}
    </span>
  );
};
