import * as THREE from "three";
import { MATS } from "./materials";
import { Builder, tf, box, cyl, sph, cone, tor, glowSprite, bonfireModel } from "./models";
import { RECTS, OBSTACLES, TRAPS, rectAt, BONFIRE_POS, BOSS_POS, CHASM } from "../map";

export interface LightSource { x: number; y: number; z: number; color: number; intensity: number; dist: number; flicker: number; }

export interface World {
  group: THREE.Group;
  lights: LightSource[];
  bonfires: { group: THREE.Group; flame: THREE.Sprite[]; light: LightSource }[];
  traps: THREE.Group[];
  water: THREE.ShaderMaterial[];
  sky: THREE.Mesh;
  eclipse: THREE.Group;
  heart: THREE.Mesh;
  dead: THREE.Object3D[];
}

const rnd = (() => {
  let s = 1337;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
})();

/** Plane with world-space UVs. */
function floor(x0: number, x1: number, z0: number, z1: number, y: number, uvScale: number, mat: THREE.Material, jitter = 0) {
  const sx = Math.max(1, Math.ceil((x1 - x0) / 3)), sz = Math.max(1, Math.ceil((z1 - z0) / 3));
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, sx, sz);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, p.getX(i) / uvScale, -p.getZ(i) / uvScale);
    if (jitter) p.setY(i, y + Math.sin(p.getX(i) * 1.3 + p.getZ(i)) * Math.cos(p.getZ(i) * 1.7) * jitter);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

function bloodRiverMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uTint: { value: new THREE.Color(0x3a0206) } }]);
  return new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: true,
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vW; varying vec2 vUv2;
      void main(){ vUv2 = uv; vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime; uniform vec3 uTint; varying vec3 vW; varying vec2 vUv2;
      float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+1.),f.x), f.y); }
      float f(vec2 p){ return n(p)*.6 + n(p*2.3)*.3 + n(p*5.1)*.1; }
      void main(){
        vec2 p = vW.xz*.55 + vec2(0.0, uTime*.35);
        float e=.08; float a=f(p), bx=f(p+vec2(e,0.)), bz=f(p+vec2(0.,e));
        vec3 nor = normalize(vec3((a-bx)*3.0, 1.0, (a-bz)*3.0));
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(nor,V),0.0), 3.0);
        vec3 L = normalize(vec3(-.4,.55,-.6));
        float spec = pow(max(dot(reflect(-L,nor),V),0.0), 60.0);
        vec3 col = uTint * (.25 + f(p*1.7 - uTime*.2)*.6);
        col += vec3(.55,.28,.2) * fres * .55 + vec3(1.0,.55,.35) * spec * .8;
        float vein = smoothstep(.055, .0, abs(f(vW.xz*.3 - vec2(uTime*.06, -uTime*.1)) - .5));
        col += vec3(.35,.01,.02)*vein;
        float edge = smoothstep(0.0, .16, vUv2.x) * smoothstep(1.0, .84, vUv2.x);
        gl_FragColor = vec4(col, .95*edge);
        #include <fog_fragment>
      }`,
  });
}

export function buildWorld(): World {
  const group = new THREE.Group();
  const lights: LightSource[] = [];
  const water: THREE.ShaderMaterial[] = [];

  // ---------- floors ----------
  for (const r of RECTS) {
    const mat = r.kind === "field" ? MATS.ground : r.kind === "cata" || r.kind === "lair" ? MATS.cata : MATS.cobble;
    const y = r.kind === "link" ? -.012 : r.kind === "lair" ? -.006 : 0;
    group.add(floor(r.x0, r.x1, r.z0, r.z1, y, r.kind === "field" ? 9 : 6.5, mat));
  }
  // ground outside walls
  group.add(floor(-140, 140, -19, 80, -.06, 10, MATS.ground));
  group.add(floor(-140, CHASM.x0, -100, -19, -.05, 10, MATS.ground));
  group.add(floor(CHASM.x1, 140, -100, -19, -.05, 10, MATS.ground));
  // cobbled road through the field
  group.add(floor(-70, 70, -3.2, 3.2, .008, 5, MATS.cobble));

  const b = new Builder();
  // chasm walls and depth
  const cliff = (x: number, z: number, w: number, d: number) => b.add(group, MATS.rock, tf(box(w, 26, d), [x, -13.1, z]));
  cliff(0, -19.3, 136, .5); cliff(CHASM.x0, -55, .5, 74); cliff(CHASM.x1, -55, .5, 74);
  for (const r of RECTS) {
    if (r.z0 >= -19 || (r.kind !== "bridge" && r.kind !== "link")) continue;
    const link = r.kind === "link";
    const z1 = Math.min(r.z1, -19);
    b.add(group, MATS.wall, tf(box(r.x1 - r.x0, 1.3, z1 - r.z0), [(r.x0 + r.x1) / 2, -.7, (r.z0 + z1) / 2]));
    if (!link) {
      // gothic arches under the bridge + low parapets
      for (let x = r.x0 + 6; x < r.x1; x += 12) {
        b.add(group, MATS.wall, tf(box(2.2, 24, (z1 - r.z0) * .8), [x, -13, (r.z0 + z1) / 2]));
        for (const zz of [r.z0 + .2, z1 - .2]) b.add(group, MATS.stone, tf(tor(4.9, .55, Math.PI, 5, 18), [x + 6, -6.2, zz]));
      }
      for (let x = r.x0 + 1; x < r.x1; x += 2.6) {
        for (const zz of [r.z0 - .15, z1 + .15]) {
          if (rectAt(x, zz + (zz < -47 ? -.3 : .3))) continue;
          const broken = rnd() < .28;
          b.add(group, MATS.stone, tf(box(.55, broken ? .25 : .7, .45), [x, broken ? .12 : .35, zz], [0, rnd() * .1, broken ? rnd() * .4 : 0]));
        }
      }
    }
  }
  // glowing abyss far below
  const abyss = bloodRiverMaterial();
  abyss.uniforms.uTint.value = new THREE.Color(0x7a1204);
  water.push(abyss);
  const abyssMesh = new THREE.Mesh(new THREE.PlaneGeometry(136, 80).rotateX(-Math.PI / 2), abyss);
  abyssMesh.position.set(0, -24, -58);
  group.add(abyssMesh);

  // ---------- black blood river ----------
  const river = bloodRiverMaterial();
  water.push(river);
  {
    const g = new THREE.PlaneGeometry(1, 1, 8, 60);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + .5, z = p.getY(i) * 38;
      p.setXYZ(i, Math.sin(z * .16) * 3.2 + (u - .5) * 6.4, .05, z);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, river);
    river.side = THREE.DoubleSide;
    group.add(m);
  }

  // ---------- walls around walkable area ----------
  const wallGeo = new THREE.BoxGeometry(2, 1, 2);
  const uv = wallGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .5, uv.getY(i) * .8);
  const cells: { x: number; z: number; h: number }[] = [];
  for (let x = -114; x <= 114; x += 2)
    for (let z = -60; z <= 72; z += 2) {
      if (rectAt(x, z)) continue;
      if (x > CHASM.x0 - 1 && x < CHASM.x1 + 1 && z < -17.5) continue;
      let adj = 0;
      for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]]) if (rectAt(x + dx, z + dz)) adj++;
      if (!adj) continue;
      const cata = z > 26;
      const front = z < -18 ? false : true;
      cells.push({ x, z, h: front ? (cata ? 2.4 + rnd() * 1.6 : 1.5 + rnd() * 1.6) : 2 + rnd() });
    }
  const walls = new THREE.InstancedMesh(wallGeo, MATS.wall, cells.length);
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, .25, 2.2), MATS.stone, cells.length);
  const d = new THREE.Object3D();
  cells.forEach((c, i) => {
    d.position.set(c.x, c.h / 2 - .1, c.z);
    d.scale.set(1, c.h, 1);
    d.rotation.set(0, 0, 0);
    d.updateMatrix();
    walls.setMatrixAt(i, d.matrix);
    d.position.y = c.h - .05;
    d.scale.set(1, 1, 1);
    d.rotation.set((rnd() - .5) * .12, (rnd() - .5) * .2, (rnd() - .5) * .12);
    d.updateMatrix();
    caps.setMatrixAt(i, d.matrix);
  });
  walls.castShadow = walls.receiveShadow = caps.castShadow = caps.receiveShadow = true;
  group.add(walls, caps);

  // gothic buttresses & spikes on walls
  cells.forEach((c, i) => {
    if (i % 11 === 0 && c.z > -17) {
      b.add(group, MATS.stone, tf(box(.9, 2.2, .9), [c.x, c.h + 1, c.z]));
      b.add(group, MATS.wall, tf(cone(.75, 1.8, 4), [c.x, c.h + 3, c.z], [0, .78, 0]));
    } else if (i % 7 === 3) {
      b.add(group, MATS.iron, tf(cone(.07, 1.1, 4), [c.x, c.h + .5, c.z], [(rnd() - .5) * .5, 0, (rnd() - .5) * .5]));
    }
  });

  // ---------- obstacles ----------
  const gallows = (x: number, z: number, hang: boolean, ry = 0) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    const gb = new Builder();
    gb.add(g, MATS.wood, tf(cyl(.16, .24, 5.4, 6), [0, 2.7, 0]));
    gb.add(g, MATS.wood, tf(box(2.4, .2, .22), [1, 5.25, 0]));
    gb.add(g, MATS.wood, tf(box(1.4, .14, .16), [.55, 4.75, 0], [0, 0, .78]));
    if (hang) {
      gb.add(g, MATS.iron, tf(cyl(.025, .025, 1.3, 4), [2, 4.55, 0]));
      gb.add(g, MATS.wood, tf(sph(.17, 8, 6), [2, 3.75, 0]));
      gb.add(g, MATS.wood, tf(cyl(.2, .14, .8, 7), [2, 3.2, 0]));
      for (const s of [-1, 1]) {
        gb.add(g, MATS.wood, tf(cyl(.07, .05, .85, 5), [2 + s * .09, 2.45, 0]));
        gb.add(g, MATS.wood, tf(cyl(.05, .04, .75, 5), [2 + s * .25, 3.18, 0], [0, 0, s * .1]));
      }
    }
    gb.build();
    group.add(g);
  };
  const tree = (x: number, z: number) => {
    const branch = (px: number, py: number, pz: number, len: number, rx: number, rz: number, r: number, depth: number) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz));
      const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const g = cyl(r * .6, r, len, 5);
      g.applyQuaternion(q);
      g.translate(px + dir.x * len / 2, py + dir.y * len / 2, pz + dir.z * len / 2);
      b.add(group, MATS.wood, g);
      if (depth > 0) for (let i = 0; i < 2 + (depth > 1 ? 1 : 0); i++)
        branch(px + dir.x * len, py + dir.y * len, pz + dir.z * len, len * .72, rx + (rnd() - .5) * 1.8, rz + (rnd() - .5) * 1.8, r * .6, depth - 1);
    };
    branch(x, 0, z, 2.6, (rnd() - .5) * .2, (rnd() - .5) * .2, .42, 3);
  };
  const statue = (x: number, z: number) => {
    const face = x > 0 ? -Math.PI / 2 : Math.PI / 2;
    b.add(group, MATS.stone, tf(box(2, 1, 2), [x, .5, z]));
    b.add(group, MATS.stone, tf(cone(.95, 3.4, 8), [x, 2.7, z]));
    b.add(group, MATS.stone, tf(sph(.45), [x, 4.3, z]));
    b.add(group, MATS.wall, tf(cone(.6, 1, 8), [x, 4.7, z]));
    b.add(group, MATS.iron, tf(cyl(.06, .06, 4.4, 5), [x + Math.sin(face) * .9, 2.9, z + Math.cos(face) * .9]));
    b.add(group, MATS.iron, tf(cone(.16, .7, 4), [x + Math.sin(face) * .9, 5.4, z + Math.cos(face) * .9]));
  };
  const brazier = (x: number, z: number, y: number, color: number) => {
    b.add(group, MATS.iron, tf(cyl(.3, .16, .28, 8), [x, y, z]));
    const s = glowSprite(color, 1.6, .9);
    s.position.set(x, y + .35, z);
    group.add(s);
    lights.push({ x, y: y + .8, z, color, intensity: 28, dist: 17, flicker: .25 });
  };

  for (const o of OBSTACLES) {
    switch (o.type) {
      case "rock":
        for (let i = 0; i < 4; i++) {
          const s = o.r * (i === 0 ? 1 : .55);
          b.add(group, MATS.rock, tf(new THREE.DodecahedronGeometry(s, 0), [o.x + (i ? (rnd() - .5) * o.r : 0), s * .5, o.z + (i ? (rnd() - .5) * o.r : 0)], [rnd() * 3, rnd() * 3, rnd() * 3], [1, .8 + rnd() * .5, 1]));
        }
        break;
      case "pillar": {
        const broken = rnd() < .25;
        const h = broken ? 2 + rnd() * 2 : 7;
        b.add(group, MATS.stone, tf(box(2.8, .6, 2.8), [o.x, .3, o.z]));
        b.add(group, MATS.wall, tf(cyl(o.r * .75, o.r * .85, h, 10), [o.x, h / 2 + .5, o.z]));
        for (let i = 0; i < 4; i++) b.add(group, MATS.stone, tf(cyl(.2, .2, h, 6), [o.x + Math.cos(i * 1.57 + .78) * o.r * .8, h / 2 + .5, o.z + Math.sin(i * 1.57 + .78) * o.r * .8]));
        if (!broken) b.add(group, MATS.stone, tf(box(2.5, .7, 2.5), [o.x, h + .7, o.z]));
        break;
      }
      case "gallows": gallows(o.x, o.z, true, rnd() * 6); break;
      case "tree": tree(o.x, o.z); break;
      case "statue": statue(o.x, o.z); break;
      case "tomb":
        b.add(group, MATS.stone, tf(box(o.r * 1.8, .9, o.r * 1.2), [o.x, .45, o.z], [0, rnd() * .5, 0]));
        b.add(group, MATS.wall, tf(box(o.r * 1.9, .22, o.r * 1.3), [o.x + .2, 1.02, o.z], [0, rnd() * .6, .06]));
        b.add(group, MATS.bone, tf(sph(.2), [o.x - .4, 1.3, o.z]));
        break;
    }
  }

  // catacomb ribbed arches overhead + braziers
  for (const x of [-58, -46, -24, -12, 12, 24, 46, 58]) {
    for (const z of [39, 51]) {
      b.add(group, MATS.bone, tf(tor(6.2, .28, Math.PI, 6, 24), [x, 6.4, 45], [0, Math.PI / 2, 0], [1, .5, 1]));
      if ((Math.abs(x) === 46 || Math.abs(x) === 12) && z === 39) brazier(x, z + 1.6, 2.6, x < 0 ? 0xff6a20 : 0x20d0a0);
      if (Math.abs(x) === 24 && z === 51) brazier(x, z - 1.6, 2.6, 0x9040ff);
    }
    b.add(group, MATS.bone, tf(cyl(.2, .2, 12, 6), [x, 9.5, 45], [Math.PI / 2, 0, 0]));
  }
  // skulls & bones scattered
  const boneGeoCount = 420;
  const bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(.035, .045, .5, 5), MATS.bone, boneGeoCount);
  const skulls = new THREE.InstancedMesh(new THREE.SphereGeometry(.13, 7, 5), MATS.bone, 140);
  const scatter = (mesh: THREE.InstancedMesh, n: number, y: number, flat: boolean) => {
    for (let i = 0; i < n; i++) {
      let x = 0, z = 0;
      for (let k = 0; k < 20; k++) {
        x = (rnd() - .5) * 220; z = -19 + rnd() * 88;
        if (rectAt(x, z) && (rectAt(x, z)!.kind !== "base")) break;
      }
      d.position.set(x, y, z);
      d.rotation.set(flat ? Math.PI / 2 : rnd() * .4, rnd() * 6, rnd() * (flat ? 6 : .4));
      d.scale.setScalar(.6 + rnd() * .8);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    }
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  scatter(bones, boneGeoCount, .04, true);
  scatter(skulls, 140, .08, false);
  // rubble
  const rubble = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(.2, 0), MATS.rock, 500);
  scatter(rubble, 500, .03, false);
  // dead grass tufts
  {
    const g = new THREE.ConeGeometry(.04, .55, 3);
    g.translate(0, .27, 0);
    const grass = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x6a5a3a, roughness: 1 }), 1800);
    for (let i = 0; i < 1800; i += 6) {
      const x = (rnd() - .5) * 138, z = (rnd() > .5 ? 1 : -1) * (4.5 + rnd() * 14);
      for (let k = 0; k < 6; k++) {
        d.position.set(x + rnd() * .5, 0, z + rnd() * .5);
        d.rotation.set((rnd() - .5) * .9, 0, (rnd() - .5) * .9);
        d.scale.setScalar(.5 + rnd() * .9);
        d.updateMatrix();
        grass.setMatrixAt(i + k, d.matrix);
      }
    }
    group.add(grass);
  }

  // gallows fields on margins
  for (let x = -62; x <= 62; x += 15) {
    gallows(x + rnd() * 4, 24 + rnd() * 5, rnd() < .8, rnd() * 6);
    if (Math.abs(x) > 45 || Math.abs(x) < 20) tree(x + 6, -22 + rnd());
  }

  // ---------- bases ----------
  for (const s of [-1, 1]) {
    const col = s < 0 ? 0xff5a14 : 0x22d8c0;
    // cathedral facade behind each base
    const fx = s * 118;
    b.add(group, MATS.wall, tf(box(6, 18, 50), [fx, 9, 0]));
    for (const zz of [-28, -14, 14, 28]) {
      const th = Math.abs(zz) > 20 ? 30 : 24;
      b.add(group, MATS.stone, tf(box(7, th, 7), [fx, th / 2, zz]));
      b.add(group, MATS.wall, tf(cone(5.4, 14, 4), [fx, th + 7, zz], [0, .78, 0]));
      b.add(group, MATS.iron, tf(cyl(.1, .1, 3, 4), [fx, th + 15, zz]));
    }
    const rose = new THREE.Mesh(new THREE.CircleGeometry(4, 24), new THREE.MeshBasicMaterial({ color: col }));
    rose.position.set(fx - s * 3.05, 13, 0);
    rose.rotation.y = -s * Math.PI / 2;
    group.add(rose);
    b.add(group, MATS.iron, tf(tor(4.1, .35), [fx - s * 3.1, 13, 0], [0, Math.PI / 2, 0]));
    for (let i = 0; i < 4; i++) b.add(group, MATS.iron, tf(box(.18, 8.2, .18), [fx - s * 3.2, 13, 0], [i * Math.PI / 4, 0, 0]));
    for (const [bx, bz] of [[s * 78, -12], [s * 78, 12], [s * 100, -30], [s * 100, 32], [s * 72, -38], [s * 72, 48]]) {
      b.add(group, MATS.stone, tf(cyl(.25, .5, 2.4, 6), [bx, 1.2, bz]));
      brazier(bx, bz, 2.55, col);
    }
    // banners
    const banner = new THREE.MeshStandardMaterial({ color: s < 0 ? 0x7a1a08 : 0x0a524a, roughness: 1, side: THREE.DoubleSide, map: MATS.wall.map });
    for (const zz of [-21, 21]) b.add(group, banner, tf(new THREE.PlaneGeometry(3.4, 9), [fx - s * 3.2, 9, zz], [0, -s * Math.PI / 2, 0]));
  }
  // bridge lamps
  for (let x = -56; x <= 56; x += 28) if (x !== 0) {
    b.add(group, MATS.iron, tf(cyl(.1, .16, 3.2, 6), [x, 1.6, -51.3]));
    brazier(x, -51.3, 3.3, x < 0 ? 0xff7a2a : 0x2ad0b0);
  }
  // river lights
  lights.push({ x: 0, y: 1.2, z: -10, color: 0xa00810, intensity: 16, dist: 16, flicker: .1 });
  lights.push({ x: 0, y: 1.2, z: 12, color: 0xa00810, intensity: 16, dist: 16, flicker: .1 });

  // ---------- boss lair ----------
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (i / 8);
    b.add(group, MATS.bone, tf(tor(3.6, .3, Math.PI * .5), [BOSS_POS.x + Math.cos(a) * 14.6, .2, BOSS_POS.z + Math.sin(a) * 9.4], [0, Math.PI - a, 0]));
  }
  brazier(-11, 61, 1.6, 0x9040ff); brazier(11, 61, 1.6, 0x9040ff);

  // ---------- the dead god ----------
  const god = new THREE.Group();
  const gb = new Builder();
  const godBone = new THREE.MeshStandardMaterial({ map: MATS.rock.map, normalMap: MATS.rock.normalMap, color: 0x8a8070, roughness: .9, emissive: 0x120c08 });
  // giant ribs arching high over the field
  for (let i = 0; i < 6; i++) {
    const x = -52 + i * 21;
    for (const s of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, -1, s * 26), new THREE.Vector3(x + 1, 9, s * 27), new THREE.Vector3(x + 2.5, 18, s * 21),
        new THREE.Vector3(x + 3.5, 23, s * 11), new THREE.Vector3(x + 4, 21.5, s * (3.5 + (i % 3))),
      ]);
      const tg = new THREE.TubeGeometry(curve, 30, 1.25, 7);
      const p = tg.attributes.position;
      const center = new THREE.Vector3();
      for (let k = 0; k < p.count; k++) {
        const t = Math.floor(k / 8) / 30;
        curve.getPointAt(Math.min(1, t), center);
        const sc = 1 - t * .75;
        p.setXYZ(k, center.x + (p.getX(k) - center.x) * sc, center.y + (p.getY(k) - center.y) * sc, center.z + (p.getZ(k) - center.z) * sc);
      }
      tg.computeVertexNormals();
      gb.add(god, godBone, tg);
    }
    gb.add(god, godBone, tf(sph(2.2, 8, 6), [x, -.5, 26], [0, 0, 0], [1, 1.4, 1]));
  }
  // skull on the horizon
  const skull = (px: number, py: number, pz: number, k: number) => {
    gb.add(god, godBone, tf(sph(14, 20, 14), [px, py, pz], [0, 0, .15], [k, 1.1 * k, k]));
    gb.add(god, godBone, tf(box(15, 6, 12), [px, py - 15, pz + 4], [.3, 0, .15], [k, k, k]));
    for (const s of [-1, 1]) {
      gb.add(god, MATS.iron, tf(sph(3.6, 10, 8), [px + s * 5.4, py - 1, pz + 12 * k], [0, 0, 0], [1, .85, .6]));
      const e = glowSprite(0xff4a10, 9, .8);
      e.position.set(px + s * 5.4, py - 1, pz + 14.5 * k);
      god.add(e);
    }
    for (let i = -5; i <= 5; i++) gb.add(god, godBone, tf(cone(.75, 3, 5), [px + i * 1.25, py - 11.5, pz + 10.5], [Math.PI, 0, 0]));
  };
  skull(-8, 17, -118, 1);
  // colossal hand
  for (let f = 0; f < 4; f++) {
    for (let j = 0; j < 3; j++) gb.add(god, godBone, tf(cyl(1.3 - j * .25, 1.6 - j * .25, 9, 7), [52 + f * 6 - j, 2 + j * 6 - j * j, -100 + j * 6], [.5 + j * .5, 0, .1 * f]));
  }
  gb.build(false);
  group.add(god);

  // the beating heart
  const heartMat = new THREE.MeshStandardMaterial({ color: 0x2a0402, emissive: 0xff3a08, emissiveIntensity: 1.6, normalMap: MATS.ground.normalMap, map: MATS.ground.map });
  const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(7, 3), heartMat);
  {
    const p = heart.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + Math.sin(x * .9) * Math.sin(y * .8) * .16 + Math.sin(z * 1.1 + y * .6) * .1;
      p.setXYZ(i, x * k, y * k * 1.25, z * k * .8);
    }
    heart.geometry.computeVertexNormals();
  }
  heart.position.set(10, 16, 118);
  const hg = glowSprite(0xff3a10, 38, .6);
  heart.add(hg);
  group.add(heart);
  for (let i = 0; i < 9; i++) {
    const x = -34 + i * 11;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(24 - Math.abs(i - 4) * 1.8, 1.2, 6, 30, Math.PI), godBone);
    rib.position.set(x, 0, 118);
    rib.rotation.y = Math.PI / 2;
    group.add(rib);
  }
  // distant ruined cathedrals with lit windows
  const far = new THREE.MeshStandardMaterial({ color: 0x2c262a, roughness: 1, map: MATS.wall.map });
  const winA = new THREE.MeshBasicMaterial({ color: 0xc8581c });
  const winB = new THREE.MeshBasicMaterial({ color: 0x1c9a86 });
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2 + rnd() * .08;
    const x = Math.cos(a) * (150 + rnd() * 45), z = Math.sin(a) * (115 + rnd() * 45);
    const h = 9 + rnd() * rnd() * 36, wd = 3 + rnd() * 4, face = Math.atan2(-x, -z);
    const g = new THREE.Group();
    g.position.set(x, -4, z);
    g.rotation.y = face;
    const sb = new Builder();
    sb.add(g, far, tf(box(wd, h, wd), [0, h / 2, 0]));
    if (rnd() < .7) sb.add(g, far, tf(cone(wd * .72, wd * 2 + rnd() * 6, 4), [0, h + wd + 1.5, 0], [0, .785, 0]));
    for (const sx of [-1, 1]) {
      sb.add(g, far, tf(box(1, h * .8, 1), [sx * wd * .6, h * .4, wd * .4]));
      sb.add(g, far, tf(cone(.75, 3.5, 4), [sx * wd * .6, h * .8 + 1.7, wd * .4], [0, .785, 0]));
    }
    sb.add(g, far, tf(box(wd * 2.6, h * .35 + rnd() * 4, wd * .7), [wd * 1.6, h * .18, 0]));
    for (let k = 0; k < 7; k++) if (rnd() < .45) sb.add(g, x < 0 ? winA : winB, tf(new THREE.PlaneGeometry(.35, 1.1), [(rnd() - .5) * wd * .7, 5 + rnd() * (h - 6), wd / 2 + .06]));
    sb.build(false);
    group.add(g);
  }
  b.build();

  // ---------- bonfires ----------
  const bonfires = BONFIRE_POS.map((p) => {
    const g = bonfireModel();
    g.position.set(p.x, 0, p.z);
    group.add(g);
    const flame: THREE.Sprite[] = [];
    for (let i = 0; i < 3; i++) {
      const s = glowSprite(0xffa040, 1.4 - i * .3, .9);
      s.position.set(0, .4 + i * .3, 0);
      g.add(s);
      flame.push(s);
    }
    const light: LightSource = { x: p.x, y: 1.6, z: p.z, color: 0xff8a3a, intensity: 30, dist: 18, flicker: .3 };
    lights.push(light);
    return { group: g, flame, light };
  });

  // ---------- traps ----------
  const traps = TRAPS.map((t) => {
    const g = new THREE.Group();
    g.position.set(t.x, 0, t.z);
    const tb = new Builder();
    tb.add(g, MATS.iron, tf(tor(1.8, .06, Math.PI * 2, 4, 4), [0, .03, 0], [Math.PI / 2, 0, Math.PI / 4]));
    tb.build(false);
    const spikes = new THREE.Group();
    const sb = new Builder();
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      sb.add(spikes, MATS.iron, tf(cone(.07, .9, 4), [i * .48, .45, j * .48]));
      tb.add(g, MATS.iron, tf(cyl(.09, .09, .02, 6), [i * .48, .015, j * .48]));
    }
    sb.build();
    spikes.position.y = -1;
    g.add(spikes);
    group.add(g);
    return spikes;
  });

  // ---------- sky ----------
  const skyMat = new THREE.MeshBasicMaterial({ map: MATS.sky, side: THREE.BackSide, fog: false, depthWrite: false, color: 0xb8a8a0 });
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(260, 260, 210, 48, 1, true), skyMat);
  MATS.sky.repeat.set(2, 1);
  sky.position.y = 72;
  sky.renderOrder = -10;
  const top = new THREE.Mesh(new THREE.CircleGeometry(260, 32), new THREE.MeshBasicMaterial({ color: 0x0c0a0c, fog: false }));
  top.rotation.x = Math.PI / 2;
  top.position.y = 105;
  sky.add(top);
  group.add(sky);

  const eclipse = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(9, 40), new THREE.MeshBasicMaterial({ color: 0x050202, fog: false }));
  const corona = glowSprite(0xffa050, 62, .85);
  (corona.material as THREE.SpriteMaterial).fog = false;
  corona.position.z = -.5;
  const ring = new THREE.Mesh(new THREE.RingGeometry(9, 9.8, 48), new THREE.MeshBasicMaterial({ color: 0xffd8a0, fog: false }));
  eclipse.add(corona, disc, ring);
  eclipse.position.set(-60, 70, -190);
  eclipse.lookAt(0, 0, 0);
  group.add(eclipse);

  return { group, lights, bonfires, traps, water, sky, eclipse, heart, dead: [] };
}
