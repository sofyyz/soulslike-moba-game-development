import type { HeroDef } from "./data";

export interface Mods {
  hp: number; stam: number; poise: number; dmg: number; heavy: number; speed: number;
  atkSpeed: number; stamRegen: number; resRegen: number; cdr: number; lifesteal: number;
  armor: number; parry: number; dodgeCost: number; power: number; execute: number; structure: number;
}

export const zeroMods = (): Mods => ({
  hp: 0, stam: 0, poise: 0, dmg: 0, heavy: 0, speed: 0, atkSpeed: 0, stamRegen: 0, resRegen: 0,
  cdr: 0, lifesteal: 0, armor: 0, parry: 0, dodgeCost: 0, power: 0, execute: 0, structure: 0,
});

const LABEL: Record<keyof Mods, [string, boolean]> = {
  hp: ["здоровье", false], stam: ["выносливость", false], poise: ["стойкость", false], dmg: ["урон", true],
  heavy: ["урон тяжёлых атак", true], speed: ["скорость", true], atkSpeed: ["скорость атаки", true],
  stamRegen: ["восст. выносливости", true], resRegen: ["восст. ресурса", true], cdr: ["сокращение перезарядки", true],
  lifesteal: ["вампиризм", true], armor: ["защита", true], parry: ["окно парирования", true],
  dodgeCost: ["цена уклонения снижена", true], power: ["сила умений", true], execute: ["урон казней", true], structure: ["урон по обелискам", true],
};

export const describeMods = (m: Partial<Mods>) =>
  (Object.keys(m) as (keyof Mods)[]).map((k) => {
    const [label, pct] = LABEL[k];
    return pct ? `+${Math.round(m[k]! * 100)}% ${label}` : `+${m[k]} ${label}`;
  }).join(", ");

export interface TreeNode {
  id: number; x: number; y: number; name: string; desc: string;
  mods: Partial<Mods>; flag?: string; type: "root" | "stat" | "small" | "notable" | "keystone";
  links: number[]; branch: number; // -1 stats
}

export const KEYSTONES: Record<string, string> = {
  noBlockFire: "Нельзя блокировать, но уклонение оставляет огненный след.",
  glass: "+35% урона, но −20% здоровья.",
  colossus: "Стойкость не падает во время атак, но скорость −12%.",
  vampire: "Фляги лечат вдвое меньше, но каждый удар крадёт жизнь.",
  berserk: "Ниже 40% здоровья: +30% урона и скорости атак.",
  duelist: "Парирование восстанавливает всю выносливость, но блок тратит вдвое больше.",
  martyr: "Союзники рядом получают +12% защиты, вы −10% урона.",
  deathburst: "При гибели (или гибели вашего творения) — взрыв.",
  shadowstep: "Уклонение стоит вдвое меньше, но неуязвимость короче.",
};

const KEY_BY_BRANCH: Record<string, [string, string, string]> = {
  morvein: ["duelist", "colossus", "deathburst"],
  greta: ["deathburst", "shadowstep", "colossus"],
  kastian: ["noBlockFire", "vampire", "colossus"],
  ord: ["colossus", "shadowstep", "glass"],
  bran: ["colossus", "duelist", "martyr"],
  ilva: ["martyr", "vampire", "deathburst"],
  osip: ["martyr", "shadowstep", "noBlockFire"],
  faceless: ["shadowstep", "duelist", "glass"],
  garret: ["glass", "berserk", "colossus"],
  nessa: ["glass", "noBlockFire", "shadowstep"],
};

const BRANCH_POOL: Partial<Mods>[][] = [
  [{ dmg: .04 }, { atkSpeed: .03 }, { stam: 8 }, { heavy: .06 }, { power: .06 }, { execute: .1 }, { lifesteal: .02 }],
  [{ hp: 60 }, { armor: .03 }, { poise: 10 }, { parry: .08 }, { stamRegen: .07 }, { cdr: .03 }, { hp: 45 }],
  [{ power: .07 }, { cdr: .04 }, { resRegen: .1 }, { speed: .025 }, { dodgeCost: .06 }, { dmg: .035 }, { structure: .12 }],
];

const STAT_ARMS: { name: string; mods: Partial<Mods>; angle: number }[] = [
  { name: "Сила", mods: { dmg: .03 }, angle: -30 },
  { name: "Ловкость", mods: { atkSpeed: .025, speed: .012 }, angle: 30 },
  { name: "Воля", mods: { power: .045, resRegen: .05 }, angle: 150 },
  { name: "Стойкость", mods: { hp: 55, poise: 6 }, angle: 210 },
];

const NOTABLE_NAMES = ["Клеймо", "Обет", "Шрам", "Реликвия", "Покаяние", "Заповедь", "Присяга", "Искупление"];
const SMALL_NAMES = ["Пепел", "Кость", "Зола", "Сталь", "Уголь", "Жила", "Рубец", "Молитва", "Гвоздь"];

const cache = new Map<string, TreeNode[]>();

export function buildTree(hero: HeroDef): TreeNode[] {
  const hit = cache.get(hero.id);
  if (hit) return hit;
  const nodes: TreeNode[] = [];
  const add = (n: Omit<TreeNode, "id" | "links">) => {
    const node: TreeNode = { ...n, id: nodes.length, links: [] };
    nodes.push(node);
    return node;
  };
  const link = (a: TreeNode, b: TreeNode) => { a.links.push(b.id); b.links.push(a.id); };
  const polar = (r: number, a: number) => ({ x: Math.cos((a * Math.PI) / 180) * r, y: Math.sin((a * Math.PI) / 180) * r });

  const root = add({ ...polar(0, 0), name: "Пепельная клятва", desc: "Начало созвездия", mods: {}, type: "root", branch: -1 });

  STAT_ARMS.forEach((arm) => {
    let prev = root;
    for (let i = 0; i < 4; i++) {
      const n = add({ ...polar(60 + i * 46, arm.angle + (i % 2 ? 5 : -5)), name: `${arm.name} ${["I", "II", "III", "IV"][i]}`, desc: describeMods(arm.mods), mods: arm.mods, type: "stat", branch: -1 });
      link(prev, n);
      prev = n;
    }
  });

  const keys = KEY_BY_BRANCH[hero.id];
  [-90, 90, 0].forEach((_, b) => {
    const angle = [-90, 90, 180][b];
    const bname = hero.branches[b];
    const pool = BRANCH_POOL[b];
    let k = hero.portrait + b;
    const small = (r: number, a: number) => {
      const mods = pool[k % pool.length];
      const name = `${SMALL_NAMES[(k * 3 + b) % SMALL_NAMES.length]}: ${bname}`;
      k++;
      return add({ ...polar(r, a), name, desc: describeMods(mods), mods, type: "small", branch: b });
    };
    const notable = (r: number, a: number, i: number) => {
      const m1 = pool[(i + b) % pool.length];
      const m2 = pool[(i + b + 3) % pool.length];
      const mods: Partial<Mods> = {};
      for (const src of [m1, m2]) for (const key of Object.keys(src) as (keyof Mods)[]) mods[key] = (mods[key] ?? 0) + src[key]! * 2;
      return add({ ...polar(r, a), name: `${NOTABLE_NAMES[(i + hero.portrait) % NOTABLE_NAMES.length]}: ${bname}`, desc: describeMods(mods), mods, type: "notable", branch: b });
    };
    // trunk
    const t0 = small(120, angle);
    link(root, t0);
    const t1 = small(172, angle);
    link(t0, t1);
    const n0 = notable(222, angle, 0);
    link(t1, n0);
    // two side paths
    const ends: TreeNode[] = [];
    [-1, 1].forEach((s, si) => {
      let prev = n0;
      const path = [[262, 10], [306, 17], [354, 20], [404, 20], [452, 18]];
      path.forEach(([r, off], i) => {
        const n = i === 2 ? notable(r, angle + s * off, 1 + si) : small(r, angle + s * off);
        link(prev, n);
        prev = n;
        if (i === 1 || i === 3) {
          const leaf = small(r + 16, angle + s * (off + 11));
          link(n, leaf);
        }
      });
      ends.push(prev);
    });
    // center path
    const c0 = small(276, angle); link(n0, c0);
    const c1 = small(326, angle); link(c0, c1);
    const c2 = notable(380, angle, 3); link(c1, c2);
    const key = add({ ...polar(452, angle), name: `Узел: ${bname}`, desc: KEYSTONES[keys[b]], mods: {}, flag: keys[b], type: "keystone", branch: b });
    link(c2, key);
    link(ends[0], key);
    link(ends[1], key);
  });
  cache.set(hero.id, nodes);
  return nodes;
}

export const canTake = (nodes: TreeNode[], taken: Set<number>, id: number) =>
  !taken.has(id) && nodes[id].links.some((l) => taken.has(l));

/** Default template: rush one branch keystone, sprinkle stats. */
export function autoTemplate(hero: HeroDef, branch = 0): number[] {
  const nodes = buildTree(hero);
  const taken = new Set<number>([0]);
  const order: number[] = [];
  const score = (n: TreeNode) =>
    n.branch === branch ? 100 - Math.hypot(n.x, n.y) / 20 + (n.type === "keystone" ? 20 : n.type === "notable" ? 10 : 0)
      : n.branch === -1 ? 40 - Math.hypot(n.x, n.y) / 20 : 5;
  while (order.length < 30) {
    const cands = nodes.filter((n) => canTake(nodes, taken, n.id));
    if (!cands.length) break;
    // every 4th point goes into stats
    const wantStat = order.length % 4 === 3;
    cands.sort((a, b) => score(b) + (wantStat && b.branch === -1 ? 100 : 0) - score(a) - (wantStat && a.branch === -1 ? 100 : 0));
    taken.add(cands[0].id);
    order.push(cands[0].id);
  }
  return order;
}

export interface ScarDef { id: string; name: string; desc: string; stat: string; need: number; how: string; }
export const SCARS: ScarDef[] = [
  { id: "painMirror", name: "Зеркало боли", stat: "parries", need: 10, how: "парирований", desc: "Парирование отражает урон атакующему" },
  { id: "notToday", name: "Не сегодня", stat: "lowDmg", need: 600, how: "урона на низком здоровье", desc: "Раз за жизнь смертельный удар оставляет 1 здоровья" },
  { id: "shieldOath", name: "Клятва щита", stat: "saves", need: 3, how: "спасений союзников", desc: "Союзники рядом получают +15% защиты" },
  { id: "headsman", name: "Метка палача", stat: "executions", need: 3, how: "казней", desc: "+30% урона казней, казнь лечит" },
  { id: "bulwark", name: "Стена", stat: "blocks", need: 18, how: "блоков", desc: "Блок тратит на 30% меньше выносливости" },
  { id: "shade", name: "Тень", stat: "dodges", need: 12, how: "уклонений от ударов", desc: "Уклонение от удара даёт +25% урона на 3 с" },
];
