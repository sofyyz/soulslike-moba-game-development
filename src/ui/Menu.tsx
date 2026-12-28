import { useState } from "react";
import keyartUrl from "../assets/keyart.jpg";
import { Btn, Panel } from "./shared";
import type { Settings } from "../game/sim/game";
import { cn } from "../utils/cn";

export const CONTROLS: [string, string][] = [
  ["W A S D", "Движение"], ["Мышь / ← →", "Камера"], ["ЛКМ (J)", "Лёгкая атака, серия из трёх"], ["Shift+ЛКМ / держать C", "Тяжёлая атака с зарядом"],
  ["ПКМ (K)", "Блок. Нажать прямо перед ударом — парирование"], ["ПРОБЕЛ", "Уклонение (шаг / перекат / рывок по весу брони). Удерживать — бег"],
  ["V", "Пинок: пробивает щит"], ["Q E F R", "Умения героя"], ["1", "Фляга"], ["Z / СКМ", "Захват цели"], ["G", "Потратить очко по шаблону"],
  ["T", "Созвездие Шрамов"], ["B", "Костёр: снаряжение"], ["7", "Мутации умений (6 и 12 уровень)"], ["TAB", "Таблица"], ["Esc / P", "Пауза"],
];

export function ControlsList() {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
      {CONTROLS.map(([k, v]) => (
        <div key={k} className="flex items-baseline gap-3 text-sm">
          <span className="font-display w-32 shrink-0 text-amber-300">{k}</span>
          <span className="text-stone-300">{v}</span>
        </div>
      ))}
    </div>
  );
}

function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="mb-3">
      <div className="mb-1 text-xs tracking-[.2em] text-stone-400 uppercase">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <button key={String(v)} onClick={() => onChange(v)} className={cn("cursor-pointer border px-3 py-1.5 text-sm", v === value ? "border-amber-400 bg-amber-900/40 text-amber-100" : "border-stone-700 text-stone-400 hover:text-stone-200")}>{l}</button>
        ))}
      </div>
    </div>
  );
}

export function SettingsForm({ s, set, inGame }: { s: Settings; set: (s: Settings) => void; inGame?: boolean }) {
  return (
    <div>
      {!inGame && <>
        <Choice label="Боты" value={s.difficulty} options={[[0, "Послушники"], [1, "Рыцари"], [2, "Палачи"]]} onChange={(difficulty) => set({ ...s, difficulty })} />
        <Choice label="Темп матча" value={s.tempo} options={[["quick", "Тестовый (10–15 мин, быстрый пепел)"], ["full", "Полный (25–35 мин)"]]} onChange={(tempo) => set({ ...s, tempo })} />
        <Choice label="Графика" value={s.quality} options={[["low", "Низкая"], ["medium", "Средняя"], ["high", "Высокая"]]} onChange={(quality) => set({ ...s, quality })} />
        <Choice label="Жестокость" value={s.gore} options={[[0, "Выкл."], [1, "Обычная"], [2, "Беспощадная"]]} onChange={(gore) => set({ ...s, gore })} />
      </>}
      <Choice label="Громкость" value={s.volume} options={[[0, "Тишина"], [.35, "Тихо"], [.7, "Норма"], [1, "Громко"]]} onChange={(volume) => set({ ...s, volume })} />
      <Choice label="Чувствительность мыши" value={s.sens} options={[[.6, "Низкая"], [1, "Средняя"], [1.6, "Высокая"]]} onChange={(sens) => set({ ...s, sens })} />
    </div>
  );
}

export function MainMenu({ settings, setSettings, onPlay }: { settings: Settings; setSettings: (s: Settings) => void; onPlay: () => void }) {
  const [panel, setPanel] = useState<null | "settings" | "controls" | "world">(null);
  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      <div className="kenburns absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${keyartUrl})` }} />
      <div className="absolute inset-0 bg-gradient-to-r from-black via-black/45 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/50" />
      <div className="embers pointer-events-none absolute inset-0">
        {Array.from({ length: 36 }, (_, i) => (
          <span key={i} style={{ left: `${(i * 137) % 100}%`, animationDelay: `${-(i * 0.73) % 12}s`, animationDuration: `${8 + (i % 7)}s` }} />
        ))}
      </div>
      <div className="relative flex h-full flex-col justify-center gap-7 overflow-auto px-6 py-6 sm:px-16">
        <div>
          <div className="font-display text-sm tracking-[.5em] text-amber-500/90">SOULSLIKE ACTION MOBA · 5×5</div>
          <h1 className="font-title mt-2 text-6xl leading-[.95] text-stone-100 drop-shadow-[0_4px_30px_rgba(255,80,20,.45)] sm:text-8xl">
            Пепельная<br />клятва
          </h1>
          <p className="font-body mt-4 max-w-lg text-lg text-stone-300 italic">Бог умер, но его сердце всё ещё бьётся. Два ордена режут друг друга, чтобы решить, кто его съест.</p>
        </div>
        <div className="flex w-72 flex-col gap-3">
          <Btn primary onClick={onPlay} className="py-4 text-lg">Вступить в бой</Btn>
          <Btn onClick={() => setPanel("settings")}>Настройки</Btn>
          <Btn onClick={() => setPanel("controls")}>Управление</Btn>
          <Btn onClick={() => setPanel("world")}>О мире и правилах</Btn>
        </div>
      </div>
      {panel === "settings" && <Panel title="Настройки" onClose={() => setPanel(null)}><SettingsForm s={settings} set={setSettings} /></Panel>}
      {panel === "controls" && <Panel title="Управление" onClose={() => setPanel(null)}><ControlsList /></Panel>}
      {panel === "world" && (
        <Panel title="Мир и правила" onClose={() => setPanel(null)}>
          <div className="font-body space-y-3 text-stone-300">
            <p>Гниющая империя вокруг тела мёртвого бога. <b className="text-orange-300">Орден Тлеющих</b> (огонь, железо, пепел) против <b className="text-teal-300">Утопшей Церкви</b> (вода, кость, плесень).</p>
            <p><b className="text-amber-200">Цель:</b> разрушить вражеский Реликварий. Пока стоят все три обелиска, он запечатан.</p>
            <p><b className="text-amber-200">Три пути:</b> Соборный мост (сбрасывайте врагов в бездну), Поле костей (река чёрной крови замедляет), Катакомбы (шипы и Архиерей Гнили).</p>
            <p><b className="text-amber-200">Пепел</b> — и опыт, и валюта. Умирая, вы оставляете Пятно души: верните его сами, пусть принесёт союзник — или враг сожрёт.</p>
            <p><b className="text-amber-200">Затмение</b> периодически гасит свет, мутирует паломников и будит босса. Его реликвия дарует воскрешение.</p>
            <p><b className="text-amber-200">Бой:</b> парирование и сломанная стойка открывают врага для казни. Лёгкие удары отскакивают от щита. Тяжёлый блок ломает пинок.</p>
          </div>
        </Panel>
      )}
      <div className="absolute right-4 bottom-3 text-xs text-stone-500">Играбельный прототип · версия 0.8</div>
    </div>
  );
}
