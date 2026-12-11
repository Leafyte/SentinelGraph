import React from 'react';

interface ConfidenceRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}

/** Crisp SVG circular progress ring for AI confidence / score. */
export const ConfidenceRing: React.FC<ConfidenceRingProps> = ({
  percent,
  size = 46,
  strokeWidth = 5,
  color = '#5cfbb0',
  label,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      title={label ? `${label}: ${clamped}%` : `${clamped}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="#ffffff"
          stroke="#c2dcff"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute font-mono text-[10px] font-bold tabular-nums text-[#1f5757]">
        {clamped}%
      </span>
    </div>
  );
};

interface RiskRadialGaugeProps {
  score: number;
  confidencePct: number;
  band?: string;
}

/** Semicircle radial risk gauge (0–100) with pastel gradient zones & deep teal pointer. */
export const RiskRadialGauge: React.FC<RiskRadialGaugeProps> = ({ score, confidencePct, band }) => {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const angleRad = Math.PI - (s / 100) * Math.PI;
  const cx = 110;
  const cy = 104;
  const r = 78;
  const nx = cx + (r - 12) * Math.cos(angleRad);
  const ny = cy - (r - 12) * Math.sin(angleRad);

  const arcPath = (startPct: number, endPct: number) => {
    const a1 = Math.PI - (startPct / 100) * Math.PI;
    const a2 = Math.PI - (endPct / 100) * Math.PI;
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy - r * Math.sin(a1);
    const x2 = cx + r * Math.cos(a2);
    const y2 = cy - r * Math.sin(a2);
    return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`;
  };

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 220 124" className="w-full max-w-[230px] h-auto">
        {/* Background track */}
        <path d={arcPath(0, 100)} fill="none" stroke="#e9eefc" strokeWidth="18" strokeLinecap="round" />
        {/* Low zone (0-34) */}
        <path d={arcPath(0, 34)} fill="none" stroke="#5cfbb0" strokeWidth="16" strokeLinecap="round" />
        {/* Medium zone (35-64) */}
        <path d={arcPath(36, 64)} fill="none" stroke="#c2cdff" strokeWidth="16" />
        {/* High zone (65-82) */}
        <path d={arcPath(66, 82)} fill="none" stroke="#edcbf6" strokeWidth="16" />
        {/* Critical zone (83-100) */}
        <path d={arcPath(84, 100)} fill="none" stroke="#fce2e8" strokeWidth="16" strokeLinecap="round" />
        {/* Outer outline */}
        <path d={arcPath(0, 100)} fill="none" stroke="#1f5757" strokeWidth="2" />

        {/* Needle */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#1f5757" strokeWidth="4" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="7" fill="#5cfbb0" stroke="#1f5757" strokeWidth="2.5" />

        {/* Score readout */}
        <text x={cx} y={cy - 22} textAnchor="middle" fill="#1f5757" fontSize="26" fontWeight="700" fontFamily="Comic Relief, sans-serif">
          {s}
        </text>
        <text x={cx} y={cy + 18} textAnchor="middle" fill="#1f5757" fontSize="9.5" fontWeight="700" fontFamily="Comic Relief, monospace">
          RISK / 100 · CONF {Math.round(confidencePct)}%
        </text>
        <text x="20" y={cy + 16} textAnchor="middle" fill="#1f5757" fontSize="9" fontFamily="Comic Relief, monospace">
          0
        </text>
        <text x="200" y={cy + 16} textAnchor="middle" fill="#1f5757" fontSize="9" fontFamily="Comic Relief, monospace">
          100
        </text>
      </svg>
      {band && (
        <span className="mt-1 px-3 py-0.5 rounded-full border-2 border-[#1f5757] bg-[#c2f6ff] font-mono text-[10px] font-bold uppercase">
          {band} RISK BAND
        </span>
      )}
    </div>
  );
};
