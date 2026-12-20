import React from 'react';
import {
  AlertTriangle,
  CircleDot,
  FileSpreadsheet,
  Folder,
  MessageSquare,
  PanelLeftClose,
  Ruler,
  Scissors,
  Square,
  Table2,
  Trash2,
} from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';

export const DrawingBrowser: React.FC = () => {
  const setBrowserOpen = useCadStore((s) => s.setBrowserOpen);
  const drawing = useCadStore((s) => s.drawing);
  const activeSheetId = useCadStore((s) => s.activeSheetId);
  const setActiveSheetId = useCadStore((s) => s.setActiveSheetId);
  const selectedDrawingViewId = useCadStore((s) => s.selectedDrawingViewId);
  const setSelectedDrawingViewId = useCadStore((s) => s.setSelectedDrawingViewId);
  const selectedDimensionId = useCadStore((s) => s.selectedDimensionId);
  const setSelectedDimensionId = useCadStore((s) => s.setSelectedDimensionId);
  const selectedNoteId = useCadStore((s) => s.selectedNoteId);
  const setSelectedNoteId = useCadStore((s) => s.setSelectedNoteId);
  const deleteDrawingView = useCadStore((s) => s.deleteDrawingView);
  const deleteDrawingDimension = useCadStore((s) => s.deleteDrawingDimension);
  const deleteDrawingNote = useCadStore((s) => s.deleteDrawingNote);
  const deleteDrawingBalloon = useCadStore((s) => s.deleteDrawingBalloon);
  const setTitleBlockModalOpen = useCadStore((s) => s.setTitleBlockModalOpen);

  const sheet = drawing?.sheets.find((s) => s.id === activeSheetId) ?? drawing?.sheets[0] ?? null;

  return (
    <aside className="flex h-full w-[262px] shrink-0 flex-col border-r border-cad-border bg-cad-panel">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
          Drawing Browser
        </span>
        <button
          type="button"
          onClick={() => setBrowserOpen(false)}
          title="Collapse Browser"
          className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto px-2 py-2 text-[11.5px]">
        <div className="flex items-center gap-1.5 rounded px-1 py-0.5 font-semibold text-cad-text">
          <FileSpreadsheet className="h-3.5 w-3.5 text-cad-accent" />
          <span className="truncate">{drawing?.name ?? 'Bracket_Drawings.ddwg'}</span>
        </div>

        {/* Sheets List */}
        <div>
          <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
            <Folder className="h-3 w-3 text-amber-500" />
            Sheets ({drawing?.sheets.length ?? 0})
          </div>
          <div className="space-y-0.5 pl-2">
            {(drawing?.sheets ?? []).map((sh) => {
              const active = sh.id === sheet?.id;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => setActiveSheetId(sh.id)}
                  className={`flex w-full items-center justify-between rounded px-2 py-1 text-left transition ${
                    active
                      ? 'bg-cad-accentSoft font-semibold text-cad-accent'
                      : 'text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text'
                  }`}
                >
                  <span className="truncate">{sh.name}</span>
                  <span className="font-mono text-[9.5px] opacity-75">{sh.paper_size}</span>
                </button>
              );
            })}
          </div>
        </div>

        {sheet && (
          <>
            <div className="border-t border-cad-border" />

            {/* Sheet Resources */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setTitleBlockModalOpen(true)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-accent"
              >
                <span className="flex items-center gap-1.5">
                  <Table2 className="h-3.5 w-3.5 text-cad-accent" />
                  Title Block ({sheet.title_block.revision})
                </span>
                <span className="font-mono text-[9.5px]">Edit</span>
              </button>
            </div>

            {/* Drawing Views */}
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                Projected Views ({sheet.views.length})
              </div>
              <div className="space-y-0.5">
                {sheet.views.map((v) => {
                  const sel = selectedDrawingViewId === v.id;
                  return (
                    <div
                      key={v.id}
                      onClick={() => setSelectedDrawingViewId(v.id)}
                      className={`group flex cursor-pointer items-center justify-between rounded px-2 py-1 transition ${
                        sel
                          ? 'bg-cad-accentSoft text-cad-accent font-medium'
                          : 'text-cad-text hover:bg-cad-surfaceHover'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {v.view_type === 'section' ? (
                            <Scissors className="h-3 w-3 shrink-0 text-amber-600" />
                          ) : v.view_type === 'detail' ? (
                            <CircleDot className="h-3 w-3 shrink-0 text-sky-600" />
                          ) : (
                            <Square className="h-3 w-3 shrink-0 text-cad-accent" />
                          )}
                          <span className="truncate">{v.name}</span>
                          {v.stale && <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />}
                        </div>
                        <div className="pl-4.5 font-mono text-[9.5px] text-cad-textSubtle">
                          {v.scale_label} · {v.curves.length} vec · {v.style.replace('_', ' ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteDrawingView(v.id);
                        }}
                        title="Delete View"
                        className="hidden rounded p-1 text-cad-textSubtle hover:text-red-500 group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Dimensions */}
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                Dimensions ({sheet.dimensions.length})
              </div>
              <div className="space-y-0.5 max-h-[150px] overflow-y-auto">
                {sheet.dimensions.map((d) => {
                  const sel = selectedDimensionId === d.id;
                  return (
                    <div
                      key={d.id}
                      onClick={() => setSelectedDimensionId(d.id)}
                      className={`group flex cursor-pointer items-center justify-between rounded px-2 py-1 text-[11px] ${
                        sel
                          ? 'bg-cad-accentSoft text-cad-accent font-semibold'
                          : 'text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-mono">
                        <Ruler className="h-3 w-3 text-cad-accent" />
                        {d.override_text || `${d.prefix}${d.value.toFixed(d.precision)}${d.suffix}`}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteDrawingDimension(d.id);
                        }}
                        className="hidden rounded p-0.5 hover:text-red-500 group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Notes & Balloons */}
            {(sheet.notes.length > 0 || sheet.balloons.length > 0) && (
              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-cad-textSubtle">
                  Callouts &amp; Balloons ({sheet.notes.length + sheet.balloons.length})
                </div>
                <div className="space-y-0.5 max-h-[150px] overflow-y-auto">
                  {sheet.notes.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => setSelectedNoteId(n.id)}
                      className={`group flex cursor-pointer items-center justify-between rounded px-2 py-1 text-[11px] ${
                        selectedNoteId === n.id
                          ? 'bg-cad-accentSoft text-cad-accent font-medium'
                          : 'text-cad-textMuted hover:bg-cad-surfaceHover'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <MessageSquare className="h-3 w-3 shrink-0 text-cad-accent" />
                        <span className="truncate">{n.symbol_code || n.text}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteDrawingNote(n.id);
                        }}
                        className="hidden rounded p-0.5 hover:text-red-500 group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {sheet.balloons.map((b) => (
                    <div
                      key={b.id}
                      className="group flex items-center justify-between rounded px-2 py-1 text-[11px] text-cad-textMuted hover:bg-cad-surfaceHover"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-cad-accent font-mono text-[9.5px] font-bold text-cad-accent">
                          {b.item_no}
                        </span>
                        <span className="truncate">{b.part_name}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void deleteDrawingBalloon(b.id)}
                        className="hidden rounded p-0.5 hover:text-red-500 group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
