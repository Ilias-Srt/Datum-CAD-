import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, Repeat, X } from 'lucide-react';
import { cadApi } from '../../api/cadApi';
import { useCadStore } from '../../state/useCadStore';

interface CachedFrame {
  value: number;
  poses: Array<{
    instance_id: string;
    position: [number, number, number];
    quaternion: [number, number, number, number];
  }>;
}

export const DriveBar: React.FC = () => {
  const drivingRelationId = useCadStore((s) => s.drivingRelationId);
  const assembly = useCadStore((s) => s.assembly);
  const setDrivingRelationId = useCadStore((s) => s.setDrivingRelationId);
  const driveAssemblyRelation = useCadStore((s) => s.driveAssemblyRelation);

  const rel = assembly?.relations.find((r) => r.id === drivingRelationId) ?? null;
  const isLinear = rel?.relation_type === 'slider' || rel?.relation_type === 'distance';

  const [startVal, setStartVal] = useState(0);
  const [endVal, setEndVal] = useState(isLinear ? 40 : 360);
  const [currentVal, setCurrentVal] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [baking, setBaking] = useState(false);

  const cacheRef = useRef<{ key: string; frames: CachedFrame[] } | null>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    if (rel) {
      setStartVal(rel.limit_min ?? 0);
      setEndVal(rel.limit_max ?? (isLinear ? 40 : 360));
      setCurrentVal(0);
      setPlaying(false);
      cacheRef.current = null;
      phaseRef.current = 0;
    }
  }, [rel?.id, isLinear]);

  // Apply a baked frame directly into Zustand store (0ms GPU-only update in AssemblyViewport!)
  const applyBakedPose = (frame: CachedFrame) => {
    const poseMap = new Map(frame.poses.map((p) => [p.instance_id, p]));
    useCadStore.setState((s) => ({
      assembly: s.assembly
        ? {
            ...s.assembly,
            components: s.assembly.components.map((c) => {
              const np = poseMap.get(c.instance_id);
              return np ? { ...c, position: np.position, quaternion: np.quaternion } : c;
            }),
          }
        : null,
    }));
  };

  // True 60 FPS requestAnimationFrame loop using warm-started baked trajectory!
  useEffect(() => {
    if (!playing || !rel) return;
    let cancelled = false;
    let rafId = 0;
    let lastTs = performance.now();

    const startPlayback = async () => {
      const key = `${rel.id}:${startVal}:${endVal}`;
      if (!cacheRef.current || cacheRef.current.key !== key) {
        setBaking(true);
        try {
          const res = await cadApi.driveAssemblyTrajectory(rel.id, startVal, endVal, 60);
          if (cancelled) return;
          cacheRef.current = { key, frames: res.frames };
        } catch {
          // Graceful fallback if an older backend is running without /drive-trajectory
          setBaking(false);
          let cur = startVal;
          const step = (isLinear ? 2 : 12) * speed;
          const runFallback = async () => {
            while (!cancelled) {
              cur += step;
              if (cur > endVal) {
                if (loop) cur = startVal;
                else {
                  setPlaying(false);
                  return;
                }
              }
              setCurrentVal(cur);
              await driveAssemblyRelation(rel.id, cur);
              await new Promise((r) => setTimeout(r, 30));
            }
          };
          void runFallback();
          return;
        }
        setBaking(false);
      }

      const frames = cacheRef.current.frames;
      if (!frames.length) return;
      const cycleDurationSec = 2.6 / Math.max(0.25, speed);

      const tick = (now: number) => {
        if (cancelled) return;
        const dt = Math.min(0.05, (now - lastTs) / 1000);
        lastTs = now;

        phaseRef.current += dt / cycleDurationSec;
        if (phaseRef.current >= 1.0) {
          if (loop) {
            phaseRef.current = phaseRef.current % 1.0;
          } else {
            phaseRef.current = 1.0;
            const last = frames[frames.length - 1];
            setCurrentVal(last.value);
            applyBakedPose(last);
            setPlaying(false);
            return;
          }
        }

        const idx = Math.min(frames.length - 1, Math.floor(phaseRef.current * (frames.length - 1)));
        const f = frames[idx];
        setCurrentVal(f.value);
        applyBakedPose(f);
        rafId = requestAnimationFrame(tick);
      };

      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    void startPlayback();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [playing, rel, startVal, endVal, speed, loop]);

  if (!rel) return null;

  return (
    <div className="pointer-events-auto absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-cad-borderStrong bg-cad-panel/96 px-3.5 py-2 text-[11px] shadow-2xl backdrop-blur-md">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={baking}
          onClick={() => setPlaying((p) => !p)}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
          title={playing ? 'Pause Animation' : 'Play 60 FPS Mechanism Animation'}
        >
          {baking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : playing ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5 ml-0.5" />
          )}
        </button>
        <div>
          <div className="font-semibold text-cad-text leading-tight">{rel.name}</div>
          <div className="font-mono text-[9.5px] text-cad-accent">
            {baking ? 'Solving 60 FPS path…' : `${currentVal.toFixed(1)} ${isLinear ? 'mm' : '°'}`}
          </div>
        </div>
      </div>

      <input
        type="range"
        min={startVal}
        max={endVal}
        step={isLinear ? 0.5 : 1}
        value={currentVal}
        onChange={(e) => {
          const v = Number(e.target.value);
          setCurrentVal(v);
          const span = Math.max(1e-4, endVal - startVal);
          phaseRef.current = Math.max(0, Math.min(1, (v - startVal) / span));
          const key = `${rel.id}:${startVal}:${endVal}`;
          if (cacheRef.current?.key === key && cacheRef.current.frames.length > 0) {
            const idx = Math.min(
              cacheRef.current.frames.length - 1,
              Math.round(phaseRef.current * (cacheRef.current.frames.length - 1))
            );
            applyBakedPose(cacheRef.current.frames[idx]);
          } else {
            void driveAssemblyRelation(rel.id, v);
          }
        }}
        className="w-36 accent-blue-600"
      />

      <div className="flex items-center gap-1 font-mono text-[10px]">
        <input
          type="number"
          value={startVal}
          onChange={(e) => {
            setStartVal(Number(e.target.value) || 0);
            cacheRef.current = null;
          }}
          className="w-12 rounded border border-cad-border bg-cad-surface px-1 py-0.5 text-center text-cad-text"
          title="Start"
        />
        <span className="text-cad-textSubtle">→</span>
        <input
          type="number"
          value={endVal}
          onChange={(e) => {
            setEndVal(Number(e.target.value) || 360);
            cacheRef.current = null;
          }}
          className="w-12 rounded border border-cad-border bg-cad-surface px-1 py-0.5 text-center text-cad-text"
          title="End"
        />
      </div>

      <select
        value={speed}
        onChange={(e) => setSpeed(Number(e.target.value))}
        className="rounded border border-cad-border bg-cad-surface px-1.5 py-0.5 font-mono text-[10px] text-cad-text"
        title="Playback Speed"
      >
        <option value={0.5}>0.5×</option>
        <option value={1}>1×</option>
        <option value={2}>2×</option>
      </select>

      <button
        type="button"
        onClick={() => setLoop((l) => !l)}
        title="Toggle Loop"
        className={`rounded border p-1 ${
          loop ? 'border-cad-accent bg-cad-accentSoft text-cad-accent' : 'border-cad-border text-cad-textMuted'
        }`}
      >
        <Repeat className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => {
          setPlaying(false);
          setDrivingRelationId(null);
        }}
        className="rounded p-1 text-cad-textMuted hover:text-cad-text"
        title="Close Drive Bar"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
