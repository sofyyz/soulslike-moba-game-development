import * as THREE from "three";
import type { JointName, Model } from "./models";
import type { WeaponKind, ArmorKind } from "../data";

export interface AnimState {
  action: string; t: number; wind: number; active: number; rec: number; combo: number;
  speed: number; phase: number; blocking: boolean; dead: boolean; deadT: number;
  weapon: WeaponKind; armor: ArmorKind; twoHanded: boolean; time: number; carried: boolean;
}

type P = Partial<Record<JointName, [number, number, number]>> & { y?: number; bx?: number; by?: number; bz?: number };
const JOINTS: JointName[] = ["hips", "spine", "chest", "head", "shR", "elR", "haR", "shL", "elL", "haL", "lgR", "knR", "lgL", "knL", "wpR", "wpL"];
const HP = Math.PI / 2;

function stance(w: WeaponKind, two: boolean): P {
  if (w === "bow") return { shR: [-.35, 0, -.15], elR: [-.6, 0, 0], wpR: [.6, 0, 0], shL: [-.1, 0, .15], elL: [-.3, 0, 0], chest: [0, 0, 0] };
  if (w === "coffin") return { chest: [.12, -.25, 0], shR: [-.35, 0, -.2], elR: [-.9, 0, 0], wpR: [2.3, 0, 0], shL: [-.5, 0, -.3], elL: [-.9, 0, 0] };
  if (w === "spear" || w === "lantern" && two) return { chest: [.05, -.45, 0], head: [0, .4, 0], shR: [-.15, 0, -.15], elR: [-1.2, 0, 0], wpR: [2.75, 0, 0], shL: [-1.0, 0, -.35], elL: [-.6, 0, 0] };
  if (w === "bell" || w === "scythe" || w === "lantern") return { chest: [.05, -.25, 0], head: [0, .2, 0], shR: [-.25, 0, -.2], elR: [-.8, 0, 0], wpR: [1.3, 0, 0], shL: [-.75, 0, -.4], elL: [-1.0, 0, 0] };
  if (two) return { chest: [.08, -.28, 0], head: [0, .22, 0], shR: [-.45, 0, .1], elR: [-.95, 0, 0], wpR: [1.85, 0, -.2], shL: [-.8, 0, -.5], elL: [-.95, 0, 0] };
  if (w === "daggers") return { spine: [.2, 0, 0], shR: [-.45, 0, -.3], elR: [-1.1, 0, 0], wpR: [1.6, 0, 0], shL: [-.45, 0, .3], elL: [-1.1, 0, 0], wpL: [1.6, 0, 0] };
  if (w === "fists") return { shR: [-.7, 0, .1], elR: [-1.9, 0, 0], shL: [-.9, 0, -.1], elL: [-1.8, 0, 0], chest: [.1, -.25, 0] };
  const p: P = { shR: [-.3, 0, -.18], elR: [-.65, 0, 0], wpR: [2.0, 0, 0], shL: [-.2, 0, .16], elL: [-.55, 0, 0], chest: [0, -.15, 0] };
  if (w === "swordshield") { p.shL = [-.6, 0, .05]; p.elL = [-.9, 0, 0]; }
  return p;
}

const thrust = (a: number, e: number) => HP - a - e;

/** [windup pose, strike pose] */
function swing(s: AnimState): [P, P] {
  const { weapon: w, combo, action } = s;
  if (w === "bow") {
    const aim: P = { chest: [0, -.9, 0], head: [0, .85, 0], shR: [-HP, 0, .75], elR: [0, 0, 0], wpR: [HP, 0, 0], shL: [-HP, 0, -.55], elL: [-2.2, 0, 0], lgL: [-.3, 0, 0], lgR: [.3, 0, 0] };
    const rel: P = { ...aim, shL: [-1.2, 0, .1], elL: [-1.6, 0, 0] };
    return [aim, rel];
  }
  const heavy = action === "heavy" || action === "execute" || action === "charge";
  if (action === "execute")
    return [
      { spine: [-.2, 0, 0], chest: [-.2, 0, 0], shR: [-2.8, 0, .15], elR: [-.7, 0, 0], wpR: [3.9, 0, 0], shL: [-2.6, 0, -.3], elL: [-.8, 0, 0], lgL: [-.6, 0, 0], knL: [.6, 0, 0] },
      { spine: [.6, 0, 0], chest: [.35, 0, 0], shR: [-.9, 0, .25], elR: [-.3, 0, 0], wpR: [3.6, 0, 0], shL: [-1.0, 0, -.4], elL: [-.4, 0, 0], lgL: [-1.0, 0, 0], knL: [1.3, 0, 0], lgR: [.4, 0, 0], knR: [.6, 0, 0], y: -.28 },
    ];
  if (w === "spear" || (w === "daggers" && heavy))
    if (!(w === "spear" && combo === 2 && !heavy))
      return [
        { chest: [0, -.8, 0], head: [0, .7, 0], shR: [.55, 0, -.25], elR: [-2.0, 0, 0], wpR: [thrust(.55, -2.0), 0, 0], shL: [-1.2, 0, -.2], elL: [-.3, 0, 0], lgL: [-.35, 0, 0] },
        { chest: [.1, .45, 0], head: [0, -.3, 0], shR: [-1.55, 0, .1], elR: [-.05, 0, 0], wpR: [thrust(-1.55, -.05), 0, 0], shL: [-.4, 0, .5], elL: [-.6, 0, 0], lgL: [-.7, 0, 0], knL: [.5, 0, 0], lgR: [.45, 0, 0], y: -.12 },
      ];
  const two = s.twoHanded;
  const overhead = heavy || (two && combo === 2) || (w === "hammer" && combo === 0);
  if (overhead) {
    const wind: P = { spine: [-.22, 0, 0], chest: [-.18, -.3, 0], shR: [-2.75, 0, -.2], elR: [-1.0, 0, 0], wpR: [1.5, 0, 0], shL: two ? [-2.45, 0, -.45] : [-1.0, 0, .5], elL: two ? [-1.1, 0, 0] : [-.4, 0, 0], lgL: [-.4, 0, 0], knL: [.3, 0, 0] };
    const hit: P = { spine: [.45, 0, 0], chest: [.3, .15, 0], shR: [-.75, 0, .2], elR: [-.1, 0, 0], wpR: [2.55, 0, 0], shL: two ? [-.85, 0, -.4] : [.3, 0, .5], elL: [-.2, 0, 0], lgL: [-.8, 0, 0], knL: [.8, 0, 0], lgR: [.35, 0, 0], knR: [.3, 0, 0], y: -.18 };
    return [wind, hit];
  }
  const rev = combo === 1;
  const right: P = { chest: [0, -.95, 0], head: [0, .7, 0], shR: [-1.35, 0, -1.25], elR: [-.55, 0, 0], wpR: [2.55, 0, 0], shL: two ? [-1.3, 0, -.9] : [-.5, 0, .6], elL: [-.7, 0, 0], lgL: [-.3, 0, 0], knL: [.2, 0, 0] };
  const left: P = { chest: [.12, .95, 0], head: [0, -.65, 0], shR: [-1.3, .2, .85], elR: [-.3, 0, 0], wpR: [2.85, 0, 0], shL: two ? [-1.2, 0, .5] : [.15, 0, .75], elL: [-.5, 0, 0], lgL: [-.65, 0, 0], knL: [.55, 0, 0], lgR: [.3, 0, 0], y: -.08 };
  if (w === "daggers" && combo === 1)
    return [
      { chest: [0, .7, 0], shL: [-1.4, 0, 1.2], elL: [-.6, 0, 0], wpL: [2.6, 0, 0], shR: [-.6, 0, -.4], elR: [-1.0, 0, 0] },
      { chest: [.15, -.8, 0], shL: [-1.3, 0, -.8], elL: [-.2, 0, 0], wpL: [2.9, 0, 0], shR: [-.2, 0, -.6], elR: [-.6, 0, 0], y: -.08 },
    ];
  return rev ? [left, right] : [right, left];
}

const ease = (k: number) => k * k * (3 - 2 * k);
const tmp: Record<string, [number, number, number]> = {};

function mix(a: P, b: P, k: number, base: P): P {
  const out: P = { y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * k };
  for (const j of JOINTS) {
    const va = a[j] ?? base[j] ?? (j.startsWith("wp") ? [HP, 0, 0] : [0, 0, 0]);
    const vb = b[j] ?? base[j] ?? (j.startsWith("wp") ? [HP, 0, 0] : [0, 0, 0]);
    out[j] = [va[0] + (vb[0] - va[0]) * k, va[1] + (vb[1] - va[1]) * k, va[2] + (vb[2] - va[2]) * k];
  }
  return out;
}

export function animateModel(m: Model, s: AnimState, dt: number) {
  if (m.kind === "beast") return animateBeast(m, s, dt);
  const base = stance(s.weapon, s.twoHanded);
  const pose: P = { ...base, y: 0 };
  let speed = 14;
  let bx = 0, by = 0, bz = 0, rollY = 0, rollZ = 0;
  const heavyW = s.weapon === "hammer" || s.weapon === "coffin" || s.weapon === "greatsword" || s.weapon === "axe";

  // locomotion
  const mv = Math.min(1, s.speed / 6);
  if (mv > .05) {
    const c = Math.cos(s.phase), sn = Math.sin(s.phase);
    const amp = .75 * mv;
    pose.lgR = [sn * amp, 0, 0]; pose.lgL = [-sn * amp, 0, 0];
    pose.knR = [Math.max(0, -c) * 1.1 * mv + .08, 0, 0]; pose.knL = [Math.max(0, c) * 1.1 * mv + .08, 0, 0];
    pose.y = Math.abs(c) * .07 * mv - .03;
    pose.spine = [.1 * mv + (s.speed > 7 ? .2 : 0) + (heavyW ? .12 : 0), sn * .1 * mv, heavyW ? c * .08 * mv : 0];
    if (!s.twoHanded) {
      const l = base.shL ?? [0, 0, 0];
      pose.shL = [l[0] - (s.weapon === "swordshield" ? 0 : sn * .45 * mv), l[1], l[2]];
      const r = base.shR ?? [0, 0, 0];
      pose.shR = [r[0] + sn * .2 * mv, r[1], r[2]];
    }
    if (s.speed > 7.4) { pose.shR = [.5, 0, -.3]; pose.elR = [-.7, 0, 0]; pose.wpR = [2.3, 0, 0]; }
  } else {
    const br = Math.sin(s.time * 1.8);
    pose.chest = [(base.chest?.[0] ?? 0) + br * .02, base.chest?.[1] ?? 0, 0];
    pose.lgR = [.08, 0, -.07]; pose.lgL = [-.18, 0, .07];
    pose.knL = [.22, 0, 0]; pose.knR = [.12, 0, 0];
    pose.y = -.03 + br * .008;
  }
  if (heavyW) pose.spine = [(pose.spine?.[0] ?? 0) + .1, pose.spine?.[1] ?? 0, pose.spine?.[2] ?? 0];

  if (s.blocking) {
    speed = 24;
    if (s.weapon === "swordshield") { pose.shL = [-1.25, 0, -.45]; pose.elL = [-.75, 0, 0]; pose.chest = [.1, .1, 0]; }
    else if (s.twoHanded) { pose.shR = [-1.35, 0, .25]; pose.elR = [-.9, 0, 0]; pose.wpR = [1.7, 0, 1.45]; pose.shL = [-1.35, 0, -.35]; pose.elL = [-.9, 0, 0]; }
    else { pose.shR = [-1.35, 0, .45]; pose.elR = [-1.1, 0, 0]; pose.wpR = [2.3, 0, 1.3]; pose.shL = [-1.1, 0, -.3]; pose.elL = [-1.2, 0, 0]; }
    pose.lgL = [-.45, 0, .1]; pose.knL = [.5, 0, 0]; pose.lgR = [.3, 0, -.1]; pose.knR = [.35, 0, 0]; pose.y = -.12;
  }

  const total = s.wind + s.active + s.rec;
  switch (s.action) {
    case "light": case "heavy": case "execute": case "charge": case "shoot": {
      const [w, h] = swing(s);
      let p: P;
      if (s.action === "charge") {
        p = mix(base, w, ease(Math.min(1, s.t / .3)), pose);
        p.chest![2] += Math.sin(s.time * 45) * .03 * Math.min(1, s.t);
      } else if (s.t < s.wind) p = mix(base, w, ease(Math.min(1, s.t / (s.wind * .82))), pose);
      else if (s.t < s.wind + s.active * 1.1) p = mix(w, h, ease(Math.min(1, (s.t - s.wind) / (s.active * .85))), pose);
      else p = mix(h, pose, ease(Math.max(0, Math.min(1, (s.t - s.wind - s.active - s.rec * .35) / (s.rec * .65)))), pose);
      Object.assign(pose, p);
      speed = 34;
      break;
    }
    case "kick": {
      const k = s.t < s.wind ? ease(s.t / s.wind) : s.t < s.wind + s.active ? 1 : 1 - ease(Math.min(1, (s.t - s.wind - s.active) / s.rec));
      const ext = s.t >= s.wind;
      pose.lgR = [-1.55 * k, 0, 0]; pose.knR = [ext ? .05 : 1.9 * k, 0, 0];
      pose.spine = [-.3 * k, 0, 0]; pose.lgL = [.2 * k, 0, 0];
      speed = 30;
      break;
    }
    case "dodge": {
      const k = Math.min(1, s.t / total);
      if (s.armor === "medium") {
        const th = ease(Math.min(1, k * 1.15)) * Math.PI * 2;
        const tuck = Math.sin(Math.min(1, k * 1.15) * Math.PI);
        bx = th;
        pose.lgR = [-1.8 * tuck, 0, 0]; pose.lgL = [-1.6 * tuck, 0, 0]; pose.knR = [2.1 * tuck, 0, 0]; pose.knL = [2.0 * tuck, 0, 0];
        pose.spine = [.9 * tuck, 0, 0]; pose.head = [.5 * tuck, 0, 0]; pose.y = -.35 * tuck;
      } else if (s.armor === "light") {
        pose.spine = [.5, 0, 0]; pose.y = -.25; pose.lgR = [.7, 0, 0]; pose.lgL = [-.9, 0, 0]; pose.knL = [1.1, 0, 0];
        pose.shL = [.9, 0, .6]; pose.shR = [.8, 0, -.6];
      } else {
        pose.spine = [.55, 0, 0]; pose.chest = [.1, .9, 0]; pose.shR = [-.2, 0, .4]; pose.elR = [-1.5, 0, 0];
        pose.lgL = [-.9, 0, 0]; pose.knL = [.9, 0, 0]; pose.lgR = [.7, 0, 0]; pose.y = -.15;
      }
      speed = 40;
      break;
    }
    case "dash": {
      pose.spine = [.6, 0, 0]; pose.shR = [.9, 0, -.4]; pose.elR = [-.3, 0, 0]; pose.wpR = [2.6, 0, 0];
      pose.lgL = [-1.0, 0, 0]; pose.knL = [1.2, 0, 0]; pose.lgR = [.8, 0, 0]; speed = 30;
      break;
    }
    case "stagger": {
      const k = Math.min(1, s.t / .25);
      pose.spine = [.45 * k, 0, Math.sin(s.time * 3) * .08]; pose.chest = [.2, 0, 0]; pose.head = [.45, Math.sin(s.time * 4) * .3, 0];
      pose.shR = [.1, 0, -.35]; pose.elR = [-.2, 0, 0]; pose.wpR = [1.9, 0, 0]; pose.shL = [.1, 0, .35]; pose.elL = [-.2, 0, 0];
      pose.lgR = [-.3, 0, -.1]; pose.knR = [1.1, 0, 0]; pose.lgL = [-.9, 0, .1]; pose.knL = [1.4, 0, 0]; pose.y = -.33;
      break;
    }
    case "parried": case "recoil": {
      const k = Math.sin(Math.min(1, s.t / Math.max(.3, total)) * Math.PI);
      const big = s.action === "parried";
      pose.spine = [-.35 * k, 0, 0]; pose.chest = [-.2 * k, -.6 * k, 0];
      pose.shR = [-2.2 * k, 0, -1.0 * k]; pose.elR = [-.5, 0, 0]; pose.wpR = [2.4, 0, 0];
      if (big) { pose.shL = [-.4, 0, 1.2 * k]; pose.head = [-.4 * k, 0, 0]; pose.lgR = [.5 * k, 0, 0]; }
      speed = 30;
      break;
    }
    case "hurt": {
      const k = Math.sin(Math.min(1, s.t / .28) * Math.PI);
      pose.spine = [-.3 * k, .25 * k, 0]; pose.head = [-.3 * k, 0, 0];
      speed = 30;
      break;
    }
    case "cast": {
      const k = ease(Math.min(1, s.t / Math.max(.05, s.wind)));
      const out = s.t > s.wind;
      pose.shL = [out ? -1.55 : -2.6 * k, 0, out ? -.1 : .5]; pose.elL = [out ? -.1 : -.7, 0, 0];
      pose.chest = [out ? .2 : -.2, out ? -.35 : .25, 0];
      pose.lgL = [-.4, 0, 0]; pose.knL = [.35, 0, 0]; pose.y = -.08;
      speed = 26;
      break;
    }
    case "drink": {
      pose.shL = [-1.3, 0, -.35]; pose.elL = [-2.2, 0, 0]; pose.head = [-.45, 0, 0]; pose.spine = [-.08, 0, 0];
      break;
    }
    case "victim": {
      pose.spine = [-.3, 0, 0]; pose.head = [-.6, 0, 0]; pose.lgR = [-.2, 0, 0]; pose.knR = [1.6, 0, 0]; pose.lgL = [-.9, 0, 0]; pose.knL = [1.7, 0, 0]; pose.y = -.45;
      pose.shL = [.2, 0, .7]; pose.shR = [.2, 0, -.7];
      break;
    }
  }

  if (s.dead) {
    const k = Math.min(1, s.deadT / .75);
    const e = k * k;
    bx = -HP * e;
    rollY = .2 * e;
    pose.shR = [-.4, 0, -1.3 * e]; pose.shL = [-.6, 0, 1.2 * e]; pose.elR = [-.3, 0, 0]; pose.elL = [-.5, 0, 0];
    pose.lgR = [-.2 * e, 0, -.2]; pose.lgL = [.1, 0, .25]; pose.knR = [.4 * e, 0, 0]; pose.knL = [.2, 0, 0];
    pose.spine = [Math.sin(k * 3) * .3, 0, 0]; pose.head = [0, .5 * e, .2];
    pose.y = 0;
    speed = 12;
  }
  if (s.carried) { bx = -HP; rollY = 1.1; }

  const k = Math.min(1, dt * speed);
  for (const j of JOINTS) {
    const jt = m.joints[j];
    const v = pose[j] ?? (j.startsWith("wp") ? [HP, 0, 0] : [0, 0, 0]);
    jt.rotation.x += (v[0] - jt.rotation.x) * k;
    jt.rotation.y += (v[1] - jt.rotation.y) * k;
    jt.rotation.z += (v[2] - jt.rotation.z) * k;
  }
  m.joints.hips.position.y += (.98 + (pose.y ?? 0) - m.joints.hips.position.y) * k;
  const body = m.joints.body;
  if (s.action === "dodge" && !s.dead) {
    body.rotation.x = bx;
    const h = .75;
    body.position.set(0, h - h * Math.cos(bx), -h * Math.sin(bx));
  } else {
    if (body.rotation.x > Math.PI) body.rotation.x -= Math.PI * 2;
    body.rotation.x += (bx - body.rotation.x) * k;
    const lift = s.dead ? Math.min(1, s.deadT / .75) * .2 : s.carried ? .2 : 0;
    body.position.x = by;
    body.position.y += (lift - body.position.y) * k;
    body.position.z += (bz - body.position.z) * k;
  }
  body.rotation.y += (rollY - body.rotation.y) * k;
  body.rotation.z += (rollZ - body.rotation.z) * k;

  if (m.cape) {
    const g = m.cape.geometry as THREE.BufferGeometry;
    const p = g.attributes.position;
    const base0 = g.userData.base as Float32Array;
    const lift = Math.min(1.1, s.speed / 7) + (s.action === "dodge" ? .6 : 0);
    for (let i = 0; i < p.count; i++) {
      const y = -base0[i * 3 + 1] / 1.15;
      const wave = Math.sin(s.time * (4 + lift * 6) + y * 5 + base0[i * 3] * 6) * (.03 + lift * .07) * y;
      p.setZ(i, base0[i * 3 + 2] - lift * y * y * .65 - y * .06 + wave);
      p.setY(i, base0[i * 3 + 1] + lift * y * y * .25);
    }
    p.needsUpdate = true;
  }
  void tmp;
}

function animateBeast(m: Model, s: AnimState, dt: number) {
  const legs = (m as unknown as { legs: THREE.Group[] }).legs;
  const mv = Math.min(1, s.speed / 6);
  const k = Math.min(1, dt * 16);
  const attacking = s.action === "light" || s.action === "heavy" || s.action === "dash";
  const wind = attacking && s.t < s.wind;
  const strike = attacking && s.t >= s.wind && s.t < s.wind + s.active + .15;
  legs.forEach((l, i) => {
    let v = Math.sin(s.phase * 1.2 + (i === 0 || i === 3 ? 0 : Math.PI)) * .7 * mv;
    if (wind) v = i < 2 ? .4 : -.3;
    if (strike) v = i < 2 ? -1.0 : .6;
    l.rotation.x += (v - l.rotation.x) * k;
  });
  const j = m.joints;
  const headX = wind ? -.5 : strike ? .45 : Math.sin(s.time * 2) * .06;
  j.head.rotation.x += (headX - j.head.rotation.x) * k;
  j.head.rotation.y = Math.sin(s.time * .9) * .2 * (1 - mv);
  j.chest.rotation.x += ((wind ? -.25 : strike ? .2 : 0) - j.chest.rotation.x) * k;
  j.body.position.y = Math.abs(Math.cos(s.phase * 1.2)) * .1 * mv;
  j.body.position.z += ((wind ? -.25 : strike ? .5 : 0) - j.body.position.z) * k;
  const roll = s.dead ? HP * Math.min(1, s.deadT * 2) : 0;
  j.body.rotation.z += (roll - j.body.rotation.z) * k;
  const wings = (m as unknown as { wings: THREE.Group }).wings;
  if (wings.visible) wings.rotation.z = Math.sin(s.time * 3) * .12;
}
