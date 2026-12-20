import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import type { GlobalParameter } from '../../types/sketch';

export const ParametersDialog: React.FC = () => {
  const open = useCadStore((s) => s.parametersModalOpen);
  const setOpen = useCadStore((s) => s.setParametersModalOpen);
  const part = useCadStore((s) => s.part);
  const rebuilding = useCadStore((s) => s.rebuilding);
  const rebuildPart = useCadStore((s) => s.rebuildPart);
  const resetPart = useCadStore((s) => s.resetPart);
  const saveUserParameters = useCadStore((s) => s.saveUserParameters);

  const [tab, setTab] = useState<'user' | 'model'>('user');
  const [modelDraft, setModelDraft] = useState<Record<string, string>>({});
  const [userDraft, setUserDraft] = useState<GlobalParameter[]>([]);
  const [savingUser, setSavingUser] = useState(false);

  useEffect(() => {
    if (open && part) {
      const next: Record<string, string> = {};
      for (const p of part.parameters) {
        next[p.name] = String(p.value);
      }
      setModelDraft(next);
      setUserDraft((part.user_parameters ?? []).map((u) => ({ ...u })));
    }
  }, [open, part]);

  if (!open || !part) return null;

  const handleApplyModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric: Record<string, number> = {};
    for (const p of part.parameters) {
      const parsed = Number(modelDraft[p.name]);
      numeric[p.name] = Number.isFinite(parsed) ? parsed : p.value;
    }
    await rebuildPart(numeric);
  };

  const handleSaveUserParams = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    try {
      const valid = userDraft.filter((u) => u.name.trim().length > 0);
      await saveUserParameters(valid);
    } finally {
      setSavingUser(false);
    }
  };

  const handleAddUserParam = () => {
    const idx = userDraft.length + 1;
    setUserDraft([
      ...userDraft,
      {
        name: `param_${idx}`,
        value: 10,
        expression: null,
        unit: 'mm',
        comment: 'Custom user parameter',
        is_user: true,
      },
    ]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="flex max-h-[84vh] w-[600px] max-w-[95vw] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">
                Global Parameters (<span className="font-mono italic">fx</span>)
              </h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Use any parameter name inside sketch dimension formulas (e.g.{' '}
                <code className="font-mono text-cad-accent">base_w / 2</code> or{' '}
                <code className="font-mono text-cad-accent">wall * 2</code>)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-7 w-7 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex border-b border-cad-border bg-cad-surface px-4 pt-1.5 gap-2">
          <button
            type="button"
            onClick={() => setTab('user')}
            className={`border-b-2 px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
              tab === 'user'
                ? 'border-cad-accent text-cad-accent'
                : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            User Parameters ({userDraft.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('model')}
            className={`border-b-2 px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
              tab === 'model'
                ? 'border-cad-accent text-cad-accent'
                : 'border-transparent text-cad-textMuted hover:text-cad-text'
            }`}
          >
            3D Model Parameters ({part.parameters.length})
          </button>
        </div>

        {/* User Parameters Tab */}
        {tab === 'user' && (
          <form onSubmit={handleSaveUserParams} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead>
                  <tr className="border-b border-cad-border text-[10px] uppercase tracking-wider text-cad-textSubtle">
                    <th className="py-1.5 pr-2 font-semibold">Name</th>
                    <th className="py-1.5 px-2 font-semibold">Equation / Value (mm)</th>
                    <th className="py-1.5 px-2 font-semibold">Comment</th>
                    <th className="py-1.5 pl-1 w-7"></th>
                  </tr>
                </thead>
                <tbody>
                  {userDraft.map((param, idx) => (
                    <tr key={idx} className="border-b border-cad-border/60 last:border-b-0">
                      <td className="py-1.5 pr-2">
                        <input
                          type="text"
                          value={param.name}
                          onChange={(e) => {
                            const val = e.target.value.replace(/[^a-zA-Z0-9_]/g, '');
                            setUserDraft((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, name: val } : p))
                            );
                          }}
                          className="w-28 rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono text-[11.5px] font-medium text-cad-text outline-none focus:border-cad-accent"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={param.expression ?? String(param.value)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = Number(raw);
                            const isPlain = !Number.isNaN(num) && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(raw.trim());
                            setUserDraft((prev) =>
                              prev.map((p, i) =>
                                i === idx
                                  ? {
                                      ...p,
                                      value: isPlain ? num : p.value,
                                      expression: isPlain ? null : raw,
                                    }
                                  : p
                              )
                            );
                          }}
                          className="w-32 rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono-num text-[11.5px] text-cad-text outline-none focus:border-cad-accent"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={param.comment}
                          onChange={(e) =>
                            setUserDraft((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, comment: e.target.value } : p))
                            )
                          }
                          className="w-full rounded border border-cad-border bg-cad-surface px-2 py-1 text-[11px] text-cad-textMuted outline-none focus:border-cad-accent"
                        />
                      </td>
                      <td className="py-1.5 pl-1 text-right">
                        <button
                          type="button"
                          onClick={() => setUserDraft((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded p-1 text-cad-textSubtle hover:text-red-500"
                          title="Delete Parameter"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-cad-border bg-cad-surface px-4 py-2.5">
              <button
                type="button"
                onClick={handleAddUserParam}
                className="flex items-center gap-1.5 rounded border border-cad-border bg-cad-panel px-2.5 py-1.5 text-[11px] font-medium text-cad-text transition hover:border-cad-accent hover:text-cad-accent"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Parameter
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded border border-cad-border bg-cad-panel px-3 py-1.5 text-[11px] font-medium text-cad-textMuted hover:text-cad-text"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="flex items-center gap-1.5 rounded bg-cad-accent px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${savingUser ? 'animate-spin' : ''}`} />
                  {savingUser ? 'Updating…' : 'Save & Re-Solve'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* 3D Model Parameters Tab */}
        {tab === 'model' && (
          <form onSubmit={handleApplyModel} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead>
                  <tr className="border-b border-cad-border text-[10px] uppercase tracking-wider text-cad-textSubtle">
                    <th className="py-1.5 pr-2 font-semibold">Parameter</th>
                    <th className="py-1.5 px-2 font-semibold">Nominal (mm)</th>
                    <th className="py-1.5 pl-2 font-semibold">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {part.parameters.map((param) => (
                    <tr key={param.name} className="border-b border-cad-border/60 last:border-b-0">
                      <td className="py-1.5 pr-2 font-mono font-medium text-cad-text">
                        {param.name}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          step="0.5"
                          min={param.min_value ?? undefined}
                          max={param.max_value ?? undefined}
                          value={modelDraft[param.name] ?? String(param.value)}
                          onChange={(e) =>
                            setModelDraft((prev) => ({ ...prev, [param.name]: e.target.value }))
                          }
                          className="w-24 rounded border border-cad-border bg-cad-surface px-2 py-1 font-mono-num text-[11.5px] text-cad-text outline-none transition focus:border-cad-accent"
                        />
                      </td>
                      <td className="py-1.5 pl-2 text-[11px] text-cad-textMuted">{param.comment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-cad-border bg-cad-surface px-4 py-2.5">
              <button
                type="button"
                disabled={rebuilding}
                onClick={() => void resetPart()}
                className="flex items-center gap-1.5 rounded border border-cad-border bg-cad-panel px-2.5 py-1.5 text-[11px] font-medium text-cad-textMuted transition hover:border-cad-borderStrong hover:text-cad-text disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded border border-cad-border bg-cad-panel px-3 py-1.5 text-[11px] font-medium text-cad-textMuted transition hover:text-cad-text"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={rebuilding}
                  className="flex items-center gap-1.5 rounded bg-cad-accent px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
                  {rebuilding ? 'Rebuilding B-Rep…' : 'Rebuild B-Rep'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
