import * as THREE from "three";
import type { Engine } from "../render/engine";
import { Trail } from "../render/fx";
import { animateModel } from "../render/animate";
import { heroModel, pilgrimModel, bossModel, obeliskModel, reliquaryModel, buildHuman, glowSprite, type Model } from "../render/models";
import { MATS } from "../render/materials";
import { audio } from "../audio";
import { HEROES, STYLES, KICK, ARMORS, TALISMANS, heroById, type AttackDef, type FlaskKind, type HeroId, type ArmorKind } from "../data";
import { buildTree, zeroMods, canTake, autoTemplate, SCARS, type Mods } from "../tree";
import { newAction, newSt, type Unit, type Kind } from "./unit";
import { rectAt, inChasm, inRiver, pushOutObstacles, walkable, BASE_POS, RELIQUARY_POS, OBELISK_POS, BONFIRE_POS, BOSS_POS, LANE_PATHS, TRAPS, LANE_NAMES } from "../map";
import { castAbility, updateAbilities, updateHazard, onHeroAttack } from "./abilities";
import { updateBot, newBrain } from "./bots";

export interface Settings {
  difficulty: 0 | 1 | 2; tempo: "full" | "quick"; gore: number; quality: "low" | "medium" | "high"; volume: number; sens: number;
}
export interface Loadout { hero: HeroId; weaponId: string; armor: ArmorKind; flask: FlaskKind; template: number[]; }

export interface Stain { id: number; x: number; z: number; team: number; owner: number; amount: number; carrier: number | null; mesh: THREE.Object3D; }
export interface Projectile {
  x: number; y: number; z: number; vx: number; vz: number; team: number; owner: number; dmg: number; poise: number; life: number;
  kind: string; mesh: THREE.Object3D; hit: Set<number>; pierce: boolean; radius: number; color: number;
  onHit?: (t: Unit) => void; onEnd?: (x: number, z: number) => void;
}
export interface Hazard {
  type: string; x: number; z: number; r: number; t: number; dur: number; team: number; owner: number;
  tick: number; power: number; x2?: number; z2?: number; mesh?: THREE.Object3D; hit: Set<number>;
}
export interface StuckArrow { x: number; y: number; z: number; owner: number; host: number | null; mesh: THREE.Object3D; }
export interface FeedMsg { id: number; text: string; color: string; t: number; }
export interface FloatText { x: number; y: number; z: number; text: string; color: string; t: number; size: number; }

export interface DmgOpts {
  dmg: number; poise: number; heavy?: boolean; kick?: boolean; melee?: boolean; blockable?: boolean;
  dot?: boolean; knock?: number; fromX?: number; fromZ?: number; color?: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, b.z - a.z);

export class Game {
  engine: Engine;
  settings: Settings;
  units: Unit[] = [];
  byId = new Map<number, Unit>();
  player!: Unit;
  time = 0;
  nextId = 1;
  over: null | { winner: number } = null;
  overT = 0;
  stains: Stain[] = [];
  projectiles: Projectile[] = [];
  hazards: Hazard[] = [];
  arrows: StuckArrow[] = [];
  feed: FeedMsg[] = [];
  floats: FloatText[] = [];
  announce: { title: string; sub: string; t: number } | null = null;
  eclipse = false;
  eclipseT: number;
  eclipseCount = 0;
  waveT = 4;
  private spawnQueue: [number, number, number][] = [];
  bonfires = BONFIRE_POS.map((b) => ({ ...b, progress: b.fixed ? (b.team === 0 ? -1 : 1) : 0, owner: b.team }));
  obelisks: Unit[] = [];
  reliquaries: Unit[] = [];
  boss!: Unit;
  bossRespawn = 0;
  score = [0, 0];
  shake = 0;
  hurtFx = 0;
  trapT = 0;
  cores: { mesh: THREE.Object3D; unit: Unit; spin: number }[] = [];

  get quick() { return this.settings.tempo === "quick"; }

  constructor(engine: Engine, settings: Settings, loadout: Loadout) {
    this.engine = engine;
    this.settings = settings;
    engine.fx.gore = settings.gore;
    this.eclipseT = this.quick ? 150 : 480;
    this.setup(loadout);
  }

  // ================= setup =================
  private setup(lo: Loadout) {
    const others = HEROES.filter((h) => h.id !== lo.hero).map((h) => h.id);
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }
    this.player = this.spawnHero(lo.hero, 0, true, 1, lo);
    const lanes = [1, 0, 0, 2, 2];
    // allied bots take the remaining lane slots
    for (let i = 0; i < 4; i++) this.spawnHero(others[i], 0, false, [0, 0, 2, 2][i]);
    for (let i = 4; i < 9; i++) this.spawnHero(others[i], 1, false, lanes[i - 4]);
    for (let team = 0; team < 2; team++) {
      OBELISK_POS[team].forEach((p) => {
        const hp = this.quick ? 4200 : 7500;
        const u = this.makeUnit("obelisk", team, `Обелиск · ${LANE_NAMES[p.lane]}`, p.x, p.z, this.dummyModel(), hp, 1.5);
        const m = obeliskModel(team);
        m.group.position.set(p.x, 0, p.z);
        this.engine.scene.add(m.group);
        u.extra = m.group;
        u.lane = p.lane;
        this.cores.push({ mesh: m.core, unit: u, spin: 1 });
        this.obelisks.push(u);
      });
      const rp = RELIQUARY_POS[team];
      const r = this.makeUnit("reliquary", team, "Реликварий", rp.x, rp.z, this.dummyModel(), this.quick ? 7500 : 14000, 3.6);
      const m = reliquaryModel(team);
      m.group.position.set(rp.x, 0, rp.z);
      this.engine.scene.add(m.group);
      r.extra = m.group;
      this.cores.push({ mesh: m.core, unit: r, spin: .4 });
      this.reliquaries.push(r);
    }
    const bm = bossModel();
    this.engine.scene.add(bm.root);
    this.boss = this.makeUnit("boss", 2, "Архиерей Гнили", BOSS_POS.x, BOSS_POS.z, bm, this.quick ? 4200 : 7500, 1.8);
    this.boss.weapon = "hammer";
    this.boss.armor = "heavy";
    this.boss.yaw = Math.PI;
    this.boss.dormant = true;
    this.boss.maxPoise = this.boss.poise = 420;
    this.attachTrail(this.boss, 0xa040ff);
    this.message("Матч начался. Сердце бога бьётся.", "#e8d4a8");
    this.announce = { title: "ПЕПЕЛЬНАЯ КЛЯТВА", sub: "Разрушьте Реликварий Утопшей Церкви", t: 5 };
  }

  private dummyModel(): Model {
    const root = new THREE.Group();
    const g = () => new THREE.Group();
    return { root, joints: { body: g(), hips: g(), spine: g(), chest: g(), head: g(), shR: g(), elR: g(), haR: g(), shL: g(), elL: g(), haL: g(), lgR: g(), knR: g(), lgL: g(), knL: g(), wpR: g(), wpL: g() }, u: { uBlood: { value: 0 }, uRim: { value: new THREE.Color() }, uFlash: { value: 0 } }, weaponTip: g(), weaponBase: g(), height: 6, scars: g(), glint: glowSprite(0, 0, 0), mats: [], kind: "human" };
  }

  makeUnit(kind: Kind, team: number, name: string, x: number, z: number, model: Model, hp: number, radius = .5): Unit {
    const u: Unit = {
      id: this.nextId++, kind, team, name, x, z, y: 0, vx: 0, vz: 0, yaw: team === 1 ? -Math.PI / 2 : Math.PI / 2, aimYaw: 0, radius,
      hp, maxHp: hp, stam: 100, maxStam: 100, poise: 100, maxPoise: 100, res: 100, maxRes: 100,
      dead: false, deadT: 0, respawnT: 0, gone: false, falling: false, action: newAction(), buffer: null,
      hitstop: 0, iframes: 0, openT: 0, blocking: false, blockT: 9, blockHeld: false, charging: false,
      moveX: 0, moveZ: 0, sprint: false, speed: 0, phase: Math.random() * 6, stepAcc: 0,
      model, weapon: "sword", armor: "medium", cd: [0, 0, 0, 0], st: newSt(),
      lastHitBy: 0, lastHitT: -99, lastPoiseBy: 0, lastPoiseT: -99, combatT: -99, flash: 0, attackers: new Map(),
      power: 1, arrowsIn: 0, specialT: 0, bloodiness: 0, notTodayUsed: false,
    };
    u.aimYaw = u.yaw;
    this.units.push(u);
    this.byId.set(u.id, u);
    return u;
  }

  rimFor(team: number) { return team === 2 ? 0x7020c0 : team === 0 ? 0x1c58b0 : 0xb01c08; }

  attachRing(u: Unit, r: number) {
    const color = u === this.player ? 0xffe0a0 : u.team === 0 ? 0x3090ff : u.team === 1 ? 0xff3020 : 0xa040ff;
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * .88, r, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: u.kind === "pilgrim" ? .22 : .6, depthWrite: false }));
    ring.renderOrder = 2;
    this.engine.scene.add(ring);
    u.ring = ring;
  }
  attachTrail(u: Unit, color: number) {
    u.trail = new Trail(color);
    this.engine.scene.add(u.trail.mesh);
  }

  private spawnHero(id: HeroId, team: number, isPlayer: boolean, lane: number, lo?: Loadout): Unit {
    const def = heroById(id);
    const weaponDef = def.weapons.find((w) => w.id === lo?.weaponId) ?? def.weapons[0];
    const armor = lo?.armor ?? def.armor;
    const model = heroModel(def, weaponDef.kind, armor, team, this.rimFor(team));
    this.engine.scene.add(model.root);
    const slot = this.units.filter((u) => u.team === team && u.kind === "hero").length;
    const u = this.makeUnit("hero", team, def.name, BASE_POS[team].x + (team ? -1 : 1) * 2, BASE_POS[team].z - 8 + slot * 4, model, def.hp, .55);
    u.weapon = weaponDef.kind;
    u.armor = armor;
    const branch = Math.floor(Math.random() * 3);
    u.hero = {
      def, isPlayer, weaponId: weaponDef.id, flaskKind: lo?.flask ?? (["heal", "heal", "blood", "fire"] as const)[Math.floor(Math.random() * 4)],
      template: lo?.template?.length ? lo.template : autoTemplate(def, branch),
      level: 1, xp: 0, wallet: 0, points: 1, taken: new Set([0]), mods: zeroMods(), flags: new Set(), scars: new Set(), stats: {},
      kills: 0, deaths: 0, assists: 0, flasks: 3, maxFlasks: 3, talismans: [], weaponLvl: 0, armorLvl: 0, relic: false,
      muts: [null, null, null, null], lane, arrows: 12, maxArrows: 12, stolen: null, words: [0], dualT: 0, furnace: 0, swordWeight: 0,
      thrown: false, debt: 0, carrying: null, boxed: null, bellIds: [], pet: null, dbl: null, dblMode: 1, merged: 0, disguise: 0, transform: 0, history: [], events: [],
    };
    this.recompute(u);
    u.hp = u.maxHp; u.stam = u.maxStam; u.poise = u.maxPoise;
    u.res = id === "bran" || id === "garret" ? 60 : u.maxRes;
    this.attachRing(u, .72);
    this.attachTrail(u, team === 0 ? 0xffb070 : 0x70ffd8);
    if (!isPlayer) u.brain = newBrain(this.settings.difficulty);
    return u;
  }

  // ================= progression =================
  recompute(u: Unit) {
    const h = u.hero!;
    const nodes = buildTree(h.def);
    const m = zeroMods();
    h.flags = new Set();
    for (const id of h.taken) {
      const n = nodes[id];
      for (const k of Object.keys(n.mods) as (keyof Mods)[]) m[k] += n.mods[k]!;
      if (n.flag) h.flags.add(n.flag);
    }
    h.mods = m;
    const ratio = u.hp / u.maxHp;
    let hp = h.def.hp + (h.level - 1) * 62 + m.hp;
    if (h.flags.has("glass")) hp *= .8;
    if (h.merged > 0) hp *= 1.5;
    u.maxHp = Math.round(hp);
    u.hp = Math.min(u.maxHp, ratio * u.maxHp);
    u.maxStam = h.def.stam + m.stam + (h.level - 1) * 1.5;
    u.maxPoise = (h.def.poise + m.poise + (h.level - 1) * 3) * ARMORS[u.armor].poise;
    u.maxRes = h.def.res;
  }

  gain(u: Unit, amount: number, reason?: string) {
    const h = u.hero;
    if (!h) return;
    const a = Math.round(amount * (this.quick ? 1.35 : .85));
    h.xp += a;
    h.wallet += a;
    if (reason && h.isPlayer) this.float(u.x, 2.6, u.z, `+${a} пепла · ${reason}`, "#d8c8a0", 13);
    let need = this.xpFor(h.level);
    while (h.level < 25 && h.xp >= need) {
      h.level++;
      h.points++;
      this.recompute(u);
      u.hp = Math.min(u.maxHp, u.hp + 62);
      this.engine.fx.ring(u.x, u.z, 2.2, 0xffc070, .8);
      this.engine.fx.burst(u.x, 1, u.z, 0xffa040, 14, .15, 2);
      if (h.isPlayer) audio.play("level");
      if (h.level === 6 || h.level === 12) {
        if (!h.isPlayer) {
          for (let i = 0; i < 4; i++) if (h.muts[i] === null && Math.random() < .5) h.muts[i] = Math.random() < .5 ? 0 : 1;
        } else this.message("Доступна мутация умения! Нажмите 7 или щёлкните по умению.", "#c890ff");
      }
      need = this.xpFor(h.level);
    }
    if (!h.isPlayer) while (h.points > 0 && this.spendRecommended(u)) { /* spend */ }
  }
  xpFor(level: number) { return Math.round(level * 130 + level * level * 17); }

  pendingMutations(u: Unit) {
    const h = u.hero!;
    const allowed = (h.level >= 12 ? 4 : h.level >= 6 ? 2 : 0);
    return Math.max(0, allowed - h.muts.filter((m) => m !== null).length);
  }
  chooseMutation(u: Unit, slot: number, which: number) {
    if (this.pendingMutations(u) > 0 && u.hero!.muts[slot] === null) {
      u.hero!.muts[slot] = which;
      audio.play("level");
    }
  }

  takeNode(u: Unit, id: number) {
    const h = u.hero!;
    if (h.points <= 0 || !canTake(buildTree(h.def), h.taken, id)) return false;
    h.taken.add(id);
    h.points--;
    this.recompute(u);
    if (h.isPlayer) audio.play("ui");
    return true;
  }
  recommended(u: Unit): number | null {
    const h = u.hero!;
    const nodes = buildTree(h.def);
    return h.template.find((id) => canTake(nodes, h.taken, id)) ?? nodes.find((n) => canTake(nodes, h.taken, n.id))?.id ?? null;
  }
  spendRecommended(u: Unit) {
    const id = this.recommended(u);
    return id !== null && this.takeNode(u, id);
  }
  respec(u: Unit) {
    const h = u.hero!;
    h.points += h.taken.size - 1;
    h.taken = new Set([0]);
    this.recompute(u);
  }

  stat(u: Unit, key: string, n = 1) {
    const h = u.hero;
    if (!h) return;
    h.stats[key] = (h.stats[key] ?? 0) + n;
    for (const s of SCARS) {
      if (s.stat !== key || h.scars.has(s.id)) continue;
      const need = this.quick ? Math.ceil(s.need / 2) : s.need;
      if (h.stats[key] >= need) {
        h.scars.add(s.id);
        this.addScarMark(u);
        if (h.isPlayer) {
          this.announce = { title: `ШРАМ: ${s.name.toUpperCase()}`, sub: s.desc, t: 4 };
          audio.play("level");
        } else this.message(`${u.name} получает шрам «${s.name}»`, "#e07070");
      }
    }
  }
  private addScarMark(u: Unit) {
    const n = u.hero!.scars.size;
    const mat = new THREE.MeshBasicMaterial({ color: [0xff3030, 0xffa030, 0xc060ff, 0x40ffc0, 0xffffff, 0x4080ff][n % 6] });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(.018, .22 - i * .04, .018), mat);
      m.position.set(-.16 + n * .07 + i * .025, .2 - n * .02, .265);
      m.rotation.z = .6 + n * .5;
      u.model.scars.add(m);
      const back = m.clone();
      back.position.z = -.24;
      u.model.scars.add(back);
    }
  }

  // ================= shop =================
  nearBonfire(u: Unit) { return this.bonfires.find((b) => b.owner === u.team && Math.hypot(b.x - u.x, b.z - u.z) < 5.5) ?? null; }
  buy(u: Unit, item: string): boolean {
    const h = u.hero!;
    if (!this.nearBonfire(u)) return false;
    const pay = (c: number) => { if (h.wallet < c) return false; h.wallet -= c; return true; };
    if (item === "refill") { h.flasks = h.maxFlasks; h.arrows = h.maxArrows; audio.play("drink"); return true; }
    if (item.startsWith("flask:")) { h.flaskKind = item.slice(6) as FlaskKind; audio.play("ui"); return true; }
    if (item === "weapon") { if (h.weaponLvl >= 4 || !pay(220 + h.weaponLvl * 180)) return false; h.weaponLvl++; }
    else if (item === "armor") { if (h.armorLvl >= 4 || !pay(200 + h.armorLvl * 160)) return false; h.armorLvl++; }
    else if (item === "capacity") { if (h.maxFlasks >= 5 || !pay(250)) return false; h.maxFlasks++; h.flasks++; }
    else if (item === "respec") { if (!pay(100)) return false; this.respec(u); }
    else {
      const t = TALISMANS.find((x) => x.id === item);
      if (!t || h.talismans.includes(item) || h.talismans.length >= 2 || !pay(t.cost)) return false;
      h.talismans.push(item);
    }
    if (h.isPlayer) audio.play("block");
    return true;
  }
  sell(u: Unit, id: string) {
    const h = u.hero!;
    const t = TALISMANS.find((x) => x.id === id);
    if (!t || !this.nearBonfire(u)) return;
    h.talismans = h.talismans.filter((x) => x !== id);
    h.wallet += Math.round(t.cost * .6);
  }
  has(u: Unit, talisman: string) { return !!u.hero?.talismans.includes(talisman); }

  // ================= commands =================
  canAct(u: Unit) { return !u.dead && !u.falling && u.st.boxed <= 0 && (u.action.name === "none" || u.action.name === "hurt" || u.action.name === "charge"); }

  private recoveryPast(u: Unit, frac: number) {
    const a = u.action;
    return ["light", "heavy", "kick", "cast", "shoot", "execute"].includes(a.name) && a.t > a.wind + a.active + a.rec * frac;
  }

  startAction(u: Unit, name: string, wind: number, active: number, rec: number, combo = 0, def?: AttackDef) {
    const prevSeq = u.action.seq;
    u.action = newAction(name);
    Object.assign(u.action, { wind, active, rec, combo, def, seq: prevSeq + 1 });
    u.blocking = false;
    u.charging = false;
  }

  atkSpeed(u: Unit) {
    const h = u.hero;
    if (!h) return u.kind === "pilgrim" ? .7 : 1;
    let s = 1 + h.mods.atkSpeed;
    if (h.flags.has("berserk") && u.hp < u.maxHp * .4) s += .3;
    s -= h.swordWeight * .035;
    if (h.def.id === "morvein" && u.kind === "hero") s += .03;
    return Math.max(.6, s);
  }

  assistAim(u: Unit, range: number) {
    let best: Unit | null = null, bs = 1e9;
    for (const t of this.units) {
      if (!this.isEnemy(u, t) || t.dead || t.kind === "echo") continue;
      const d = dist(u, t) - t.radius;
      if (d > range) continue;
      const a = Math.abs(wrap(yawTo(u, t) - u.aimYaw));
      if (a > (range > 10 ? .16 : .75)) continue;
      const s = d + a * 4 + (t.kind === "pilgrim" ? .7 : 0);
      if (s < bs) { bs = s; best = t; }
    }
    return best;
  }

  attack(u: Unit, heavy: boolean) {
    if (u.dead) return;
    const a = u.action;
    if (!this.canAct(u)) {
      if (this.recoveryPast(u, 0) || (a.name === "light" && a.t > a.wind * .6)) u.buffer = heavy ? "heavy" : "light";
      if (a.name === "light" && this.recoveryPast(u, .3)) { /* chain below */ } else return;
    }
    const h = u.hero;
    const style = STYLES[u.weapon];
    const ranged = u.weapon === "bow";
    // riposte / execution
    const victim = this.units.find((t) => t.openT > 0 && !t.dead && this.isEnemy(u, t) && dist(u, t) < 2.9 + t.radius && Math.abs(wrap(yawTo(u, t) - u.aimYaw)) < 1.3);
    if (victim && !ranged) {
      u.yaw = yawTo(u, victim);
      this.startAction(u, "execute", .42, .14, .5, 0, style.heavy);
      victim.openT = Math.max(victim.openT, .6);
      this.startAction(victim, "victim", .1, .8, .2);
      u.iframes = .8;
      audio.play("glintHeavy", u.x, u.z);
      return;
    }
    if (ranged && h && h.arrows <= 0) {
      if (h.isPlayer) this.float(u.x, 2.3, u.z, "Нет стрел! Подберите их или нажмите Q", "#ff9080", 14);
      return;
    }
    const combo = heavy ? 0 : a.name === "light" ? (a.combo + 1) % style.light.length : 0;
    const def = heavy ? style.heavy : style.light[combo];
    const cost = def.stam * (u.kind === "hero" ? 1 : 0);
    if (u.stam < cost * .4) { if (h?.isPlayer) this.float(u.x, 2.2, u.z, "Нет выносливости", "#b0d890", 13); return; }
    u.stam -= cost;
    u.st.regenDelay = .7;
    const sp = this.atkSpeed(u);
    const target = this.assistAim(u, def.range * 1.7);
    u.yaw = target ? yawTo(u, target) : u.aimYaw;
    this.startAction(u, heavy ? "heavy" : "light", def.wind / sp, def.active, def.rec / sp, combo, def);
    if (h && u.kind === "hero") {
      h.events.push({ t: this.time, heavy, combo, yaw: u.yaw });
      if (h.events.length > 24) h.events.shift();
      h.disguise = 0;
      onHeroAttack(this, u, heavy ? "heavy" : "light");
    }
    this.telegraph(u, heavy ? "heavy" : "light");
    if (u.kind === "hero" && u.hero!.dbl) {
      const d = this.byId.get(u.hero!.dbl);
      if (d && !d.dead && u.hero!.dblMode === 1 && dist(u, d) < 8 && Math.random() < .7) this.attack(d, heavy);
    }
  }

  startCharge(u: Unit) {
    if (!this.canAct(u) || u.action.name === "charge") return;
    if (u.stam < 10) return;
    this.startAction(u, "charge", 9, 0, 0);
    u.charging = true;
    audio.play("glintHeavy", u.x, u.z, .7);
  }
  releaseCharge(u: Unit) {
    if (u.action.name !== "charge") return;
    const power = Math.min(1, u.action.t / 1.1);
    u.action.name = "none";
    this.attack(u, true);
    if (u.action.name === "heavy") {
      u.action.dmgMul = 1 + power * .55;
      u.action.wind *= 1 - power * .45;
    }
  }

  kick(u: Unit) {
    if (!this.canAct(u)) return;
    if (u.stam < 10) return;
    u.stam -= KICK.stam;
    u.st.regenDelay = .7;
    const t = this.assistAim(u, 3.2);
    u.yaw = t ? yawTo(u, t) : u.aimYaw;
    this.startAction(u, "kick", KICK.wind, KICK.active, KICK.rec, 0, KICK);
    this.telegraph(u, "kick");
    if (u.hero) onHeroAttack(this, u, "kick");
  }

  telegraph(u: Unit, type: "light" | "heavy" | "kick") {
    const m = u.model.glint.material as THREE.SpriteMaterial;
    m.color.setHex(type === "heavy" ? 0xff2810 : type === "kick" ? 0xffd020 : 0xdde8ff);
    u.model.glint.userData.t = type === "heavy" ? .45 : .2;
    u.model.glint.userData.s = type === "heavy" ? 1.8 : type === "kick" ? 1.3 : .65;
    audio.play(type === "heavy" ? "glintHeavy" : type === "kick" ? "glintKick" : "glintLight", u.x, u.z, u === this.player ? .4 : 1);
  }

  setBlock(u: Unit, on: boolean) {
    u.blockHeld = on;
    if (!on) { u.blocking = false; return; }
    if (u.blocking || !this.canAct(u)) return;
    if (u.hero?.flags.has("noBlockFire")) { if (u.hero.isPlayer) this.float(u.x, 2.2, u.z, "Узел запрещает блок", "#ff9060", 13); return; }
    if (u.action.name === "charge") u.action.name = "none";
    u.charging = false;
    u.blocking = true;
    u.blockT = 0;
    if (u.hero) onHeroAttack(this, u, "block");
  }

  dodge(u: Unit, dx: number, dz: number) {
    const a = u.action;
    if (u.dead || u.falling || u.st.boxed > 0) return;
    if (!(this.canAct(u) || this.recoveryPast(u, .35))) { u.buffer = "dodge"; return; }
    let cost = u.armor === "light" ? 17 : u.armor === "medium" ? 23 : 28;
    cost *= 1 - Math.min(.5, u.hero?.mods.dodgeCost ?? 0);
    if (u.hero?.flags.has("shadowstep")) cost *= .5;
    if (u.stam < cost * .5) return;
    u.stam -= cost;
    u.st.regenDelay = .8;
    if (!dx && !dz) { dx = -Math.sin(u.yaw); dz = -Math.cos(u.yaw); }
    const l = Math.hypot(dx, dz);
    dx /= l; dz /= l;
    u.yaw = Math.atan2(dx, dz);
    const dur = u.armor === "light" ? .34 : u.armor === "medium" ? .56 : .5;
    this.startAction(u, "dodge", 0, dur, .06);
    void a;
    const sp = u.armor === "light" ? 13 : u.armor === "medium" ? 9.5 : 9;
    u.vx = dx * sp; u.vz = dz * sp;
    let inv = u.armor === "light" ? .26 : u.armor === "medium" ? .36 : .18;
    if (u.hero?.flags.has("shadowstep")) inv *= .75;
    u.iframes = inv;
    audio.play("roll", u.x, u.z);
    this.engine.fx.smoke(u.x, .2, u.z, 0x8a7a68, 4, .8, .3);
    if (u.hero) onHeroAttack(this, u, "dodge");
  }

  flask(u: Unit) {
    const h = u.hero;
    if (!h || !this.canAct(u) || h.flasks <= 0) return;
    this.startAction(u, "drink", .6, .1, .35);
    audio.play("drink", u.x, u.z);
  }

  cast(u: Unit, slot: number) {
    if (u.dead || u.falling || u.st.boxed > 0) return false;
    return castAbility(this, u, slot);
  }

  // ================= combat =================
  isEnemy(a: Unit, b: Unit) { return a !== b && a.team !== b.team && !b.gone; }
  targetable(viewer: Unit, t: Unit) {
    if (t.dead || t.gone || t.kind === "echo" || t.team === viewer.team) return false;
    if (t.hero && t.hero.disguise > 0) return false;
    if (t.kind === "boss" && t.dormant) return false;
    if (viewer.st.dark > 0 && dist(viewer, t) > 4) return false;
    return true;
  }
  isProtected(u: Unit) { return u.kind === "reliquary" && this.obelisks.filter((o) => o.team === u.team && !o.dead).length >= 3; }

  private parryWindow(u: Unit) {
    let w = .2;
    if (u.weapon === "swordshield") w += .05;
    w *= 1 + (u.hero?.mods.parry ?? 0) + (this.has(u, "mirror") ? .6 : 0);
    return w;
  }

  /** Damage pipeline. att may be null for environment damage. */
  damage(att: Unit | null, t: Unit, o: DmgOpts): "hit" | "blocked" | "parried" | "dodged" | "none" {
    if (t.dead || t.gone || t.kind === "echo" || this.over) return "none";
    if (att && att.team === t.team) return "none";
    const fx = this.engine.fx;
    const owner = att ? this.ownerOf(att) : null;
    const fromX = o.fromX ?? att?.x ?? t.x, fromZ = o.fromZ ?? att?.z ?? t.z;
    const dl = Math.hypot(t.x - fromX, t.z - fromZ) || 1;
    const dx = (t.x - fromX) / dl, dz = (t.z - fromZ) / dl;
    const hy = t.kind === "boss" ? 2.6 : t.kind === "beast" ? 1 : 1.25;

    if (t.kind === "obelisk" || t.kind === "reliquary") {
      if (this.isProtected(t)) {
        if (!o.dot) { fx.sparks(t.x - dx * t.radius, 1.5, t.z - dz * t.radius, 0x80a0ff, 8); audio.play("block", t.x, t.z); if (att === this.player) this.float(t.x, 4, t.z, "Печать: сначала разрушьте обелиск", "#90b0ff", 14); }
        return "blocked";
      }
      let d = o.dmg * (1 + (owner?.hero?.mods.structure ?? 0));
      if (att?.kind === "pilgrim") d *= .3;
      // siege without an escort of pilgrims is far less effective
      else if (!this.units.some((m) => m.kind === "pilgrim" && m.team === att?.team && !m.dead && dist(m, t) < 14)) d *= .35;
      t.hp -= d;
      t.combatT = this.time;
      if (!o.dot) {
        fx.sparks(t.x - dx * t.radius, 1.4, t.z - dz * t.radius, 0xffc080, 10);
        audio.play("stone", t.x, t.z);
        if (owner === this.player) this.float(t.x, 3, t.z, `${Math.round(d)}`, "#ffd8a0", 16);
      }
      if (t.hp <= 0) this.kill(t, owner);
      return "hit";
    }
    if (t.iframes > 0) {
      if (!o.dot && t.action.name === "dodge" && !t.action.flags.includes("dodged")) {
        t.action.flags.push("dodged");
        this.stat(t, "dodges");
        if (t.hero?.scars.has("shade")) t.st.shade = 3;
      }
      return "dodged";
    }
    if (t.kind === "boss" && t.dormant) this.wakeBoss();

    const ang = Math.abs(wrap(Math.atan2(-dx, -dz) - t.yaw));
    const blockArc = t.weapon === "swordshield" ? 1.7 : 1.45;
    const guarding = (t.blocking || t.st.shieldOn > 0) && ang < blockArc && o.blockable !== false && !o.dot;
    if (guarding) {
      if (t.blocking && t.blockT < this.parryWindow(t) && o.melee && att && !o.kick) {
        this.startAction(att, "parried", 0, 0, 1.35);
        att.openT = 1.35;
        att.vx = -dx * 3; att.vz = -dz * 3;
        t.stam = Math.min(t.maxStam, t.stam + (t.hero?.flags.has("duelist") ? t.maxStam : 30));
        this.stat(t, "parries");
        t.hitstop = att.hitstop = .16;
        const cx = (t.x + att.x) / 2, cz = (t.z + att.z) / 2;
        fx.sparks(cx, 1.35, cz, 0xfff0c0, 40, 10);
        fx.ring(cx, cz, 2.4, 0xfff0c0, .35);
        audio.play("parry", t.x, t.z);
        this.float(t.x, 2.4, t.z, "ПАРИРОВАНИЕ", "#fff0b0", 18);
        if (t === this.player || att === this.player) this.shake = Math.max(this.shake, .35);
        if (t.hero) this.gain(t, 15, t.hero.isPlayer ? "парирование" : undefined);
        if (t.hero?.scars.has("painMirror")) this.damage(t, att, { dmg: o.dmg * .6, poise: 30, blockable: false });
        return "parried";
      }
      if (o.kick) {
        t.blocking = false; t.st.shieldOn = 0;
        this.startAction(t, "stagger", 0, 0, 1.15);
        t.openT = 1.15;
        audio.play("kick", t.x, t.z);
        this.float(t.x, 2.3, t.z, "ЗАЩИТА ПРОБИТА", "#ffd040", 15);
      } else {
        let cost = o.dmg * (o.heavy ? .55 : .3) * (t.weapon === "swordshield" ? .65 : t.weapon === "daggers" ? 1.3 : 1);
        if (t.hero?.scars.has("bulwark")) cost *= .7;
        if (t.hero?.flags.has("duelist")) cost *= 2;
        t.stam -= cost;
        t.st.regenDelay = 1;
        this.stat(t, "blocks");
        const chip = o.dmg * (o.heavy ? .18 : .05) * (t.weapon === "swordshield" ? .4 : 1);
        t.hp = Math.max(1, t.hp - chip);
        t.vx += dx * (o.heavy ? 5 : 1.8); t.vz += dz * (o.heavy ? 5 : 1.8);
        const bx = t.x - dx * .6, bz = t.z - dz * .6;
        fx.sparks(bx, 1.25, bz, 0xffb050, o.heavy ? 24 : 12);
        audio.play("block", t.x, t.z);
        if (t.stam <= 0) {
          t.stam = 0; t.blocking = false;
          this.startAction(t, "stagger", 0, 0, 1.6);
          t.openT = 1.6;
          this.float(t.x, 2.3, t.z, "СТОЙКА СЛОМЛЕНА", "#ffd040", 16);
        } else if (att && o.melee) {
          att.hitstop = .08; t.hitstop = .08;
          // the blade bounces off the shield
          if (!o.heavy && (t.weapon === "swordshield" || t.weapon === "coffin") && att.kind !== "boss") this.startAction(att, "recoil", 0, 0, .55);
        }
        return "blocked";
      }
    }

    // ---- damage modifiers ----
    let dmg = o.dmg, poise = o.poise, exec = false;
    const ah = owner?.hero;
    if (t.openT > 0 && o.melee && !o.kick && att?.action.name === "execute") {
      exec = true;
      dmg *= 2.3 * (1 + (ah?.mods.execute ?? 0) + (ah?.scars.has("headsman") ? .3 : 0));
      t.openT = 0;
    }
    if (ah && owner) {
      dmg *= 1 + ah.mods.dmg + (o.heavy ? ah.mods.heavy : 0);
      if (ah.flags.has("glass")) dmg *= 1.35;
      if (ah.flags.has("berserk") && owner.hp < owner.maxHp * .4) dmg *= 1.3;
      if (ah.flags.has("martyr")) dmg *= .9;
      if (this.has(owner, "wolf") && t.hp < t.maxHp * .4) dmg *= 1.18;
      if (this.has(owner, "anvil")) poise *= 1.45;
      if (owner.st.shade > 0) dmg *= 1.25;
    }
    if (att?.kind === "pilgrim" && t.kind === "hero") dmg *= .7;
    if (t.kind === "pilgrim" && att?.kind === "hero") dmg *= 1.35;
    const th = t.hero;
    if (th) {
      let red = ARMORS[t.armor].reduce + th.mods.armor + th.armorLvl * .045;
      if (t.st.armorUp > 0) red += .3;
      for (const al of this.units)
        if (al !== t && al.hero && al.team === t.team && !al.dead && dist(al, t) < 8 && (al.hero.scars.has("shieldOath") || al.hero.flags.has("martyr"))) { red += .13; break; }
      dmg *= 1 - Math.min(.65, red);
      if (th.def.id === "bran" && ang > 2.1) { dmg *= .6; poise *= .5; if (!o.dot) audio.play("stone", t.x, t.z); }
    }
    if (att) {
      t.attackers.set((owner ?? att).id, this.time);
      t.lastHitBy = (owner ?? att).id;
      t.lastHitT = this.time;
      att.combatT = this.time;
    }
    t.combatT = this.time;

    // blood link splits damage
    if (t.st.link > 0 && !o.dot) {
      const partner = this.byId.get(t.st.linkId);
      if (partner && !partner.dead && dist(partner, t) < 18) {
        dmg *= .55;
        partner.hp = Math.max(1, partner.hp - dmg * .8);
        fx.blood(partner.x, 1.2, partner.z, 0, 0, 4);
      }
    }

    // poise, damped when several attackers focus one target
    if (!o.dot) {
      if (att && t.lastPoiseBy !== att.id && this.time - t.lastPoiseT < .9) poise *= .4;
      if (att) { t.lastPoiseBy = att.id; t.lastPoiseT = this.time; }
      const hyper = th?.flags.has("colossus") && ["light", "heavy"].includes(t.action.name);
      if (!hyper && t.action.name !== "stagger" && t.action.name !== "victim") t.poise -= poise * (t.action.name === "heavy" && t.armor === "heavy" ? .6 : 1);
    }

    if (t.st.undying > 0 && t.hp - dmg < 1) dmg = Math.max(0, t.hp - 1);
    if (th && t.hp - dmg <= 0) {
      if (th.scars.has("notToday") && !t.notTodayUsed) {
        t.notTodayUsed = true; dmg = t.hp - 1; t.iframes = 1;
        this.float(t.x, 2.6, t.z, "НЕ СЕГОДНЯ", "#ff8060", 18);
      }
    }
    if (th && t.hp < t.maxHp * .3) this.stat(t, "lowDmg", Math.round(dmg));
    t.hp -= dmg;
    t.bloodiness = Math.min(1, t.bloodiness + (dmg / t.maxHp) * (this.settings.gore ? .8 : 0));
    t.model.u.uBlood.value = t.bloodiness;
    if (att && o.melee && this.settings.gore) {
      att.bloodiness = Math.min(1, att.bloodiness + dmg / 4000);
      att.model.u.uBlood.value = att.bloodiness;
    }

    if (!o.dot) {
      t.flash = .12;
      const stop = exec ? .2 : o.heavy ? .12 : .065;
      if (o.melee && att) { att.hitstop = stop; }
      t.hitstop = stop;
      const k = o.knock ?? (o.kick ? 9 : o.heavy ? 6 : 2);
      const mass = t.kind === "boss" ? .1 : t.weapon === "coffin" ? .6 : 1;
      t.vx += dx * k * mass; t.vz += dz * k * mass;
      fx.blood(t.x - dx * .2, hy, t.z - dz * .2, dx, dz, Math.min(26, 4 + dmg / 9));
      if (o.color) fx.burst(t.x, hy, t.z, o.color, 8, .22, 3, .4);
      const snd = t.kind === "boss" || t.kind === "beast" ? "bone" : t.kind === "pilgrim" || t.armor === "light" ? "flesh" : "mail";
      audio.play(snd, t.x, t.z, o.heavy || exec ? 1.2 : .85);
      if (att === this.player || t === this.player) this.shake = Math.max(this.shake, exec ? .6 : o.heavy ? .32 : .12);
      if (t === this.player) this.hurtFx = Math.min(.8, this.hurtFx + dmg / t.maxHp * 2.5);
      if (att === this.player || t === this.player || owner === this.player)
        this.float(t.x + (Math.random() - .5) * .7, hy + .9, t.z, `${Math.round(dmg)}`, t === this.player ? "#ff6050" : exec ? "#ffd060" : "#fff2e0", exec ? 26 : o.heavy ? 20 : 15);
      if (t.action.name === "drink" || t.action.name === "charge") { t.action.name = "none"; t.charging = false; }
      if (t.poise <= 0 && t.kind !== "bell") {
        t.poise = t.maxPoise;
        this.startAction(t, "stagger", 0, 0, t.kind === "boss" ? 2.6 : 1.7);
        t.openT = t.action.rec;
        fx.ring(t.x, t.z, t.radius * 3, 0xffd050, .5);
        audio.play("bone", t.x, t.z);
        this.float(t.x, hy + 1.4, t.z, "ОГЛУШЁН — КАЗНЬ!", "#ffd040", 17);
      } else if (!exec && (t.action.name === "none" || t.kind === "pilgrim") && t.kind !== "boss" && !t.blocking) {
        this.startAction(t, "hurt", 0, 0, t.kind === "pilgrim" ? .4 : .24);
      }
    }
    if (owner?.hero) {
      let ls = owner.hero.mods.lifesteal + (this.has(owner, "leech") ? .09 : 0) + (owner.st.vamp > 0 ? .18 : 0) + (owner.hero.flags.has("vampire") ? .08 : 0);
      if (o.dot) ls = 0;
      if (ls) owner.hp = Math.min(owner.maxHp, owner.hp + dmg * ls);
      if (o.melee) {
        const id = owner.hero.def.id;
        const gainRes = (id === "bran" || id === "garret" || id === "ord" ? 9 : 6) * (1 + owner.hero.mods.resRegen);
        owner.res = Math.min(owner.maxRes, owner.res + gainRes);
        if (owner.st.fire > 0 || (o.heavy && this.has(owner, "ember"))) { t.st.burn = 3; t.st.dotBy = owner.id; }
        if (owner.weapon === "sickle") { t.st.bleed = 3; t.st.dotBy = owner.id; }
      }
    }
    if (th && this.has(t, "crown") && o.melee && att && !o.dot) att.hp = Math.max(1, att.hp - dmg * .2);
    if (t.hp <= 0) this.kill(t, owner, exec, dx, dz);
    return "hit";
  }

  ownerOf(u: Unit): Unit { return u.ownerId ? this.byId.get(u.ownerId) ?? u : u; }

  aoe(att: Unit, x: number, z: number, r: number, o: DmgOpts, each?: (t: Unit) => void) {
    for (const t of [...this.units]) {
      if (!this.isEnemy(att, t) || t.dead) continue;
      if (Math.hypot(t.x - x, t.z - z) > r + t.radius) continue;
      const res = this.damage(att, t, { fromX: x, fromZ: z, ...o });
      if (res === "hit") each?.(t);
    }
  }

  heal(src: Unit | null, t: Unit, amount: number) {
    if (t.dead) return;
    const was = t.hp;
    t.hp = Math.min(t.maxHp, t.hp + amount);
    const real = t.hp - was;
    if (real < 1) return;
    this.engine.fx.burst(t.x, 1, t.z, 0xff5060, 8, .14, 1.2);
    if (t === this.player || src === this.player) this.float(t.x, 2.4, t.z, `+${Math.round(real)}`, "#90f090", 15);
    if (src?.hero && src !== t && t.hero) {
      this.gain(src, real * .12);
      if (was < t.maxHp * .28 && this.time - t.lastHitT < 4) {
        this.stat(src, "saves");
        this.gain(src, 40, src.hero.isPlayer ? "спасение" : undefined);
      }
    }
  }

  stun(t: Unit, dur: number) {
    if (t.dead || t.kind === "obelisk" || t.kind === "reliquary" || t.kind === "bell" || t.iframes > 0) return;
    if (t.kind === "boss") dur *= .4;
    this.startAction(t, "stagger", 0, 0, dur);
    t.blocking = false;
  }

  kill(t: Unit, killer: Unit | null, exec = false, dx = 0, dz = 0) {
    if (t.dead) return;
    const fx = this.engine.fx;
    t.hp = 0;
    const th = t.hero;
    if (th?.relic && !t.falling) {
      th.relic = false;
      t.hp = t.maxHp * .5; t.iframes = 2;
      fx.ring(t.x, t.z, 4, 0xffa040, 1); fx.burst(t.x, 1, t.z, 0xffa040, 40, .3, 5);
      audio.play("bell", t.x, t.z);
      this.message(`${t.name} восстаёт из пепла — реликвия израсходована!`, "#ffb060");
      return;
    }
    t.dead = true; t.deadT = 0; t.blocking = false; t.openT = 0; t.charging = false;
    t.action = newAction();
    t.st = newSt();
    if (!killer && this.time - t.lastHitT < 8) killer = this.byId.get(t.lastHitBy) ?? null;
    audio.play(exec ? "execute" : "death", t.x, t.z);

    // dismemberment on executions
    if (exec && this.settings.gore && t.model.kind === "human") {
      const j = t.model.joints;
      const parts = this.settings.gore >= 2 ? [j.head, Math.random() < .5 ? j.shR : j.shL, ...(Math.random() < .5 ? [j.lgL] : [])] : [Math.random() < .5 ? j.head : j.elL];
      for (const part of parts) {
        if (!part.visible) continue;
        const clone = part.clone(true);
        const wp = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        part.updateWorldMatrix(true, false);
        part.matrixWorld.decompose(wp, q, s);
        clone.position.copy(wp); clone.quaternion.copy(q); clone.scale.copy(s);
        part.visible = false;
        t.action.flags.push("cut");
        fx.chunk(clone, dx * 3 + (Math.random() - .5) * 4, 3 + Math.random() * 3, dz * 3 + (Math.random() - .5) * 4);
        fx.blood(wp.x, wp.y, wp.z, dx, dz, 30);
      }
      for (let i = 0; i < 5; i++) fx.decals.add(t.x + (Math.random() - .5) * 2, t.z + (Math.random() - .5) * 2, 1 + Math.random() * 1.4);
    }
    if (exec && killer?.hero) {
      this.stat(killer, "executions");
      if (killer.hero.scars.has("headsman")) this.heal(killer, killer, killer.maxHp * .15);
    }
    if (this.settings.gore && !t.falling && !["obelisk", "reliquary", "bell", "double"].includes(t.kind)) fx.decals.add(t.x, t.z, 1.8 + Math.random());

    const k = killer?.kind === "hero" ? killer : killer?.ownerId ? this.ownerOf(killer) : null;
    const nearby = (team: number, r: number) => this.units.filter((u) => u.kind === "hero" && u.team === team && !u.dead && dist(u, t) < r);

    switch (t.kind) {
      case "hero": {
        th!.deaths++;
        th!.disguise = 0;
        if (th!.boxed) { const b = this.byId.get(th!.boxed); if (b) { b.model.root.scale.setScalar(b.model.root.scale.y); b.st.boxed = 0; } th!.boxed = null; }
        this.score[1 - t.team]++;
        const drop = Math.round(th!.wallet * .4) + 25;
        th!.wallet -= Math.round(th!.wallet * .4);
        if (!t.falling) this.spawnStain(t, drop);
        t.respawnT = (7 + th!.level * .9) * (this.quick ? .55 : 1);
        if (k?.hero) {
          k.hero.kills++;
          this.gain(k, 130 + th!.level * 14, k.hero.isPlayer ? "убийство" : undefined);
          if (k.weapon === "greatsword" || k.weapon === "axe") if (k.hero.def.id === "garret") k.hero.swordWeight = Math.min(5, k.hero.swordWeight + 1);
        }
        for (const [id, when] of t.attackers) {
          const a = this.byId.get(id);
          if (a?.hero && a !== k && this.time - when < 10) { a.hero.assists++; this.gain(a, 70); }
        }
        t.attackers.clear();
        const by = k ? k.name : killer?.kind === "boss" ? "Архиерей Гнили" : t.falling ? "Бездна" : killer ? "Стражи" : "Карта";
        this.message(`${by} ${exec ? "казнил(а)" : "сразил(а)"} — ${t.name}`, t.team === 0 ? "#ff8070" : "#80d0ff");
        if (t === this.player) this.announce = { title: "ВЫ ПОГИБЛИ", sub: "Часть пепла осталась в Пятне души", t: 3 };
        else if (k === this.player) this.announce = { title: exec ? "КАЗНЬ" : "ВРАГ ПОВЕРЖЕН", sub: t.name, t: 2 };
        if (th!.flags.has("deathburst")) this.deathBurst(t);
        break;
      }
      case "pilgrim": {
        if (k?.hero) {
          this.gain(k, t.mutated ? 45 : 26, k.hero.isPlayer ? "паломник" : undefined);
          this.stat(k, "creeps");
          if (k.hero.def.id === "garret" && exec) k.hero.swordWeight = Math.min(5, k.hero.swordWeight + 1);
        }
        for (const a of nearby(1 - t.team, 14)) if (a !== k) this.gain(a, 12);
        t.respawnT = 14;
        break;
      }
      case "boss": {
        this.bossRespawn = this.quick ? 200 : 420;
        const team = k?.team ?? (t.lastHitBy ? this.byId.get(t.lastHitBy)?.team : 0) ?? 0;
        for (const u of this.units) if (u.kind === "hero" && u.team === team) { this.gain(u, 220); }
        const holder = k ?? nearby(team, 30)[0];
        if (holder?.hero) {
          holder.hero.relic = true;
          this.message(`${holder.name} получает реликвию «Воскресший уголь»`, "#ffb060");
        }
        this.announce = { title: "АРХИЕРЕЙ ПОВЕРЖЕН", sub: team === 0 ? "Реликвия досталась Тлеющим" : "Реликвия досталась Утопшим", t: 4 };
        fx.burst(t.x, 2, t.z, 0xb040ff, 90, .5, 8, 1.4);
        t.respawnT = 25;
        break;
      }
      case "obelisk": {
        for (const u of this.units) if (u.kind === "hero" && u.team !== t.team) this.gain(u, 120);
        this.announce = { title: t.team === 1 ? "ОБЕЛИСК ВРАГА ПАЛ" : "ВАШ ОБЕЛИСК ПАЛ", sub: LANE_NAMES[t.lane!] + " · печать Реликвария ослабла", t: 4 };
        if (t.extra) {
          t.extra.visible = false;
          for (let i = 0; i < 8; i++) {
            const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(.3 + Math.random() * .5, 0), MATS.stone);
            rock.position.set(t.x, 1 + Math.random() * 4, t.z);
            fx.chunk(rock, (Math.random() - .5) * 9, 2 + Math.random() * 6, (Math.random() - .5) * 9);
          }
        }
        fx.smoke(t.x, 2, t.z, 0x6a5a50, 30, 3, .5);
        fx.burst(t.x, 5, t.z, t.team ? 0x30ffd0 : 0xff6020, 60, .5, 8, 1.2);
        audio.play("boom", t.x, t.z, 1.4);
        this.shake = Math.max(this.shake, .5);
        break;
      }
      case "reliquary": {
        this.over = { winner: 1 - t.team };
        fx.burst(t.x, 4, t.z, t.team ? 0x30ffd0 : 0xff6020, 250, .8, 14, 2.4);
        fx.ring(t.x, t.z, 30, 0xffe0b0, 2);
        audio.play("boom"); audio.play("horn");
        this.shake = 1.2;
        if (t.extra) t.extra.visible = false;
        break;
      }
      case "beast": {
        t.respawnT = 3;
        const o = this.byId.get(t.ownerId!);
        if (o?.hero) { o.hero.pet = null; o.cd[2] = 10; if (o.hero.flags.has("deathburst")) this.deathBurst(t); }
        break;
      }
      case "double": {
        t.respawnT = 2;
        const o = this.byId.get(t.ownerId!);
        if (o?.hero) { o.hero.dbl = null; if (o.hero.flags.has("deathburst")) this.deathBurst(t); }
        break;
      }
      case "bell": {
        t.respawnT = .1;
        const o = this.byId.get(t.ownerId!);
        if (o?.hero) o.hero.bellIds = o.hero.bellIds.filter((i) => i !== t.id);
        break;
      }
    }
  }

  private deathBurst(t: Unit) {
    const src = this.ownerOf(t);
    this.engine.fx.ring(t.x, t.z, 5, 0xff6020, .5, .3, true, .5);
    this.engine.fx.burst(t.x, 1, t.z, 0xff6020, 50, .5, 8);
    audio.play("boom", t.x, t.z);
    this.aoe(src, t.x, t.z, 5, { dmg: 160 + (src.hero?.level ?? 1) * 8, poise: 60, blockable: false, knock: 8 });
  }

  spawnStain(t: Unit, amount: number) {
    const g = new THREE.Group();
    const col = t.team === 0 ? 0xffa050 : 0x50ffd0;
    const a = glowSprite(col, 1.8, .85), b = glowSprite(0xffffff, .5, .9);
    a.position.y = .6; b.position.y = .75;
    const ring = new THREE.Mesh(new THREE.CircleGeometry(.9, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .25, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = .06;
    g.add(a, b, ring);
    const x = t.x, z = t.z;
    g.position.set(x, 0, z);
    this.engine.scene.add(g);
    this.stains.push({ id: this.nextId++, x, z, team: t.team, owner: t.id, amount, carrier: null, mesh: g });
  }

  removeStain(s: Stain) {
    this.engine.scene.remove(s.mesh);
    this.stains = this.stains.filter((x) => x !== s);
  }

  private updateStains() {
    for (const s of [...this.stains]) {
      const owner = this.byId.get(s.owner)!;
      if (s.carrier) {
        const c = this.byId.get(s.carrier)!;
        if (c.dead) { s.carrier = null; s.x = c.x; s.z = c.z; continue; }
        s.x = c.x; s.z = c.z;
        s.mesh.position.set(c.x - Math.sin(c.yaw) * .6, .9, c.z - Math.cos(c.yaw) * .6);
        s.mesh.scale.setScalar(.45);
        if (!owner.dead && dist(c, owner) < 4) {
          owner.hero!.wallet += s.amount;
          this.gain(c, 30, c.hero?.isPlayer ? "спасённая душа" : undefined);
          this.stat(c, "saves");
          audio.play("soul", c.x, c.z);
          this.removeStain(s);
        }
        continue;
      }
      s.mesh.position.set(s.x, Math.sin(this.time * 2 + s.id) * .12, s.z);
      for (const u of this.units) {
        if (u.kind !== "hero" || u.dead || Math.hypot(u.x - s.x, u.z - s.z) > 1.3) continue;
        if (u.id === s.owner) {
          u.hero!.wallet += s.amount;
          if (u.hero!.isPlayer) { this.float(u.x, 2.4, u.z, `Душа возвращена: +${s.amount}`, "#ffd8a0", 16); audio.play("soul"); }
          this.removeStain(s);
        } else if (u.team === s.team) {
          s.carrier = u.id;
          if (u === this.player) this.float(u.x, 2.4, u.z, `Вы несёте душу: ${owner.name}`, "#a0e0ff", 15);
        } else {
          this.gain(u, s.amount * .7, u.hero!.isPlayer ? "душа сожрана" : undefined);
          audio.play("soul", u.x, u.z);
          this.engine.fx.burst(u.x, 1, u.z, 0x9040ff, 18, .2, 2);
          if (owner === this.player) this.message(`${u.name} сожрал вашу душу!`, "#c080ff");
          this.removeStain(s);
        }
        break;
      }
    }
  }

  // ================= projectiles =================
  shoot(owner: Unit, o: { yaw: number; speed: number; dmg: number; poise: number; range: number; kind: string; color: number; pierce?: boolean; radius?: number; y?: number; onHit?: (t: Unit) => void; onEnd?: (x: number, z: number) => void }) {
    let mesh: THREE.Object3D;
    if (o.kind === "arrow") mesh = this.arrowMesh();
    else if (o.kind === "blade") {
      mesh = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(.16, .04, 1.6), new THREE.MeshStandardMaterial({ color: 0xb0a098, metalness: .9, roughness: .3, emissive: 0x401000 }));
      mesh.add(b);
    } else {
      mesh = new THREE.Group();
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(o.kind === "spike" ? .14 : .18, 0), new THREE.MeshBasicMaterial({ color: o.color }));
      if (o.kind === "spike" || o.kind === "harpoon") core.scale.set(.6, .6, 4);
      mesh.add(core, glowSprite(o.color, 1.5, .8));
    }
    const y = o.y ?? 1.25;
    mesh.position.set(owner.x, y, owner.z);
    mesh.rotation.y = o.yaw;
    this.engine.scene.add(mesh);
    this.projectiles.push({
      x: owner.x + Math.sin(o.yaw) * .6, y, z: owner.z + Math.cos(o.yaw) * .6, vx: Math.sin(o.yaw) * o.speed, vz: Math.cos(o.yaw) * o.speed,
      team: owner.team, owner: owner.id, dmg: o.dmg, poise: o.poise, life: o.range / o.speed, kind: o.kind, mesh, hit: new Set(),
      pierce: !!o.pierce, radius: o.radius ?? .35, color: o.color, onHit: o.onHit, onEnd: o.onEnd,
    });
  }

  arrowMesh() {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, .9, 4).rotateX(Math.PI / 2), MATS.wood);
    const head = new THREE.Mesh(new THREE.ConeGeometry(.05, .16, 4).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9affd0, emissive: 0x20a070 }));
    head.position.z = .5;
    const fl = new THREE.Mesh(new THREE.BoxGeometry(.11, .005, .18), new THREE.MeshBasicMaterial({ color: 0x804030 }));
    fl.position.z = -.4;
    g.add(shaft, head, fl);
    return g;
  }

  stickArrow(owner: number, x: number, y: number, z: number, yaw: number, host: Unit | null) {
    const m = this.arrowMesh();
    m.rotation.set(host ? .2 : .5, yaw, 0);
    if (host) {
      host.model.joints.chest.add(m);
      m.position.set((Math.random() - .5) * .35, Math.random() * .3, (Math.random() - .5) * .4);
      m.rotation.set((Math.random() - .5) * .6, yaw - host.yaw, 0);
      host.arrowsIn++;
    } else {
      m.position.set(x, Math.max(.2, y * .5), z);
      this.engine.scene.add(m);
    }
    this.arrows.push({ x, y, z, owner, host: host?.id ?? null, mesh: m });
  }

  removeArrow(a: StuckArrow) {
    a.mesh.parent?.remove(a.mesh);
    if (a.host) { const h = this.byId.get(a.host); if (h) h.arrowsIn = Math.max(0, h.arrowsIn - 1); }
    this.arrows = this.arrows.filter((x) => x !== a);
  }

  private updateProjectiles(dt: number) {
    for (const p of [...this.projectiles]) {
      p.life -= dt;
      const px = p.x, pz = p.z;
      p.x += p.vx * dt; p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      if (p.kind === "blade") p.mesh.rotation.y += dt * 20;
      else if (p.kind !== "arrow" && Math.random() < .9) this.engine.fx.glow.emit(p.x, p.y, p.z, (Math.random() - .5), (Math.random() - .5), (Math.random() - .5), new THREE.Color(p.color), .28, .35, -.5, .8);
      const owner = this.byId.get(p.owner)!;
      let end = p.life <= 0;
      let stuck: Unit | null = null;
      for (const t of this.units) {
        if (end || t.dead || t.gone || t.team === p.team || p.hit.has(t.id) || t.kind === "echo") continue;
        // segment distance to avoid tunnelling
        const sx = p.x - px, sz = p.z - pz;
        const l2 = sx * sx + sz * sz || 1;
        const k = Math.max(0, Math.min(1, ((t.x - px) * sx + (t.z - pz) * sz) / l2));
        if (Math.hypot(t.x - (px + sx * k), t.z - (pz + sz * k)) > t.radius + p.radius) continue;
        p.hit.add(t.id);
        const res = this.damage(owner, t, { dmg: p.dmg, poise: p.poise, fromX: px, fromZ: pz, knock: 1.5 });
        if (res === "dodged" || res === "none") continue;
        if (res === "hit") { p.onHit?.(t); stuck = t; }
        if (!p.pierce || res !== "hit") end = true;
      }
      if (!rectAt(p.x, p.z) && !inChasm(p.x, p.z)) { end = true; if (p.kind !== "arrow") this.engine.fx.sparks(p.x, p.y, p.z, p.color, 6); else audio.play("stone", p.x, p.z); }
      if (end) {
        this.engine.scene.remove(p.mesh);
        this.disposeObject(p.mesh);
        this.projectiles.splice(this.projectiles.indexOf(p), 1);
        if (p.kind === "arrow" && owner.hero) this.stickArrow(owner.id, p.x, p.y, p.z, Math.atan2(p.vx, p.vz), stuck && !stuck.dead && stuck.kind !== "obelisk" && stuck.kind !== "reliquary" ? stuck : null);
        p.onEnd?.(p.x, p.z);
      }
    }
  }

  // ================= messages =================
  message(text: string, color: string) {
    this.feed.push({ id: this.nextId++, text, color, t: this.time });
    if (this.feed.length > 6) this.feed.shift();
  }
  float(x: number, y: number, z: number, text: string, color: string, size: number) {
    this.floats.push({ x, y, z, text, color, t: 0, size });
    if (this.floats.length > 40) this.floats.shift();
  }

  // ================= main update =================
  update(dt: number) {
    this.time += dt;
    if (this.announce) { this.announce.t -= dt; if (this.announce.t <= 0) this.announce = null; }
    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.hurtFx = Math.max(0, this.hurtFx - dt * 1.2);
    for (const f of this.floats) f.t += dt;
    this.floats = this.floats.filter((f) => f.t < 1.3);

    if (!this.over) {
      this.updateMatch(dt);
      for (const u of this.units) if (u.brain && !u.dead) updateBot(this, u, dt);
    } else {
      this.overT += dt;
      for (const u of this.units) { u.moveX = u.moveZ = 0; u.blockHeld = false; }
    }

    for (const u of [...this.units]) this.updateUnit(u, dt);
    this.separate();
    this.updateProjectiles(dt);
    for (const h of [...this.hazards]) {
      h.t += dt;
      updateHazard(this, h, dt);
      if (h.t >= h.dur) this.removeHazard(h);
    }
    this.updateStains();
    // pick up own arrows
    for (const a of [...this.arrows]) {
      const o = this.byId.get(a.owner);
      if (!o?.hero || o.dead) continue;
      if (a.host) {
        const host = this.byId.get(a.host)!;
        a.x = host.x; a.z = host.z;
        if (host.dead || host.gone) { this.engine.scene.attach(a.mesh); a.mesh.position.set(host.x, .15, host.z); a.host = null; host.arrowsIn = 0; }
      } else if (Math.hypot(o.x - a.x, o.z - a.z) < 1.4) {
        o.hero.arrows = Math.min(o.hero.maxArrows, o.hero.arrows + 1);
        this.removeArrow(a);
      }
    }
    // remove dead temporaries
    for (const u of [...this.units]) {
      if (u.dead && u.kind !== "hero" && u.kind !== "boss" && u.kind !== "obelisk" && u.kind !== "reliquary" && u.deadT > u.respawnT) this.removeUnit(u);
    }
    this.syncVisuals(dt);
  }

  removeUnit(u: Unit) {
    u.gone = true;
    this.engine.scene.remove(u.model.root);
    if (u.extra) this.engine.scene.remove(u.extra);
    if (u.ring) this.engine.scene.remove(u.ring);
    if (u.trail) this.engine.scene.remove(u.trail.mesh);
    for (const a of this.arrows) if (a.host === u.id) { this.engine.scene.add(a.mesh); a.mesh.position.set(u.x, .15, u.z); a.host = null; }
    this.units.splice(this.units.indexOf(u), 1);
    // free GPU memory: minions are created and destroyed all match long
    this.disposeObject(u.model.root);
    u.model.mats.forEach((m) => m.dispose());
    if (u.extra) this.disposeObject(u.extra);
    if (u.ring) { u.ring.geometry.dispose(); (u.ring.material as THREE.Material).dispose(); }
    if (u.trail) { u.trail.mesh.geometry.dispose(); u.trail.mat.dispose(); }
  }

  disposeObject(o: THREE.Object3D) {
    o.traverse((c) => { if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).geometry.dispose(); });
  }

  addHazard(h: Omit<Hazard, "t" | "tick" | "hit">) {
    const hz: Hazard = { ...h, t: 0, tick: 0, hit: new Set() };
    if (hz.mesh) this.engine.scene.add(hz.mesh);
    this.hazards.push(hz);
    return hz;
  }
  removeHazard(h: Hazard) {
    if (h.mesh) { this.engine.scene.remove(h.mesh); this.disposeObject(h.mesh); }
    const i = this.hazards.indexOf(h);
    if (i >= 0) this.hazards.splice(i, 1);
  }

  wakeBoss() {
    if (!this.boss.dormant || this.boss.dead) return;
    this.boss.dormant = false;
    this.message("Архиерей Гнили пробудился в Катакомбах", "#c080ff");
    audio.play("horn", this.boss.x, this.boss.z, 1.5);
    this.engine.fx.ring(this.boss.x, this.boss.z, 10, 0x9040ff, 1.2);
  }

  private updateMatch(dt: number) {
    // eclipse
    this.eclipseT -= dt;
    if (this.eclipseT <= 0) {
      this.eclipse = !this.eclipse;
      if (this.eclipse) {
        this.eclipseCount++;
        this.eclipseT = this.quick ? 60 : 110;
        this.announce = { title: "ЗАТМЕНИЕ", sub: "Паломники мутируют. Архиерей Гнили пробуждается.", t: 5 };
        this.message("Наступило затмение", "#c080ff");
        audio.play("horn");
        this.wakeBoss();
        for (const u of this.units) if (u.kind === "pilgrim" && !u.dead) this.mutate(u);
      } else {
        this.eclipseT = this.quick ? 150 : 480;
        this.message("Затмение миновало", "#e8d4a8");
      }
    }
    if (this.boss.dead) {
      this.bossRespawn -= dt;
      if (this.bossRespawn <= 0) {
        const b = this.boss;
        b.dead = false; b.hp = b.maxHp; b.x = BOSS_POS.x; b.z = BOSS_POS.z; b.dormant = !this.eclipse; b.model.root.visible = true;
        Object.values(b.model.joints).forEach((j) => (j.visible = true));
        b.model.joints.body.rotation.set(0, 0, 0);
        if (this.eclipse) this.message("Архиерей Гнили восстал вновь", "#c080ff");
      }
    }
    // pilgrim waves
    this.waveT -= dt;
    if (this.waveT <= 0) {
      this.waveT = this.quick ? 24 : 32;
      const alive = this.units.filter((u) => u.kind === "pilgrim" && !u.dead).length;
      if (alive < 30)
        for (let team = 0; team < 2; team++)
          for (let lane = 0; lane < 3; lane++) {
            const n = lane === 1 ? 3 : 2;
            for (let i = 0; i < n; i++) this.spawnQueue.push([team, lane, i]);
          }
    }
    // build at most one minion per step so a wave never causes a frame hitch
    const next = this.spawnQueue.shift();
    if (next) this.spawnPilgrim(...next);
    // bonfire capture
    for (let i = 0; i < this.bonfires.length; i++) {
      const b = this.bonfires[i];
      if (!b.fixed) {
        let a = 0, e = 0;
        for (const u of this.units) if (u.kind === "hero" && !u.dead && Math.hypot(u.x - b.x, u.z - b.z) < 4.5) (u.team === 0 ? a++ : e++);
        if (a && !e) b.progress = Math.max(-1, b.progress - dt * .22 * Math.min(2, a));
        if (e && !a) b.progress = Math.min(1, b.progress + dt * .22 * Math.min(2, e));
        const owner = b.progress <= -.99 ? 0 : b.progress >= .99 ? 1 : Math.abs(b.progress) < .05 ? -1 : b.owner;
        if (owner !== b.owner) {
          b.owner = owner;
          if (owner >= 0) {
            this.message(`${b.name} захвачен ${owner === 0 ? "Тлеющими" : "Утопшими"}`, owner === 0 ? "#80c0ff" : "#ff8070");
            this.engine.fx.ring(b.x, b.z, 5, owner === 0 ? 0xff7020 : 0x20e0c0, 1);
            audio.play("fire", b.x, b.z);
            for (const u of this.units) if (u.kind === "hero" && u.team === owner && !u.dead && Math.hypot(u.x - b.x, u.z - b.z) < 6) this.gain(u, 60, u.hero!.isPlayer ? "костёр" : undefined);
          }
        }
      }
      const vis = this.engine.world.bonfires[i];
      vis.light.color = b.owner === 0 ? 0xff7a2a : b.owner === 1 ? 0x2ad8b8 : 0x9a8a80;
      // carried allies revive at bonfires
      for (const u of this.units) {
        const h = u.hero;
        if (h?.carrying && !u.dead && b.owner === u.team && Math.hypot(u.x - b.x, u.z - b.z) < 4) {
          const ally = this.byId.get(h.carrying)!;
          h.carrying = null;
          if (ally.dead) {
            this.respawn(ally, b.x + 1.5, b.z);
            if (h.muts[2] !== 1) ally.hp = ally.maxHp * .6;
            this.stat(u, "saves");
            this.gain(u, 120, h.isPlayer ? "воскрешение" : undefined);
            this.message(`${u.name} воскресил(а) союзника: ${ally.name}`, "#90f0a0");
            audio.play("heal", b.x, b.z);
          }
        }
      }
    }
    // structures shoot
    for (const s of [...this.obelisks, ...this.reliquaries]) {
      if (s.dead) continue;
      s.specialT -= dt;
      if (s.specialT > 0) continue;
      const range = s.kind === "reliquary" ? 16 : 13;
      let best: Unit | null = null, bs = 1e9;
      for (const t of this.units) {
        if (t.dead || t.team === s.team || t.team === 2 || t.kind === "echo" || t.kind === "obelisk" || t.kind === "reliquary") continue;
        const d = dist(s, t);
        if (d > range) continue;
        const score = d + (t.kind === "hero" ? 6 : 0);
        if (score < bs) { bs = score; best = t; }
      }
      if (!best) continue;
      s.specialT = s.kind === "reliquary" ? 1.2 : 1.9;
      const col = s.team === 0 ? 0xff6a20 : 0x20e0c0;
      this.shoot(s, { yaw: yawTo(s, best), speed: 17, dmg: s.kind === "reliquary" ? 190 : 135, poise: 25, range: range + 5, kind: "soul", color: col, y: 1.5, radius: .4 });
      audio.play("magic", s.x, s.z, .6);
    }
    // catacomb traps
    this.trapT += dt;
    const phase = this.trapT % 4.5;
    const up = phase > 3.6;
    this.engine.world.traps.forEach((g, i) => {
      const target = up ? 0 : phase > 3 ? -.8 : -1;
      g.position.y += (target - g.position.y) * Math.min(1, dt * 18);
      const tr = TRAPS[i];
      if (up && phase - dt <= 3.6) {
        audio.play("chain", tr.x, tr.z);
        for (const u of [...this.units])
          if (!u.dead && u.kind !== "obelisk" && u.kind !== "echo" && Math.abs(u.x - tr.x) < 1.6 && Math.abs(u.z - tr.z) < 1.6)
            this.damage(null, u, { dmg: 130, poise: 45, blockable: false, fromX: tr.x, fromZ: tr.z, knock: 2 });
      }
    });
  }

  mutate(u: Unit) {
    if (u.mutated) return;
    u.mutated = true;
    u.maxHp *= 1.7; u.hp *= 1.7; u.power = 1.5;
    const old = u.model;
    u.model = pilgrimModel(u.team, true, this.rimFor(u.team));
    u.model.root.position.copy(old.root.position);
    this.engine.scene.remove(old.root);
    this.disposeObject(old.root);
    old.mats.forEach((m) => m.dispose());
    this.engine.scene.add(u.model.root);
    this.engine.fx.burst(u.x, 1, u.z, 0xb040ff, 14, .2, 2);
  }

  private spawnPilgrim(team: number, lane: number, i: number) {
    const path = LANE_PATHS[lane];
    const start = team === 0 ? path[0] : path[path.length - 1];
    const m = pilgrimModel(team, false, this.rimFor(team));
    this.engine.scene.add(m.root);
    const u = this.makeUnit("pilgrim", team, "Паломник", start[0] + (Math.random() - .5) * 2, start[1] + (i - 1) * 1.4, m, 230 + this.time * .35, .45);
    u.lane = lane;
    u.wp = team === 0 ? 1 : path.length - 2;
    u.weapon = team === 0 ? "sword" : "sickle";
    u.armor = "light";
    u.maxPoise = u.poise = 45;
    this.attachRing(u, .6);
    if (this.eclipse) this.mutate(u);
  }

  respawn(u: Unit, x?: number, z?: number) {
    const h = u.hero!;
    const slot = Math.random() * 8 - 4;
    u.dead = false; u.falling = false; u.y = 0;
    u.x = x ?? BASE_POS[u.team].x; u.z = z ?? BASE_POS[u.team].z + slot;
    u.hp = u.maxHp; u.stam = u.maxStam; u.poise = u.maxPoise;
    u.vx = u.vz = 0; u.iframes = 1.5; u.action = newAction(); u.st = newSt();
    u.bloodiness = 0; u.model.u.uBlood.value = 0; u.notTodayUsed = false;
    h.flasks = h.maxFlasks; h.arrows = h.maxArrows; h.thrown = false; h.debt = 0;
    if (h.merged > 0) h.merged = .001;
    for (const j of Object.values(u.model.joints)) j.visible = true;
    u.model.root.visible = true;
    u.model.joints.body.rotation.set(0, 0, 0);
    u.model.joints.body.position.set(0, 0, 0);
    for (const o of this.units) if (o.hero?.carrying === u.id) o.hero.carrying = null;
    this.engine.fx.burst(u.x, 1, u.z, u.team === 0 ? 0xff8030 : 0x30e0c0, 30, .25, 3);
    if (u === this.player) audio.play("fire");
  }

  private updatePilgrim(u: Unit) {
    u.moveX = u.moveZ = 0;
    let target: Unit | null = null, bd = 9;
    for (const t of this.units) {
      if (!this.targetable(u, t) || t.team === 2) continue;
      const d = dist(u, t) - t.radius;
      if (d < bd) { bd = d; target = t; }
    }
    if (target) {
      u.aimYaw = yawTo(u, target);
      if (bd < 1.9) {
        if (this.canAct(u) && u.specialT <= 0) {
          this.attack(u, false);
          u.action.wind *= 1.3;
          u.specialT = 1.2 + Math.random();
        }
      } else { u.moveX = Math.sin(u.aimYaw); u.moveZ = Math.cos(u.aimYaw); }
      return;
    }
    const path = LANE_PATHS[u.lane!];
    const p = path[u.wp!];
    const dx = p[0] - u.x, dz = p[1] - u.z;
    const d = Math.hypot(dx, dz);
    if (d < 3) u.wp = Math.max(0, Math.min(path.length - 1, u.wp! + (u.team === 0 ? 1 : -1)));
    else { u.moveX = dx / d; u.moveZ = dz / d; u.aimYaw = Math.atan2(dx, dz); }
  }

  private updateBoss(u: Unit, dt: number) {
    u.moveX = u.moveZ = 0;
    if (u.dormant) return;
    let target: Unit | null = null, bd = 22;
    for (const t of this.units) {
      if (t.dead || t.team === 2 || t.kind === "obelisk" || t.kind === "reliquary" || t.kind === "echo" || (t.hero?.disguise ?? 0) > 0) continue;
      const d = dist(u, t) - (t.id === u.lastHitBy ? 6 : 0);
      if (d < bd) { bd = d; target = t; }
    }
    const fromLair = Math.hypot(u.x - BOSS_POS.x, u.z - BOSS_POS.z);
    if (!target || fromLair > 52) {
      if (fromLair > 1.5) {
        u.aimYaw = yawTo(u, BOSS_POS);
        u.moveX = Math.sin(u.aimYaw); u.moveZ = Math.cos(u.aimYaw);
      }
      if (fromLair < 3 && this.time - u.combatT > 8) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * .03 * dt);
      return;
    }
    const d = dist(u, target);
    u.aimYaw = yawTo(u, target);
    u.specialT -= dt;
    if (d > 4) { u.moveX = Math.sin(u.aimYaw); u.moveZ = Math.cos(u.aimYaw); }
    if (!this.canAct(u)) return;
    if (u.specialT <= 0 && d < 9) {
      u.specialT = 9;
      this.startAction(u, "heavy", 1.3, .15, 1.0, 0, { ...STYLES.hammer.heavy, range: 0 });
      u.action.flags.push("nova");
      this.telegraph(u, "heavy");
      this.addHazard({ type: "novaWarn", x: u.x, z: u.z, r: 8.5, dur: 1.3, team: 2, owner: u.id, power: 1 });
    } else if (d < 5.2 && Math.random() < dt * 3) {
      const heavy = Math.random() < .35;
      const combo = Math.floor(Math.random() * 3);
      const base = heavy ? STYLES.hammer.heavy : STYLES.hammer.light[combo];
      const def = { ...base, range: 5.2, arc: heavy ? 2.2 : 2.6, dmg: heavy ? 260 : 150, poise: heavy ? 110 : 55, lunge: 2 };
      u.yaw = u.aimYaw;
      this.startAction(u, heavy ? "heavy" : "light", def.wind * 1.4, def.active, def.rec * 1.1, combo, def);
      this.telegraph(u, heavy ? "heavy" : "light");
    }
  }

  private updateUnit(u: Unit, rawDt: number) {
    let dt = rawDt;
    if (u.kind === "obelisk" || u.kind === "reliquary") return;
    if (u.kind === "bell" && !u.dead) { u.vx = u.vz = 0; u.action = newAction(); u.flash = 0; return; }
    if (u.hitstop > 0) { u.hitstop -= dt; dt *= .05; }
    const h = u.hero;
    if (u.falling) {
      u.y -= (6 - u.y) * rawDt * 2.2;
      if (u.y < -14 && !u.dead) this.kill(u, null);
      if (u.y < -24) { u.model.root.visible = false; u.falling = !u.dead ? u.falling : false; }
    }
    if (u.dead) {
      u.deadT += rawDt;
      if (h) {
        u.respawnT -= rawDt;
        if (u.respawnT <= 0 && !this.units.some((o) => o.hero?.carrying === u.id && !o.dead)) this.respawn(u);
      }
      u.speed = 0;
      // corpses of minions sink into the ground before vanishing
      if (u.kind !== "hero" && u.deadT > u.respawnT - 2) u.y -= rawDt * .5;
      return;
    }
    // timers
    u.iframes = Math.max(0, u.iframes - dt);
    u.openT = Math.max(0, u.openT - dt);
    u.flash = Math.max(0, u.flash - rawDt);
    u.blockT += dt;
    for (let i = 0; i < 4; i++) u.cd[i] = Math.max(0, u.cd[i] - dt);
    const st = u.st;
    for (const k of ["burn", "bleed", "poison", "slow", "vamp", "fire", "undying", "link", "reveal", "shade", "armorUp", "shieldOn", "boxed", "dark", "mark"] as const) if (st[k] > 0) st[k] = Math.max(0, st[k] - dt);
    st.regenDelay = Math.max(0, st.regenDelay - dt);
    const dot = (st.burn > 0 ? 22 : 0) + (st.bleed > 0 ? 16 : 0) + (st.poison > 0 ? 20 : 0);
    if (dot) {
      this.damage(this.byId.get(st.dotBy) ?? null, u, { dmg: dot * dt, poise: 0, dot: true });
      if (u.dead) return;
      if (st.burn > 0 && Math.random() < .4) this.engine.fx.flame(u.x, .8 + Math.random(), u.z, .6, 0xff6a18, .3);
      if (st.bleed > 0 && Math.random() < dt * 4 && this.settings.gore) this.engine.fx.blood(u.x, 1, u.z, 0, 0, 2);
      if (st.poison > 0 && Math.random() < .2) this.engine.fx.burst(u.x, 1.2, u.z, 0x70ff30, 1, .12, .5);
    }
    if (st.fire > 0 && u.model.weaponTip.parent) {
      const p = new THREE.Vector3();
      (Math.random() < .5 ? u.model.weaponTip : u.model.weaponBase).getWorldPosition(p);
      this.engine.fx.flame(p.x, p.y, p.z, .15, 0xff7a20, .22);
    }

    if (u.kind === "pilgrim") { u.specialT -= dt; this.updatePilgrim(u); }
    if (u.kind === "boss") this.updateBoss(u, dt);
    if (h && u.kind === "hero") {
      updateAbilities(this, u, dt);
      h.history.push({ t: this.time, x: u.x, z: u.z, yaw: u.yaw });
      while (h.history.length && this.time - h.history[0].t > 5) h.history.shift();
    } else if (u.kind !== "pilgrim" && u.kind !== "boss") updateAbilities(this, u, dt);
    if (u.dead || u.gone) return;

    // resources
    const around = this.units.filter((o) => o.team !== u.team && o.kind === "hero" && !o.dead && dist(u, o) < 8).length;
    const friends = this.units.filter((o) => o.team === u.team && o.kind === "hero" && !o.dead && dist(u, o) < 8).length;
    const desperate = !!h && around >= 3 && around >= friends + 2;
    if (desperate && st.desperation <= 0 && h!.isPlayer) this.float(u.x, 2.7, u.z, "ОТЧАЯНИЕ", "#ff8040", 18);
    st.desperation = desperate ? 1 : 0;
    if (desperate && Math.random() < .3) this.engine.fx.glow.emit(u.x, .3, u.z, (Math.random() - .5), 2, (Math.random() - .5), new THREE.Color(0xff5020), .2, .6, 0, .8);
    if (st.regenDelay <= 0 && !u.charging) {
      let r = 30 * (1 + (h?.mods.stamRegen ?? 0) + (this.has(u, "saint") ? .3 : 0));
      if (desperate) r *= 1.9;
      if (u.blocking) r *= .3;
      u.stam = Math.min(u.maxStam, u.stam + r * dt);
    }
    if (this.time - u.lastHitT > 4) u.poise = Math.min(u.maxPoise, u.poise + u.maxPoise * .2 * dt);
    if (h) {
      const rr = h.def.id === "kastian" ? 8 : h.def.id === "ilva" ? 5 : h.def.id === "bran" || h.def.id === "garret" ? 1.5 : 4;
      u.res = Math.min(u.maxRes, u.res + rr * (1 + h.mods.resRegen) * dt);
      if (this.time - u.combatT > 9) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * .006 * dt);
      if (u.kind === "hero" && Math.hypot(u.x - BASE_POS[u.team].x, u.z - BASE_POS[u.team].z) < 9) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * .03 * dt);
    }

    // block re-raise while held
    if (u.blockHeld && !u.blocking && this.canAct(u) && u.action.name === "none" && !h?.flags.has("noBlockFire")) { u.blocking = true; u.blockT = .5; }
    if (u.blocking) u.stam = Math.max(0, u.stam - 2 * dt);

    this.updateAction(u, dt);
    if (u.dead) return;
    this.updateMovement(u, dt, rawDt);
  }

  private updateAction(u: Unit, dt: number) {
    const a = u.action;
    if (a.name === "none") {
      if (u.buffer) {
        const b = u.buffer;
        u.buffer = null;
        if (b === "light") this.attack(u, false);
        else if (b === "heavy") this.attack(u, true);
        else if (b === "dodge") this.dodge(u, u.moveX, u.moveZ);
      }
      return;
    }
    const prev = a.t;
    a.t += dt;
    if (a.name === "charge") {
      u.stam = Math.max(0, u.stam - 8 * dt);
      if (Math.random() < .5) {
        const p = new THREE.Vector3();
        u.model.weaponTip.getWorldPosition(p);
        this.engine.fx.glow.emit(p.x, p.y, p.z, 0, .4, 0, new THREE.Color(0xff3010), .2 + Math.min(1, a.t) * .25, .25);
      }
      if (a.t > 2) this.releaseCharge(u);
      return;
    }
    const inActive = a.t >= a.wind && prev < a.wind + a.active;
    const firstActive = prev < a.wind && a.t >= a.wind;
    const melee = a.name === "light" || a.name === "heavy" || a.name === "kick" || a.name === "execute";

    if (melee && a.flags.includes("nova")) {
      if (firstActive) {
        this.engine.fx.ring(u.x, u.z, 8.5, 0xb040ff, .6, 1, true, .6);
        this.engine.fx.burst(u.x, .5, u.z, 0xb040ff, 70, .5, 14, .8);
        audio.play("boom", u.x, u.z, 1.3);
        this.shake = Math.max(this.shake, dist(u, this.player) < 14 ? .7 : 0);
        this.aoe(u, u.x, u.z, 8.5, { dmg: 240, poise: 90, blockable: false, knock: 12 });
      }
    } else if (melee && u.weapon === "bow" && a.name !== "kick") {
      if (firstActive && u.hero && u.hero.arrows > 0) {
        u.hero.arrows--;
        const def = a.def!;
        const t = this.assistAim(u, def.range);
        const yaw = t ? yawTo(u, t) : u.aimYaw;
        u.yaw = yaw;
        const dmg = def.dmg * a.dmgMul * this.weaponMul(u);
        this.shoot(u, { yaw, speed: a.name === "heavy" ? 52 : 40, dmg, poise: def.poise, range: def.range, kind: "arrow", color: 0x80ffc0, pierce: a.name === "heavy", radius: .2 });
        audio.play("arrow", u.x, u.z);
      }
    } else if (melee && a.def && a.def.range > 0) {
      if (firstActive) {
        audio.play(a.name === "light" ? "swing" : "swingHeavy", u.x, u.z);
        if (a.name === "kick") audio.play("kick", u.x, u.z, .5);
        // weapon glances off walls
        const fx = u.x + Math.sin(u.yaw) * 1.25, fz = u.z + Math.cos(u.yaw) * 1.25;
        const wall = (!rectAt(fx, fz) && !inChasm(fx, fz)) || pushOutObstacles({ x: fx, z: fz }, .05) !== null;
        if (wall && u.kind === "hero" && a.name !== "execute" && !this.units.some((t) => this.isEnemy(u, t) && !t.dead && dist(u, t) < 2.6 + t.radius)) {
          this.engine.fx.sparks(fx, 1.2, fz, 0xffc060, 18);
          audio.play("stone", u.x, u.z);
          this.startAction(u, "recoil", 0, 0, .5);
          return;
        }
      }
      if (inActive) {
        const def = a.def;
        for (const t of [...this.units]) {
          if (!this.isEnemy(u, t) || t.dead || a.hit.has(t.id) || t.kind === "echo") continue;
          const d = dist(u, t) - t.radius;
          if (d > def.range) continue;
          if (d > .5 && Math.abs(wrap(yawTo(u, t) - u.yaw)) > def.arc / 2 + Math.atan2(t.radius, Math.max(.5, d))) continue;
          if (a.name === "execute" && a.hit.size) continue;
          a.hit.add(t.id);
          const heavy = a.name === "heavy" || a.name === "execute";
          const mul = a.dmgMul * this.weaponMul(u);
          const res = this.damage(u, t, { dmg: def.dmg * mul * (u.kind === "hero" ? 1 : u.power), poise: def.poise * a.dmgMul, heavy, kick: a.name === "kick", melee: true, color: u.st.fire > 0 ? 0xff7020 : undefined });
          if (res === "parried" || u.action !== a) return;
        }
      }
    }
    if (a.name === "drink" && firstActive && u.hero) {
      const h = u.hero;
      if (h.flasks > 0) {
        h.flasks--;
        const k = h.flags.has("vampire") ? .5 : 1;
        if (h.flaskKind === "heal") this.heal(u, u, u.maxHp * .45 * k);
        else if (h.flaskKind === "fire") { this.heal(u, u, u.maxHp * .25 * k); u.st.fire = 10; audio.play("fire", u.x, u.z); }
        else { this.heal(u, u, u.maxHp * .2 * k); u.st.vamp = 10; }
        this.engine.fx.burst(u.x, 1.1, u.z, h.flaskKind === "fire" ? 0xff8020 : h.flaskKind === "blood" ? 0xc00020 : 0xffd060, 18, .16, 1.5);
      }
    }
    // weapon trail
    if (u.trail && melee && a.t > a.wind * .85 && a.t < a.wind + a.active + .08 && u.weapon !== "bow") {
      const p = new THREE.Vector3(), q = new THREE.Vector3();
      u.model.root.updateMatrixWorld(true);
      u.model.weaponBase.getWorldPosition(p);
      u.model.weaponTip.getWorldPosition(q);
      u.trail.mat.uniforms.uColor.value.setHex(u.st.fire > 0 ? 0xff6010 : a.name === "heavy" || a.name === "execute" ? 0xff4828 : u.team === 0 ? 0xffc890 : u.team === 1 ? 0x80ffe0 : 0xc080ff);
      u.trail.push(p, q);
    }
    if (a.t >= a.wind + a.active + a.rec) {
      u.action = newAction();
      u.action.seq = a.seq;
      u.action.combo = a.combo;
      if (u.buffer) this.updateAction(u, 0);
    } else if (u.buffer && a.name === "light" && a.t > a.wind + a.active + a.rec * .35 && (u.buffer === "light" || u.buffer === "heavy")) {
      const b = u.buffer;
      u.buffer = null;
      this.attack(u, b === "heavy");
    } else if (u.buffer === "dodge" && this.recoveryPast(u, .4)) {
      u.buffer = null;
      this.dodge(u, u.moveX, u.moveZ);
    }
  }

  weaponMul(u: Unit) {
    const h = u.hero;
    if (!h) return 1;
    const owner = u.kind === "hero" ? u : this.ownerOf(u);
    const oh = owner.hero ?? h;
    const w = oh.def.weapons.find((x) => x.id === oh.weaponId);
    let m = (w?.dmg ?? 1) * (1 + oh.weaponLvl * .11) * (1 + (oh.level - 1) * .035);
    m *= 1 + oh.swordWeight * .07;
    if (u.kind === "double") m *= .65;
    if (u.kind === "echo") m *= .75;
    return m;
  }

  private updateMovement(u: Unit, dt: number, rawDt: number) {
    const a = u.action;
    const style = STYLES[u.weapon];
    const h = u.hero;
    let speed = h ? h.def.speed : u.kind === "boss" ? 3.4 : u.kind === "beast" ? 7.2 : u.kind === "double" ? 6 : u.kind === "pilgrim" ? (u.mutated ? 3.7 : 2.9) : 0;
    if (h) speed *= ARMORS[u.armor].speed * style.move * (1 + h.mods.speed + (this.has(u, "wolf") ? .08 : 0)) * (1 - h.swordWeight * .025);
    if (h?.flags.has("colossus")) speed *= .9;
    if (h?.carrying) speed *= .85;
    if (h && h.merged > 0) speed *= 1.12;
    const sprinting = u.sprint && u.stam > 1 && a.name === "none" && !u.blocking && (u.moveX !== 0 || u.moveZ !== 0);
    if (sprinting) { speed *= 1.42; if (this.time - u.combatT < 5) { u.stam -= 12 * dt; u.st.regenDelay = .3; } }
    if (u.blocking) speed *= .45;
    if (u.st.slow > 0) speed *= .6;
    if (inRiver(u.x, u.z)) speed *= .72;
    if (a.name === "charge") speed *= .35;
    else if (a.name === "drink") speed *= .35;
    else if (a.name !== "none" && a.name !== "hurt") speed = 0;
    if (u.st.boxed > 0) speed = 0;

    let mx = u.moveX, mz = u.moveZ;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    // facing with inertia: heavy weapons turn slower
    let turn = 13 * style.turn;
    let want: number | null = null;
    if (a.name === "none" || a.name === "hurt" || a.name === "charge" || a.name === "drink") {
      const faceAim = u.blocking || a.name === "charge" || (u.brain && u.brain.target !== null && !sprinting) || (h?.isPlayer && h.stats.lock === 1);
      want = faceAim ? u.aimYaw : ml > .1 ? Math.atan2(mx, mz) : null;
    } else if ((a.name === "light" || a.name === "heavy" || a.name === "shoot") && a.t < a.wind * .8) {
      want = u.aimYaw;
      turn = (u.kind === "boss" ? 1.8 : u.kind === "pilgrim" ? 2.5 : 4) * style.turn;
      if (h?.isPlayer && Math.abs(wrap(u.aimYaw - u.yaw)) > 1.2) want = null;
    }
    if (want !== null) {
      const d = wrap(want - u.yaw);
      u.yaw += Math.sign(d) * Math.min(Math.abs(d), turn * dt);
    }

    let dx = mx * speed * dt, dz = mz * speed * dt;
    // attack lunge
    if ((a.name === "light" || a.name === "heavy" || a.name === "kick" || a.name === "execute") && a.def && u.weapon !== "bow") {
      const s0 = a.wind * .55, s1 = a.wind + a.active;
      if (a.t > s0 && a.t < s1) {
        const blocked = this.units.some((t) => this.isEnemy(u, t) && !t.dead && dist(u, t) < 1.1 + t.radius && Math.abs(wrap(yawTo(u, t) - u.yaw)) < 1);
        if (!blocked) {
          const v = (a.def.lunge / (s1 - s0)) * .42 * dt;
          dx += Math.sin(u.yaw) * v; dz += Math.cos(u.yaw) * v;
        }
      }
    }
    u.speed = Math.hypot(dx, dz) / Math.max(1e-4, dt);
    u.phase += u.speed * rawDt * (style.move < .9 ? 1.15 : 1.45) * (dt / rawDt);
    u.stepAcc += u.speed * dt;
    if (u.stepAcc > 2.1 && u.kind !== "pilgrim") {
      u.stepAcc = 0;
      audio.play("step", u.x, u.z, style.move < .9 ? 2.2 : u.armor === "heavy" ? 1.5 : 1);
      if (inRiver(u.x, u.z)) this.engine.fx.blood(u.x, .2, u.z, 0, 0, 3);
    }

    // voluntary movement: never into walls or the abyss
    if (!u.falling) {
      const r = .35;
      const ok = (x: number, z: number) => walkable(x, z, r) || (!walkable(u.x, u.z, r) && !!rectAt(x, z));
      if (ok(u.x + dx, u.z)) u.x += dx;
      if (ok(u.x, u.z + dz)) u.z += dz;
      // forced movement may shove into the abyss
      const kx = u.vx * dt, kz = u.vz * dt;
      if (kx || kz) {
        const canFall = a.name !== "dodge" && u.kind !== "boss" && u.st.boxed <= 0 && Math.hypot(u.vx, u.vz) > 3.2;
        if (rectAt(u.x + kx, u.z) || (canFall && inChasm(u.x + kx, u.z))) u.x += kx;
        if (rectAt(u.x, u.z + kz) || (canFall && inChasm(u.x, u.z + kz))) u.z += kz;
        if (inChasm(u.x, u.z) && canFall) {
          u.falling = true;
          u.action = newAction("stagger"); u.action.rec = 9;
          this.float(u.x, 2, u.z, "В БЕЗДНУ!", "#ff9050", 20);
          audio.play("death", u.x, u.z);
        }
      }
      const decay = a.name === "dodge" ? (a.t > a.active * .65 ? 9 : 1.2) : 7;
      u.vx -= u.vx * Math.min(1, decay * dt); u.vz -= u.vz * Math.min(1, decay * dt);
      if (Math.abs(u.vx) + Math.abs(u.vz) < .1) u.vx = u.vz = 0;
      if (!u.falling) pushOutObstacles(u, u.radius);
    } else { u.x += u.vx * dt * .5; u.z += u.vz * dt * .5; }
  }

  private separate() {
    const list = this.units.filter((u) => !u.dead && !u.falling && u.kind !== "echo" && u.st.boxed <= 0);
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (min - d) / d;
        const aStatic = a.kind === "obelisk" || a.kind === "reliquary" || a.kind === "boss" || a.kind === "bell";
        const bStatic = b.kind === "obelisk" || b.kind === "reliquary" || b.kind === "boss" || b.kind === "bell";
        if (aStatic && bStatic) continue;
        const wa = aStatic ? 0 : bStatic ? 1 : .5;
        const ax = a.x - dx * push * wa, az = a.z - dz * push * wa;
        const bx = b.x + dx * push * (1 - wa), bz = b.z + dz * push * (1 - wa);
        if (rectAt(ax, az)) { a.x = ax; a.z = az; }
        if (rectAt(bx, bz)) { b.x = bx; b.z = bz; }
      }
  }

  private syncVisuals(dt: number) {
    for (const u of this.units) {
      if (u.kind === "obelisk" || u.kind === "reliquary" || u.kind === "bell") {
        if (u.kind === "bell" && u.extra) {
          const bell = u.extra.children[u.extra.children.length - 1];
          u.specialT = Math.max(0, u.specialT - dt);
          bell.rotation.z = Math.sin(this.time * 14) * u.specialT * .5;
          if (u.dead) u.extra.rotation.z = Math.min(1.4, u.deadT * 9);
        }
        continue;
      }
      const m = u.model;
      m.root.position.set(u.x, u.y, u.z);
      m.root.rotation.y = u.yaw;
      const far = Math.hypot(u.x - this.player.x, u.z - this.player.z) > 62;
      if (!u.falling || u.y > -20) m.root.visible = !far;
      if (u.ring) {
        u.ring.visible = !u.dead && !far && !u.falling;
        u.ring.position.set(u.x, .045, u.z);
      }
      if (u.trail) u.trail.update(dt);
      if (far) continue;
      const a = u.action;
      const style = STYLES[u.weapon];
      const hs = u.hitstop > 0 ? .05 : 1;
      let name = a.name;
      if (u.dormant) name = "victim";
      animateModel(m, {
        action: name, t: a.t, wind: a.wind, active: a.active, rec: a.rec, combo: a.combo,
        speed: u.speed, phase: u.phase, blocking: u.blocking, dead: u.dead && !u.falling, deadT: u.deadT,
        weapon: u.weapon, armor: u.armor, twoHanded: style.twoHanded, time: this.time + u.id, carried: this.units.some((o) => o.hero?.carrying === u.id),
      }, dt * hs);
      // telegraph glint
      const g = m.glint;
      if (g.userData.t > 0) {
        g.userData.t -= dt;
        (g.material as THREE.SpriteMaterial).opacity = Math.min(1, g.userData.t * 6);
        g.scale.setScalar(g.userData.s * (1 + Math.max(0, g.userData.t) * 1.2));
      } else (g.material as THREE.SpriteMaterial).opacity = 0;
      // readable state colouring
      m.u.uFlash.value = u.flash > 0 ? u.flash * 2.2 : u.openT > 0 && !u.dead ? .08 + Math.sin(this.time * 14) * .06 : 0;
      if (u.iframes > 1) m.u.uFlash.value = .15 + Math.sin(this.time * 20) * .1;
    }
    for (const c of this.cores) {
      if (c.unit.dead) continue;
      c.mesh.rotation.y += dt * c.spin;
      const base = c.unit.kind === "reliquary" ? 3.6 : 6.3;
      c.mesh.position.y = base + Math.sin(this.time * 1.5 + c.unit.id) * .2;
    }
    for (const u of this.units) if (u.hero?.carrying) {
      const ally = this.byId.get(u.hero.carrying)!;
      ally.x = u.x - Math.sin(u.yaw) * .2; ally.z = u.z - Math.cos(u.yaw) * .2;
      ally.model.root.position.set(ally.x, 1.6, ally.z);
      ally.model.root.rotation.y = u.yaw;
    }
  }

  dispose() {
    for (const u of [...this.units]) this.removeUnit(u);
    for (const s of [...this.stains]) this.removeStain(s);
    for (const h of [...this.hazards]) this.removeHazard(h);
    for (const p of this.projectiles) this.engine.scene.remove(p.mesh);
    for (const a of this.arrows) a.mesh.parent?.remove(a.mesh);
  }

  // exposed for abilities
  buildDoubleModel(owner: Unit) {
    const m = buildHuman({ team: owner.team, tint: 0x3a3438, cloth: 0x180a14, accent: 0xff3060, weapon: owner.weapon, armor: owner.armor, style: "morvein", rim: owner.team === 0 ? 0x8040ff : 0xc01060 });
    this.engine.scene.add(m.root);
    return m;
  }
}
