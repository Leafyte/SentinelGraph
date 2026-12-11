import React from 'react';

interface ConfidenceRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}

/** Unit21 clean circular SVG progress ring for AI confidence / score. */
export const ConfidenceRing: React.FC<ConfidenceRingProps> = ({
  percent,
  size = 44,
  strokeWidth = 4.5,
  color = '#009bbe',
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
          stroke="#ebebeb"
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
      <span className="absolute font-mono text-[10px] font-bold tabular-nums text-[#070707]">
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

/** Unit21 Semicircle radial risk gauge (0–100) using Emerald -> Gold -> Coral -> Primary Red. */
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
        <path d={arcPath(0, 100)} fill="none" stroke="#ebebeb" strokeWidth="14" strokeLinecap="round" />
        <path d={arcPath(0, 34)} fill="none" stroke="#15be74" strokeWidth="14" strokeLinecap="round" />
        <path d={arcPath(36, 64)} fill="none" stroke="#ffe071" strokeWidth="14" />
        <path d={arcPath(66, 82)} fill="none" stroke="#ff6158" strokeWidth="14" />
        <path d={arcPath(84, 100)} fill="none" stroke="#e74a44" strokeWidth="14" strokeLinecap="round" />

        {/* Needle */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#070707" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r="6.5" fill="#009bbe" stroke="#070707" strokeWidth="2" />

        {/* Readout */}
        <text x={cx} y={cy - 22} textAnchor="middle" fill="#070707" fontSize="28" fontWeight="700" fontFamily="DM Sans, sans-serif">
          {s}
        </text>
        <text x={cx} y={cy + 18} textAnchor="middle" fill="#696969" fontSize="9" fontWeight="700" fontFamily="Space Mono, monospace">
          RISK / 100 · CONF {Math.round(confidencePct)}%
        </text>
        <text x="20" y={cy + 16} textAnchor="middle" fill="#898989" fontSize="9" fontFamily="Space Mono, monospace">
          0
        </text>
        <text x="200" y={cy + 16} textAnchor="middle" fill="#898989" fontSize="9" fontFamily="Space Mono, monospace">
          100
        </text>
      </svg>
      {band && (
        <span className="mt-1 px-2.5 py-0.5 rounded-[5px] border border-[#dedede] bg-[#f5f5f5] text-[#070707] font-mono text-[10px] font-bold uppercase">
          {band} RISK BAND
        </span>
      )}
    </div>
  );
};
