import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiClient } from '../api/client';
import { getAnalystAuditId } from '../auth/demoAuth';

interface FeedbackModalProps {
  caseId: string;
  /** The system's recommendation: FILE_STR or NO_FILE. */
  filingDecision?: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}

type Choice = 'REVERSE' | 'FACT_ERROR';

/** The analyst disagrees with the recommendation. Every choice is written to the hash-chained audit trail. */
export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  caseId,
  filingDecision,
  isOpen,
  onClose,
  onSubmitted,
}) => {
  const [choice, setChoice] = useState<Choice>('REVERSE');
  const [notes, setNotes] = useState('');
  const [name, setName] = useState(() => getAnalystAuditId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setChoice('REVERSE');
      setNotes('');
      setName(getAnalystAuditId());
      setError(null);
    }
  }, [isOpen, caseId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isStr = filingDecision === 'FILE_STR';
  const reverseLabel = isStr
    ? 'DO NOT FILE — OVERRIDE TO CLOSE WITH MEMO'
    : 'FILE STR — OVERRIDE TO ESCALATE FOR FILING';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNotes = notes.trim();
    const trimmedName = name.trim();
    if (!trimmedNotes || !trimmedName) return;

    setSubmitting(true);
    setError(null);
    try {
      await apiClient.submitFeedback(caseId, {
        feedback_type: choice === 'REVERSE' ? 'OVERRIDE' : 'DISAGREE',
        adjusted_decision: choice === 'REVERSE' ? (isStr ? 'NO_FILE' : 'FILE_STR') : undefined,
        notes: trimmedNotes,
        investigator_id: trimmedName,
      });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const option = (value: Choice, title: string, hint: string) => {
    const active = choice === value;
    return (
      <label
        className={`flex gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-colors ${
          active
            ? 'border-[#e74a44] bg-[#ffece8]/60 text-[#070707]'
            : 'border-[#dedede] bg-white text-[#4d4d4d] hover:border-[#009bbe]'
        }`}
      >
        <input
          type="radio"
          name="choice"
          checked={active}
          onChange={() => setChoice(value)}
          className="mt-1 accent-[#e74a44]"
        />
        <span>
          <span className="block font-mono text-xs font-bold uppercase text-[#070707]">{title}</span>
          <span className="block text-xs mt-0.5 text-[#696969]">{hint}</span>
        </span>
      </label>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-[#dedede] rounded-2xl max-w-lg w-full shadow-xl overflow-hidden">
        <div className="flex items-start justify-between px-6 py-4 u21-dark-surface text-white">
          <div>
            <h3 id="feedback-modal-title" className="font-display text-base font-bold uppercase tracking-wide">
              Record Disagreement
            </h3>
            <p className="font-mono text-[11px] text-white/70 mt-0.5">
              Appended to SHA-256 audit chain for {caseId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-[6px] text-white/80 border border-white/25 flex items-center justify-center hover:bg-white/10 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="px-4 py-2.5 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
              [NOT SAVED] {error}
            </div>
          )}

          <div className="space-y-2.5">
            {option('REVERSE', reverseLabel, 'Updates the case outcome to your decision.')}
            {option(
              'FACT_ERROR',
              'A CITED FACT IS WRONG OR INCOMPLETE',
              'Keeps the decision open and logs what needs correction.',
            )}
          </div>

          <div>
            <label htmlFor="feedback-notes" className="block font-mono text-[11px] font-bold uppercase text-[#696969] mb-1.5">
              Rationale *
            </label>
            <textarea
              id="feedback-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Verified GST registration for this kirana merchant; UPI credits match daily counter sales."
              className="w-full px-3.5 py-2.5 rounded-[6px] bg-white border border-[#dedede] text-sm text-[#070707] focus:outline-none focus:border-[#009bbe]"
              required
            />
          </div>

          <div>
            <label htmlFor="feedback-analyst" className="block font-mono text-[11px] font-bold uppercase text-[#696969] mb-1.5">
              Susheva Bank Officer *
            </label>
            <input
              id="feedback-analyst"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-[6px] bg-white border border-[#dedede] font-mono text-sm text-[#070707] focus:outline-none focus:border-[#009bbe]"
              required
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#ebebeb]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white text-[#4d4d4d] border border-[#dedede] rounded-[6px] font-mono text-xs font-bold uppercase hover:border-[#070707] hover:text-[#070707] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !notes.trim() || !name.trim()}
              className="px-5 py-2 bg-[#e74a44] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#ba2c2a] transition-colors disabled:opacity-40"
            >
              {submitting ? 'Saving…' : 'Record decision'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
