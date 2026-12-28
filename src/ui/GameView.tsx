import { useEffect, useRef, useState } from "react";
import { Session, type HudState, type Panel as PanelKind } from "../game/session";
import type { Settings, Loadout } from "../game/sim/game";
import { HEROES, TALISMANS, FLASKS, type FlaskKind } from "../game/data";
import { SCARS } from "../game/tree";
import { audio } from "../game/audio";
import { Btn, Panel, Constellation, Portrait } from "./shared";
import { ControlsList, SettingsForm } from "./Menu";
import { cn } from "../utils/cn";
import keyartUrl from "../assets/keyart.jpg";

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function Bar({ v, max, color, h = "h-3", w = "w-full" }: { v: number; max: number; color: string; h?: string; w?: string }) {
  const p = Math.max(0, Math.min(1, v / max)) * 100;
  return (
    <div className={cn("relative border border-black/80 bg-black/70 shadow-[0_0_0_1px_rgba(200,170,120,.25)]", h, w)}>
      {/* trailing damage ghost */}
      <div className="absolute inset-y-0 left-0 bg-amber-200/60 transition-[width] delay-200 duration-500" style={{ width: `${p}%` }} />
      <div className="absolute inset-y-0 left-0 transition-[width] duration-100" style={{ width: `${p}%`, background: color }} />
    </div>
  );
}

export function GameView({ settings, setSettings, loadout, onExit }: { settings: Settings; setSettings: (s: Settings) => void; loadout: Loadout; onExit: (again: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  const session = useRef<Session | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [loading, setLoading] = useState("Пробуждение…");
  const [error, setError] = useState("");
  const [, setTick] = useState(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const s = new Session(canvas.current!, overlay.current!, { ...settingsRef.current }, setHud, setPanel);
    session.current = s;
    let dead = false;
    s.minimap = minimap.current;
    s.start(loadout, setLoading)
      .then(() => { if (dead) s.dispose(); else { setLoading(""); (window as unknown as { __session?: Session }).__session = s; } })
      .catch((e) => { console.error(e); setError("Не удалось запустить 3D-движок. Нужен браузер с поддержкой WebGL2. " + String(e?.message ?? e)); });
    return () => { dead = true; s.dispose(); };
  }, [loadout]);

  const s = session.current;
  const close = () => s?.setPanel(null);
  const refresh = () => setTick((t) => t + 1);
  const me = s?.game?.player;
  const hero = HEROES.find((h) => h.id === loadout.hero)!;

  return (
    <div className="relative h-full w-full overflow-hidden bg-black select-none">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <canvas ref={overlay} className="absolute inset-0 h-full w-full" />

      {(loading || error) && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-end bg-black pb-16">
          <div className="absolute inset-0 bg-cover bg-center opacity-50" style={{ backgroundImage: `url(${keyartUrl})` }} />
          <div className="relative max-w-xl px-6 text-center">
            <div className="font-title mb-3 text-4xl text-stone-100">Пепельная клятва</div>
            <div className="font-display animate-pulse text-amber-200">{error || loading}</div>
            {error && <Btn className="mt-4" onClick={() => onExit(false)}>В меню</Btn>}
          </div>
        </div>
      )}

      {hud && !loading && (
        <div className="pointer-events-none absolute inset-0 text-stone-200">
          {/* ---- top score ---- */}
          <div className="absolute top-2 left-1/2 flex -translate-x-1/2 items-start gap-3">
            <div className="text-right">
              <div className="font-display text-xs tracking-widest text-sky-300">ТЛЕЮЩИЕ</div>
              <Bar v={hud.reliq[0]} max={1} color="linear-gradient(90deg,#1c5a98,#48a8e8)" h="h-2" w="w-32 sm:w-44" />
              <div className="mt-0.5 text-xs text-sky-200">{"▲".repeat(hud.obelisks[0])}<span className="text-stone-700">{"▲".repeat(3 - hud.obelisks[0])}</span></div>
            </div>
            <div className="frame px-4 py-1 text-center">
              <div className="font-display text-2xl leading-none">
                <span className="text-sky-300">{hud.score[0]}</span><span className="mx-2 text-base text-stone-400">{fmt(hud.time)}</span><span className="text-red-400">{hud.score[1]}</span>
              </div>
              <div className={cn("text-[11px] tracking-widest", hud.eclipse ? "animate-pulse text-purple-300" : "text-stone-500")}>
                {hud.eclipse ? "☽ ЗАТМЕНИЕ" : "до затмения"} {fmt(hud.eclipseT)}
              </div>
            </div>
            <div>
              <div className="font-display text-xs tracking-widest text-red-300">УТОПШИЕ</div>
              <Bar v={hud.reliq[1]} max={1} color="linear-gradient(90deg,#982a1c,#e85848)" h="h-2" w="w-32 sm:w-44" />
              <div className="mt-0.5 text-xs text-red-200">{"▲".repeat(hud.obelisks[1])}<span className="text-stone-700">{"▲".repeat(3 - hud.obelisks[1])}</span></div>
            </div>
          </div>

          {/* ---- minimap & feed ---- */}
          <div className="absolute top-2 right-2 flex flex-col items-end gap-2">
            <div className="text-[11px] text-stone-400">Соборный мост ↑ · Катакомбы ↓</div>
          </div>
          <div className="absolute top-[190px] right-2 w-72 space-y-1 text-right text-sm">
            {hud.feed.map((f) => (
              <div key={f.id} className="font-body" style={{ color: f.color, opacity: f.age > 7 ? (9 - f.age) / 2 : 1, textShadow: "0 1px 3px #000" }}>{f.text}</div>
            ))}
          </div>

          {/* ---- boss / target ---- */}
          {hud.boss && (
            <div className="absolute bottom-48 left-1/2 w-[min(640px,80vw)] -translate-x-1/2">
              <div className="font-title mb-1 text-xl text-purple-200" style={{ textShadow: "0 0 8px #000" }}>Архиерей Гнили</div>
              <Bar v={hud.boss.hp} max={hud.boss.max} color="linear-gradient(90deg,#4a1060,#9a30c0)" />
              <Bar v={hud.boss.poise} max={1} color="#c8a030" h="h-1" />
            </div>
          )}
          {hud.target && (
            <div className="absolute top-20 left-1/2 w-80 -translate-x-1/2 text-center">
              <div className="font-display text-sm text-red-200">{hud.target.name}{hud.target.level ? ` · ур. ${hud.target.level}` : ""}</div>
              <Bar v={hud.target.hp} max={hud.target.max} color="linear-gradient(90deg,#701008,#d03018)" h="h-2" />
              <Bar v={hud.target.poise} max={hud.target.maxPoise} color="#d0a030" h="h-1" />
              {hud.target.scars.length > 0 && <div className="mt-0.5 text-xs text-red-300">Шрамы: {hud.target.scars.map((x) => SCARS.find((s) => s.id === x)?.name).join(", ")}</div>}
            </div>
          )}

          {/* ---- announcements ---- */}
          {hud.announce && (
            <div key={hud.announce.title + hud.announce.sub} className="announce absolute inset-x-0 top-[24%] text-center">
              <div className={cn("font-title text-4xl tracking-wide sm:text-6xl", hud.announce.title.includes("ПОГИБЛИ") ? "text-red-600" : "text-amber-100")} style={{ textShadow: "0 0 30px rgba(0,0,0,.9), 0 4px 6px #000" }}>{hud.announce.title}</div>
              <div className="font-body mt-1 text-lg text-stone-200" style={{ textShadow: "0 2px 6px #000" }}>{hud.announce.sub}</div>
            </div>
          )}
          {hud.dead && <div className="font-display absolute inset-x-0 top-[42%] text-center text-xl text-stone-300">Возрождение через {Math.ceil(Math.max(0, hud.respawn))} с</div>}

          {/* ---- player frame ---- */}
          <div className="absolute bottom-2 left-2 flex items-end gap-3">
            <div className="relative">
              <Portrait index={hero.portrait} className="h-24 w-[68px] border-2 border-amber-800/80" />
              <div className="font-display absolute -right-2 -bottom-1 grid h-8 w-8 rotate-45 place-items-center border border-amber-500 bg-stone-950 text-amber-200"><span className="-rotate-45">{hud.level}</span></div>
            </div>
            <div className="w-[min(340px,34vw)] space-y-1 pb-1">
              <div className="relative">
                <Bar v={hud.hp} max={hud.maxHp} color="linear-gradient(180deg,#d03a28,#7a100a)" h="h-4" />
                <div className="absolute inset-0 text-center text-[11px] leading-4 text-white">{Math.ceil(hud.hp)} / {hud.maxHp}</div>
              </div>
              <Bar v={hud.stam} max={hud.maxStam} color="linear-gradient(180deg,#7ab848,#3a6a20)" h="h-2.5" />
              <Bar v={hud.poise} max={hud.maxPoise} color="linear-gradient(180deg,#e8c050,#8a6a10)" h="h-1.5" />
              <div className="flex items-center gap-2">
                <Bar v={hud.res} max={hud.maxRes} color="linear-gradient(180deg,#8a68e0,#3a2888)" h="h-2" />
                <span className="shrink-0 text-[10px] text-violet-300">{hud.resName}</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-amber-200">🜂 {hud.wallet}</span>
                <Bar v={hud.xp - hud.xpPrev} max={hud.xpNext - hud.xpPrev} color="#d8b878" h="h-1" />
              </div>
              {(hud.status.length > 0 || hud.scars.length > 0 || hud.relic) && (
                <div className="flex flex-wrap gap-1 text-[10px]">
                  {hud.relic && <span className="border border-orange-400 bg-orange-950/80 px-1 text-orange-200">Воскресший уголь</span>}
                  {hud.scars.map((x) => <span key={x} className="border border-red-700 bg-red-950/80 px-1 text-red-200">✦ {SCARS.find((s) => s.id === x)?.name}</span>)}
                  {hud.status.map((x) => <span key={x} className="border border-stone-600 bg-black/70 px-1">{x}</span>)}
                </div>
              )}
            </div>
          </div>

          {/* ---- abilities ---- */}
          <div className="absolute right-2 bottom-2 flex flex-col items-end gap-2 sm:right-4">
            {hud.points > 0 && hud.recommended && (
              <button onClick={() => { s?.game.spendRecommended(s.game.player); }} className="frame pointer-events-auto max-w-xs cursor-pointer px-3 py-1.5 text-right hover:brightness-150">
                <div className="font-display animate-pulse text-sm text-amber-300">G · Очков: {hud.points} → {hud.recommended}</div>
                <div className="text-[11px] text-stone-400">{hud.recommendedDesc}</div>
              </button>
            )}
            {hud.pendingMut > 0 && (
              <button onClick={() => s?.setPanel("mutate")} className="frame pointer-events-auto cursor-pointer px-3 py-1.5 text-sm text-violet-200">7 · Мутация умения ({hud.pendingMut})</button>
            )}
            {hud.dbl && <div className="text-xs text-pink-300">Двойник: {hud.dbl}</div>}
            <div className="flex gap-1.5">
              <div className="slot">
                <span className="text-2xl">{hud.flaskKind === "heal" ? "🧪" : hud.flaskKind === "fire" ? "🔥" : "🩸"}</span>
                <span className="key">1</span><span className="count">{hud.flasks}</span>
              </div>
              {hud.bow && <div className="slot"><span className="text-2xl">➶</span><span className="count">{hud.arrows}</span></div>}
              {hud.abilities.map((a) => (
                <div key={a.key} title={`${a.name}: ${a.desc}`} className={cn("slot pointer-events-auto", a.ready && "ready")}>
                  <span className={cn("text-2xl", !a.ready && "opacity-35")}>{a.icon}</span>
                  {a.cd > 0 && <div className="absolute inset-x-0 bottom-0 bg-black/70" style={{ height: `${Math.min(100, (a.cd / a.max) * 100)}%` }} />}
                  {a.cd > .5 && <span className="font-display absolute text-lg text-white">{Math.ceil(a.cd)}</span>}
                  <span className="key">{a.key}</span>
                  {a.cost > 0 && <span className="count !text-violet-300">{a.cost}</span>}
                  {a.mut && <span className="absolute top-0 right-0.5 text-[9px] text-violet-300">✶</span>}
                </div>
              ))}
            </div>
            <div className="flex gap-1 text-[11px]">
              {hud.talismans.map((t) => <span key={t} className="border border-amber-800 bg-black/70 px-1.5 text-amber-200">{TALISMANS.find((x) => x.id === t)?.name}</span>)}
            </div>
          </div>

          {hud.hint && !panel && <div className="font-body absolute bottom-[132px] left-1/2 w-max max-w-[min(760px,90vw)] -translate-x-1/2 bg-black/55 px-4 py-1 text-center text-sm text-stone-300">{hud.hint}</div>}
        </div>
      )}
      <canvas ref={minimap} width={300} height={188} className={cn("pointer-events-none absolute top-6 right-2 w-[min(260px,22vw)] border border-amber-900/70", (loading || !hud) && "hidden")} />

      {/* ---- panels ---- */}
      {panel === "pause" && s && (
        <Panel title="Пауза" onClose={close}>
          <div className="mb-4 flex flex-wrap gap-3">
            <Btn primary onClick={close}>Продолжить</Btn>
            <Btn onClick={() => onExit(true)}>Сменить героя</Btn>
            <Btn onClick={() => onExit(false)}>В главное меню</Btn>
          </div>
          <SettingsForm inGame s={settings} set={(v) => { setSettings(v); audio.setVolume(v.volume); Object.assign(s.game.settings, { volume: v.volume, sens: v.sens }); }} />
          <ControlsList />
        </Panel>
      )}
      {panel === "tree" && s && me && (
        <Panel wide title={`Созвездие Шрамов · очков: ${me.hero!.points}`} onClose={close}>
          <Constellation hero={hero} taken={me.hero!.taken} scars={[...me.hero!.scars]} height="60vh" onTake={(id) => { s.game.takeNode(me, id); refresh(); }} />
        </Panel>
      )}
      {panel === "shop" && s && me && (
        <Panel title={`Костёр · пепел: ${me.hero!.wallet}`} onClose={close}>
          <div className="grid gap-2 sm:grid-cols-2">
            <ShopItem name="Отдых у огня" desc="Наполнить фляги и колчан" price={0} onClick={() => { s.game.buy(me, "refill"); refresh(); }} />
            <ShopItem name={`Заточка оружия ${me.hero!.weaponLvl}/4`} desc="+11% урона" price={220 + me.hero!.weaponLvl * 180} disabled={me.hero!.weaponLvl >= 4 || me.hero!.wallet < 220 + me.hero!.weaponLvl * 180} onClick={() => { s.game.buy(me, "weapon"); refresh(); }} />
            <ShopItem name={`Закалка брони ${me.hero!.armorLvl}/4`} desc="+4.5% защиты" price={200 + me.hero!.armorLvl * 160} disabled={me.hero!.armorLvl >= 4 || me.hero!.wallet < 200 + me.hero!.armorLvl * 160} onClick={() => { s.game.buy(me, "armor"); refresh(); }} />
            <ShopItem name={`Ещё фляга (${me.hero!.maxFlasks}/5)`} desc="Увеличить запас" price={250} disabled={me.hero!.maxFlasks >= 5 || me.hero!.wallet < 250} onClick={() => { s.game.buy(me, "capacity"); refresh(); }} />
            <ShopItem name="Сменить стойку древа" desc="Вернуть все очки Созвездия" price={100} disabled={me.hero!.wallet < 100} onClick={() => { s.game.buy(me, "respec"); refresh(); }} />
          </div>
          <div className="font-display mt-4 mb-2 text-amber-200">Тип фляги</div>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(FLASKS) as FlaskKind[]).map((f) => (
              <Btn key={f} className={cn("!py-1.5 text-xs", me.hero!.flaskKind === f && "!border-amber-400 !text-amber-200")} onClick={() => { s.game.buy(me, "flask:" + f); refresh(); }}>{FLASKS[f].name}</Btn>
            ))}
          </div>
          <div className="font-display mt-4 mb-2 text-amber-200">Талисманы ({me.hero!.talismans.length}/2)</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {TALISMANS.map((t) => {
              const own = me.hero!.talismans.includes(t.id);
              return (
                <ShopItem key={t.id} name={t.name} desc={own ? `${t.desc} · нажмите, чтобы продать` : t.desc} price={own ? -Math.round(t.cost * .6) : t.cost} owned={own}
                  disabled={!own && (me.hero!.wallet < t.cost || me.hero!.talismans.length >= 2)}
                  onClick={() => { if (own) s.game.sell(me, t.id); else s.game.buy(me, t.id); refresh(); }} />
              );
            })}
          </div>
        </Panel>
      )}
      {panel === "mutate" && s && me && (
        <Panel title={`Мутации · доступно: ${s.game.pendingMutations(me)}`} onClose={close}>
          <div className="space-y-3">
            {me.hero!.def.abilities.map((a, i) => (
              <div key={a.key}>
                <div className="font-display text-amber-100">{a.icon} {a.key} · {a.name}</div>
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  {a.muts.map((m, j) => (
                    <ShopItem key={m.name} name={m.name} desc={m.desc} owned={me.hero!.muts[i] === j}
                      disabled={me.hero!.muts[i] !== null || s.game.pendingMutations(me) <= 0}
                      onClick={() => { s.game.chooseMutation(me, i, j); if (s.game.pendingMutations(me) <= 0) close(); else refresh(); }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
      {(panel === "score" || hud?.over) && s?.game && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-3">
          <div className="frame max-h-full w-full max-w-3xl overflow-auto p-5">
            {hud?.over && (
              <div className="mb-4 text-center">
                <div className={cn("font-title text-6xl", hud.over.winner === 0 ? "text-amber-200" : "text-red-600")}>{hud.over.winner === 0 ? "ПОБЕДА" : "ПОРАЖЕНИЕ"}</div>
                <div className="font-body text-stone-300">{hud.over.winner === 0 ? "Сердце бога достаётся Ордену Тлеющих." : "Утопшая Церковь поглощает сердце."} Длительность: {fmt(hud.time)}</div>
              </div>
            )}
            {[0, 1].map((team) => (
              <table key={team} className="mb-4 w-full table-fixed text-sm">
                <colgroup><col className="w-[38%]" /><col className="w-[8%]" /><col className="w-[18%]" /><col className="w-[11%]" /><col className="w-[12%]" /><col className="w-[13%]" /></colgroup>
                <thead>
                  <tr className={cn("font-display text-left", team === 0 ? "text-sky-300" : "text-red-300")}>
                    <th className="py-1">{team === 0 ? "Орден Тлеющих" : "Утопшая Церковь"}</th><th>Ур.</th><th>У / С / П</th><th>Казни</th><th>Парир.</th><th>Пепел</th>
                  </tr>
                </thead>
                <tbody>
                  {s.game.units.filter((u) => u.kind === "hero" && u.team === team).map((u) => (
                    <tr key={u.id} className={cn("border-t border-stone-800 text-stone-300", u === s.game.player && "bg-amber-900/20 text-amber-100")}>
                      <td className="flex items-center gap-2 py-1"><Portrait index={u.hero!.def.portrait} className="h-9 w-7" />{u.name}{u.dead && " ☠"}<span className="text-red-400">{"✦".repeat(u.hero!.scars.size)}</span></td>
                      <td>{u.hero!.level}</td><td>{u.hero!.kills} / {u.hero!.deaths} / {u.hero!.assists}</td>
                      <td>{u.hero!.stats.executions ?? 0}</td><td>{u.hero!.stats.parries ?? 0}</td><td>{u.hero!.xp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            {hud?.over && <div className="flex justify-center gap-3"><Btn primary onClick={() => onExit(true)}>Ещё матч</Btn><Btn onClick={() => onExit(false)}>В меню</Btn></div>}
          </div>
        </div>
      )}
    </div>
  );
}

function ShopItem({ name, desc, price, onClick, disabled, owned }: { name: string; desc: string; price?: number; onClick: () => void; disabled?: boolean; owned?: boolean }) {
  return (
    <button disabled={disabled} onClick={onClick} className={cn("flex cursor-pointer items-center justify-between gap-3 border bg-black/50 px-3 py-2 text-left hover:border-amber-400 disabled:cursor-default disabled:opacity-40", owned ? "border-amber-400 !opacity-100" : "border-stone-700")}>
      <div><div className="font-display text-stone-100">{name}</div><div className="text-xs text-stone-400">{desc}</div></div>
      {price !== undefined && <div className="shrink-0 text-amber-300">{price === 0 ? "—" : price < 0 ? `+${-price}` : price}</div>}
    </button>
  );
}
