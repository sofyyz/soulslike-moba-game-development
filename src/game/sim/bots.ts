import type { Game } from "./game";
import { dist, yawTo } from "./game";
import type { Brain, Unit } from "./unit";
import { findPath, lineClear, LANE_PATHS, BASE_POS, walkable } from "../map";
import { STYLES } from "../data";
import { TALISMANS } from "../data";

export function newBrain(difficulty: number): Brain {
  return { think: Math.random() * .3, path: [], pathT: 0, goalX: 0, goalZ: 0, target: null, mode: "push", reactSeq: 0, strafe: 1, strafeT: 0, skill: difficulty, retreatT: 0, chargeHold: 0, stuckT: 0, lx: 0, lz: 0 };
}

const SKILL = [
  { react: .22, parry: .04, dodge: .08, aggr: .55, ability: .25 },
  { react: .48, parry: .14, dodge: .18, aggr: .75, ability: .45 },
  { react: .75, parry: .3, dodge: .25, aggr: 1, ability: .7 },
];

const pending = new WeakMap<Unit, { at: number; type: "parry" | "dodge" | "block"; from: number }>();
const blockUntil = new WeakMap<Unit, number>();

function react(g: Game, u: Unit, b: Brain) {
  const sk = SKILL[b.skill];
  for (const e of g.units) {
    if (e.team === u.team || e.dead) continue;
    const a = e.action;
    if (a.name !== "light" && a.name !== "heavy" && a.name !== "kick") continue;
    if (a.t > a.wind) continue;
    const key = e.id * 4096 + a.seq;
    if (key === b.reactSeq) continue;
    const reach = (a.def?.range ?? 3) + 1.2;
    if (dist(u, e) > reach || e.weapon === "bow") continue;
    if (Math.abs(Math.atan2(Math.sin(yawTo(e, u) - e.yaw), Math.cos(yawTo(e, u) - e.yaw))) > 1.2) continue;
    b.reactSeq = key;
    if (Math.random() > sk.react) continue;
    const r = Math.random();
    const type = r < sk.parry / sk.react && a.name !== "kick" ? "parry" : r < (sk.parry + sk.dodge) / sk.react || a.name === "kick" || e.kind === "boss" ? "dodge" : "block";
    const at = type === "parry" ? g.time + Math.max(0, a.wind - a.t - .06 - Math.random() * .1) : g.time + Math.max(0, (a.wind - a.t) * .35);
    pending.set(u, { at, type, from: e.id });
  }
  const p = pending.get(u);
  if (p && g.time >= p.at) {
    pending.delete(u);
    const e = g.byId.get(p.from);
    if (!e || e.dead) return;
    u.aimYaw = u.yaw = yawTo(u, e);
    if (p.type === "dodge") {
      const side = Math.random() < .5 ? 1 : -1;
      const yaw = yawTo(e, u) + side * (.5 + Math.random() * .7);
      const x = u.x + Math.sin(yaw) * 3, z = u.z + Math.cos(yaw) * 3;
      if (walkable(x, z, .3)) g.dodge(u, Math.sin(yaw), Math.cos(yaw));
      else g.setBlock(u, true);
    } else {
      u.blocking = false;
      g.setBlock(u, true);
    }
    blockUntil.set(u, g.time + (p.type === "parry" ? .35 : .75));
  }
}

function moveTo(g: Game, u: Unit, b: Brain, x: number, z: number, stop: number, dt: number) {
  const d = Math.hypot(x - u.x, z - u.z);
  if (d <= stop) return false;
  b.pathT -= dt;
  if (b.pathT <= 0 || Math.hypot(x - b.goalX, z - b.goalZ) > 4) {
    b.pathT = 1 + Math.random() * .6;
    b.goalX = x; b.goalZ = z;
    b.path = findPath(u.x, u.z, x, z);
  }
  while (b.path.length > 1 && Math.hypot(b.path[0][0] - u.x, b.path[0][1] - u.z) < 1.4) b.path.shift();
  const n = b.path[0] ?? [x, z];
  const yaw = Math.atan2(n[0] - u.x, n[1] - u.z);
  u.moveX = Math.sin(yaw); u.moveZ = Math.cos(yaw);
  // unstick
  b.stuckT += dt;
  if (b.stuckT > 1) {
    if (Math.hypot(u.x - b.lx, u.z - b.lz) < .7) { b.strafe = -b.strafe; b.strafeT = .6; b.pathT = 0; }
    b.stuckT = 0; b.lx = u.x; b.lz = u.z;
  }
  if (b.strafeT > 0) {
    b.strafeT -= dt;
    const s = yaw + b.strafe * 1.4;
    u.moveX = Math.sin(s); u.moveZ = Math.cos(s);
  }
  if (g.canAct(u)) u.sprint = d > 14 && u.stam > u.maxStam * .4;
  return true;
}

function chooseGoal(g: Game, u: Unit, b: Brain) {
  const h = u.hero!;
  const hpr = u.hp / u.maxHp;
  let foes = 0, pals = 0;
  for (const o of g.units) {
    if (o.kind !== "hero" || o.dead || o === u) continue;
    const d = dist(u, o);
    if (o.team !== u.team && d < 11 && g.targetable(u, o)) foes++;
    if (o.team === u.team && d < 11) pals++;
  }
  // retreat?
  if ((hpr < .28 && (h.flasks === 0 || foes > 0)) || (foes >= pals + 3 && hpr < .7)) b.mode = "retreat";
  else if (b.mode === "retreat" && (hpr > .75 || (hpr > .5 && foes === 0 && h.flasks > 0))) b.mode = "push";
  if (b.mode === "retreat") { b.target = null; return; }

  // targets
  let best: Unit | null = null, bs = 1e9;
  const allyMinionsAt = (s: Unit) => g.units.filter((m) => m.kind === "pilgrim" && m.team === u.team && !m.dead && dist(m, s) < 13).length;
  for (const t of g.units) {
    if (!g.targetable(u, t)) continue;
    const d = dist(u, t);
    let score = d;
    if (t.kind === "hero") { if (d > 17) continue; score = d * .6 + (t.hp / t.maxHp) * 6 - 6; }
    else if (t.kind === "pilgrim") { if (d > 12) continue; score = d + 2; }
    else if (t.kind === "beast" || t.kind === "double") { if (d > 9) continue; }
    else if (t.kind === "bell") { if (d > 7) continue; }
    else if (t.kind === "boss") {
      const helpers = g.units.filter((a) => a.kind === "hero" && a.team === u.team && !a.dead && dist(a, t) < 14).length;
      if (d > 16 || (helpers < 2 && t.lastHitBy !== u.id)) continue;
      score = d * .5;
    } else {
      if (d > 26 || g.isProtected(t)) continue;
      if (allyMinionsAt(t) < 1 && hpr < .8 && t.hp > t.maxHp * .25) continue;
      score = d * .5 + 1;
    }
    if (d > 7 && !lineClear(u.x, u.z, t.x, t.z) && t.kind !== "obelisk" && t.kind !== "reliquary") score += 12;
    if (t.id === b.target) score -= 2;
    if (score < bs) { bs = score; best = t; }
  }
  b.target = best?.id ?? null;
}

function objective(g: Game, u: Unit, b: Brain): { x: number; z: number; stop: number } {
  const h = u.hero!;
  if (h.carrying || h.boxed === null && b.mode === "retreat") {
    const fires = g.bonfires.filter((f) => f.owner === u.team);
    fires.sort((a, c) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(c.x - u.x, c.z - u.z));
    const f = fires[0] ?? BASE_POS[u.team];
    return { x: f.x, z: f.z, stop: 2 };
  }
  // own soul, then allies' souls
  const stain = g.stains.find((s) => !s.carrier && s.owner === u.id && Math.hypot(s.x - u.x, s.z - u.z) < 45)
    ?? g.stains.find((s) => !s.carrier && Math.hypot(s.x - u.x, s.z - u.z) < 12);
  if (stain) return { x: stain.x, z: stain.z, stop: .4 };
  const carried = g.stains.find((s) => s.carrier === u.id);
  if (carried) { const o = g.byId.get(carried.owner)!; if (!o.dead && dist(o, u) < 40) return { x: o.x, z: o.z, stop: 2 }; }
  // shopping
  if (h.wallet > 450) {
    const f = g.bonfires.find((f) => f.owner === u.team && Math.hypot(f.x - u.x, f.z - u.z) < 22);
    if (f) return { x: f.x, z: f.z, stop: 3 };
  }
  // capture nearby bonfire
  const bf = g.bonfires.find((f) => !f.fixed && f.owner !== u.team && Math.hypot(f.x - u.x, f.z - u.z) < 22);
  if (bf) return { x: bf.x + (u.id % 3) - 1, z: bf.z, stop: 2.5 };
  if (g.eclipse && !g.boss.dead && h.lane === 2 && h.level >= 5) return { x: g.boss.x, z: g.boss.z, stop: 4 };

  // push the lane: stay with the pilgrim front
  const path = LANE_PATHS[h.lane];
  const dir = u.team === 0 ? 1 : -1;
  let front: Unit | null = null, fx = -1e9;
  for (const m of g.units)
    if (m.kind === "pilgrim" && m.team === u.team && !m.dead && m.lane === h.lane && m.x * dir > fx) { fx = m.x * dir; front = m; }
  // once all lane obelisks are gone, converge on the reliquary
  const enemyObs = g.obelisks.find((o) => o.team !== u.team && o.lane === h.lane);
  if (front && (enemyObs?.dead ? front.x * dir > 20 : true)) return { x: front.x - dir * 1.5, z: front.z + (u.id % 3) - 1, stop: 3 };
  const target = enemyObs && !enemyObs.dead ? enemyObs : g.reliquaries[1 - u.team];
  // next waypoint ahead toward the target
  let idx = u.team === 0 ? 0 : path.length - 1;
  while (idx >= 0 && idx < path.length && path[idx][0] * dir <= u.x * dir + 4) idx += dir;
  const wp = path[idx];
  if (!wp || wp[0] * dir > target.x * dir - 10) return { x: target.x - dir * 8, z: target.z, stop: 3 };
  return { x: wp[0], z: wp[1], stop: 2 };
}

function useAbilities(g: Game, u: Unit, t: Unit, d: number) {
  const h = u.hero!;
  const id = h.def.id;
  const hero = t.kind === "hero" || t.kind === "boss";
  const low = u.hp / u.maxHp < .45;
  const tryC = (slot: number, cond: boolean) => cond && u.cd[slot] <= 0 && g.cast(u, slot);
  switch (id) {
    case "morvein": tryC(0, d < 12) || tryC(3, hero && d < 4 && h.events.length > 3) || tryC(1, low && !!h.dbl); break;
    case "greta": tryC(2, !h.pet || Math.random() < .3) || tryC(0, d > 4 && d < 16) || tryC(3, hero && d < 7) || tryC(1, low && !!h.pet); break;
    case "kastian": {
      if (Math.random() < .25) g.cast(u, Math.floor(Math.random() * 3));
      tryC(3, hero && d < 10);
      break;
    }
    case "ord": tryC(3, hero && h.bellIds.length >= 2 && h.bellIds.some((i) => dist(g.byId.get(i) ?? u, t) < 8)) || tryC(2, h.bellIds.some((i) => dist(g.byId.get(i) ?? u, t) < 4)) || tryC(0, d < 9); break;
    case "bran": tryC(3, hero && d < 4) || tryC(1, hero && d > 5 && d < 14) || tryC(0, d < 4); break;
    case "ilva": tryC(2, d < 4) || tryC(3, hero && d < 9) || tryC(1, low); break;
    case "osip": tryC(0, d < 13) || tryC(3, hero && d < 9 && low); break;
    case "faceless": tryC(3, hero && d < 14 && d > 2) || tryC(1, d < 9 && !!h.stolen) || tryC(2, low && hero); break;
    case "garret": tryC(3, low && d < 6) || tryC(2, d < 3.4 && t.hp < t.maxHp * .5) || tryC(0, d > 4 && d < 11) || (tryC(1, !h.thrown && d > 9 && d < 16)) || (h.thrown && d > 4 && g.cast(u, 1)); break;
    case "nessa": tryC(0, g.arrows.filter((a) => a.owner === u.id).length >= 3 || (h.arrows < 3 && g.arrows.some((a) => a.owner === u.id))) || tryC(2, d < 4) || tryC(3, hero && d > 8 && d < 25) || tryC(1, d < 10); break;
  }
}

/** Support behaviour that does not require an enemy target. */
function support(g: Game, u: Unit) {
  const h = u.hero!;
  const allies = g.units.filter((a) => a.kind === "hero" && a.team === u.team && !a.dead && dist(a, u) < 9);
  const hurt = allies.some((a) => a.hp / a.maxHp < .6);
  if (h.def.id === "ilva" && hurt && u.cd[0] <= 0) g.cast(u, 0);
  if (h.def.id === "osip") {
    if (u.cd[1] <= 0 && g.stains.some((s) => s.team === u.team && !s.carrier && Math.hypot(s.x - u.x, s.z - u.z) < 11)) g.cast(u, 1);
    if (u.cd[2] <= 0 && g.units.some((a) => a.kind === "hero" && a.team === u.team && a !== u && !a.dead && a.hp / a.maxHp < .25 && dist(a, u) > 8 && dist(a, u) < 40)) g.cast(u, 2);
  }
  if (h.def.id === "bran" && u.cd[2] <= 0 && !h.carrying && g.units.some((a) => a.kind === "hero" && a.team === u.team && a.dead && dist(a, u) < 4)) g.cast(u, 2);
  if (h.def.id === "faceless" && u.cd[0] <= 0 && g.units.some((c) => c.dead && c.kind === "hero" && c.team !== u.team && dist(c, u) < 4.5)) g.cast(u, 0);
  if (h.def.id === "greta" && u.cd[2] <= 0 && (!h.pet || g.units.some((c) => c.dead && dist(c, u) < 6 && !c.action.flags.includes("eaten")))) g.cast(u, 2);
}

function shop(g: Game, u: Unit) {
  const h = u.hero!;
  if (!g.nearBonfire(u)) return;
  if (h.flasks < h.maxFlasks || h.arrows < h.maxArrows) g.buy(u, "refill");
  if (h.talismans.length < 2) g.buy(u, TALISMANS[(u.id * 3 + h.talismans.length * 5) % TALISMANS.length].id);
  if (h.weaponLvl <= h.armorLvl) g.buy(u, "weapon");
  else g.buy(u, "armor");
}

export function updateBot(g: Game, u: Unit, dt: number) {
  const b = u.brain!;
  const h = u.hero;
  if (!h) return;
  u.moveX = u.moveZ = 0;
  u.sprint = false;
  if (u.st.boxed > 0 || u.falling) return;
  react(g, u, b);
  const until = blockUntil.get(u);
  if (until !== undefined && g.time > until) { g.setBlock(u, false); blockUntil.delete(u); }

  b.think -= dt;
  const thinking = b.think <= 0;
  if (thinking) {
    b.think = .2 + Math.random() * .15;
    chooseGoal(g, u, b);
    shop(g, u);
    support(g, u);
  }
  const sk = SKILL[b.skill];
  const t = b.target !== null ? g.byId.get(b.target) : null;
  const hpr = u.hp / u.maxHp;
  const nearestFoe = g.units.reduce((m, o) => (o.team !== u.team && !o.dead && o.kind !== "bell" && g.targetable(u, o) ? Math.min(m, dist(u, o)) : m), 99);
  if (thinking && hpr < .5 && h.flasks > 0 && nearestFoe > 6) g.flask(u);

  if (b.chargeHold > 0) {
    b.chargeHold -= dt;
    if (t) u.aimYaw = yawTo(u, t);
    if (b.chargeHold <= 0) g.releaseCharge(u);
  }

  if (!t || t.dead || t.gone || b.mode === "retreat" || h.carrying) {
    const o = objective(g, u, b);
    const moving = moveTo(g, u, b, o.x, o.z, o.stop, dt);
    if (moving) u.aimYaw = Math.atan2(u.moveX, u.moveZ);
    if (b.mode === "retreat") {
      u.sprint = u.stam > 20 && nearestFoe < 12;
      if (thinking && nearestFoe < 4 && Math.random() < .25) g.dodge(u, u.moveX, u.moveZ);
      if (thinking && hpr < .35 && h.flasks > 0 && nearestFoe > 4) g.flask(u);
    }
    return;
  }

  const d = dist(u, t) - t.radius;
  u.aimYaw = yawTo(u, t);
  const ranged = u.weapon === "bow";
  const caster = h.def.id === "kastian";
  const range = STYLES[u.weapon].light[0].range;
  if (thinking && d < 20 && Math.random() < sk.ability) useAbilities(g, u, t, d);

  // movement
  const sees = d < 6 || lineClear(u.x, u.z, t.x, t.z) || t.kind === "obelisk" || t.kind === "reliquary";
  b.strafeT -= dt;
  if (ranged && h.arrows > 0) {
    if (d > 18 || !sees) moveTo(g, u, b, t.x, t.z, 14, dt);
    else if (d < 7) {
      const yaw = u.aimYaw + Math.PI + b.strafe * .6;
      u.moveX = Math.sin(yaw); u.moveZ = Math.cos(yaw);
    } else { u.moveX = Math.sin(u.aimYaw + b.strafe * 1.57) * .5; u.moveZ = Math.cos(u.aimYaw + b.strafe * 1.57) * .5; }
  } else if (d > range * .82 || !sees) {
    moveTo(g, u, b, t.x, t.z, 0, dt);
  } else {
    if (b.strafeT <= -1.5) { b.strafeT = .8 + Math.random(); b.strafe = Math.random() < .5 ? 1 : -1; }
    if (t.kind === "hero") {
      const yaw = u.aimYaw + b.strafe * 1.6;
      u.moveX = Math.sin(yaw) * .45; u.moveZ = Math.cos(yaw) * .45;
    }
  }
  if (ranged && h.arrows === 0) {
    const a = g.arrows.find((a) => a.owner === u.id && !a.host);
    if (a) moveTo(g, u, b, a.x, a.z, .5, dt);
  }

  // offence
  if (!g.canAct(u) || u.blocking || u.action.name === "charge") {
    if (u.action.name === "light" && d < range + .2 && u.action.t > u.action.wind && Math.random() < sk.aggr * .12) u.buffer = "light";
    return;
  }
  if (!sees) return;
  if (t.openT > 0 && d < 2.8 && !ranged) { if (Math.random() < .25 + sk.aggr * .5) g.attack(u, false); return; }
  const inRange = ranged ? d < 20 : d < range - .15;
  const casterShot = caster && d > 3 && d < 14 && u.res > 40;
  if (!inRange && !casterShot) return;
  if (u.stam < u.maxStam * .25) { if (t.kind === "hero" && Math.random() < .02) g.setBlock(u, true), blockUntil.set(u, g.time + .8); return; }
  const eager = t.kind === "hero" ? sk.aggr * 1.9 : 3;
  if (Math.random() < eager * dt) {
    if (t.blocking && d < 2.3 && Math.random() < .6) g.kick(u);
    else if (Math.random() < .18 && t.kind !== "pilgrim") { g.startCharge(u); b.chargeHold = .35 + Math.random() * .6; }
    else g.attack(u, false);
  }
}
