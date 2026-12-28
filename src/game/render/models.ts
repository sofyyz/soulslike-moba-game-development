import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { charMat, charUniforms, MATS, type CharUniforms } from "./materials";
import type { HeroDef, WeaponKind } from "../data";

export type JointName = "body" | "hips" | "spine" | "chest" | "head" | "shR" | "elR" | "haR" | "shL" | "elL" | "haL" | "lgR" | "knR" | "lgL" | "knL" | "wpR" | "wpL";

export interface Model {
  root: THREE.Group;
  joints: Record<JointName, THREE.Group>;
  u: CharUniforms;
  weaponTip: THREE.Object3D;
  weaponBase: THREE.Object3D;
  cape?: THREE.Mesh;
  height: number;
  scars: THREE.Group;
  glint: THREE.Sprite;
  mats: THREE.Material[];
  kind: "human" | "beast";
}

// ---------- geometry helpers ----------
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type G = THREE.BufferGeometry;
const tf = (g: G, p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1]) => {
  const m = new THREE.Matrix4().compose(V(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), V(...s));
  g.applyMatrix4(m);
  return g;
};
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 10, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const sph = (r: number, ws = 12, hs = 9, phiLen = Math.PI * 2, thetaLen = Math.PI) => new THREE.SphereGeometry(r, ws, hs, 0, phiLen, 0, thetaLen);
const cone = (r: number, h: number, seg = 8, open = false) => new THREE.ConeGeometry(r, h, seg, 1, open);
const tor = (r: number, t: number, arc = Math.PI * 2, rs = 6, ts = 18) => new THREE.TorusGeometry(r, t, rs, ts, arc);
const lathe = (pts: [number, number][], seg = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

class Builder {
  parts = new Map<THREE.Object3D, Map<THREE.Material, G[]>>();
  add(joint: THREE.Object3D, mat: THREE.Material, g: G) {
    let m = this.parts.get(joint);
    if (!m) this.parts.set(joint, (m = new Map()));
    let l = m.get(mat);
    if (!l) m.set(mat, (l = []));
    l.push(g.index ? g.toNonIndexed() : g);
  }
  build(shadows = true) {
    this.parts.forEach((mats, joint) => {
      mats.forEach((geos, mat) => {
        const merged = mergeGeometries(geos, false);
        if (!merged) return;
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = shadows;
        mesh.receiveShadow = true;
        joint.add(mesh);
      });
    });
  }
}

let glowTex: THREE.Texture;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(.25, "rgba(255,255,255,.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
export function glowSprite(color: number, size: number, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.setScalar(size);
  return s;
}

const grp = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};

// ---------- weapons (built along +Y from the grip) ----------
export function buildWeapon(kind: WeaponKind, b: Builder, joint: THREE.Object3D, steel: THREE.Material, dark: THREE.Material, wood: THREE.Material, glow: THREE.Material): number {
  const blade = (len: number, w: number, th = .025, y0 = .16) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w * .4, len * .85); s.lineTo(0, len); s.lineTo(-w * .4, len * .85);
    const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, bevelSegments: 1 });
    b.add(joint, steel, tf(g, [0, y0, -th / 2]));
    b.add(joint, dark, tf(box(.012, len * .7, th + .03), [0, y0 + len * .38, 0]));
  };
  const hilt = (g: number, grip: number) => {
    b.add(joint, wood, tf(cyl(.028, .028, grip, 7), [0, .14 - grip / 2, 0]));
    b.add(joint, dark, tf(box(g, .045, .06), [0, .15, 0]));
    b.add(joint, dark, tf(sph(.045, 8, 6), [0, .13 - grip, 0]));
  };
  const shaft = (len: number, y0 = -.6) => b.add(joint, wood, tf(cyl(.033, .036, len, 8), [0, y0 + len / 2, 0]));
  switch (kind) {
    case "sword": case "swordshield": hilt(.32, .24); blade(1.05, .1); return 1.25;
    case "greatsword": hilt(.5, .42); blade(1.6, .17, .035); return 1.8;
    case "daggers": hilt(.18, .18); blade(.48, .08); return .66;
    case "tome": hilt(.2, .2); blade(.72, .075); return .92;
    case "spear":
      shaft(2.4, -.8); b.add(joint, steel, tf(cone(.075, .45, 4), [0, 1.82, 0], [0, 0, 0], [1, 1, .45]));
      b.add(joint, dark, tf(box(.26, .04, .05), [0, 1.58, 0])); return 2.05;
    case "hammer":
      shaft(1.65, -.4); b.add(joint, steel, tf(box(.56, .3, .3), [0, 1.3, 0]));
      b.add(joint, dark, tf(box(.62, .08, .34), [0, 1.3, 0]));
      b.add(joint, steel, tf(cone(.1, .22, 4), [.38, 1.3, 0], [0, 0, -Math.PI / 2])); return 1.45;
    case "axe": {
      shaft(1.7, -.45);
      const s = new THREE.Shape();
      s.moveTo(0, -.16); s.quadraticCurveTo(.3, -.2, .46, -.34); s.quadraticCurveTo(.62, 0, .46, .34); s.quadraticCurveTo(.3, .2, 0, .16);
      b.add(joint, steel, tf(new THREE.ExtrudeGeometry(s, { depth: .05, bevelEnabled: true, bevelSize: .01, bevelThickness: .01, bevelSegments: 1 }), [0, 1.05, -.025]));
      b.add(joint, dark, tf(cone(.07, .3, 4), [0, 1.42, 0])); return 1.45;
    }
    case "scythe": case "sickle": {
      const long = kind === "scythe";
      if (long) shaft(2.1, -.7); else hilt(.14, .24);
      const s = new THREE.Shape();
      const k = long ? 1 : .6;
      s.moveTo(0, -.06 * k); s.quadraticCurveTo(.55 * k, .18 * k, 1.0 * k, -.42 * k); s.quadraticCurveTo(.6 * k, .42 * k, 0, .1 * k);
      b.add(joint, steel, tf(new THREE.ExtrudeGeometry(s, { depth: .03, bevelEnabled: false }), [0, long ? 1.33 : .5, -.015]));
      if (!long) b.add(joint, steel, tf(box(.04, .36, .04), [0, .32, 0]));
      return long ? 1.45 : .75;
    }
    case "bow": {
      b.add(joint, wood, tf(tor(.8, .03, Math.PI * .8), [0, 0, -.62], [0, -Math.PI / 2, -Math.PI * .4]));
      b.add(joint, glow, tf(cyl(.006, .006, 1.48, 4), [0, 0, -.38]));
      return .8;
    }
    case "bell":
      shaft(1.8, -.55);
      b.add(joint, steel, tf(lathe([[.27, 0], [.22, .05], [.17, .2], [.13, .34], [.02, .4]], 14), [0, 1.14, 0]));
      b.add(joint, dark, tf(tor(.25, .025), [0, 1.16, 0], [Math.PI / 2, 0, 0]));
      b.add(joint, glow, tf(sph(.05), [0, 1.18, 0])); return 1.5;
    case "coffin":
      hilt(.1, .24);
      for (let i = 0; i < 5; i++) b.add(joint, dark, tf(tor(.05, .012), [0, .2 + i * .085, 0], [0, i % 2 ? Math.PI / 2 : 0, 0]));
      b.add(joint, wood, tf(cyl(.24, .15, .75, 6), [0, .98, 0], [0, 0, 0], [1, 1, .6]));
      for (const y of [.7, 1.05, 1.3]) b.add(joint, dark, tf(cyl(.25, .235, .05, 6), [0, y, 0], [0, 0, 0], [1, 1, .63]));
      return 1.35;
    case "lantern":
      shaft(1.7, -.5); b.add(joint, steel, tf(tor(.18, .025, Math.PI * 1.3), [.16, 1.22, 0], [0, 0, -.2]));
      b.add(joint, dark, tf(box(.2, .03, .2), [.3, 1.02, 0])); b.add(joint, dark, tf(box(.2, .03, .2), [.3, .76, 0]));
      for (const [x, z] of [[-.08, -.08], [.08, -.08], [-.08, .08], [.08, .08]]) b.add(joint, dark, tf(box(.015, .26, .015), [.3 + x, .89, z]));
      b.add(joint, glow, tf(sph(.07), [.3, .89, 0])); return 1.45;
    case "fists":
      b.add(joint, dark, tf(sph(.1, 8, 6), [0, 0, 0])); return .2;
    case "claws":
      for (const x of [-.06, 0, .06]) b.add(joint, steel, tf(cone(.025, .45, 4), [x, .25, 0]));
      return .5;
  }
}

interface HumanOpts {
  team: number; tint: number; cloth: number; accent: number;
  bulk?: number; scale?: number; weapon: WeaponKind; armor: "light" | "medium" | "heavy";
  style: string; rim: number;
}

export function buildHuman(o: HumanOpts): Model {
  const root = new THREE.Group();
  const u = charUniforms(o.rim);
  const bulk = o.bulk ?? 1;
  const mats: THREE.Material[] = [];
  const M = (p: THREE.MeshStandardMaterialParameters) => { const m = charMat(u, p); mats.push(m); return m; };
  const met = MATS.metalTex;
  let armor = M({ map: met.map, normalMap: met.normalMap, roughnessMap: met.roughnessMap, color: new THREE.Color(o.tint).multiplyScalar(1.35), metalness: .55, roughness: .8, envMapIntensity: 2.2 });
  const steel = M({ map: met.map, normalMap: met.normalMap, color: 0xd9d6d2, metalness: .9, roughness: .34, envMapIntensity: 1.6 });
  const dark = M({ normalMap: met.normalMap, color: 0x3e383a, metalness: .6, roughness: .45, envMapIntensity: 1.8 });
  const cloth = M({ normalMap: MATS.wall.normalMap, color: new THREE.Color(o.cloth).multiplyScalar(1.5), roughness: .92, side: THREE.DoubleSide });
  let leather = M({ normalMap: MATS.stone.normalMap, color: 0x5c432e, roughness: .72 });
  let skin = M({ color: 0x9a7866, roughness: .7 });
  const bone = M({ map: MATS.rock.map, color: 0xd8ccb0, roughness: .6 });
  const wood = M({ map: MATS.wood.map, color: 0x6b4a30, roughness: .85 });
  const glow = M({ color: 0x111111, emissive: o.accent, emissiveIntensity: 2.6, roughness: .4 });

  // minions share fewer materials: far fewer draw calls with big waves
  if (o.style === "pilgrim") { armor = dark; leather = dark; skin = dark; }
  const body = grp(root);
  const hips = grp(body, 0, .98, 0);
  const spine = grp(hips, 0, .08, 0);
  const chest = grp(spine, 0, .24, 0);
  const head = grp(chest, 0, .46, 0);
  const sw = .33 * bulk;
  const shR = grp(chest, -sw, .28, 0), elR = grp(shR, 0, -.34, 0), haR = grp(elR, 0, -.31, 0);
  const shL = grp(chest, sw, .28, 0), elL = grp(shL, 0, -.34, 0), haL = grp(elL, 0, -.31, 0);
  const lgR = grp(hips, -.15 * bulk, -.02, 0), knR = grp(lgR, 0, -.46, 0);
  const lgL = grp(hips, .15 * bulk, -.02, 0), knL = grp(lgL, 0, -.46, 0);
  const wpR = grp(haR), wpL = grp(haL);
  wpR.rotation.x = Math.PI / 2;
  wpL.rotation.x = Math.PI / 2;
  const joints = { body, hips, spine, chest, head, shR, elR, haR, shL, elL, haL, lgR, knR, lgL, knL, wpR, wpL };
  const b = new Builder();
  const plate = o.armor !== "light";
  const heavy = o.armor === "heavy";
  const body_ = o.style === "pilgrim" || o.armor === "light" ? cloth : armor;

  // hips & torso
  b.add(hips, leather, tf(cyl(.21 * bulk, .19 * bulk, .2, 10), [0, 0, 0], [0, 0, 0], [1, 1, .75]));
  b.add(hips, dark, tf(tor(.215 * bulk, .03), [0, .09, 0], [Math.PI / 2, 0, 0], [1, .75, 1]));
  b.add(hips, steel, tf(box(.09, .09, .04), [0, .09, .17 * bulk]));
  b.add(spine, body_, tf(cyl(.22 * bulk, .19 * bulk, .34, 10), [0, .12, 0], [0, 0, 0], [1, 1, .7]));
  b.add(chest, body_, tf(lathe([[.2, -.02], [.29, .14], [.3, .26], [.22, .38], [.09, .44]], 12), [0, 0, 0], [0, 0, 0], [bulk, 1, .72 * bulk]));
  if (plate && o.style !== "pilgrim") {
    b.add(chest, armor, tf(sph(.22 * bulk, 12, 8), [0, .17, .08], [0, 0, 0], [1.1, .95, .65]));
    b.add(chest, dark, tf(box(.025, .34, .03), [0, .18, .225 * bulk]));
    b.add(chest, armor, tf(cyl(.12, .17, .12, 10, true), [0, .43, 0]));
    for (let i = 0; i < 3; i++) b.add(spine, armor, tf(cyl(.232 * bulk - i * .008, .24 * bulk - i * .008, .08, 10, true), [0, .2 - i * .085, 0], [0, 0, 0], [1, 1, .72]));
  }
  // strap
  b.add(chest, leather, tf(box(.075, .6, .03), [0, .14, .21 * bulk], [0, 0, .75]));
  // neck
  b.add(chest, skin, tf(cyl(.075, .085, .14, 8), [0, .45, 0]));

  // arms
  for (const [sh, el, ha, s] of [[shR, elR, haR, -1], [shL, elL, haL, 1]] as const) {
    b.add(sh, body_, tf(cyl(.085 * bulk, .07 * bulk, .34, 8), [0, -.17, 0]));
    if (plate) {
      const pr = .145 * bulk * (heavy ? 1.15 : 1);
      for (let i = 0; i < 3; i++) {
        b.add(sh, armor, tf(sph(pr - i * .012, 12, 5, Math.PI * 2, Math.PI * .5), [s * (.035 + i * .022), .035 - i * .065, 0], [0, 0, -s * (.35 + i * .2)], [1, .62, 1.08]));
        b.add(sh, steel, tf(tor(pr - i * .012, .009), [s * (.035 + i * .022), .035 - i * .065, 0], [Math.PI / 2, -s * (.35 + i * .2), 0], [1, 1.08, 1]));
      }
      if (heavy) b.add(sh, dark, tf(cone(.035, .18, 5), [s * .12, .13, 0], [0, 0, -s * .7]));
      b.add(el, dark, tf(sph(.07 * bulk, 8, 6), [0, 0, 0]));
    } else b.add(sh, leather, tf(cyl(.1, .09, .09, 8), [0, -.03, 0]));
    b.add(el, plate ? armor : leather, tf(cyl(.085 * bulk, .058 * bulk, .28, 8), [0, -.15, 0]));
    b.add(el, dark, tf(tor(.068 * bulk, .014), [0, -.27, 0], [Math.PI / 2, 0, 0]));
    b.add(ha, leather, tf(box(.09, .12, .1), [0, -.03, 0]));
  }
  // legs
  for (const [lg, kn] of [[lgR, knR], [lgL, knL]] as const) {
    b.add(lg, leather, tf(cyl(.11 * bulk, .085 * bulk, .46, 8), [0, -.23, 0]));
    if (plate) {
      b.add(lg, armor, tf(cyl(.125 * bulk, .098 * bulk, .34, 8, true), [0, -.22, 0]));
      b.add(kn, armor, tf(sph(.092 * bulk, 8, 6), [0, 0, .04]));
    }
    b.add(kn, plate ? armor : leather, tf(cyl(.092 * bulk, .062 * bulk, .42, 8), [0, -.23, 0]));
    b.add(kn, dark, tf(box(.14 * bulk, .11, .28), [0, -.46, .05]));
    b.add(kn, dark, tf(tor(.08 * bulk, .016), [0, -.34, 0], [Math.PI / 2, 0, 0]));
  }
  // tabard front/back
  b.add(hips, cloth, tf(box(.26 * bulk, .52, .012), [0, -.24, .165 * bulk], [-.07, 0, 0]));
  for (const s of [-1, 1]) b.add(hips, plate ? armor : cloth, tf(box(.17, .26, .025), [s * .2 * bulk, -.14, 0], [0, s * 1.57, s * .18]));

  // ---------- headgear / signature silhouette ----------
  const face = () => {
    b.add(head, skin, tf(sph(.135), [0, .04, 0], [0, 0, 0], [.92, 1.1, .98]));
    for (const s of [-1, 1]) b.add(head, dark, tf(sph(.022, 6, 5), [s * .048, .065, .115]));
  };
  const hood = (m: THREE.Material, deep = 1) => {
    b.add(head, m, tf(new THREE.SphereGeometry(.19, 14, 10, Math.PI * .72, Math.PI * 1.56, 0, Math.PI * .78), [0, .06, -.015], [0, 0, 0], [1, 1.14, 1.12 * deep]));
    b.add(head, m, tf(cone(.12, .28, 8), [0, .13, -.19], [-1.9, 0, 0]));
    b.add(chest, m, tf(cyl(.12, .34, .2, 12, true), [0, .42, 0], [0, 0, 0], [bulk, 1, .8]));
  };
  const helm = () => {
    b.add(head, armor, tf(cyl(.15, .158, .22, 12), [0, .02, 0]));
    b.add(head, armor, tf(sph(.151, 12, 6, Math.PI * 2, Math.PI / 2), [0, .13, 0]));
    b.add(head, dark, tf(box(.2, .028, .02), [0, .08, .15]));
    b.add(head, steel, tf(box(.022, .24, .02), [0, .05, .158]));
    b.add(head, dark, tf(tor(.155, .013), [0, -.08, 0], [Math.PI / 2, 0, 0]));
  };
  switch (o.style) {
    case "morvein":
      helm();
      b.add(head, glow, tf(box(.014, .2, .012), [.045, .12, .152], [0, 0, -.35]));
      b.add(chest, glow, tf(box(.012, .25, .012), [.07, .22, .235], [0, 0, -.5]));
      b.add(chest, glow, tf(box(.012, .16, .012), [-.01, .08, .228], [0, 0, .3]));
      b.add(head, cloth, tf(cone(.06, .45, 6), [0, .22, -.14], [-2.3, 0, 0]));
      break;
    case "greta":
      face();
      hood(cloth);
      b.add(head, bone, tf(sph(.13, 10, 8), [0, .2, .05], [0, 0, 0], [1, .7, 1.2]));
      b.add(head, bone, tf(box(.09, .06, .18), [0, .17, .18]));
      for (const s of [-1, 1]) {
        b.add(head, dark, tf(sph(.03, 6, 5), [s * .055, .22, .17]));
        b.add(head, bone, tf(tor(.14, .022, Math.PI * .8), [s * .14, .27, -.03], [0, s * 1.2, s > 0 ? -.4 : Math.PI - 2.1]));
      }
      for (let i = 0; i < 26; i++) b.add(chest, leather, tf(cone(.05, .2, 4), [Math.cos(i * 1.7) * .27, .34 - (i % 3) * .05, Math.sin(i * 1.7) * .2], [Math.PI + Math.sin(i * 1.7) * .5, 0, Math.cos(i * 1.7) * .5]));
      for (let i = 0; i < 6; i++) b.add(chest, bone, tf(cone(.022, .12, 5), [-.15 + i * .06, .22 - Math.sin(i / 5 * Math.PI) * .08, .24], [Math.PI, 0, 0]));
      break;
    case "kastian":
      face(); hood(cloth);
      b.add(chest, cloth, tf(cyl(.25, .3, .5, 12, true), [0, .05, 0], [0, 0, 0], [1, 1, .75]));
      b.add(hips, cloth, tf(cyl(.22, .4, .8, 14, true), [0, -.36, 0], [0, 0, 0], [1, 1, .75]));
      b.add(hips, leather, tf(box(.2, .26, .08), [.27, -.12, .06], [0, .4, .1]));
      b.add(hips, glow, tf(box(.1, .012, .09), [.27, -.08, .07], [0, .4, .1]));
      for (let i = 0; i < 3; i++) b.add(chest, glow, tf(box(.05, .08, .012), [-.1 + i * .1, .14 - (i % 2) * .07, .245]));
      break;
    case "ord":
      face();
      b.add(head, armor, tf(lathe([[.3, 0], [.25, .04], [.2, .18], [.17, .34], [.09, .42], [.02, .43]], 14), [0, .04, -.01]));
      b.add(head, dark, tf(tor(.285, .022), [0, .055, -.01], [Math.PI / 2, 0, 0]));
      b.add(head, dark, tf(tor(.06, .018), [0, .5, -.01]));
      b.add(head, bone, tf(cone(.1, .3, 8), [0, -.14, .1], [Math.PI - .25, 0, 0], [1, 1, .5]));
      for (let i = 0; i < 14; i++) b.add(chest, dark, tf(tor(.055, .014), [-.28 + i * .043, .36 - i * .028, .2 + Math.sin(i / 13 * Math.PI) * .07], [i % 2 ? 1.3 : 0, 0, .8]));
      break;
    case "bran": {
      helm();
      for (let i = 0; i < 4; i++) for (const s of [-1, 1]) b.add(head, dark, tf(sph(.012, 5, 4), [s * .06, -.01 - (i % 2) * .04, .147 - (i > 1 ? .02 : 0) + (i % 2) * .006]));
      const coffin = (g: G) => tf(g, [0, .1, -.34], [.08, 0, .16]);
      const slab = (k: number, depth: number) => {
        const sh = new THREE.Shape();
        sh.moveTo(-.16 * k, -.68 * k); sh.lineTo(.16 * k, -.68 * k); sh.lineTo(.34 * k, .3 * k); sh.lineTo(.18 * k, .66 * k); sh.lineTo(-.18 * k, .66 * k); sh.lineTo(-.34 * k, .3 * k);
        return tf(new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: .02, bevelThickness: .02, bevelSegments: 1 }), [0, 0, -depth / 2]);
      };
      b.add(chest, wood, coffin(slab(1, .24)));
      b.add(chest, dark, coffin(tf(slab(1.05, .05), [0, 0, 0])));
      b.add(chest, wood, coffin(tf(slab(.82, .05), [0, 0, -.14])));
      b.add(chest, steel, coffin(tf(box(.055, .62, .03), [0, .08, -.19])));
      b.add(chest, steel, coffin(tf(box(.3, .055, .03), [0, .24, -.19])));
      for (const [x, y] of [[-.28, .3], [.28, .3], [-.13, -.56], [.13, -.56], [-.15, .56], [.15, .56]]) b.add(chest, steel, coffin(tf(sph(.028, 6, 5), [x, y, -.15])));
      break;
    }
    case "ilva":
      face();
      b.add(head, bone, tf(new THREE.SphereGeometry(.155, 14, 9, Math.PI * .78, Math.PI * 1.44, 0, Math.PI * .72), [0, .06, 0], [0, 0, 0], [1, 1.1, 1.05]));
      hood(dark, 1.05);
      b.add(head, cloth, tf(box(.2, .045, .02), [0, .068, .135]));
      b.add(head, glow, tf(box(.012, .09, .01), [-.047, .015, .132]));
      b.add(hips, cloth, tf(cyl(.21, .42, .86, 14, true), [0, -.4, 0], [0, 0, 0], [1, 1, .72]));
      b.add(chest, bone, tf(box(.22, .26, .02), [0, .24, .225]));
      break;
    case "osip":
      face();
      b.add(head, bone, tf(cone(.11, .26, 10), [0, -.11, .09], [Math.PI - .25, 0, 0], [1, 1, .55]));
      b.add(head, leather, tf(cyl(.34, .36, .03, 16), [0, .15, 0], [.1, 0, .05]));
      b.add(head, leather, tf(cyl(.12, .17, .18, 12), [0, .24, -.01], [.1, 0, .05]));
      b.add(chest, leather, tf(cyl(.13, .36, .24, 12, true), [0, .38, 0]));
      b.add(hips, leather, tf(cyl(.23, .36, .7, 12, true), [0, -.3, 0], [0, 0, 0], [1, 1, .72]));
      b.add(hips, glow, tf(sph(.07), [.27, -.16, .08]));
      b.add(hips, dark, tf(cyl(.09, .09, .03, 6), [.27, -.07, .08]));
      b.add(hips, dark, tf(cyl(.09, .09, .03, 6), [.27, -.25, .08]));
      break;
    case "faceless":
      hood(cloth, 1.15);
      b.add(head, bone, tf(sph(.128, 16, 12), [0, .045, .035], [0, 0, 0], [.95, 1.25, .8]));
      b.add(chest, cloth, tf(cyl(.14, .36, .22, 10, true), [0, .36, 0]));
      for (const s of [-1, 1]) b.add(hips, steel, tf(cone(.025, .28, 4), [s * .24, -.1, -.08], [Math.PI, 0, s * .3]));
      break;
    case "garret":
      b.add(head, armor, tf(cyl(.14, .19, .36, 12), [0, .07, 0]));
      b.add(head, armor, tf(sph(.14, 12, 6, Math.PI * 2, Math.PI / 2), [0, .25, 0]));
      for (const s of [-1, 1]) b.add(head, glow, tf(sph(.02, 6, 5), [s * .058, .12, .155], [0, 0, 0], [1.4, .8, .6]));
      for (let i = 0; i < 12; i++) b.add(head, steel, tf(sph(.016, 5, 4), [Math.cos(i / 12 * 6.28) * .178, -.06, Math.sin(i / 12 * 6.28) * .178]));
      for (let i = 0; i < 9; i++) b.add(chest, dark, tf(cone(.03, .11, 5), [Math.cos(i / 9 * 6.28) * .2, .46, Math.sin(i / 9 * 6.28) * .2], [Math.sin(i / 9 * 6.28) * 1.2, 0, -Math.cos(i / 9 * 6.28) * 1.2]));
      b.add(hips, leather, tf(box(.4, .6, .02), [0, -.3, .2], [-.08, 0, 0]));
      break;
    case "nessa":
      face(); hood(cloth);
      b.add(chest, leather, tf(cyl(.09, .07, .62, 8), [-.1, .16, -.25], [0, 0, .5]));
      for (let i = 0; i < 6; i++) b.add(chest, wood, tf(cyl(.008, .008, .3, 4), [-.27 + i * .022, .54 + (i % 3) * .02, -.25 - (i % 2) * .03], [0, 0, .5]));
      for (let i = 0; i < 6; i++) b.add(chest, glow, tf(box(.026, .026, .02), [-.27 + i * .022 - .07, .67 + (i % 3) * .02, -.25 - (i % 2) * .03], [0, 0, .5]));
      for (let i = 0; i < 3; i++) b.add(shL, bone, tf(cyl(.015, .015, .24, 5), [.1, .02 - i * .05, 0], [1.57, 0, 0]));
      break;
    case "pilgrim":
      face(); hood(cloth, 1.1);
      b.add(hips, cloth, tf(cyl(.2, .34, .7, 8, true), [0, -.32, 0]));
      b.add(head, glow, tf(sph(.016, 5, 4), [-.045, .065, .128]));
      b.add(head, glow, tf(sph(.016, 5, 4), [.045, .065, .128]));
      break;
    case "boss":
      b.add(head, bone, tf(sph(.17, 14, 10), [0, .08, 0], [0, 0, 0], [1, 1.15, 1]));
      b.add(head, bone, tf(box(.17, .1, .14), [0, -.08, .07], [.3, 0, 0]));
      for (const s of [-1, 1]) {
        b.add(head, glow, tf(sph(.036), [s * .065, .08, .148]));
        b.add(head, bone, tf(tor(.26, .035, Math.PI * .6), [s * .1, .24, 0], [0, s > 0 ? 0 : Math.PI, .1]));
        b.add(chest, bone, tf(cone(.07, .55, 6), [s * .42, .58, -.05], [0, 0, -s * .55]));
      }
      for (let i = 0; i < 7; i++) b.add(head, dark, tf(cone(.022, .2, 4), [Math.cos(i / 7 * 6.28) * .14, .29, Math.sin(i / 7 * 6.28) * .14]));
      for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.add(chest, bone, tf(tor(.25, .028, Math.PI * .75), [s * .02, .32 - i * .09, 0], [Math.PI / 2, 0, s > 0 ? -.3 : Math.PI * .55]));
      b.add(chest, glow, tf(sph(.11), [0, .18, .06]));
      for (let i = 0; i < 6; i++) b.add(spine, bone, tf(cone(.05, .22, 5), [0, i * .11 - .1, -.24], [-1.9, 0, 0]));
      break;
    case "double": helm(); break;
  }

  // weapons
  const tipLen = buildWeapon(o.weapon, b, wpR, steel, dark, wood, glow);
  if (o.weapon === "daggers" || o.weapon === "claws" || o.weapon === "fists") buildWeapon(o.weapon, b, wpL, steel, dark, wood, glow);
  if (o.weapon === "swordshield") {
    b.add(elL, armor, tf(cyl(.36, .36, .05, 20), [.1, -.18, .0], [0, 0, Math.PI / 2], [1.25, 1, 1]));
    b.add(elL, steel, tf(sph(.09, 10, 6), [.14, -.18, 0]));
    b.add(elL, dark, tf(tor(.36, .028, Math.PI * 2, 6, 26), [.11, -.18, 0], [0, Math.PI / 2, 0], [1, 1.25, 1]));
  }
  b.build();

  const weaponTip = new THREE.Object3D();
  weaponTip.position.set(0, tipLen, 0);
  wpR.add(weaponTip);
  const weaponBase = new THREE.Object3D();
  weaponBase.position.set(0, tipLen * .35, 0);
  wpR.add(weaponBase);

  // cape (animated cloth)
  let cape: THREE.Mesh | undefined;
  if (["morvein", "garret", "faceless", "nessa", "kastian", "greta", "boss", "double", "ord"].includes(o.style)) {
    const cg = new THREE.PlaneGeometry(.5 * bulk, 1.12, 10, 12);
    cg.translate(0, -.56, 0);
    const p = cg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = -p.getY(i) / 1.12;
      const x = p.getX(i) / (.25 * bulk);
      p.setX(i, p.getX(i) * (.85 + y * .7) * (1 + Math.sin(y * 9 + x * 3) * .05));
      p.setZ(i, x * x * .11 * (1 - y * .5) + Math.sin(x * 9) * .035 * y);
      if (y > .97) p.setY(i, p.getY(i) + (Math.sin(x * 11) * .5 + .5) * .24 + (Math.sin(x * 27) * .5 + .5) * .09);
      else if (y > .85) p.setY(i, p.getY(i) + (Math.sin(x * 11) * .5 + .5) * .08);
    }
    cg.computeVertexNormals();
    cg.userData.base = Float32Array.from(p.array);
    cape = new THREE.Mesh(cg, cloth);
    cape.position.set(0, .38, -.24 * bulk);
    cape.castShadow = true;
    chest.add(cape);
  }
  const scars = new THREE.Group();
  chest.add(scars);
  const glint = glowSprite(0xffffff, .9, 0);
  wpR.add(glint);
  glint.position.set(0, tipLen * .8, 0);
  const s = o.scale ?? 1;
  root.scale.setScalar(s);
  return { root, joints, u, weaponTip, weaponBase, cape, height: 2.05 * s, scars, glint, mats, kind: "human" };
}

export function heroModel(h: HeroDef, weapon: WeaponKind, armor: "light" | "medium" | "heavy", team: number, rim: number) {
  const tint = team === 0 ? 0xa0968e : 0x8ba098;
  const teamCloth = new THREE.Color(h.cloth).lerp(new THREE.Color(team === 0 ? 0x6a1e08 : 0x0c4a44), .35).getHex();
  const bulk = h.id === "bran" ? 1.28 : h.id === "garret" ? 1.22 : h.id === "ord" ? 1.12 : h.id === "morvein" ? 1.05 : ["ilva", "nessa", "greta", "faceless"].includes(h.id) ? .88 : 1;
  const scale = h.id === "bran" ? 1.14 : h.id === "garret" ? 1.16 : h.id === "ord" ? 1.0 : 1.02;
  return buildHuman({ team, tint, cloth: teamCloth, accent: h.color, bulk, scale, weapon, armor, style: h.id, rim });
}

export function pilgrimModel(team: number, mutated: boolean, rim: number) {
  const m = buildHuman({
    team, tint: 0x77706a, cloth: team === 0 ? 0x5a2c18 : 0x1d4a44, accent: mutated ? 0xc040ff : team === 0 ? 0xff6a20 : 0x30e8c0,
    bulk: mutated ? 1.15 : .85, scale: mutated ? 1.08 : .88, weapon: team === 0 ? "sword" : "sickle", armor: "light", style: "pilgrim", rim,
  });
  return m;
}

export function bossModel() {
  return buildHuman({ team: 2, tint: 0x6a625a, cloth: 0x2a1430, accent: 0xb040ff, bulk: 1.3, scale: 2.4, weapon: "hammer", armor: "heavy", style: "boss", rim: 0x7a20c0 });
}

export function beastModel(rim: number): Model & { armorPlates: THREE.Group; wings: THREE.Group; venom: THREE.Group; legs: THREE.Group[] } {
  const root = new THREE.Group();
  const u = charUniforms(rim);
  const mats: THREE.Material[] = [];
  const M = (p: THREE.MeshStandardMaterialParameters) => { const m = charMat(u, p); mats.push(m); return m; };
  const flesh = M({ map: MATS.ground.map, normalMap: MATS.ground.normalMap, color: 0x8a6458, roughness: .65 });
  const bone = M({ map: MATS.rock.map, color: 0xd5c8a8, roughness: .6 });
  const iron = M({ map: MATS.metalTex.map, color: 0x6a625c, metalness: .7, roughness: .6 });
  const eye = M({ color: 0, emissive: 0xb8ff40, emissiveIntensity: 3 });
  const body = grp(root), hips = grp(body, 0, .8, 0), chest = grp(hips, 0, .08, .35), head = grp(chest, 0, .22, .58);
  const b = new Builder();
  b.add(hips, flesh, tf(sph(.38), [0, 0, -.25], [0, 0, 0], [1, .9, 1.4]));
  b.add(chest, flesh, tf(sph(.48), [0, .06, 0], [0, 0, 0], [1.05, 1, 1.2]));
  for (let i = 0; i < 8; i++) b.add(i < 4 ? chest : hips, bone, tf(cone(.07, .32 - (i % 3) * .05, 5), [0, .46 - (i > 3 ? .14 : 0), .3 - (i % 4) * .2], [-.6, 0, 0]));
  b.add(head, flesh, tf(sph(.24), [0, 0, 0], [0, 0, 0], [1, .85, 1.2]));
  b.add(head, bone, tf(box(.24, .1, .34), [0, .06, .24]));
  b.add(head, bone, tf(box(.2, .07, .3), [0, -.14, .2], [.3, 0, 0]));
  for (const s of [-1, 1]) {
    b.add(head, eye, tf(sph(.04, 6, 5), [s * .11, .1, .22]));
    b.add(head, bone, tf(cone(.04, .34, 5), [s * .17, .2, -.04], [-.9, 0, -s * .6]));
    for (let i = 0; i < 4; i++) b.add(head, bone, tf(cone(.022, .09, 4), [s * .09, -.02, .14 + i * .07], [Math.PI, 0, 0]));
  }
  for (let i = 0; i < 5; i++) b.add(hips, flesh, tf(cyl(.09 - i * .015, .11 - i * .015, .24, 6), [0, .05 + i * .05, -.72 - i * .2], [1.35 - i * .1, 0, 0]));
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[-.34, .42], [.34, .42], [-.3, -.4], [.3, -.4]]) {
    const leg = grp(body, x, .78, z);
    b.add(leg, flesh, tf(cyl(.15, .09, .46, 7), [0, -.2, 0]));
    b.add(leg, flesh, tf(cyl(.09, .065, .4, 7), [0, -.55, .02]));
    b.add(leg, bone, tf(box(.17, .08, .24), [0, -.75, .08]));
    for (const c of [-.05, .05]) b.add(leg, bone, tf(cone(.025, .14, 4), [c, -.76, .25], [1.6, 0, 0]));
    legs.push(leg);
  }
  const armorPlates = grp(chest);
  for (let i = 0; i < 3; i++) b.add(armorPlates, iron, tf(sph(.5 - i * .05, 10, 6, Math.PI * 2, Math.PI * .4), [0, .1, .25 - i * .4], [-.15, 0, 0], [1.12, 1.05, .6]));
  const wings = grp(chest, 0, .35, -.1);
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(s * 1.3, .7); sh.lineTo(s * 1.1, .1); sh.lineTo(s * 1.4, -.1); sh.lineTo(s * .7, -.15); sh.lineTo(s * .8, -.4); sh.lineTo(0, -.15);
    b.add(wings, flesh, tf(new THREE.ExtrudeGeometry(sh, { depth: .02, bevelEnabled: false }), [s * .2, .05, 0], [-.7, 0, 0]));
    b.add(wings, bone, tf(cyl(.025, .04, 1.5, 5), [s * .8, .34, -.22], [-.7, 0, -s * 1.07]));
  }
  const venom = grp(chest);
  for (let i = 0; i < 7; i++) b.add(venom, eye, tf(sph(.07 + (i % 3) * .02, 8, 6), [Math.cos(i * 2.4) * .42, .25 + Math.sin(i * 1.7) * .2, Math.sin(i * 2.4) * .4]));
  armorPlates.visible = wings.visible = venom.visible = false;
  b.build();
  const tip = grp(head, 0, 0, .5), base = grp(head);
  const glint = glowSprite(0xffffff, 1, 0);
  head.add(glint);
  glint.position.z = .4;
  const dummy = () => new THREE.Group();
  const joints = { body, hips, chest, head, spine: dummy(), shR: dummy(), elR: dummy(), haR: dummy(), shL: dummy(), elL: dummy(), haL: dummy(), lgR: legs[0], knR: dummy(), lgL: legs[1], knL: dummy(), wpR: dummy(), wpL: dummy() };
  const scars = grp(chest);
  return { root, joints, u, weaponTip: tip, weaponBase: base, height: 1.6, scars, glint, mats, kind: "beast", armorPlates, wings, venom, legs };
}

// ---------- structures ----------
export function obeliskModel(team: number) {
  const g = new THREE.Group();
  const col = team === 0 ? 0xff5a14 : 0x22e0c0;
  const b = new Builder();
  const glow = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: col, emissiveIntensity: 3 });
  b.add(g, MATS.stone, tf(cyl(1.5, 1.8, .7, 8), [0, .35, 0]));
  b.add(g, MATS.stone, tf(cyl(1.15, 1.3, .5, 8), [0, .95, 0]));
  b.add(g, MATS.wall, tf(cyl(.55, .9, 4.2, 6), [0, 3.3, 0]));
  b.add(g, MATS.iron, tf(tor(.78, .09), [0, 2.4, 0], [Math.PI / 2, 0, 0]));
  b.add(g, MATS.iron, tf(tor(.62, .09), [0, 4.4, 0], [Math.PI / 2, 0, 0]));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + .78;
    b.add(g, team === 0 ? MATS.iron : MATS.bone, tf(tor(1.2, .12, Math.PI * .65), [Math.cos(a) * .25, 5.1, Math.sin(a) * .25], [0, -a, -.25]));
    b.add(g, glow, tf(box(.08, 1.5, .04), [Math.sin(a + .26) * .7, 3.2, Math.cos(a + .26) * .7], [0, a + .26, 0]));
  }
  b.build();
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(.55, 0), glow);
  core.position.y = 6.3;
  const halo = glowSprite(col, 4, .7);
  core.add(halo);
  g.add(core);
  return { group: g, core };
}

export function reliquaryModel(team: number) {
  const g = new THREE.Group();
  const col = team === 0 ? 0xff4a10 : 0x18d8b0;
  const b = new Builder();
  const glow = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: col, emissiveIntensity: .9, normalMap: MATS.ground.normalMap, roughness: .4 });
  b.add(g, MATS.stone, tf(cyl(4, 4.6, .6, 12), [0, .3, 0]));
  b.add(g, MATS.stone, tf(cyl(2.8, 3.2, .6, 12), [0, .9, 0]));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add(g, MATS.bone, tf(tor(2.6, .22, Math.PI * .55), [0, 2.6, 0], [0, -a, -.3]));
    b.add(g, MATS.iron, tf(cyl(.14, .2, 2.4, 6), [Math.cos(a) * 3.4, 1.8, Math.sin(a) * 3.4]));
    b.add(g, glow, tf(sph(.2), [Math.cos(a) * 3.4, 3.15, Math.sin(a) * 3.4]));
  }
  b.build();
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 2), glow);
  core.position.y = 3.6;
  const p = core.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = V(p.getX(i), p.getY(i), p.getZ(i));
    const k = 1 + Math.sin(v.x * 5) * Math.sin(v.y * 4) * .12 + Math.sin(v.z * 6 + v.y * 3) * .08;
    p.setXYZ(i, v.x * k, v.y * k * 1.2, v.z * k * .85);
  }
  core.geometry.computeVertexNormals();
  const halo = glowSprite(col, 5, .28);
  core.add(halo);
  g.add(core);
  return { group: g, core };
}

export function bellModel(team: number) {
  const g = new THREE.Group();
  const b = new Builder();
  const bronze = new THREE.MeshStandardMaterial({ map: MATS.metalTex.map, normalMap: MATS.metalTex.normalMap, color: 0xb07a36, metalness: .85, roughness: .42 });
  const glow = new THREE.MeshStandardMaterial({ color: 0, emissive: team === 0 ? 0xffa030 : 0x40e0b0, emissiveIntensity: 2.4 });
  for (const s of [-1, 1]) b.add(g, MATS.wood, tf(cyl(.08, .12, 2.6, 6), [s * .8, 1.25, 0], [0, 0, s * .1]));
  b.add(g, MATS.wood, tf(box(1.9, .16, .2), [0, 2.55, 0]));
  b.build();
  const bell = new THREE.Group();
  bell.position.y = 2.45;
  const bb = new Builder();
  bb.add(bell, bronze, tf(lathe([[.62, 0], [.5, .1], [.4, .45], [.33, .78], [.18, .9], [.02, .92]], 18), [0, -1.05, 0]));
  bb.add(bell, bronze, tf(tor(.1, .03), [0, -.08, 0]));
  bb.add(bell, glow, tf(tor(.55, .025), [0, -.98, 0], [Math.PI / 2, 0, 0]));
  bb.add(bell, glow, tf(sph(.1), [0, -.95, 0]));
  bb.build();
  g.add(bell);
  return { group: g, bell };
}

export function bonfireModel() {
  const g = new THREE.Group();
  const b = new Builder();
  const ember = new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff5a10, emissiveIntensity: 2 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.add(g, MATS.rock, tf(new THREE.DodecahedronGeometry(.24, 0), [Math.cos(a) * .95, .1, Math.sin(a) * .95], [a, a * 2, 0]));
    b.add(g, i % 2 ? MATS.wood : MATS.bone, tf(cyl(.05, .09, 1.1, 5), [Math.cos(a) * .3, .28, Math.sin(a) * .3], [-Math.sin(a) * 1, 0, Math.cos(a) * 1]));
  }
  b.add(g, ember, tf(sph(.42, 8, 6), [0, .05, 0], [0, 0, 0], [1, .35, 1]));
  b.add(g, MATS.iron, tf(cyl(.035, .035, 1.7, 6), [0, .85, 0], [.08, 0, -.06]));
  b.add(g, MATS.iron, tf(box(.4, .06, .06), [.02, 1.42, 0]));
  b.add(g, MATS.iron, tf(tor(.09, .025), [.04, 1.75, 0]));
  b.build();
  return g;
}

export { Builder, tf, box, cyl, sph, cone, tor };
