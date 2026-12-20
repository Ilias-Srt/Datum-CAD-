import React, { useState } from 'react';
import { Download, Table2, X } from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';

export const BomModal: React.FC = () => {
  const open = useCadStore((s) => s.bomModalOpen);
  const setOpen = useCadStore((s) => s.setBomModalOpen);
  const assembly = useCadStore((s) => s.assembly);

  const [mode, setMode] = useState<'parts_only' | 'structured'>('parts_only');

  if (!open || !assembly) return null;

  const rows = mode === 'structured' ? assembly.bom_structured : assembly.bom_parts_only;
  const totalMass = assembly.bom_parts_only.reduce((sum, r) => sum + r.total_mass_g, 0);
  const totalQty = assembly.bom_parts_only.reduce((sum, r) => sum + r.qty, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-[1px]">
      <div className="flex max-h-[84vh] w-[700px] max-w-[95vw] flex-col overflow-hidden rounded-lg border border-cad-borderStrong bg-cad-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-cad-accent" />
            <div>
              <h2 className="text-[13px] font-semibold text-cad-text">
                Bill of Materials (BOM) — {assembly.name}
              </h2>
              <p className="text-[10.5px] text-cad-textMuted">
                Live OpenCASCADE mass rollup · {totalQty} total parts · {totalMass.toFixed(2)} g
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

        {/* Mode Switcher */}
        <div className="flex items-center justify-between border-b border-cad-border bg-cad-surface px-4 py-1.5">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('parts_only')}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                mode === 'parts_only'
                  ? 'bg-cad-accent text-white'
                  : 'border border-cad-border bg-cad-panel text-cad-textMuted'
              }`}
            >
              Parts Only
            </button>
            <button
              type="button"
              onClick={() => setMode('structured')}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                mode === 'structured'
                  ? 'bg-cad-accent text-white'
                  : 'border border-cad-border bg-cad-panel text-cad-textMuted'
              }`}
            >
              Structured (Sub-Assemblies)
            </button>
          </div>
          <a
            href={cadApi.getBomCsvUrl(mode)}
            download={`datum_cad_bom_${mode}.csv`}
            className="flex items-center gap-1.5 rounded border border-cad-accent/50 bg-cad-accentSoft px-2.5 py-1 text-[11px] font-semibold text-cad-accent hover:brightness-110"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <table className="w-full border-collapse text-left text-[11.5px]">
            <thead>
              <tr className="border-b border-cad-border text-[10px] uppercase tracking-wider text-cad-textSubtle">
                <th className="py-1.5 pr-2">Item #</th>
                <th className="py-1.5 px-2">Part Name</th>
                <th className="py-1.5 px-2 text-center">Qty</th>
                <th className="py-1.5 px-2">Material</th>
                <th className="py-1.5 px-2 text-right">Unit Mass</th>
                <th className="py-1.5 pl-2 text-right">Total Mass</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={`${row.item_no}-${row.part_id}`}
                  className={`border-b border-cad-border/60 last:border-b-0 ${
                    mode === 'structured' && row.level === 0 ? 'bg-cad-surface font-semibold' : ''
                  }`}
                >
                  <td className="py-1.5 pr-2 font-mono text-cad-accent">{row.item_no}</td>
                  <td className="py-1.5 px-2 text-cad-text" style={{ paddingLeft: row.level > 0 ? 20 : 8 }}>
                    {row.part_name}
                  </td>
                  <td className="py-1.5 px-2 text-center font-mono-num font-semibold text-cad-text">
                    {row.qty}
                  </td>
                  <td className="py-1.5 px-2 text-cad-textMuted">{row.material}</td>
                  <td className="py-1.5 px-2 text-right font-mono-num text-cad-textMuted">
                    {row.unit_mass_g.toFixed(2)} g
                  </td>
                  <td className="py-1.5 pl-2 text-right font-mono-num font-semibold text-cad-text">
                    {row.total_mass_g.toFixed(2)} g
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-cad-borderStrong font-semibold text-cad-text">
                <td colSpan={2} className="py-2">Assembly Total</td>
                <td className="py-2 text-center font-mono-num">{totalQty}</td>
                <td className="py-2 text-cad-textSubtle">Mixed Engineering Materials</td>
                <td />
                <td className="py-2 text-right font-mono-num text-cad-accent">{totalMass.toFixed(2)} g</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex justify-end border-t border-cad-border bg-cad-surface px-4 py-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded bg-cad-accent px-4 py-1 text-[11px] font-semibold text-white"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
