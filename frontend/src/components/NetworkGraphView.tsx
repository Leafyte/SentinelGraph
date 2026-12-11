import React, { useMemo, useState } from 'react';

interface GraphNode {
  id: string;
  label: string;
  customer_id: string;
  risk_tier: string;
  is_pep: boolean;
  is_sanctioned: boolean;
  is_target: boolean;
}
interface GraphEdge {
  source: string;
  target: string;
  amount: number;
  count: number;
  txn_type: string;
}

interface NetworkGraphViewProps {
  graphData: {
    nodes?: GraphNode[];
    edges?: GraphEdge[];
    total_counterparties?: number;
    high_risk_connections_count?: number;
    shortest_path_to_watchlist?: string;
    has_cycles?: boolean;
    display_note?: string;
  };
}

const W = 900;
const H = 500;
const CX = W / 2;
const CY = H / 2;
const inr = (x: number) => `₹${Math.round(x).toLocaleString('en-IN')}`;

/**
 * Pure Black & White Rounded Neo-Brutalist Radial Money-Flow Diagram.
 */
export const NetworkGraphView: React.FC<NetworkGraphViewProps> = ({ graphData }) => {
  const nodes = graphData.nodes || [];
  const edges = graphData.edges || [];
  const [hover, setHover] = useState<string | null>(null);

  const layout = useMemo(() => {
    const target = nodes.find((n) => n.is_target) ?? nodes[0];
    if (!target) return null;
    const touches = (e: GraphEdge, id: string) => e.source === id || e.target === id;
    const directIds = new Set(
      edges.filter((e) => touches(e, target.id)).map((e) => (e.source === target.id ? e.target : e.source)),
    );
    const direct = nodes.filter((n) => directIds.has(n.id));
    const outer = nodes.filter((n) => n.id !== target.id && !directIds.has(n.id));

    const pos: Record<string, { x: number; y: number; angle: number }> = {
      [target.id]: { x: CX, y: CY, angle: 0 },
    };
    const r1 = Math.min(W, H) * 0.27;
    const r2 = Math.min(W, H) * 0.44;
    direct.forEach((n, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, direct.length) - Math.PI / 2;
      pos[n.id] = { x: CX + r1 * Math.cos(a) * 1.42, y: CY + r1 * Math.sin(a), angle: a };
    });

    const byParent: Record<string, GraphNode[]> = {};
    outer.forEach((n) => {
      const parent = edges.find((e) => touches(e, n.id) && (directIds.has(e.source) || directIds.has(e.target)));
      const pid = parent ? (directIds.has(parent.source) ? parent.source : parent.target) : '__none__';
      (byParent[pid] ??= []).push(n);
    });
    Object.entries(byParent).forEach(([pid, kids]) => {
      const base = pos[pid]?.angle ?? 0;
      kids.forEach((n, k) => {
        const a = base + (k - (kids.length - 1) / 2) * 0.16;
        pos[n.id] = { x: CX + r2 * Math.cos(a) * 1.42, y: CY + r2 * Math.sin(a), angle: a };
      });
    });

    const maxAmt = Math.max(1, ...edges.map((e) => e.amount));
    const nodeById = Object.fromEntries(nodes.map((n) => [n.id, n]));
    return { target, pos, maxAmt, nodeById };
  }, [nodes, edges]);

  if (!layout) {
    return (
      <div className="p-6 text-center font-mono text-xs border-2 border-dashed border-black rounded-2xl bg-white">
        NO NETWORK GRAPH DATA AVAILABLE FOR THIS ACCOUNT.
      </div>
    );
  }

  const { target, pos, maxAmt, nodeById } = layout;
  const active = (e: GraphEdge) => !hover || e.source === hover || e.target === hover;

  const focusedNode = hover ? nodeById[hover] : null;
  const focusedIn = focusedNode
    ? edges.filter((e) => e.target === focusedNode.id).reduce((s, e) => s + e.amount, 0)
    : 0;
  const focusedOut = focusedNode
    ? edges.filter((e) => e.source === focusedNode.id).reduce((s, e) => s + e.amount, 0)
    : 0;

  return (
    <div className="space-y-3">
      {/* Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="px-3.5 py-2 rounded-lg border border-[#dedede] bg-[#f5f5f5]">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">2-hop nodes</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#070707]">
            {graphData.total_counterparties ?? Math.max(0, nodes.length - 1)}
          </div>
        </div>
        <div className="px-3.5 py-2 rounded-lg border border-[#ffccc4] bg-[#ffece8]">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#ba2c2a]">High-risk links</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#920d13]">
            {graphData.high_risk_connections_count ?? 0}
          </div>
        </div>
        <div className={`px-3.5 py-2 rounded-lg border ${graphData.has_cycles ? 'border-[#ffccc4] bg-[#ffece8]' : 'border-[#15be74]/40 bg-[#15be74]/10'}`}>
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">Round trip</div>
          <div className={`text-sm font-mono font-bold uppercase mt-0.5 ${graphData.has_cycles ? 'text-[#e74a44]' : 'text-[#0d7a4a]'}`}>
            {graphData.has_cycles ? '[!] DETECTED' : 'NONE'}
          </div>
        </div>
        <div className="px-3.5 py-2 rounded-lg border border-[#b1f8ff] bg-[#f0fbfe] min-w-0">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#005870]">Watchlist</div>
          <div className="text-xs font-mono font-bold truncate mt-1 text-[#070707]" title={graphData.shortest_path_to_watchlist}>
            {graphData.shortest_path_to_watchlist ?? 'NONE'}
          </div>
        </div>
      </div>

      {/* Unit21 Clean Graph Canvas */}
      <div className="border border-[#dedede] rounded-xl bg-white overflow-hidden">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Money-flow network around the investigated account"
        >
          <defs>
            <marker
              id="bw-arrow"
              viewBox="0 0 10 10"
              refX="10"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              markerUnits="userSpaceOnUse"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#102e44" />
            </marker>
          </defs>

          <ellipse
            cx={CX}
            cy={CY}
            rx={Math.min(W, H) * 0.27 * 1.42}
            ry={Math.min(W, H) * 0.27}
            fill="none"
            stroke="#c7c7c7"
            strokeOpacity={0.6}
            strokeDasharray="4 4"
          />
          <ellipse
            cx={CX}
            cy={CY}
            rx={Math.min(W, H) * 0.44 * 1.42}
            ry={Math.min(W, H) * 0.44}
            fill="none"
            stroke="#dedede"
            strokeOpacity={0.8}
            strokeDasharray="4 4"
          />

          {edges.map((e, i) => {
            const a = pos[e.source];
            const b = pos[e.target];
            if (!a || !b) return null;
            const width = 1.2 + 3.2 * Math.sqrt(e.amount / maxAmt);
            const isTargetEdge = e.source === target.id || e.target === target.id;
            const isHighlighted = active(e);
            const isOutbound = e.source === target.id;
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={isOutbound ? '#e74a44' : '#009bbe'}
                strokeWidth={width}
                strokeLinecap="round"
                strokeDasharray={isTargetEdge ? undefined : '4 4'}
                strokeOpacity={isHighlighted ? (isTargetEdge ? 0.85 : 0.45) : 0.08}
                markerEnd="url(#bw-arrow)"
              >
                <title>{`${e.source} → ${e.target}: ${inr(e.amount)} (${e.count} txn)`}</title>
              </line>
            );
          })}

          {nodes.map((n) => {
            const p = pos[n.id];
            if (!p) return null;
            const isConnected =
              !hover ||
              hover === n.id ||
              edges.some(
                (e) =>
                  (e.source === hover && e.target === n.id) || (e.target === hover && e.source === n.id),
              );
            const isHighRisk = n.is_sanctioned || n.risk_tier === 'HIGH';

            return (
              <g
                key={n.id}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                className="cursor-pointer"
                opacity={isConnected ? 1 : 0.16}
              >
                {n.is_target ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={18} fill="#ffece8" stroke="#e74a44" strokeWidth={2.5} />
                    <circle cx={p.x} cy={p.y} r={10} fill="#e74a44" />
                  </>
                ) : isHighRisk ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={10} fill="#ff6158" stroke="#070707" strokeWidth={2} />
                    <circle cx={p.x} cy={p.y} r={3} fill="#ffffff" />
                  </>
                ) : n.is_pep ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={9.5} fill="#ffe071" stroke="#070707" strokeWidth={2} strokeDasharray="3 2" />
                    <circle cx={p.x} cy={p.y} r={3} fill="#070707" />
                  </>
                ) : (
                  <circle cx={p.x} cy={p.y} r={7.5} fill="#46daff" stroke="#102e44" strokeWidth={1.8} />
                )}

                {(n.is_target || hover === n.id) && (
                  <text
                    x={p.x}
                    y={p.y - (n.is_target ? 23 : 15)}
                    textAnchor="middle"
                    fontSize={n.is_target ? 12 : 11}
                    fontFamily="'DM Sans', sans-serif"
                    fill="#070707"
                    fontWeight={700}
                  >
                    {n.is_target ? `${n.label} (SUBJECT)` : `${n.label} · ${n.id}`}
                  </text>
                )}
                <title>{`${n.label} (${n.id}) · Risk: ${n.risk_tier}${n.is_pep ? ' · PEP' : ''}${n.is_sanctioned ? ' · SANCTIONED' : ''}`}</title>
              </g>
            );
          })}
        </svg>

        {/* Legend / Hovered Inspector Bar */}
        <div className="px-4 py-2 border-t border-[#dedede] bg-[#f5f5f5] font-mono text-[10px] flex flex-wrap items-center justify-between gap-2">
          {focusedNode ? (
            <div className="flex flex-wrap items-center gap-2 font-bold">
              <span className="bg-[#070707] text-white px-2.5 py-0.5 rounded">{focusedNode.label}</span>
              <span className="border border-[#dedede] bg-white px-2 py-0.5 rounded">{focusedNode.id}</span>
              <span className="px-2 py-0.5 rounded bg-[#15be74]/15 text-[#0d7a4a]">IN {inr(focusedIn)}</span>
              <span className="px-2 py-0.5 rounded bg-[#ffece8] text-[#ba2c2a]">OUT {inr(focusedOut)}</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 font-bold text-[#4d4d4d]">
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#e74a44] inline-block" /> SUBJECT</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#46daff] border border-[#102e44] inline-block" /> PEER</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#ff6158] border border-[#070707] inline-block" /> HIGH RISK</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#ffe071] border border-[#070707] inline-block" /> PEP</span>
            </div>
          )}
          {graphData.display_note && <span className="text-[10px] text-[#898989]">{graphData.display_note}</span>}
        </div>
      </div>
    </div>
  );
};
