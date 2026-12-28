import { useMemo, useState } from "react";
import { HEROES, ARMORS, FLASKS, type ArmorKind, type FlaskKind, type HeroId } from "../game/data";
import { autoTemplate } from "../game/tree";
import type { Loadout } from "../game/sim/game";
import { audio } from "../game/audio";
import { Btn, Constellation, Panel, Portrait } from "./shared";
import { cn } from "../utils/cn";
import keyartUrl from "../assets/keyart.jpg";

const tplKey = (id: string) => `ash.template.${id}`;
const loadTemplate = (id: string): number[] => {
  try { return JSON.parse(localStorage.getItem(tplKey(id)) ?? "[]"); } catch { return []; }
};

export function HeroSelect({ onStart, onBack }: { onStart: (l: Loadout) => void; onBack: () => void }) {
  const [id, setId] = useState<HeroId>("morvein");
  const hero = HEROES.find((h) => h.id === id)!;
  const [weapon, setWeapon] = useState(hero.weapons[0].id);
  const [armor, setArmor] = useState<ArmorKind>(hero.armor);
  const [flask, setFlask] = useState<FlaskKind>("heal");
  const [branch, setBranch] = useState<number | "custom">(() => (loadTemplate("morvein").length ? "custom" : 0));
  const [custom, setCustom] = useState<number[]>(() => loadTemplate("morvein"));
  const [editing, setEditing] = useState(false);
  const template = useMemo(() => (branch === "custom" && custom.length ? custom : autoTemplate(hero, branch === "custom" ? 0 : branch)), [hero, branch, custom]);

  const pick = (h: (typeof HEROES)[number]) => {
    audio.init(); audio.play("ui");
    setId(h.id); setWeapon(h.weapons[0].id); setArmor(h.armor);
    const t = loadTemplate(h.id);
    setCustom(t); setBranch(t.length ? "custom" : 0);
  };
  const save = (t: number[]) => {
    setCustom(t); setBranch("custom");
    try { localStorage.setItem(tplKey(id), JSON.stringify(t)); } catch { /* storage unavailable */ }
  };

  const chip = (on: boolean) => cn("cursor-pointer border px-3 py-1.5 text-sm transition-colors", on ? "border-amber-400 bg-amber-950/70 text-amber-100" : "border-stone-700 bg-black/40 text-stone-400 hover:text-stone-100");

  return (
    <div className="relative h-full w-full overflow-auto bg-[#0b0809] text-stone-200">
      <div className="pointer-events-none fixed inset-0 bg-cover bg-center opacity-20 blur-sm" style={{ backgroundImage: `url(${keyartUrl})` }} />
      <div className="relative mx-auto flex min-h-full max-w-7xl flex-col gap-4 p-4">
        <div className="flex items-center justify-between">
          <Btn onClick={onBack}>← Меню</Btn>
          <h2 className="font-title text-3xl text-stone-100 sm:text-4xl">Избери клятву</h2>
          <Btn primary onClick={() => onStart({ hero: id, weaponId: weapon, armor, flask, template })}>В бой →</Btn>
        </div>
        <div className="grid grid-cols-5 gap-2 lg:grid-cols-10">
          {HEROES.map((h) => (
            <button key={h.id} onClick={() => pick(h)} className={cn("group relative cursor-pointer overflow-hidden border-2 transition-all", h.id === id ? "border-amber-400 shadow-[0_0_28px_rgba(255,150,40,.45)]" : "border-stone-800 opacity-70 hover:opacity-100")}>
              <Portrait index={h.portrait} className="aspect-[5/7] w-full transition-transform duration-300 group-hover:scale-105" />
              <div className="font-display absolute inset-x-0 bottom-0 bg-gradient-to-t from-black to-transparent pt-4 pb-1 text-center text-sm">{h.name}</div>
            </button>
          ))}
        </div>

        <div className="grid flex-1 gap-4 lg:grid-cols-[260px_1fr_1fr]">
          <div className="frame hidden overflow-hidden lg:block">
            <Portrait index={hero.portrait} className="h-full min-h-[360px] w-full" />
          </div>
          <div className="frame p-4">
            <div className="font-title text-4xl" style={{ color: `#${hero.color.toString(16).padStart(6, "0")}` }}>{hero.name}</div>
            <div className="font-display text-lg text-stone-300">{hero.title} · {hero.role}</div>
            <div className="my-1 text-amber-400">{"◆".repeat(hero.diff)}<span className="text-stone-700">{"◆".repeat(5 - hero.diff)}</span> <span className="text-xs text-stone-500">сложность</span></div>
            <p className="font-body mb-3 text-stone-400 italic">{hero.lore}</p>
            <div className="space-y-2">
              {hero.abilities.map((a) => (
                <div key={a.key} className="flex gap-3">
                  <div className="relative grid h-11 w-11 shrink-0 place-items-center border border-amber-800/60 bg-black/60 text-xl">
                    {a.icon}<span className="font-display absolute -right-1 -bottom-1 bg-stone-900 px-1 text-[11px] text-amber-300">{a.key}</span>
                  </div>
                  <div>
                    <div className="font-display text-amber-100">{a.name}</div>
                    <div className="text-xs leading-snug text-stone-400">{a.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="frame space-y-3 p-4">
            <div>
              <div className="mb-1 text-xs tracking-[.2em] text-stone-500 uppercase">Оружие — меняет анимации и ритм</div>
              <div className="flex flex-wrap gap-2">{hero.weapons.map((w) => <button key={w.id} className={chip(weapon === w.id)} onClick={() => setWeapon(w.id)}>{w.name}</button>)}</div>
              <div className="mt-1 text-xs text-stone-500">{hero.weapons.find((w) => w.id === weapon)?.note}</div>
            </div>
            <div>
              <div className="mb-1 text-xs tracking-[.2em] text-stone-500 uppercase">Броня — меняет уклонение</div>
              <div className="flex flex-wrap gap-2">{(Object.keys(ARMORS) as ArmorKind[]).map((a) => <button key={a} className={chip(armor === a)} onClick={() => setArmor(a)}>{ARMORS[a].name} · {ARMORS[a].dodge}</button>)}</div>
              <div className="mt-1 text-xs text-stone-500">{ARMORS[armor].desc}</div>
            </div>
            <div>
              <div className="mb-1 text-xs tracking-[.2em] text-stone-500 uppercase">Фляга</div>
              <div className="flex flex-wrap gap-2">{(Object.keys(FLASKS) as FlaskKind[]).map((f) => <button key={f} className={chip(flask === f)} onClick={() => setFlask(f)}>{FLASKS[f].name}</button>)}</div>
              <div className="mt-1 text-xs text-stone-500">{FLASKS[flask].desc}</div>
            </div>
            <div>
              <div className="mb-1 text-xs tracking-[.2em] text-stone-500 uppercase">Шаблон Созвездия Шрамов (клавиша G в бою)</div>
              <div className="flex flex-wrap gap-2">
                {hero.branches.map((b, i) => <button key={b} className={chip(branch === i)} onClick={() => setBranch(i)}>{b}</button>)}
                {custom.length > 0 && <button className={chip(branch === "custom")} onClick={() => setBranch("custom")}>Свой ({custom.length})</button>}
                <button className={chip(false)} onClick={() => setEditing(true)}>✎ Открыть древо</button>
              </div>
              {branch !== "custom" && <div className="mt-1 text-xs text-stone-500">{hero.branchNotes[branch]}</div>}
            </div>
          </div>
        </div>
      </div>
      {editing && (
        <Panel wide title={`Созвездие Шрамов · ${hero.name}`} onClose={() => setEditing(false)}>
          <div className="mb-2 flex flex-wrap items-center gap-3 text-sm text-stone-400">
            Щёлкайте узлы в порядке изучения — шаблон сохраняется. Выбрано: {custom.length} / 30
            <Btn className="!py-1 !px-3 text-xs" onClick={() => save([])}>Очистить</Btn>
          </div>
          <Constellation hero={hero} taken={new Set([0, ...custom])} order={custom} height="56vh" onTake={(n) => custom.length < 30 && save([...custom, n])} />
        </Panel>
      )}
    </div>
  );
}
