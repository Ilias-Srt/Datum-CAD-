import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  Box,
  Boxes,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Ghost,
  LayoutGrid,
  Link2,
  Move,
  PanelLeftClose,
  Play,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useCadStore } from '../../state/useCadStore';
import type { AssemblyRelation, ComponentInstance } from '../../types/assembly';

export const AssemblyBrowser: React.FC = () => {
  const assembly = useCadStore((s) => s.assembly);
  const selectedInstanceId = useCadStore((s) => s.selectedInstanceId);
  const isolatedInstanceId = useCadStore((s) => s.isolatedInstanceId);
  const setBrowserOpen = useCadStore((s) => s.setBrowserOpen);
  const setSelectedInstanceId = useCadStore((s) => s.setSelectedInstanceId);
  const toggleIsolateInstance = useCadStore((s) => s.toggleIsolateInstance);
  const setAssemblyToolMode = useCadStore((s) => s.setAssemblyToolMode);
  const updateAssemblyComponent = useCadStore((s) => s.updateAssemblyComponent);
  const duplicateAssemblyComponent = useCadStore((s) => s.duplicateAssemblyComponent);
  const deleteAssemblyComponent = useCadStore((s) => s.deleteAssemblyComponent);
  const patternAssemblyComponent = useCadStore((s) => s.patternAssemblyComponent);
  const updateAssemblyRelation = useCadStore((s) => s.updateAssemblyRelation);
  const deleteAssemblyRelation = useCadStore((s) => s.deleteAssemblyRelation);
  const setDrivingRelationId = useCadStore((s) => s.setDrivingRelationId);

  const [compMenu, setCompMenu] = useState<{ x: number; y: number; comp: ComponentInstance } | null>(null);
  const [relMenu, setRelMenu] = useState<{ x: number; y: number; rel: AssemblyRelation } | null>(null);

  useEffect(() => {
    const close = () => {
      setCompMenu(null);
      setRelMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const dofPillClass = (comp: ComponentInstance) => {
    if (comp.suppressed) return 'bg-slate-500/15 text-slate-500';
    if (comp.grounded) return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
    if (comp.dof === 0) return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    return 'bg-cad-accentSoft text-cad-accent';
  };

  return (
    <aside className="relative flex h-full w-[268px] shrink-0 flex-col border-r border-cad-border bg-cad-panel">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-cad-border px-2.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-cad-textMuted">
          Assembly Tree
        </span>
        <button
          type="button"
          onClick={() => setBrowserOpen(false)}
          className="flex h-6 w-6 items-center justify-center rounded text-cad-textMuted hover:bg-cad-surfaceHover hover:text-cad-text"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-1.5 py-2 text-[11.5px]">
        <div className="mb-1.5 flex items-center justify-between rounded px-1.5 py-1 font-semibold text-cad-text">
          <span className="flex items-center gap-1.5 truncate">
            <Boxes className="h-3.5 w-3.5 text-cad-accent" />
            <span className="truncate">{assembly?.name ?? 'Assembly.dasm'}</span>
          </span>
          {isolatedInstanceId && (
            <button
              type="button"
              onClick={() => toggleIsolateInstance(null)}
              className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-700"
            >
              Exit Isolate
            </button>
          )}
        </div>

        {/* Components List */}
        <div className="px-1 pt-1 pb-1 text-[9.5px] font-semibold uppercase tracking-wider text-cad-textSubtle">
          Components ({assembly?.components.length ?? 0})
        </div>
        <div className="space-y-0.5">
          {assembly?.components.map((comp) => {
            const isSel = selectedInstanceId === comp.instance_id;
            const isIso = isolatedInstanceId === comp.instance_id;
            return (
              <div
                key={comp.instance_id}
                onClick={() => setSelectedInstanceId(comp.instance_id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setRelMenu(null);
                  setCompMenu({ x: e.clientX, y: e.clientY, comp });
                }}
                title="Right-click for Grounded / Isolate / Ghost / Move / Pattern / Duplicate / Delete"
                className={`group flex items-start justify-between rounded px-1.5 py-1 transition cursor-pointer ${
                  isSel ? 'bg-cad-accentSoft ring-1 ring-cad-accent/40' : 'hover:bg-cad-surfaceHover'
                } ${comp.suppressed ? 'opacity-45' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-medium text-cad-text">
                    {comp.grounded ? (
                      <Anchor className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    ) : (
                      <Box className="h-3.5 w-3.5 shrink-0 text-cad-accent" />
                    )}
                    <span className={`truncate ${comp.suppressed ? 'line-through italic' : ''}`}>
                      {comp.name}
                    </span>
                    {isIso && (
                      <span className="rounded bg-amber-500 px-1 text-[8.5px] font-bold text-white">ISO</span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 pl-5">
                    <span className={`rounded px-1.5 py-0.2 font-mono text-[9px] font-semibold ${dofPillClass(comp)}`}>
                      {comp.dof_label}
                    </span>
                    {comp.transparent && (
                      <span className="font-mono text-[9px] text-cad-textSubtle">Ghost</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void updateAssemblyComponent(comp.instance_id, { visible: !comp.visible });
                  }}
                  className="rounded p-0.5 text-cad-textSubtle hover:text-cad-text"
                >
                  {comp.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                </button>
              </div>
            );
          })}
        </div>

        <div className="my-2.5 border-t border-cad-border" />

        {/* Joints & Constraints List */}
        <div className="px-1 pb-1 text-[9.5px] font-semibold uppercase tracking-wider text-cad-textSubtle">
          Joints &amp; Constraints ({assembly?.relations.length ?? 0})
        </div>
        <div className="space-y-0.5">
          {assembly?.relations.map((rel) => {
            const isDrivable = ['revolute', 'slider', 'cylindrical', 'insert', 'angle', 'distance'].includes(
              rel.relation_type
            );
            const hasConflict = rel.status === 'conflicting';
            return (
              <div
                key={rel.id}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCompMenu(null);
                  setRelMenu({ x: e.clientX, y: e.clientY, rel });
                }}
                title={hasConflict ? rel.error_message : 'Right-click to Drive / Flip / Suppress / Delete'}
                className={`group flex items-center justify-between rounded px-1.5 py-1 transition cursor-pointer ${
                  hasConflict
                    ? 'border border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-300'
                    : 'hover:bg-cad-surfaceHover'
                } ${rel.suppressed ? 'opacity-45' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-medium text-cad-text">
                    {hasConflict ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-cad-accent" />
                    )}
                    <span className={`truncate ${rel.suppressed ? 'line-through italic' : ''}`}>
                      {rel.name}
                    </span>
                  </div>
                  <div className="pl-5 font-mono text-[9.5px] text-cad-textSubtle truncate">
                    {rel.relation_type.toUpperCase()} · {rel.category}
                    {rel.offset !== 0 ? ` · ${rel.offset} mm` : ''}
                  </div>
                </div>
                {isDrivable && !rel.suppressed && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDrivingRelationId(rel.id);
                    }}
                    title="Drive Motion"
                    className="rounded p-1 text-emerald-600 opacity-80 hover:bg-emerald-500/15 hover:opacity-100"
                  >
                    <Play className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Component Context Menu */}
      {compMenu && (
        <div
          className="fixed z-50 w-48 rounded-md border border-cad-borderStrong bg-cad-panel py-1 text-[11.5px] shadow-xl"
          style={{ left: compMenu.x, top: compMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const c = compMenu.comp;
              setCompMenu(null);
              void updateAssemblyComponent(c.instance_id, { grounded: !c.grounded });
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <Anchor className="h-3.5 w-3.5 text-amber-600" />
            {compMenu.comp.grounded ? 'Unground' : 'Grounded (Fixed)'}
          </button>
          <button
            type="button"
            onClick={() => {
              const id = compMenu.comp.instance_id;
              setCompMenu(null);
              toggleIsolateInstance(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <Eye className="h-3.5 w-3.5 text-cad-accent" />
            {isolatedInstanceId === compMenu.comp.instance_id ? 'Exit Isolate' : 'Isolate'}
          </button>
          <button
            type="button"
            onClick={() => {
              const c = compMenu.comp;
              setCompMenu(null);
              void updateAssemblyComponent(c.instance_id, { transparent: !c.transparent });
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <Ghost className="h-3.5 w-3.5" />
            {compMenu.comp.transparent ? 'Opaque' : 'Transparent (Ghost)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedInstanceId(compMenu.comp.instance_id);
              setAssemblyToolMode('free_move');
              setCompMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <Move className="h-3.5 w-3.5" />
            Free Move (G)
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedInstanceId(compMenu.comp.instance_id);
              setAssemblyToolMode('free_rotate');
              setCompMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Free Rotate (R)
          </button>
          <button
            type="button"
            onClick={() => {
              const id = compMenu.comp.instance_id;
              setCompMenu(null);
              void duplicateAssemblyComponent(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicate Instance
          </button>
          <button
            type="button"
            onClick={() => {
              const id = compMenu.comp.instance_id;
              setCompMenu(null);
              void patternAssemblyComponent(id, 'linear', 3, 35);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Linear Pattern (3×)
          </button>
          <button
            type="button"
            onClick={() => {
              const id = compMenu.comp.instance_id;
              setCompMenu(null);
              void patternAssemblyComponent(id, 'circular', 4, 360);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <RotateCw className="h-3.5 w-3.5" />
            Circular Pattern (4×)
          </button>
          <button
            type="button"
            onClick={() => {
              const c = compMenu.comp;
              setCompMenu(null);
              void updateAssemblyComponent(c.instance_id, { suppressed: !c.suppressed });
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <EyeOff className="h-3.5 w-3.5" />
            {compMenu.comp.suppressed ? 'Unsuppress' : 'Suppress'}
          </button>
          <div className="my-1 border-t border-cad-border" />
          <button
            type="button"
            onClick={() => {
              const id = compMenu.comp.instance_id;
              setCompMenu(null);
              void deleteAssemblyComponent(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-600 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Component
          </button>
        </div>
      )}

      {/* Relation Context Menu */}
      {relMenu && (
        <div
          className="fixed z-50 w-44 rounded-md border border-cad-borderStrong bg-cad-panel py-1 text-[11.5px] shadow-xl"
          style={{ left: relMenu.x, top: relMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const id = relMenu.rel.id;
              setRelMenu(null);
              setDrivingRelationId(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-emerald-600 hover:bg-emerald-500/10"
          >
            <Play className="h-3.5 w-3.5" />
            Drive Motion
          </button>
          <button
            type="button"
            onClick={() => {
              const r = relMenu.rel;
              setRelMenu(null);
              void updateAssemblyRelation(r.id, { flip: !r.flip });
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
            Flip Direction
          </button>
          <button
            type="button"
            onClick={() => {
              const r = relMenu.rel;
              setRelMenu(null);
              void updateAssemblyRelation(r.id, { suppressed: !r.suppressed });
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-cad-text hover:bg-cad-surfaceHover"
          >
            <EyeOff className="h-3.5 w-3.5" />
            {relMenu.rel.suppressed ? 'Unsuppress' : 'Suppress'}
          </button>
          <div className="my-1 border-t border-cad-border" />
          <button
            type="button"
            onClick={() => {
              const id = relMenu.rel.id;
              setRelMenu(null);
              void deleteAssemblyRelation(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-600 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      )}
    </aside>
  );
};
