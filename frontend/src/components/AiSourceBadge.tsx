import React from 'react';

interface AiSourceBadgeProps {
  mode?: string | null;
  label?: string;
  inverted?: boolean;
}

/**
 * Explicitly labels the provenance of every AI output:
 * - LLM (live language model call)
 * - ML MODEL (supervised GBDT / LightGBM / Isolation Forest)
 * - FALLBACK (deterministic fallback when LLM is unavailable or mock)
 * - DETERMINISTIC (rules, ledger fact-checker, SHA-256 audit chain)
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
  const styleClass = inverted
    ? 'border-white text-white bg-transparent'
    : text === 'LLM' || text === 'ML MODEL'
      ? 'border-black bg-black text-white'
      : 'border-black bg-white text-black';

  return (
    <span
      className={`inline-flex items-center font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
        isDashed ? 'border-dashed' : 'border-solid'
      } ${styleClass}`}
      title={`Output provenance: ${text} (raw mode: ${mode || 'fallback'})`}
    >
      {text}
    </span>
  );
};
