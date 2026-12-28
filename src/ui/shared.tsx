import { useState } from "react";
import portraitsUrl from "../assets/portraits.jpg";
import { cn } from "../utils/cn";
import { buildTree, canTake, SCARS, describeMods, type TreeNode } from "../game/tree";
import type { HeroDef } from "../game/data";

export function Portrait({ index, className }: { index: number; className?: string }) {
  const col = index % 5, row = Math.floor(index / 5);
  return (
    <div
      className={cn("bg-no-repeat", className)}
      style={{ backgroundImage: `url(${portraitsUrl})`, backgroundSize: "512% 206%", backgroundPosition: `${col * 25}% ${row * 100}%` }}
    />
  );
}

export function Btn({ children, onClick, primary, className, disabled }: { children: React.ReactNode; onClick?: () => void; primary?: boolean; className?: string; disabled?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "font-display border px-5 py-2.5 tracking-[.14em] uppercase transition-all duration-200 disabled:opacity-35 disabled:pointer-events-none cursor-pointer",
        primary
          ? "border-amber-500/70 bg-gradient-to-b from-[#7a2a10] to-[#3a1006] text-amber-100 shadow-[0_0_24px_rgba(255,90,20,.25)] hover:shadow-[0_0_44px_rgba(255,120,30,.55)] hover:brightness-125"
          : "border-stone-500/40 bg-black/55 text-stone-200 hover:border-amber-400/60 hover:text-amber-100",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Panel({ title, onClose, children, wide }: { title: string; onClose?: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-3">
      <div className={cn("frame relative flex max-h-full w-full flex-col", wide ? "max-w-5xl" : "max-w-2xl")}>
        <div className="flex items-center justify-between border-b border-amber-900/50 px-5 py-3">
          <h2 className="font-display text-2xl tracking-widest text-amber-100">{title}</h2>
          {onClose && <button onClick={onClose} className="cursor-pointer text-2xl text-stone-400 hover:text-white">✕</button>}
        </div>
        <div className="overflow-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function Constellation({ hero, taken, onTake, scars = [], order, height = "62vh" }: {
  hero: HeroDef; taken: Set<number>; onTake: (id: number) => void; scars?: string[]; order?: number[]; height?: string;
}) {
  const nodes = buildTree(hero);
  const [hover, setHover] = useState<TreeNode | null>(null);
  const radius = (n: TreeNode) => (n.type === "keystone" ? 19 : n.type === "notable" ? 14 : n.type === "root" ? 20 : 9);
  const colors = ["#ff8a3a", "#6ac8ff", "#c080ff"];
  return (
    <div className="flex flex-col gap-3 md:flex-row">
      <div className="relative min-w-0 flex-1 overflow-hidden border border-stone-700/50 bg-[radial-gradient(ellipse_at_center,#1a1016_0%,#050406_75%)]" style={{ height }}>
        <svg viewBox="-520 -500 1040 1000" className="h-full w-full">
          {Array.from({ length: 90 }, (_, i) => (
            <circle key={i} cx={((i * 331) % 1040) - 520} cy={((i * 577) % 1000) - 500} r={(i % 3) * .5 + .5} fill="#fff" opacity={.25} />
          ))}
          {nodes.flatMap((n) => n.links.filter((l) => l > n.id).map((l) => {
            const on = taken.has(n.id) && taken.has(l);
            return <line key={`${n.id}-${l}`} x1={n.x} y1={n.y} x2={nodes[l].x} y2={nodes[l].y} stroke={on ? "#ffb050" : "#4a4048"} strokeWidth={on ? 4 : 2} />;
          }))}
          {hero.branches.map((b, i) => {
            const a = [-90, 90, 180][i] * Math.PI / 180;
            return <text key={b} x={Math.cos(a) * (i === 2 ? 470 : 488)} y={Math.sin(a) * 488 + (i === 2 ? -32 : 6)} textAnchor="middle" fill={colors[i]} fontSize={26} className="font-display">{b}</text>;
          })}
          {nodes.map((n) => {
            const on = taken.has(n.id);
            const can = canTake(nodes, taken, n.id);
            const col = n.branch < 0 ? "#d8c8a0" : colors[n.branch];
            const idx = order?.indexOf(n.id) ?? -1;
            return (
              <g key={n.id} onMouseEnter={() => setHover(n)} onClick={() => can && onTake(n.id)} style={{ cursor: can ? "pointer" : "default" }}>
                {can && <circle cx={n.x} cy={n.y} r={radius(n) + 6} fill={col} opacity={.22} className="animate-pulse" />}
                {n.type === "keystone"
                  ? <rect x={n.x - 16} y={n.y - 16} width={32} height={32} transform={`rotate(45 ${n.x} ${n.y})`} fill={on ? col : "#140c10"} stroke={col} strokeWidth={3} />
                  : <circle cx={n.x} cy={n.y} r={radius(n)} fill={on ? col : "#140c10"} stroke={on || can ? col : "#5a5058"} strokeWidth={n.type === "notable" ? 4 : 2} />}
                {idx >= 0 && <text x={n.x} y={n.y + 4} fontSize={11} textAnchor="middle" fill={on ? "#000" : "#fff"}>{idx + 1}</text>}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="w-full shrink-0 space-y-3 md:w-64">
        <div className="min-h-28 border border-stone-700/50 bg-black/40 p-3">
          {hover ? (
            <>
              <div className="font-display text-lg text-amber-200">{hover.name}</div>
              <div className="text-[11px] tracking-widest text-stone-500 uppercase">{{ root: "Центр", stat: "Характеристика", small: "Узел", notable: "Значимый узел", keystone: "Ключевой узел с ценой" }[hover.type]}</div>
              <div className="mt-1 text-sm text-stone-200">{hover.desc || describeMods(hover.mods)}</div>
              {hover.branch >= 0 && <div className="mt-1 text-xs text-stone-400 italic">{hero.branchNotes[hover.branch]}</div>}
            </>
          ) : <div className="text-sm text-stone-400">Наведите на звезду, чтобы прочесть её. Светящиеся узлы можно взять.</div>}
        </div>
        <div className="border border-red-900/50 bg-black/40 p-3">
          <div className="font-display mb-1 text-red-300">Шрамы — память стиля</div>
          {SCARS.map((s) => (
            <div key={s.id} className={cn("mb-1 text-xs", scars.includes(s.id) ? "text-red-200" : "text-stone-500")}>
              <span className="font-bold">{scars.includes(s.id) ? "✦ " : "✧ "}{s.name}</span> — {scars.includes(s.id) ? s.desc : `${s.need} ${s.how}`}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
