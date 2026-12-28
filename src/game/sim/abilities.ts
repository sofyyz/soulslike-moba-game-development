import * as THREE from "three";
import type { Game, Hazard } from "./game";
import { dist, yawTo } from "./game";
import type { Unit } from "./unit";
import { audio } from "../audio";
import { heroModel, beastModel, bellModel, glowSprite } from "../render/models";
import { heroById, STYLES, type HeroId, type Mutation } from "../data";
import { rectAt, walkable, pushOutObstacles } from "../map";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const delayed = new WeakMap<Hazard, () => void>();

function later(g: Game, u: Unit, time: number, fn: () => void) {
  const h = g.addHazard({ type: "delayed", x: u.x, z: u.z, r: 0, dur: time, team: u.team, owner: u.id, power: 0 });
  delayed.set(h, fn);
}

/** Point in front of the unit along aim, clamped to walkable ground. */
function aimPoint(u: Unit, d: number) {
  for (let k = d; k > 0; k -= .5) {
    const x = u.x + Math.sin(u.aimYaw) * k, z = u.z + Math.cos(u.aimYaw) * k;
    if (walkable(x, z, .4)) return { x, z };
  }
  return { x: u.x, z: u.z };
}

function aimedTarget(g: Game, u: Unit, range: number, cone: number, filter?: (t: Unit) => boolean): Unit | null {
  let best: Unit | null = null, bs = 1e9;
  for (const t of g.units) {
    if (!g.targetable(u, t) || t.kind === "obelisk" || t.kind === "reliquary") continue;
    if (filter && !filter(t)) continue;
    const d = dist(u, t);
    if (d > range) continue;
    const a = Math.abs(wrap(yawTo(u, t) - u.aimYaw));
    if (a > cone) continue;
    const s = d + a * 12 - (t.kind === "hero" ? 5 : 0);
    if (s < bs) { bs = s; best = t; }
  }
  return best;
}

export interface AbilityMods { pow: number; cd: number; dur: number; rad: number; }
export function abilityMods(g: Game, u: Unit, slot: number): AbilityMods {
  const h = u.hero!;
  const ab = h.def.abilities[slot];
  const m: Mutation | null = h.muts[slot] !== null ? ab.muts[h.muts[slot]!] : null;
  const cdr = Math.min(.5, h.mods.cdr + (g.has(u, "bellcharm") ? .2 : 0));
  return {
    pow: (m?.pow ?? 1) * (1 + h.mods.power) * (1 + (h.level - 1) * .045),
    cd: (m?.cd ?? 1) * (1 - cdr),
    dur: m?.dur ?? 1,
    rad: m?.rad ?? 1,
  };
}

function cast(g: Game, u: Unit, wind = .22, rec = .28) {
  g.startAction(u, "cast", wind, .08, rec);
  u.yaw = u.aimYaw;
}

function teleport(g: Game, u: Unit, x: number, z: number, color: number) {
  g.engine.fx.smoke(u.x, 1, u.z, 0x1a1018, 12, 1.2, .7);
  g.engine.fx.burst(u.x, 1, u.z, color, 16, .2, 2.5);
  u.x = x; u.z = z; u.vx = u.vz = 0;
  pushOutObstacles(u, u.radius);
  g.engine.fx.burst(u.x, 1, u.z, color, 24, .25, 3);
  g.engine.fx.ring(u.x, u.z, 2, color, .4);
}

function dashAction(g: Game, u: Unit, yaw: number, speed: number, dur: number) {
  g.startAction(u, "dash", 0, dur, .15);
  u.yaw = yaw;
  u.vx = Math.sin(yaw) * speed; u.vz = Math.cos(yaw) * speed;
}

// ---------------- cast ----------------
const FREE_CAST = new Set(["morvein.1", "morvein.2", "kastian.0", "kastian.1", "kastian.2", "garret.1", "greta.1", "ord.1"]);

export function castAbility(g: Game, u: Unit, slot: number): boolean {
  const h = u.hero;
  if (!h) return false;
  if (u.cd[slot] > 0) return false;
  const ab = h.def.abilities[slot];
  const key = `${h.def.id}.${slot}`;
  if (u.res < ab.cost) { if (h.isPlayer) g.float(u.x, 2.3, u.z, `Не хватает: ${h.def.resName}`, "#c0a0ff", 14); return false; }
  if (!FREE_CAST.has(key) && !g.canAct(u)) return false;
  const m = abilityMods(g, u, slot);
  let cd = ab.cd * m.cd;
  const ok = run(g, u, key, m);
  if (ok === false) return false;
  if (typeof ok === "number") cd = ok;
  u.res -= ab.cost;
  u.cd[slot] = cd;
  h.disguise = key === "faceless.2" ? h.disguise : 0;
  if (h.isPlayer) audio.play("ui");
  return true;
}

function spawnDouble(g: Game, u: Unit, m: AbilityMods) {
  const h = u.hero!;
  const model = g.buildDoubleModel(u);
  const d = g.makeUnit("double", u.team, "Двойник", u.x, u.z, model, u.maxHp * .5 * m.pow, .5);
  d.ownerId = u.id; d.weapon = u.weapon; d.armor = u.armor; d.maxStam = d.stam = u.maxStam * .5;
  d.maxPoise = d.poise = u.maxPoise * .6; d.yaw = d.aimYaw = u.yaw; d.respawnT = 1.5;
  const rx = u.x - Math.cos(u.yaw) * 1.6, rz = u.z + Math.sin(u.yaw) * 1.6;
  if (walkable(rx, rz, .4)) { d.x = rx; d.z = rz; }
  g.attachRing(d, .7);
  g.attachTrail(d, 0xc040ff);
  h.dbl = d.id;
  g.engine.fx.smoke(d.x, 1, d.z, 0x30081c, 20, 1.4, .8);
  g.engine.fx.burst(d.x, 1, d.z, 0xff3060, 30, .25, 3);
}

function spawnBeast(g: Game, u: Unit) {
  const h = u.hero!;
  const model = beastModel(g.rimFor(u.team));
  g.engine.scene.add(model.root);
  const b = g.makeUnit("beast", u.team, "Зверь Греты", u.x - Math.sin(u.yaw) * 2, u.z - Math.cos(u.yaw) * 2, model, 520 + h.level * 70, .75);
  b.ownerId = u.id; b.weapon = "claws"; b.yaw = u.yaw; b.maxPoise = b.poise = 160; b.respawnT = 2;
  if (h.flags.has("colossus")) { b.maxHp *= 1.3; b.hp = b.maxHp; }
  if (!rectAt(b.x, b.z)) { b.x = u.x; b.z = u.z; }
  g.attachRing(b, 1.1);
  h.pet = b.id;
  g.engine.fx.smoke(b.x, .8, b.z, 0x302410, 20, 1.6, .7);
  audio.play("death", b.x, b.z, .6);
  return b;
}

const SKILL_STEAL: Record<HeroId, [string, string]> = {
  morvein: ["morvein.0", "Раскол"], greta: ["garret.0", "Звериный прыжок"], kastian: ["x.fire", "Пламенное слово"],
  ord: ["x.bell", "Падающий колокол"], bran: ["bran.1", "Цепь-захват"], ilva: ["ilva.2", "Жатва крови"],
  osip: ["osip.0", "Брошенный фонарь"], faceless: ["faceless.3", "Из тени"], garret: ["garret.0", "Удар с разгона"], nessa: ["nessa.3", "Гарпун"],
};

/** returns false if the cast failed, or a number to override the cooldown */
function run(g: Game, u: Unit, key: string, m: AbilityMods): boolean | number {
  const h = u.hero!;
  const fx = g.engine.fx;
  const dmgScale = m.pow * (1 + h.mods.dmg);
  switch (key) {
    // ---------- Morvein ----------
    case "morvein.0": {
      if (h.dbl) return false;
      cast(g, u, .15, .2);
      spawnDouble(g, u, m);
      audio.play("magic", u.x, u.z);
      return true;
    }
    case "morvein.1": {
      const d = h.dbl ? g.byId.get(h.dbl) : null;
      if (!d || d.dead || u.dead) return false;
      const a = { x: u.x, z: u.z, yaw: u.yaw, stam: u.stam };
      teleport(g, u, d.x, d.z, 0xff3060);
      u.yaw = d.yaw; u.stam = Math.max(u.stam, d.stam);
      d.x = a.x; d.z = a.z; d.yaw = a.yaw; d.stam = a.stam;
      u.action.name = "none"; u.iframes = .2;
      if (h.muts[1] === 1) { fx.ring(u.x, u.z, 3.5, 0xff3060, .4, .3, true, .5); g.aoe(u, u.x, u.z, 3.5, { dmg: 90 * dmgScale, poise: 30, blockable: false }); }
      audio.play("magic", u.x, u.z);
      return true;
    }
    case "morvein.2": {
      if (!h.dbl) return false;
      h.dblMode = (h.dblMode + 1) % 3;
      if (h.isPlayer) g.float(u.x, 2.5, u.z, ["Двойник: ДЕРЖАТЬ БЛОК", "Двойник: СЛЕДОВАТЬ", "Двойник: АТАКОВАТЬ ЦЕЛЬ"][h.dblMode], "#ff90b0", 16);
      const d = g.byId.get(h.dbl)!;
      if (h.dblMode === 2) d.st.linkId = aimedTarget(g, u, 25, .9)?.id ?? 0;
      return true;
    }
    case "morvein.3": {
      if (!h.history.length) return false;
      cast(g, u, .2, .3);
      const past = h.history.slice();
      const t0 = past[0].t;
      const model = g.buildDoubleModel(u);
      model.mats.forEach((mm) => { const s = mm as THREE.MeshStandardMaterial; s.transparent = true; s.opacity = .42; s.depthWrite = false; s.emissive = new THREE.Color(0x8020ff); s.emissiveIntensity = .6; });
      const e = g.makeUnit("echo", u.team, "Эхо", past[0].x, past[0].z, model, 100, .4);
      e.ownerId = u.id; e.weapon = u.weapon; e.armor = u.armor; e.life = g.time - t0; e.respawnT = 0;
      e.power = m.pow;
      e.stam = e.maxStam = 9999;
      g.attachTrail(e, 0xa050ff);
      const events = h.events.filter((ev) => ev.t >= t0).map((ev) => ({ ...ev, t: ev.t - t0 }));
      (e as Unit & { replay?: unknown }).replay = { past: past.map((p) => ({ ...p, t: p.t - t0 })), events, t: 0 };
      fx.ring(e.x, e.z, 3, 0x9040ff, .6);
      audio.play("magic", e.x, e.z);
      return true;
    }
    // ---------- Greta ----------
    case "greta.0": {
      const b = h.pet ? g.byId.get(h.pet) : null;
      if (!b || b.dead) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Нет зверя — нажмите F", "#c0d080", 14); return false; }
      const t = aimedTarget(g, u, 20, .7);
      const p = t ? { x: t.x, z: t.z } : aimPoint(u, 10);
      const yaw = yawTo(b, p), d = dist(b, p);
      dashAction(g, b, yaw, Math.min(32, d * 3.4), .38);
      b.iframes = .3;
      audio.play("death", b.x, b.z, .5);
      later(g, b, .36, () => { fx.ring(b.x, b.z, 3, 0x9dbf4a, .4); fx.smoke(b.x, .3, b.z, 0x6a5a40, 10, 1.4, .5); g.aoe(b, b.x, b.z, 2.8, { dmg: 130 * dmgScale, poise: 70, blockable: true, knock: 5 }); });
      return true;
    }
    case "greta.1": {
      const b = h.pet ? g.byId.get(h.pet) : null;
      if (!b || b.dead || u.dead) return false;
      const x = u.x, z = u.z;
      teleport(g, u, b.x, b.z, 0x9dbf4a);
      b.x = x; b.z = z;
      if (h.muts[1] === 1) for (const p of [u, b]) { fx.ring(p.x, p.z, 3.5, 0x70ff30, .5, .3, true, .5); g.aoe(u, p.x, p.z, 3.5, { dmg: 80 * dmgScale, poise: 25, blockable: false }, (t) => { t.st.poison = 3; t.st.dotBy = u.id; }); }
      return true;
    }
    case "greta.2": {
      let b = h.pet ? g.byId.get(h.pet) : null;
      const corpse = g.units.find((c) => c.dead && c.kind !== "beast" && c.kind !== "double" && !c.action.flags.includes("eaten") && c.deadT < 14 && dist(c, u) < 7);
      if (!b || b.dead) {
        cast(g, u, .4, .2);
        spawnBeast(g, u);
        return 12 * m.cd;
      }
      if (!corpse) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Рядом нет трупов", "#c0d080", 14); return false; }
      cast(g, u, .35, .2);
      corpse.action.flags.push("eaten");
      if (corpse.kind === "pilgrim") corpse.respawnT = 0; else corpse.model.root.visible = false;
      fx.blood(corpse.x, .5, corpse.z, 0, 0, 24);
      for (let i = 0; i < 16; i++) fx.glow.emit(corpse.x, .5, corpse.z, (b.x - corpse.x) * 1.6, 2 + Math.random(), (b.z - corpse.z) * 1.6, new THREE.Color(0x9dbf4a), .25, .6, 4);
      const bm = b.model as ReturnType<typeof beastModel>;
      const cata = corpse.z > 30;
      let what = "сила";
      if (corpse.kind === "boss") { bm.venom.visible = true; what = "ЯД"; }
      else if (cata) { bm.wings.visible = true; what = "КРЫЛЬЯ"; }
      else { bm.armorPlates.visible = true; b.st.armorUp = 9999; what = "ПАНЦИРЬ"; }
      b.maxHp += 90 * m.pow; b.hp = Math.min(b.maxHp, b.hp + b.maxHp * .4);
      b.power = Math.min(2.4, b.power + .1 * m.pow);
      b.model.root.scale.setScalar(Math.min(1.55, b.model.root.scale.x + .07));
      if (h.isPlayer) g.float(b.x, 2, b.z, `Зверь растёт: ${what}`, "#c0ff60", 16);
      audio.play("bone", b.x, b.z, 1.4);
      return true;
    }
    case "greta.3": {
      const b = h.pet ? g.byId.get(h.pet) : null;
      const bm = beastModel(g.rimFor(u.team));
      if (b && !b.dead) {
        const old = b.model as ReturnType<typeof beastModel>;
        bm.armorPlates.visible = old.armorPlates.visible; bm.wings.visible = old.wings.visible; bm.venom.visible = old.venom.visible;
        h.transform = b.power;
        g.removeUnit(b);
        h.pet = null;
      } else h.transform = 1;
      cast(g, u, .5, .3);
      h.baseModel = u.model;
      g.engine.scene.remove(u.model.root);
      bm.root.scale.setScalar(1.75);
      u.model = bm;
      g.engine.scene.add(bm.root);
      u.weapon = "claws";
      h.merged = 15 * m.dur * (h.flags.has("colossus") ? 1.3 : 1);
      u.radius = .9;
      const before = u.maxHp;
      g.recompute(u);
      u.hp = Math.min(u.maxHp, u.hp + (u.maxHp - before) + u.maxHp * .2 * m.pow);
      fx.ring(u.x, u.z, 6, 0x9dbf4a, .8); fx.smoke(u.x, 1, u.z, 0x202808, 30, 2, .8);
      audio.play("horn", u.x, u.z, .7);
      return true;
    }
    // ---------- Kastian ----------
    case "kastian.0": case "kastian.1": case "kastian.2": {
      const w = Number(key.slice(-1));
      if (h.words[0] !== w) h.words = [w, h.words[0]];
      if (h.isPlayer) g.float(u.x, 2.4, u.z, `Слово: ${["ПЛАМЯ", "КРОВЬ", "КОСТЬ"][w]}`, ["#ff9040", "#ff4060", "#f0e0c0"][w], 17);
      fx.burst(u.x, 1.6, u.z, [0xff7020, 0xd01030, 0xe8d8b0][w], 10, .16, 1);
      return true;
    }
    case "kastian.3": {
      h.dualT = 8 * m.dur;
      if (h.words.length < 2) h.words = [h.words[0], (h.words[0] + 1) % 3];
      cast(g, u);
      fx.ring(u.x, u.z, 3, 0xff40a0, .6);
      audio.play("magic", u.x, u.z, 1.3);
      return true;
    }
    // ---------- Ord ----------
    case "ord.0": {
      cast(g, u, .3, .3);
      const p = aimPoint(u, 4);
      const bm = bellModel(u.team);
      bm.group.position.set(p.x, 0, p.z);
      bm.group.rotation.y = u.yaw;
      g.engine.scene.add(bm.group);
      const dummy = g.makeUnit("bell", u.team, "Колокол", p.x, p.z, { ...u.model, root: new THREE.Group(), mats: [], u: { uBlood: { value: 0 }, uRim: { value: new THREE.Color() }, uFlash: { value: 0 } } }, 420 + h.level * 40, .9);
      dummy.ownerId = u.id; dummy.extra = bm.group; dummy.respawnT = .4; dummy.specialT = 1;
      h.bellIds.push(dummy.id);
      if (h.bellIds.length > 3) { const old = g.byId.get(h.bellIds.shift()!); if (old) g.removeUnit(old); }
      fx.ring(p.x, p.z, 2.5, 0xffb040, .4);
      audio.play("bell", p.x, p.z);
      return true;
    }
    case "ord.1": {
      const bells = h.bellIds.map((i) => g.byId.get(i)).filter((b): b is Unit => !!b && !b.dead && dist(b, u) > 2.5);
      if (!bells.length || u.dead) return false;
      bells.sort((a, b) => Math.abs(wrap(yawTo(u, a) - u.aimYaw)) - Math.abs(wrap(yawTo(u, b) - u.aimYaw)));
      const b = bells[0];
      teleport(g, u, b.x + Math.sin(u.aimYaw) * 1.4, b.z + Math.cos(u.aimYaw) * 1.4, 0xffb040);
      if (!rectAt(u.x, u.z)) { u.x = b.x; u.z = b.z; }
      b.specialT = 1;
      audio.play("chain", u.x, u.z);
      if (h.muts[1] === 1) g.aoe(u, u.x, u.z, 3.5, { dmg: 40 * dmgScale, poise: 0, blockable: false }, (t) => g.stun(t, .9));
      return true;
    }
    case "ord.2": {
      const bells = h.bellIds.map((i) => g.byId.get(i)).filter((b): b is Unit => !!b && !b.dead);
      if (!bells.length) return false;
      bells.sort((a, b) => Math.abs(wrap(yawTo(u, a) - u.aimYaw)) - Math.abs(wrap(yawTo(u, b) - u.aimYaw)));
      const b = bells[0];
      cast(g, u);
      const r = 4.5 * m.rad;
      fx.ring(b.x, b.z, r, 0xff8020, .5, .3, true, .5);
      later(g, u, .45, () => {
        if (b.gone) return;
        fx.smoke(b.x, .5, b.z, 0x6a5a40, 20, 2, .6); fx.sparks(b.x, .5, b.z, 0xffc060, 40, 10);
        audio.play("bell", b.x, b.z, 1.6); audio.play("boom", b.x, b.z);
        g.aoe(u, b.x, b.z, r, { dmg: 190 * dmgScale, poise: 60, blockable: false, knock: 7 }, (t) => g.stun(t, 1.1));
        h.bellIds = h.bellIds.filter((i) => i !== b.id);
        g.removeUnit(b);
        if (dist(u, g.player) < 20) g.shake = Math.max(g.shake, .4);
      });
      return true;
    }
    case "ord.3": {
      const bells = h.bellIds.map((i) => g.byId.get(i)).filter((b): b is Unit => !!b && !b.dead);
      if (!bells.length) return false;
      cast(g, u, .4, .4);
      bells.forEach((b, i) => later(g, u, .4 + i * .65, () => {
        if (b.gone) return;
        b.specialT = 1.5;
        fx.ring(b.x, b.z, 7, 0xffd060, .7);
        audio.play("bell", b.x, b.z, 1.6);
        g.aoe(u, b.x, b.z, 7, { dmg: 130 * dmgScale, poise: 70, blockable: false, knock: 4 }, (t) => g.stun(t, .7));
        const n = bells[(i + 1) % bells.length];
        if (n !== b) for (let k = 1; k < 6; k++) later(g, u, k * .09, () => {
          const x = b.x + (n.x - b.x) * k / 6, z = b.z + (n.z - b.z) * k / 6;
          fx.ring(x, z, 2.5, 0xffa030, .4);
          g.aoe(u, x, z, 2.2, { dmg: 45 * dmgScale, poise: 20, blockable: false });
        });
      }));
      return true;
    }
    // ---------- Bran ----------
    case "bran.0": {
      g.startAction(u, "heavy", .55, .1, .5, 0, { ...STYLES.coffin.heavy, range: 0 });
      u.yaw = u.aimYaw;
      g.telegraph(u, "heavy");
      const a = u.action;
      later(g, u, .55, () => {
        if (u.dead || u.action !== a) return;
        const x = u.x + Math.sin(u.yaw) * 2.2, z = u.z + Math.cos(u.yaw) * 2.2, r = 3.2 * m.rad;
        fx.ring(x, z, r, 0xa0c0ff, .5); fx.smoke(x, .3, z, 0x6a6050, 18, 1.8, .6); fx.sparks(x, .2, z, 0xc0d0ff, 20);
        audio.play("boom", x, z);
        g.aoe(u, x, z, r, { dmg: 150 * dmgScale, poise: 110, heavy: true, knock: 5 });
      });
      return true;
    }
    case "bran.1": {
      cast(g, u, .25, .35);
      const yaw = aimedTarget(g, u, 16, .3) ? yawTo(u, aimedTarget(g, u, 16, .3)!) : u.aimYaw;
      u.yaw = yaw;
      audio.play("chain", u.x, u.z);
      later(g, u, .22, () => g.shoot(u, {
        yaw, speed: 30, dmg: 70 * dmgScale, poise: 40, range: 16, kind: "harpoon", color: 0x9ab0c8, radius: .5,
        onHit: (t) => {
          if (t.kind === "obelisk" || t.kind === "reliquary" || t.kind === "boss" || t.kind === "bell") return;
          fx.ring(t.x, t.z, 1.5, 0x9ab0c8, .3);
          t.x = u.x + Math.sin(u.yaw) * 1.7; t.z = u.z + Math.cos(u.yaw) * 1.7;
          if (!rectAt(t.x, t.z)) { t.x = u.x; t.z = u.z; }
          g.stun(t, .8 * (h.muts[1] === 1 ? 1.6 : 1));
          audio.play("chain", u.x, u.z);
        },
      }));
      return true;
    }
    case "bran.2": {
      if (h.carrying) return false;
      const ally = g.units.find((a) => a.kind === "hero" && a.team === u.team && a !== u && a.dead && !a.falling && dist(a, u) < 4);
      if (!ally) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Рядом нет павшего союзника", "#a0c0ff", 14); return false; }
      h.carrying = ally.id;
      ally.respawnT += 12;
      cast(g, u, .4, .2);
      if (h.isPlayer) g.message("Донесите павшего до своего костра", "#a0e0ff");
      return true;
    }
    case "bran.3": {
      const t = aimedTarget(g, u, 6, 1.2, (t) => t.kind === "hero" || t.kind === "pilgrim");
      if (!t || t.iframes > 0) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Нет цели рядом", "#a0c0ff", 14); return false; }
      cast(g, u, .3, .2);
      const dur = 3 * m.dur;
      g.stun(t, dur);
      t.st.boxed = dur;
      h.boxed = t.id;
      fx.ring(t.x, t.z, 2.5, 0x8aa4b8, .5); fx.smoke(t.x, 1, t.z, 0x101418, 14, 1.4, .8);
      audio.play("boom", t.x, t.z); audio.play("chain", t.x, t.z);
      later(g, u, dur, () => {
        if (h.boxed !== t.id) return;
        h.boxed = null;
        t.model.root.scale.setScalar(t.model.root.scale.y);
        if (t.dead) return;
        fx.burst(t.x, 1, t.z, 0x8aa4b8, 30, .25, 5);
        g.damage(u, t, { dmg: 110 * dmgScale, poise: 0, blockable: false });
      });
      return true;
    }
    // ---------- Ilva ----------
    case "ilva.0": {
      cast(g, u, .3, .25);
      const pools = g.hazards.filter((z) => z.type === "bloodpool" && Math.hypot(z.x - u.x, z.z - u.z) < 10).slice(0, 4);
      for (const p of pools) { for (let i = 0; i < 8; i++) fx.glow.emit(p.x, .1, p.z, (u.x - p.x), 2, (u.z - p.z), new THREE.Color(0xff1030), .25, 1, 4); g.removeHazard(p); }
      const amount = (90 + pools.length * 55) * m.pow;
      for (const a of g.units) if (a.team === u.team && !a.dead && (a.kind === "hero" || a.kind === "beast") && dist(a, u) < 10) g.heal(u, a, a === u ? amount * .6 : amount);
      fx.ring(u.x, u.z, 10, 0xff2040, .7);
      audio.play("heal", u.x, u.z);
      return true;
    }
    case "ilva.1": {
      const allies = g.units.filter((a) => a.kind === "hero" && a.team === u.team && a !== u && !a.dead && dist(a, u) < 14 * m.rad);
      if (!allies.length) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Нет союзника поблизости", "#ff8090", 14); return false; }
      allies.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
      const a = allies[0];
      cast(g, u);
      const dur = 8 * m.dur;
      u.st.link = dur; u.st.linkId = a.id; a.st.link = dur; a.st.linkId = u.id;
      audio.play("magic", u.x, u.z);
      return true;
    }
    case "ilva.2": {
      g.startAction(u, "light", .3, .12, .36, 0, { ...STYLES.scythe.light[2], range: 0 });
      u.yaw = u.aimYaw;
      g.telegraph(u, "light");
      later(g, u, .3, () => {
        if (u.dead) return;
        audio.play("swingHeavy", u.x, u.z);
        let hits = 0;
        for (const t of [...g.units]) {
          if (!g.isEnemy(u, t) || t.dead || dist(u, t) > 4.2 + t.radius || Math.abs(wrap(yawTo(u, t) - u.yaw)) > 1.4) continue;
          if (g.damage(u, t, { dmg: 105 * dmgScale, poise: 30, melee: true }) === "hit") {
            hits++; t.st.bleed = 4; t.st.dotBy = u.id;
            spawnPool(g, u, t.x, t.z);
          }
        }
        for (let i = -6; i <= 6; i++) fx.glow.emit(u.x + Math.sin(u.yaw + i * .2) * 3, 1.1, u.z + Math.cos(u.yaw + i * .2) * 3, 0, .2, 0, new THREE.Color(0xff1030), .5, .3);
        if (hits) g.heal(u, u, 35 * hits * m.pow);
      });
      return true;
    }
    case "ilva.3": {
      cast(g, u, .45, .35);
      const r = 14 * m.rad;
      for (let i = 0; i < 5; i++) spawnPool(g, u, u.x + Math.cos(i * 1.26) * 4, u.z + Math.sin(i * 1.26) * 4);
      g.addHazard({ type: "flood", x: u.x, z: u.z, r, dur: 7 * m.dur, team: u.team, owner: u.id, power: m.pow });
      fx.ring(u.x, u.z, r, 0xff0020, 1.2, .3, true, .35);
      audio.play("horn", u.x, u.z, .5);
      return true;
    }
    // ---------- Osip ----------
    case "osip.0": {
      cast(g, u, .25, .25);
      const t = aimedTarget(g, u, 14, .4);
      const p = t ? { x: t.x, z: t.z } : aimPoint(u, 9);
      for (const z of g.hazards.filter((z) => z.type === "lantern" && z.owner === u.id)) g.removeHazard(z);
      const mesh = new THREE.Group();
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(.22, .26, .5, 6, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a2018, metalness: .8, wireframe: true }));
      const core = new THREE.Mesh(new THREE.SphereGeometry(.14, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd070 }));
      const glow = glowSprite(0xffb040, 3.4, .8);
      cage.position.y = core.position.y = glow.position.y = .35;
      mesh.add(cage, core, glow);
      mesh.position.set(p.x, 0, p.z);
      g.addHazard({ type: "lantern", x: p.x, z: p.z, r: 7 * m.rad, dur: 14, team: u.team, owner: u.id, power: m.pow * (1 + h.mods.dmg), mesh });
      fx.ring(p.x, p.z, 7 * m.rad, 0xffc060, .7);
      audio.play("fire", p.x, p.z);
      return true;
    }
    case "osip.1": {
      let n = 0;
      for (const s of [...g.stains]) {
        if (s.team !== u.team || s.carrier || Math.hypot(s.x - u.x, s.z - u.z) > 12 * m.rad) continue;
        const owner = g.byId.get(s.owner)!;
        owner.hero!.wallet += s.amount;
        g.gain(u, 40, h.isPlayer ? "жатва душ" : undefined);
        g.stat(u, "saves");
        for (let i = 0; i < 12; i++) fx.glow.emit(s.x, .8, s.z, (u.x - s.x) * 1.5, 1.5, (u.z - s.z) * 1.5, new THREE.Color(0xffd080), .3, .7, 3);
        g.removeStain(s);
        n++;
      }
      cast(g, u);
      g.heal(u, u, (50 + n * 80) * m.pow);
      audio.play("soul", u.x, u.z);
      return true;
    }
    case "osip.2": {
      const l = g.hazards.find((z) => z.type === "lantern" && z.owner === u.id);
      const allies = g.units.filter((a) => a.kind === "hero" && a.team === u.team && a !== u && !a.dead);
      allies.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
      const a = allies[0];
      if (!a) return false;
      const dest = l ? { x: l.x, z: l.z } : { x: u.x, z: u.z };
      cast(g, u, .4, .3);
      fx.ring(a.x, a.z, 2, 0xffd070, 1); fx.ring(dest.x, dest.z, 2, 0xffd070, 1);
      later(g, u, 1, () => {
        if (a.dead) return;
        teleport(g, a, dest.x + .6, dest.z, 0xffd070);
        if (h.muts[2] === 1) g.heal(u, a, 220 * m.pow);
        g.stat(u, "saves");
        audio.play("heal", dest.x, dest.z);
      });
      return true;
    }
    case "osip.3": {
      cast(g, u, .45, .3);
      const r = 14 * m.rad;
      g.addHazard({ type: "dark", x: u.x, z: u.z, r, dur: 7 * m.dur, team: u.team, owner: u.id, power: m.pow });
      fx.ring(u.x, u.z, r, 0x6040a0, 1, r, true, .2);
      audio.play("horn", u.x, u.z, .7);
      g.message("Осип гасит свет", "#a080ff");
      return true;
    }
    // ---------- Faceless ----------
    case "faceless.0": {
      const corpse = g.units.find((c) => c.dead && c.kind === "hero" && c.team !== u.team && dist(c, u) < 5 && !c.falling);
      if (!corpse) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Нужен труп вражеского героя рядом", "#c0b0ff", 14); return false; }
      cast(g, u, .5, .2);
      const src = corpse.hero!;
      const [skill, name] = SKILL_STEAL[src.def.id];
      h.stolen = { hero: skill, slot: 0, name };
      u.weapon = corpse.weapon === "claws" || corpse.weapon === "bow" ? "daggers" : corpse.weapon;
      rebuild(g, u, u.weapon);
      fx.blood(corpse.x, .6, corpse.z, 0, 0, 20);
      fx.burst(u.x, 1.6, u.z, 0xb8b0e0, 20, .2, 2);
      g.float(u.x, 2.5, u.z, `Украдено: ${name}`, "#d0c0ff", 16);
      return true;
    }
    case "faceless.1": {
      if (!h.stolen) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Сначала срежьте лицо (Q)", "#c0b0ff", 14); return false; }
      const k = h.stolen.hero;
      if (k === "x.fire") { cast(g, u); explode(g, u, aimPoint(u, 6), 170 * dmgScale); return true; }
      if (k === "x.bell") {
        cast(g, u);
        const p = aimPoint(u, 6);
        fx.ring(p.x, p.z, 4, 0xffb040, .6);
        later(g, u, .6, () => { audio.play("bell", p.x, p.z, 1.4); fx.smoke(p.x, .4, p.z, 0x6a5a40, 14, 1.6, .5); g.aoe(u, p.x, p.z, 4, { dmg: 160 * dmgScale, poise: 60, blockable: false }, (t) => g.stun(t, 1)); });
        return true;
      }
      return run(g, u, k, m) !== false;
    }
    case "faceless.2": {
      const enemies = g.units.filter((e) => e.kind === "hero" && e.team !== u.team);
      enemies.sort((a, b) => dist(a, u) - dist(b, u));
      const e = enemies[0];
      if (!h.baseModel) h.baseModel = u.model;
      g.engine.scene.remove(u.model.root);
      u.model = heroModel(e.hero!.def, e.weapon, e.armor, u.team, g.rimFor(e.team));
      g.engine.scene.add(u.model.root);
      h.disguise = 7 * m.dur;
      fx.smoke(u.x, 1, u.z, 0x201828, 20, 1.4, .8);
      audio.play("magic", u.x, u.z, .5);
      if (h.isPlayer) g.message(`Вы выглядите как ${e.name}. Боты не нападут, пока вы не ударите.`, "#c0b0ff");
      return true;
    }
    case "faceless.3": {
      const t = aimedTarget(g, u, 16, .9);
      if (!t) { if (h.isPlayer) g.float(u.x, 2.4, u.z, "Нет цели", "#c0b0ff", 14); return false; }
      let x = t.x - Math.sin(t.yaw) * 1.4, z = t.z - Math.cos(t.yaw) * 1.4;
      if (!walkable(x, z, .3)) { x = t.x; z = t.z; }
      teleport(g, u, x, z, 0x9080c0);
      u.yaw = u.aimYaw = yawTo(u, t);
      u.iframes = .5;
      g.startAction(u, "heavy", .28, .12, .35, 0, { ...STYLES.daggers.heavy, range: 0 });
      g.telegraph(u, "heavy");
      later(g, u, .28, () => {
        if (u.dead || t.dead || dist(u, t) > 4) return;
        audio.play("execute", u.x, u.z, .6);
        const low = t.hp < t.maxHp * .35 ? 1.6 : 1;
        g.damage(u, t, { dmg: 230 * dmgScale * low, poise: 50, heavy: true, melee: true, blockable: false });
      });
      return true;
    }
    // ---------- Garret ----------
    case "garret.0": {
      const t = aimedTarget(g, u, 12, .5);
      const yaw = t ? yawTo(u, t) : u.aimYaw;
      dashAction(g, u, yaw, 25, .34);
      g.telegraph(u, "heavy");
      u.iframes = .12;
      audio.play("roll", u.x, u.z);
      later(g, u, .34, () => {
        if (u.dead) return;
        const x = u.x + Math.sin(yaw) * 1.6, z = u.z + Math.cos(yaw) * 1.6;
        g.startAction(u, "heavy", .1, .12, .45, 0, { ...STYLES[u.weapon].heavy, range: 0 });
        audio.play("swingHeavy", u.x, u.z);
        later(g, u, .12, () => {
          fx.ring(x, z, 3, 0xff7030, .4); fx.sparks(x, .4, z, 0xff9040, 20); audio.play("boom", x, z, .7);
          g.aoe(u, x, z, 2.8, { dmg: 175 * dmgScale * (1 + h.swordWeight * .08), poise: 90, heavy: true, melee: true, knock: 8 });
        });
      });
      return true;
    }
    case "garret.1": {
      if (u.dead) return false;
      if (h.thrown) {
        const z = g.hazards.find((z) => z.type === "sword" && z.owner === u.id);
        if (z) { fx.sparks(z.x, .5, z.z, 0xff8040, 16); g.aoe(u, z.x, z.z, 2, { dmg: 60 * dmgScale, poise: 20 }); g.removeHazard(z); }
        retrieveSword(g, u);
        return 3;
      }
      if (!g.canAct(u)) return false;
      const t = aimedTarget(g, u, 18, .35);
      const yaw = t ? yawTo(u, t) : u.aimYaw;
      g.startAction(u, "heavy", .3, .1, .3, 0, { ...STYLES[u.weapon].heavy, range: 0 });
      u.yaw = yaw;
      g.telegraph(u, "heavy");
      h.thrown = true;
      later(g, u, .3, () => {
        audio.play("swingHeavy", u.x, u.z);
        u.weapon = "fists";
        rebuild(g, u, "fists");
        g.shoot(u, {
          yaw, speed: 26, dmg: 150 * dmgScale, poise: 70, range: 18, kind: "blade", color: 0xff8040, pierce: true, radius: .8 * m.rad,
          onEnd: (x, z) => {
            let px = x, pz = z;
            if (!rectAt(px, pz)) { px = u.x; pz = u.z; }
            const mesh = new THREE.Group();
            const bl = new THREE.Mesh(new THREE.BoxGeometry(.18, 1.5, .05), new THREE.MeshStandardMaterial({ color: 0x8a6a5a, metalness: .85, roughness: .4, emissive: 0x301000 }));
            bl.position.y = .7; bl.rotation.z = .2;
            const gl = glowSprite(0xff7030, 1.5, .5); gl.position.y = 1;
            mesh.add(bl, gl); mesh.position.set(px, 0, pz);
            g.addHazard({ type: "sword", x: px, z: pz, r: 1.3, dur: 30, team: u.team, owner: u.id, power: 0, mesh });
          },
        });
      });
      return .8;
    }
    case "garret.2": {
      g.startAction(u, "heavy", .65, .14, .6, 0, { ...STYLES[u.weapon].heavy, range: 0 });
      u.yaw = u.aimYaw;
      g.telegraph(u, "heavy");
      const a = u.action;
      later(g, u, .66, () => {
        if (u.dead || u.action !== a) return;
        audio.play("swingHeavy", u.x, u.z);
        for (const t of [...g.units]) {
          if (!g.isEnemy(u, t) || t.dead || dist(u, t) > 3.6 + t.radius || Math.abs(wrap(yawTo(u, t) - u.yaw)) > 1) continue;
          const low = t.hp < t.maxHp * .4;
          g.damage(u, t, { dmg: (low ? 420 : 150) * dmgScale * (1 + h.swordWeight * .1), poise: 80, heavy: true, melee: true });
          if (t.dead) { h.swordWeight = Math.min(5, h.swordWeight + 1); g.stat(u, "executions"); u.cd[2] = 3; g.float(u.x, 2.6, u.z, `Меч тяжелеет (${h.swordWeight})`, "#ffa060", 15); audio.play("execute", t.x, t.z); }
        }
        fx.sparks(u.x + Math.sin(u.yaw) * 2, .2, u.z + Math.cos(u.yaw) * 2, 0xff5020, 24);
      });
      return true;
    }
    case "garret.3": {
      u.st.undying = 4 * m.dur;
      h.debt = 1;
      fx.ring(u.x, u.z, 4, 0xff2010, .7); fx.burst(u.x, 1, u.z, 0xff2010, 40, .3, 3);
      audio.play("horn", u.x, u.z, .6);
      return true;
    }
    // ---------- Nessa ----------
    case "nessa.0": {
      const mine = g.arrows.filter((a) => a.owner === u.id);
      if (!mine.length) return false;
      cast(g, u, .25, .2);
      audio.play("chain", u.x, u.z);
      const dmg = 55 * dmgScale;
      for (const a of mine) {
        const host = a.host ? g.byId.get(a.host) : null;
        const x = host?.x ?? a.x, z = host?.z ?? a.z;
        for (let i = 1; i <= 10; i++) fx.glow.emit(x + (u.x - x) * i / 10, 1.1, z + (u.z - z) * i / 10, 0, 0, 0, new THREE.Color(0x60ffb0), .16, .25 + i * .015);
        if (host && !host.dead) g.damage(u, host, { dmg, poise: 18, blockable: false });
        else {
          // the sinew cuts anything between arrow and archer
          for (const t of g.units) {
            if (!g.isEnemy(u, t) || t.dead) continue;
            const sx = u.x - x, sz = u.z - z, l2 = sx * sx + sz * sz || 1;
            const k = Math.max(0, Math.min(1, ((t.x - x) * sx + (t.z - z) * sz) / l2));
            if (Math.hypot(t.x - x - sx * k, t.z - z - sz * k) < t.radius + .4) g.damage(u, t, { dmg: dmg * .7, poise: 12, blockable: false });
          }
        }
        g.removeArrow(a);
        h.arrows = Math.min(h.maxArrows, h.arrows + 1);
      }
      return true;
    }
    case "nessa.1": {
      cast(g, u);
      const p = aimPoint(u, 8);
      const px = Math.cos(u.aimYaw), pz = -Math.sin(u.aimYaw);
      const x1 = p.x - px * 3.5, z1 = p.z - pz * 3.5, x2 = p.x + px * 3.5, z2 = p.z + pz * 3.5;
      const mesh = new THREE.Group();
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 7, 4), new THREE.MeshBasicMaterial({ color: u.team === 0 ? 0xff9060 : 0x60ffb0 }));
      wire.rotation.z = Math.PI / 2; wire.rotation.y = u.aimYaw; wire.rotation.order = "YXZ"; wire.position.set(p.x, .45, p.z);
      mesh.add(wire);
      for (const [x, z] of [[x1, z1], [x2, z2]]) {
        const post = new THREE.Mesh(new THREE.ConeGeometry(.08, .7, 5), new THREE.MeshStandardMaterial({ color: 0x8a7a60 }));
        post.position.set(x, .35, z); mesh.add(post);
      }
      g.addHazard({ type: "tripwire", x: x1, z: z1, x2, z2, r: .5, dur: 25 * m.dur, team: u.team, owner: u.id, power: m.pow, mesh });
      audio.play("chain", p.x, p.z);
      return true;
    }
    case "nessa.2": {
      const yaw = u.aimYaw;
      dashAction(g, u, yaw, -19, .28);
      u.iframes = .25;
      audio.play("roll", u.x, u.z);
      later(g, u, .1, () => {
        const n = h.muts[2] === 1 ? 5 : 3;
        for (let i = 0; i < n; i++) g.shoot(u, { yaw: yaw + (i - (n - 1) / 2) * .17, speed: 36, dmg: 60 * dmgScale, poise: 15, range: 22, kind: "arrow", color: 0x60ffb0, radius: .25 });
        audio.play("arrow", u.x, u.z);
      });
      return true;
    }
    case "nessa.3": {
      const t = aimedTarget(g, u, 28, .25);
      const yaw = t ? yawTo(u, t) : u.aimYaw;
      cast(g, u, .45, .3);
      u.yaw = yaw;
      g.telegraph(u, "heavy");
      later(g, u, .45, () => {
        if (u.dead) return;
        audio.play("arrow", u.x, u.z, 1.4);
        g.shoot(u, {
          yaw, speed: 42, dmg: 120 * dmgScale, poise: 60, range: 28, kind: "harpoon", color: 0x60ffb0, radius: .5,
          onHit: (t) => {
            if (t.kind === "obelisk" || t.kind === "reliquary" || t.kind === "boss" || t.kind === "bell") return;
            const d = dist(u, t);
            if (d > 2) { t.x = u.x + (t.x - u.x) / d * 2; t.z = u.z + (t.z - u.z) / d * 2; }
            if (!rectAt(t.x, t.z)) { t.x = u.x; t.z = u.z; }
            g.stun(t, 1.2);
            audio.play("chain", t.x, t.z);
          },
        });
      });
      return true;
    }
  }
  return false;
}

function rebuild(g: Game, u: Unit, weapon: Unit["weapon"]) {
  const h = u.hero!;
  const old = u.model;
  g.engine.scene.remove(old.root);
  u.model = heroModel(h.def, weapon, u.armor, u.team, g.rimFor(u.team));
  // scars and blood stay on the body through any change of gear
  if (old.scars.children.length) u.model.scars.add(...old.scars.children);
  u.model.u.uBlood.value = u.bloodiness;
  g.engine.scene.add(u.model.root);
}

function retrieveSword(g: Game, u: Unit) {
  const h = u.hero!;
  h.thrown = false;
  u.weapon = heroById("garret").weapons.find((w) => w.id === h.weaponId)!.kind;
  rebuild(g, u, u.weapon);
  audio.play("block", u.x, u.z);
}

function spawnPool(g: Game, u: Unit, x: number, z: number) {
  if (!rectAt(x, z)) return;
  const pools = g.hazards.filter((h) => h.type === "bloodpool");
  if (pools.length > 14) g.removeHazard(pools[0]);
  g.engine.fx.decals.add(x, z, 2.4);
  g.addHazard({ type: "bloodpool", x, z, r: 1.4, dur: 20, team: u.team, owner: u.id, power: 1 });
}

function explode(g: Game, u: Unit, p: { x: number; z: number }, dmg: number) {
  const fx = g.engine.fx;
  fx.ring(p.x, p.z, 3.5, 0xff6010, .55);
  later(g, u, .4, () => {
    fx.ring(p.x, p.z, 4, 0xff8020, .35, .3, true, .7);
    fx.burst(p.x, .8, p.z, 0xff6010, 50, .55, 8, .6);
    fx.smoke(p.x, 1, p.z, 0x1a1210, 10, 1.6, .6);
    audio.play("boom", p.x, p.z, .8); audio.play("fire", p.x, p.z);
    g.aoe(u, p.x, p.z, 3.5, { dmg, poise: 45, blockable: true, knock: 6 }, (t) => { t.st.burn = 3; t.st.dotBy = u.id; });
  });
}

// ---------------- Kastian's gestures and other on-action hooks ----------------
export function onHeroAttack(g: Game, u: Unit, gesture: "light" | "heavy" | "dodge" | "block" | "kick") {
  const h = u.hero!;
  const fx = g.engine.fx;
  if (gesture === "dodge" && h.flags.has("noBlockFire")) {
    for (let i = 0; i < 4; i++) later(g, u, i * .1, () => g.addHazard({ type: "fire", x: u.x, z: u.z, r: 1.1, dur: 3, team: u.team, owner: u.id, power: 1 + h.mods.power }));
  }
  if (h.def.id !== "kastian" || gesture === "kick" || u.kind !== "hero") return;
  const words = h.dualT > 0 ? h.words.slice(0, 2) : h.words.slice(0, 1);
  const cost = { light: 9, heavy: 26, dodge: 16, block: 18 }[gesture] * (h.weaponId === "tome" ? .85 : 1);
  for (const w of words) {
    if (u.res < cost) return;
    const slot = w;
    const m = abilityMods(g, u, slot);
    if (gesture !== "light" && u.cd[slot] > 0) continue;
    if (gesture === "block") u.cd[slot] = 2.5 * m.cd;
    u.res -= cost * (h.dualT > 0 ? .6 : 1);
    const P = m.pow * (1 + h.mods.dmg);
    if (gesture === "light") {
      later(g, u, .2, () => {
        if (u.dead) return;
        const t = aimedTarget(g, u, 20, .25);
        const yaw = t ? yawTo(u, t) : u.yaw;
        audio.play("magic", u.x, u.z, .5);
        if (w === 0) g.shoot(u, { yaw, speed: 24, dmg: 52 * P, poise: 12, range: 18, kind: "fire", color: 0xff7018, onHit: (t) => { t.st.burn = 2; t.st.dotBy = u.id; } });
        if (w === 1) g.shoot(u, { yaw, speed: 28, dmg: 40 * P, poise: 8, range: 18, kind: "blood", color: 0xe0102a, onHit: (t) => { t.st.bleed = 4; t.st.mark = 6; t.st.dotBy = u.id; } });
        if (w === 2) for (const o of [-.13, .13]) g.shoot(u, { yaw: yaw + o, speed: 32, dmg: 30 * P, poise: 14, range: 15, kind: "spike", color: 0xf0e0c0 });
      });
    } else if (gesture === "heavy") {
      const t = aimedTarget(g, u, 16, .4);
      const p = t ? { x: t.x, z: t.z } : aimPoint(u, 7);
      if (w === 0) explode(g, u, p, 150 * P);
      if (w === 1 && t) {
        fx.ring(t.x, t.z, 2, 0xff1030, .6);
        later(g, u, .5, () => {
          if (t.dead) return;
          const low = t.hp < t.maxHp * .35 || t.st.mark > 0 ? 1.8 : 1;
          for (let i = 0; i < 30; i++) fx.glow.emit(t.x, 3.5 - i * .1, t.z, (Math.random() - .5), -6, (Math.random() - .5), new THREE.Color(0xff0828), .35, .35);
          audio.play("execute", t.x, t.z, .5);
          if (g.damage(u, t, { dmg: 140 * P * low, poise: 40, blockable: false }) === "hit") g.heal(u, u, 45 * m.pow);
        });
      }
      if (w === 2) {
        const c = aimPoint(u, 4.5);
        const px = Math.cos(u.aimYaw), pz = -Math.sin(u.aimYaw);
        const mesh = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: .6 });
        for (let i = -5; i <= 5; i++) {
          const s = new THREE.Mesh(new THREE.ConeGeometry(.28, 2.2 - Math.abs(i) * .1 + Math.random() * .5, 5), mat);
          s.position.set(c.x + px * i * .55, .9, c.z + pz * i * .55);
          s.rotation.set((Math.random() - .5) * .35, 0, (Math.random() - .5) * .35);
          s.castShadow = true;
          mesh.add(s);
        }
        g.addHazard({ type: "bonewall", x: c.x - px * 3, z: c.z - pz * 3, x2: c.x + px * 3, z2: c.z + pz * 3, r: .6, dur: 5 * m.dur, team: u.team, owner: u.id, power: P, mesh });
        audio.play("bone", c.x, c.z, 1.4);
        fx.smoke(c.x, .3, c.z, 0x6a5a48, 14, 1.4, .5);
        g.aoe(u, c.x, c.z, 2.6, { dmg: 90 * P, poise: 50 });
      }
    } else if (gesture === "dodge") {
      if (w === 0) for (let i = 0; i < 5; i++) later(g, u, i * .08, () => g.addHazard({ type: "fire", x: u.x, z: u.z, r: 1.2, dur: 3.5, team: u.team, owner: u.id, power: P }));
      if (w === 1) {
        u.iframes = Math.max(u.iframes, .4); u.vx *= 1.45; u.vz *= 1.45;
        const hit = new Set<number>();
        for (let i = 1; i < 6; i++) later(g, u, i * .06, () => {
          fx.burst(u.x, 1, u.z, 0xd01030, 6, .25, 1);
          for (const t of g.units) if (g.isEnemy(u, t) && !t.dead && !hit.has(t.id) && dist(u, t) < 1.4 + t.radius) { hit.add(t.id); g.damage(u, t, { dmg: 70 * P, poise: 20, blockable: false }); }
        });
      }
      if (w === 2) {
        const mesh = new THREE.Mesh(new THREE.TorusGeometry(.9, .1, 4, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8ccb0 }));
        mesh.position.set(u.x, .12, u.z);
        g.addHazard({ type: "bonetrap", x: u.x, z: u.z, r: 1.2, dur: 20, team: u.team, owner: u.id, power: P, mesh });
      }
    } else {
      if (w === 0) { u.st.shieldOn = 2; fx.ring(u.x, u.z, 3, 0xff7020, .5); g.aoe(u, u.x, u.z, 3, { dmg: 45 * P, poise: 30 }, (t) => { t.st.burn = 2; t.st.dotBy = u.id; }); }
      if (w === 1) { u.st.vamp = 5 * m.dur; fx.burst(u.x, 1.2, u.z, 0xd01030, 20, .2, 1.5); }
      if (w === 2) { u.st.armorUp = 4 * m.dur; fx.burst(u.x, 1.2, u.z, 0xe8d8b0, 20, .2, 1.5); audio.play("bone", u.x, u.z); }
    }
  }
}

// ---------------- hazards ----------------
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz || 1;
  const k = Math.max(0, Math.min(1, ((px - ax) * sx + (pz - az) * sz) / l2));
  return { d: Math.hypot(px - ax - sx * k, pz - az - sz * k), x: ax + sx * k, z: az + sz * k };
}

export function updateHazard(g: Game, h: Hazard, dt: number) {
  const fx = g.engine.fx;
  const owner = g.byId.get(h.owner);
  h.tick -= dt;
  switch (h.type) {
    case "delayed":
      if (h.t >= h.dur) delayed.get(h)?.();
      break;
    case "novaWarn":
      if (h.tick <= 0) { h.tick = .3; fx.ring(h.x, h.z, h.r, 0xa030ff, .35, h.r * .2); }
      for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28; fx.glow.emit(h.x + Math.cos(a) * h.r, .1, h.z + Math.sin(a) * h.r, 0, 2, 0, new THREE.Color(0xb040ff), .3, .5); }
      break;
    case "fire":
      if (Math.random() < .5) fx.flame(h.x, .1, h.z, h.r * 1.6, 0xff6a18, .5);
      if (h.tick <= 0 && owner) { h.tick = .4; g.aoe(owner, h.x, h.z, h.r, { dmg: 14 * h.power, poise: 0, dot: true, blockable: false }); }
      break;
    case "bloodpool":
      if (Math.random() < dt * 2) fx.glow.emit(h.x + Math.random() - .5, .1, h.z + Math.random() - .5, 0, .6, 0, new THREE.Color(0xa00018), .15, 1);
      break;
    case "lantern":
      if (h.mesh) h.mesh.children[2].scale.setScalar(3.2 + Math.sin(g.time * 9) * .3);
      if (Math.random() < .3) fx.glow.emit(h.x + (Math.random() - .5) * h.r, .2, h.z + (Math.random() - .5) * h.r, 0, .7, 0, new THREE.Color(0xffc060), .1, 1.5);
      if (h.tick <= 0 && owner) {
        h.tick = .8;
        fx.ring(h.x, h.z, h.r, 0xffb040, .75, h.r * .95, false, .25);
        for (const t of g.units) if (g.isEnemy(owner, t) && !t.dead && Math.hypot(t.x - h.x, t.z - h.z) < h.r) {
          t.st.reveal = 1;
          if (t.hero) { t.hero.disguise = 0; }
          g.damage(owner, t, { dmg: 16 * h.power, poise: 0, dot: true, blockable: false });
        }
      }
      break;
    case "dark":
      for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, r = Math.random() * h.r; fx.solid.emit(h.x + Math.cos(a) * r, .4 + Math.random() * 2, h.z + Math.sin(a) * r, 0, .2, 0, new THREE.Color(0x05030a), 3, 1.2, 0, .55); }
      for (const t of g.units) {
        if (t.dead || Math.hypot(t.x - h.x, t.z - h.z) > h.r) continue;
        if (t.team !== h.team) t.st.dark = .4;
        else if (t.kind === "hero") t.hp = Math.min(t.maxHp, t.hp + 14 * h.power * dt);
      }
      break;
    case "flood":
      if (h.tick <= 0 && owner) {
        h.tick = .6;
        const pools = g.hazards.filter((p) => p.type === "bloodpool" && Math.hypot(p.x - h.x, p.z - h.z) < h.r);
        for (const p of pools) {
          fx.ring(p.x, p.z, 4, 0xff0828, .6, .5, false, .7);
          for (const t of g.units) {
            if (t.dead || Math.hypot(t.x - p.x, t.z - p.z) > 4) continue;
            if (t.team !== h.team) { t.st.slow = 1; g.damage(owner, t, { dmg: 12 * h.power, poise: 0, dot: true, blockable: false }); }
            else if (t.kind === "hero") g.heal(owner, t, 26 * h.power);
          }
        }
      }
      break;
    case "tripwire":
      if (owner) for (const t of g.units) {
        if (!g.isEnemy(owner, t) || t.dead || h.hit.has(t.id) || t.kind === "obelisk" || t.kind === "reliquary") continue;
        if (segDist(t.x, t.z, h.x, h.z, h.x2!, h.z2!).d < t.radius + .1) {
          h.hit.add(t.id);
          g.damage(owner, t, { dmg: 100 * h.power, poise: 40, blockable: false });
          g.stun(t, 1.1);
          audio.play("chain", t.x, t.z);
          if (h.hit.size >= 2) h.dur = h.t;
        }
      }
      break;
    case "bonewall":
      for (const t of g.units) {
        if (t.dead || t.team === h.team || t.kind === "obelisk" || t.kind === "reliquary" || t.kind === "boss") continue;
        const s = segDist(t.x, t.z, h.x, h.z, h.x2!, h.z2!);
        const min = h.r + t.radius;
        if (s.d < min && s.d > .001) {
          const nx = s.x + (t.x - s.x) / s.d * min, nz = s.z + (t.z - s.z) / s.d * min;
          if (rectAt(nx, nz)) { t.x = nx; t.z = nz; }
        }
      }
      break;
    case "bonetrap":
      if (owner) for (const t of g.units) {
        if (!g.isEnemy(owner, t) || t.dead || t.kind === "obelisk" || t.kind === "reliquary" || Math.hypot(t.x - h.x, t.z - h.z) > h.r) continue;
        g.damage(owner, t, { dmg: 80 * h.power, poise: 30, blockable: false });
        g.stun(t, 1.3);
        fx.burst(h.x, .5, h.z, 0xe8d8b0, 24, .2, 3);
        audio.play("bone", h.x, h.z, 1.4);
        h.dur = h.t;
        break;
      }
      break;
    case "sword":
      if (owner && !owner.dead && owner.hero?.thrown && Math.hypot(owner.x - h.x, owner.z - h.z) < 1.3) { retrieveSword(g, owner); h.dur = h.t; }
      else if (h.t + dt >= h.dur && owner?.hero?.thrown) retrieveSword(g, owner);
      break;
  }
}

// ---------------- passives, pets and minions ----------------
export function updateAbilities(g: Game, u: Unit, dt: number) {
  const fx = g.engine.fx;
  if (u.kind === "echo") {
    const r = (u as Unit & { replay: { past: { t: number; x: number; z: number; yaw: number }[]; events: { t: number; heavy: boolean; combo: number; yaw: number }[]; t: number } }).replay;
    r.t += dt;
    while (r.past.length > 1 && r.past[1].t <= r.t) r.past.shift();
    const p = r.past[0];
    u.speed = Math.hypot(p.x - u.x, p.z - u.z) / Math.max(dt, .001);
    u.phase += u.speed * dt * 1.4;
    u.x = p.x; u.z = p.z;
    if (u.action.name === "none") u.yaw = p.yaw;
    if (r.events.length && r.events[0].t <= r.t) {
      const ev = r.events.shift()!;
      const style = STYLES[u.weapon];
      const def = ev.heavy ? style.heavy : style.light[ev.combo % style.light.length];
      u.yaw = u.aimYaw = ev.yaw;
      g.startAction(u, ev.heavy ? "heavy" : "light", def.wind, def.active, def.rec, ev.combo, def);
    }
    if (Math.random() < .5) fx.glow.emit(u.x, .3 + Math.random() * 1.5, u.z, 0, .5, 0, new THREE.Color(0x9040ff), .25, .5);
    if (r.t > (u.life ?? 5) + .6) { u.dead = true; u.deadT = 1; fx.smoke(u.x, 1, u.z, 0x200830, 12, 1.2, .6); g.removeUnit(u); }
    return;
  }
  if (u.kind === "double" || u.kind === "beast") {
    const o = g.byId.get(u.ownerId!)!;
    u.moveX = u.moveZ = 0;
    if (o.dead) { g.kill(u, null); return; }
    const mode = u.kind === "beast" ? 1 : o.hero!.dblMode;
    let target: Unit | null = mode === 2 ? g.byId.get(u.st.linkId) ?? null : null;
    if (target && (target.dead || target.gone)) target = null;
    if (!target) {
      let bd = mode === 2 ? 16 : mode === 1 ? 9 : 4;
      for (const t of g.units) {
        if (!g.targetable(u, t)) continue;
        const d = dist(u, t) - t.radius;
        if (d < bd && dist(o, t) < 16) { bd = d; target = t; }
      }
    }
    const far = dist(u, o);
    if (far > 30) { u.x = o.x; u.z = o.z; }
    let goal: { x: number; z: number } | null = null, stop = 1.6;
    if (target && mode !== 0) {
      u.aimYaw = yawTo(u, target);
      const d = dist(u, target) - target.radius;
      if (d > 1.9) goal = target;
      else if (g.canAct(u)) {
        u.specialT -= dt;
        if (u.specialT <= 0) {
          u.specialT = u.kind === "beast" ? 1.1 : .5 + Math.random() * .8;
          g.attack(u, Math.random() < .2);
          if (u.kind === "beast" && (u.model as ReturnType<typeof beastModel>).venom.visible) { target.st.poison = 3; target.st.dotBy = o.id; }
        }
      }
    } else {
      const side = u.kind === "double" ? 1.6 : -1.8;
      goal = { x: o.x - Math.cos(o.yaw) * side - Math.sin(o.yaw) * .5, z: o.z + Math.sin(o.yaw) * side - Math.cos(o.yaw) * .5 };
      stop = .8;
      u.aimYaw = target ? yawTo(u, target) : o.yaw;
    }
    if (u.kind === "double") {
      const wantBlock = mode === 0;
      if (wantBlock !== u.blockHeld) g.setBlock(u, wantBlock);
      u.st.regenDelay = 0;
      if (wantBlock && target) u.yaw = yawTo(u, target);
    }
    if (goal && g.canAct(u)) {
      const d = dist(u, goal);
      if (d > stop) {
        const yaw = yawTo(u, goal);
        u.moveX = Math.sin(yaw) * Math.min(1, d / 2); u.moveZ = Math.cos(yaw) * Math.min(1, d / 2);
        u.sprint = d > 8;
      }
    }
    return;
  }
  const h = u.hero;
  if (!h || u.kind !== "hero") return;
  if (h.def.id === "garret" && !h.thrown && u.weapon === "fists") retrieveSword(g, u);
  if (h.dualT > 0) h.dualT -= dt;
  if (h.disguise > 0) h.disguise -= dt;
  if (h.disguise <= 0 && h.baseModel && h.def.id === "faceless") {
    g.engine.scene.remove(u.model.root);
    u.model = h.baseModel;
    h.baseModel = undefined;
    if (u.weapon) rebuild(g, u, u.weapon);
    fx.smoke(u.x, 1, u.z, 0x201828, 10, 1.2, .7);
  }
  if (h.merged > 0) {
    h.merged -= dt;
    if (h.merged <= 0) {
      g.engine.scene.remove(u.model.root);
      u.model = h.baseModel!;
      h.baseModel = undefined;
      g.engine.scene.add(u.model.root);
      u.weapon = h.def.weapons.find((w) => w.id === h.weaponId)!.kind;
      u.radius = .55;
      g.recompute(u);
      fx.smoke(u.x, 1, u.z, 0x202808, 20, 1.6, .7);
    }
  }
  if (h.debt && u.st.undying <= 0) {
    h.debt = 0;
    u.hp = Math.max(1, u.hp - u.maxHp * .25);
    fx.blood(u.x, 1.2, u.z, 0, 0, 24);
    g.float(u.x, 2.5, u.z, "РАСПЛАТА", "#ff4030", 18);
  }
  if (h.boxed) {
    const t = g.byId.get(h.boxed);
    if (t && !t.dead) {
      t.x = u.x - Math.sin(u.yaw) * 1; t.z = u.z - Math.cos(u.yaw) * 1;
      t.model.root.scale.set(.02, t.model.root.scale.y, .02);
      if (Math.random() < .3) fx.glow.emit(t.x, 1.4, t.z, 0, .5, 0, new THREE.Color(0x8ab0ff), .3, .5);
    } else { if (t) t.model.root.scale.setScalar(t.model.root.scale.y); h.boxed = null; }
  }
  // Ilva: blood spilled nearby becomes her resource and pools
  if (h.def.id === "ilva") {
    u.specialT -= dt;
    if (u.specialT <= 0) {
      u.specialT = 1;
      let n = 0;
      for (const t of g.units) if (!t.dead && g.time - t.lastHitT < 1 && dist(u, t) < 14 && (t.kind === "hero" || t.kind === "pilgrim" || t.kind === "boss")) {
        u.res = Math.min(u.maxRes, u.res + 5);
        if (n++ < 1 && Math.random() < .6) spawnPool(g, u, t.x + Math.random() - .5, t.z + Math.random() - .5);
      }
    }
  }
  // Ord: chains between bells
  if (h.def.id === "ord" || h.bellIds.length) {
    const bells = h.bellIds.map((i) => g.byId.get(i)).filter((b): b is Unit => !!b && !b.dead);
    const sig = bells.map((b) => b.id).join(",");
    let chain = u.extra as THREE.Group | undefined;
    const pairs: [Unit, Unit][] = [];
    for (let i = 0; i + 1 < bells.length; i++) pairs.push([bells[i], bells[i + 1]]);
    if (bells.length === 3) pairs.push([bells[2], bells[0]]);
    const live = pairs.filter(([a, b]) => dist(a, b) < 26);
    if (chain?.userData.sig !== sig) {
      if (chain) g.engine.scene.remove(chain);
      chain = new THREE.Group();
      chain.userData.sig = sig;
      const linkGeo = new THREE.TorusGeometry(.14, .035, 4, 8);
      const mat = new THREE.MeshStandardMaterial({ color: 0xc89040, metalness: .8, roughness: .4, emissive: u.team === 0 ? 0x803000 : 0x006050 });
      for (const [a, b] of live) {
        const n = Math.ceil(dist(a, b) / .24);
        const im = new THREE.InstancedMesh(linkGeo, mat, n);
        const o = new THREE.Object3D();
        for (let i = 0; i < n; i++) {
          const k = (i + .5) / n;
          o.position.set(a.x + (b.x - a.x) * k, .75 - Math.sin(k * Math.PI) * .25, a.z + (b.z - a.z) * k);
          o.rotation.set(i % 2 ? Math.PI / 2 : 0, yawTo(a, b) + Math.PI / 2, 0, "YXZ");
          o.updateMatrix();
          im.setMatrixAt(i, o.matrix);
        }
        chain.add(im);
      }
      g.engine.scene.add(chain);
      u.extra = chain;
    }
    if (bells.length && h.flags.has("colossus") && bells.some((b) => dist(u, b) < 6)) u.st.armorUp = Math.max(u.st.armorUp, .2);
    for (const [a, b] of live)
      for (const t of g.units) {
        if (!g.isEnemy(u, t) || t.dead || t.kind === "obelisk" || t.kind === "reliquary" || t.kind === "boss" || g.time - (t.model.root.userData.trip ?? -9) < 3) continue;
        if (t.action.name === "dodge" || t.speed < 1) continue;
        if (segDist(t.x, t.z, a.x, a.z, b.x, b.z).d < t.radius) {
          t.model.root.userData.trip = g.time;
          g.damage(u, t, { dmg: 45 * (1 + h.mods.power), poise: 25, blockable: false });
          g.stun(t, .9);
          audio.play("chain", t.x, t.z);
        }
      }
  }
}
