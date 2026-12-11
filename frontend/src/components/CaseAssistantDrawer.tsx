import React, { useEffect, useState } from 'react';
import { MessageSquare, Send, X, Wrench } from 'lucide-react';
import { apiClient } from '../api/client';
import { AiSourceBadge } from './AiSourceBadge';

interface CaseAssistantDrawerProps {
  caseId: string;
  subjectAccount?: string;
  open: boolean;
  onClose: () => void;
}

const SUGGESTED_QUESTIONS = [
  'Where did the money go after the alert transactions?',
  'Are there any circular flows or round-tripping involving this account?',
  'Which other investigation cases share accounts with this case?',
  'Summarize the 45-day behavior baseline and KYC profile.',
  'What evidence supports or contradicts filing an STR?',
];

export const CaseAssistantDrawer: React.FC<CaseAssistantDrawerProps> = ({
  caseId,
  subjectAccount,
  open,
  onClose,
}) => {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !caseId) return;
    apiClient
      .getAssistantHistory(caseId, `case_${caseId}`)
      .then((rows) => setMessages(Array.isArray(rows) ? rows : []))
      .catch(() => setMessages([]));
  }, [open, caseId]);

  const ask = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    setQuestion('');
    try {
      const res = await apiClient.queryAssistant({
        question: trimmed,
        case_id: caseId,
        session_id: `case_${caseId}`,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now(),
          question: trimmed,
          answer: res.answer,
          tools_executed: res.tools_executed || [],
          supporting_txn_ids: res.supporting_txn_ids || [],
          uncertainty_notes: res.uncertainty_notes || [],
          mode: res.mode || 'fallback',
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <aside
      aria-label="Case AI Assistant"
      className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white border-l border-[#dedede] shadow-2xl flex flex-col"
    >
      {/* Header */}
      <div className="px-5 py-4 u21-dark-surface text-white flex items-center justify-between gap-2 shrink-0 border-b border-[#333333]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#46daff] shrink-0" />
            <h2 className="font-display text-sm font-bold uppercase tracking-wide truncate">
              Case AI Assistant
            </h2>
          </div>
          <p className="font-mono text-[10px] text-[#898989] mt-0.5 truncate">
            TOOL-GROUNDED · {caseId}
            {subjectAccount ? ` · ${subjectAccount}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-8 w-8 rounded-[6px] border border-[#333333] text-[#c7c7c7] flex items-center justify-center hover:border-[#46daff] hover:text-white transition-colors shrink-0"
          aria-label="Close AI Assistant"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Suggested Questions */}
      <div className="px-4 py-3 border-b border-[#dedede] bg-[#f5f5f5] shrink-0 space-y-2">
        <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#696969]">Suggested questions</div>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_QUESTIONS.map((sq) => (
            <button
              key={sq}
              type="button"
              disabled={busy}
              onClick={() => ask(sq)}
              className="text-left px-2.5 py-1 rounded-[5px] border border-[#dedede] bg-white hover:border-[#009bbe] hover:bg-[#f0fbfe] font-mono text-[10px] text-[#333333] transition-colors disabled:opacity-40"
            >
              {sq}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation Feed */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {error && (
          <div className="p-3 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
            [ERROR] {error}
          </div>
        )}

        {messages.length === 0 && !busy && (
          <div className="p-5 rounded-xl border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-xs text-center space-y-1.5">
            <p className="font-bold uppercase">Grounded tool-calling copilot</p>
            <p className="text-[#4d4d4d]">
              Ask a question about this case. Every answer executes real ledger/graph tools and cites exact
              transaction IDs. If no tool returns verified evidence, the assistant says it does not know.
            </p>
          </div>
        )}

        {messages.map((m, idx) => (
          <div key={m.id || idx} className="space-y-2">
            <div className="ml-8 p-3 rounded-xl bg-[#070707] text-white text-xs font-mono">
              {m.question}
            </div>
            <div className="mr-4 p-4 rounded-xl border border-[#dedede] bg-white shadow-sm space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold uppercase text-[#696969]">Assistant reply</span>
                <AiSourceBadge mode={m.mode} />
              </div>
              <p className="text-xs text-[#070707] leading-relaxed whitespace-pre-wrap">{m.answer}</p>

              {(m.tools_executed || []).length > 0 && (
                <div className="pt-2 border-t border-[#ebebeb] space-y-1">
                  <div className="font-mono text-[10px] font-bold uppercase text-[#696969] flex items-center gap-1">
                    <Wrench className="h-3 w-3 text-[#009bbe]" /> Tools executed ({m.tools_executed.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {m.tools_executed.map((t: any, i: number) => (
                      <span
                        key={i}
                        className="font-mono text-[10px] px-2 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]"
                      >
                        {typeof t === 'string' ? t : t.tool || t.name || 'tool'}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(m.supporting_txn_ids || []).length > 0 && (
                <div className="pt-2 border-t border-[#ebebeb] space-y-1">
                  <div className="font-mono text-[10px] font-bold uppercase text-[#696969]">
                    Cited transactions ({m.supporting_txn_ids.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {m.supporting_txn_ids.slice(0, 12).map((tx: string) => (
                      <span
                        key={tx}
                        className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-[5px] bg-[#070707] text-white"
                      >
                        {tx}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(m.uncertainty_notes || []).length > 0 && (
                <div className="pt-2 border-t border-[#ebebeb] space-y-1">
                  <div className="font-mono text-[10px] font-bold uppercase text-[#854d0e]">Uncertainty notes</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-mono text-[#696969]">
                    {m.uncertainty_notes.map((u: string, i: number) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}

        {busy && (
          <div className="p-3 rounded-xl border border-[#b1f8ff] bg-[#f0fbfe] text-[#005870] font-mono text-xs animate-pulse">
            Running ledger &amp; graph tools…
          </div>
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="p-4 border-t border-[#dedede] bg-white flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about transactions, cycles, KYC…"
          disabled={busy}
          className="flex-1 px-3.5 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:outline-none focus:border-[#009bbe]"
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="h-9 w-9 rounded-[6px] bg-[#009bbe] text-white flex items-center justify-center hover:bg-[#007795] transition-colors disabled:opacity-40 shrink-0"
          aria-label="Send question"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </aside>
  );
};
