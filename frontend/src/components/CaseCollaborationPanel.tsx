import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiClient } from '../api/client';
import { formatDateTime } from '../labels';

/** Modules M & O: Case Tasks, Collaborative Notes, and Unified Case Activity Feed. */
export const CaseCollaborationPanel: React.FC<{ caseId: string }> = ({ caseId }) => {
  const [tasks, setTasks] = useState<any[]>([]);
  const [comments, setComments] = useState<any[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteType, setNoteType] = useState('OBSERVATION');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([
        apiClient.getCaseTasks(caseId),
        apiClient.getCaseComments(caseId),
      ]);
      setTasks(t);
      setComments(c);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [caseId]);

  useEffect(() => {
    load();
  }, [load]);

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createCaseTask(caseId, {
        title: taskTitle.trim(),
        assigned_to: taskAssignee.trim() || undefined,
      });
      setTaskTitle('');
      setTaskAssignee('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleTask = async (task: any) => {
    const next = task.status === 'COMPLETED' ? 'OPEN' : 'COMPLETED';
    try {
      await apiClient.updateCaseTask(task.id, { status: next });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createCaseComment(caseId, {
        body: noteBody.trim(),
        comment_type: noteType,
      });
      setNoteBody('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="px-4 py-2.5 rounded-xl border border-[#ffccc4] bg-[#ffece8] text-[#920d13] font-mono text-xs">
          [ERROR] {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Follow-up Tasks */}
        <section className="brutal-card p-5 space-y-4">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#070707] border-b border-[#ebebeb] pb-2">
            Follow-up Tasks ({tasks.length})
          </h3>

          <form onSubmit={addTask} className="space-y-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New task (e.g. Request lien confirmation from Partner Bank)"
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
              required
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={taskAssignee}
                onChange={(e) => setTaskAssignee(e.target.value)}
                placeholder="Assign officer (optional)"
                className="flex-1 px-3 py-2 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !taskTitle.trim()}
                className="px-4 py-2 bg-[#009bbe] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#007795] transition-colors disabled:opacity-40 inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </form>

          {tasks.length === 0 ? (
            <p className="font-mono text-xs text-[#898989]">No follow-up tasks assigned yet.</p>
          ) : (
            <ul className="space-y-2">
              {tasks.map((t) => (
                <li
                  key={t.id}
                  className="px-3.5 py-2.5 rounded-xl border border-[#dedede] bg-[#f5f5f5]/50 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className={`font-bold text-[#070707] ${t.status === 'COMPLETED' ? 'line-through opacity-50' : ''}`}>
                      {t.title}
                    </div>
                    <div className="font-mono text-[10px] text-[#898989]">
                      ASSIGNED: {t.assigned_to || 'Unassigned'} · {t.status}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleTask(t)}
                    className={`px-2.5 py-1 rounded-[5px] font-mono text-[10px] font-bold uppercase shrink-0 transition-colors ${
                      t.status === 'COMPLETED'
                        ? 'bg-[#15be74] text-white'
                        : 'border border-[#dedede] bg-white text-[#4d4d4d] hover:border-[#15be74] hover:text-[#0d7a4a]'
                    }`}
                  >
                    {t.status === 'COMPLETED' ? 'Done ✓' : 'Complete'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Internal Notes & Observations */}
        <section className="brutal-card p-5 space-y-4">
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#070707] border-b border-[#ebebeb] pb-2">
            Investigator Notes &amp; Collaboration ({comments.length})
          </h3>

          <form onSubmit={addComment} className="space-y-2">
            <textarea
              rows={2}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Record observation, review comment, or bank coordination note…"
              className="w-full px-3 py-2 rounded-[6px] border border-[#dedede] bg-white text-xs text-[#070707] focus:border-[#009bbe] focus:outline-none"
              required
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={noteType}
                onChange={(e) => setNoteType(e.target.value)}
                className="px-3 py-1.5 rounded-[6px] border border-[#dedede] bg-white font-mono text-xs font-bold uppercase text-[#070707]"
              >
                <option value="OBSERVATION">OBSERVATION</option>
                <option value="NOTE">NOTE</option>
                <option value="REVIEW">REVIEW</option>
                <option value="NOTIFICATION">NOTIFICATION</option>
              </select>
              <button
                type="submit"
                disabled={busy || !noteBody.trim()}
                className="px-4 py-1.5 bg-[#070707] text-white rounded-[6px] font-mono text-xs font-bold uppercase hover:bg-[#1b1b1b] transition-colors disabled:opacity-40"
              >
                Post Note
              </button>
            </div>
          </form>

          {comments.length === 0 ? (
            <p className="font-mono text-xs text-[#898989]">No investigator notes recorded yet.</p>
          ) : (
            <ul className="space-y-2 max-h-72 overflow-y-auto">
              {comments.map((c) => (
                <li key={c.id} className="p-3.5 rounded-xl border border-[#dedede] bg-white space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold">
                    <span className="text-[#007795]">
                      [{c.comment_type}] {c.author}
                    </span>
                    <span className="text-[#898989] font-normal">{formatDateTime(c.created_at)}</span>
                  </div>
                  <p className="leading-relaxed text-[#4d4d4d]">{c.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
