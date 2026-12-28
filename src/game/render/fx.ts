import * as THREE from "three";
import { glowTexture } from "./models";

// ---------- particles ----------
class Particles {
  geo = new THREE.BufferGeometry();
  points: THREE.Points;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private s0: Float32Array; private a0: Float32Array;
  private grav: Float32Array; private drag: Float32Array; private grow: Float32Array;
  private head = 0;
  onLand?: (x: number, z: number, size: number) => void;
  private land: Uint8Array;

  constructor(private n: number, additive: boolean) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.s0 = new Float32Array(n);
    this.a0 = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.grow = new Float32Array(n);
    this.land = new Uint8Array(n);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: glowTexture() }, uScale: { value: 600 } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; uniform float uScale;
        varying vec3 vC; varying float vA;
        void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
          gl_PointSize = min(size*uScale/max(.1,-mv.z), 420.); vA = alpha * smoothstep(.4, 2.5, -mv.z); }`,
      fragmentShader: `uniform sampler2D uMap; varying vec3 vC; varying float vA;
        void main(){ float a = texture2D(uMap, gl_PointCoord).a; ${additive ? "gl_FragColor=vec4(vC, a*vA);" : "gl_FragColor=vec4(vC, smoothstep(0.,.55,a)*vA);"} }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
  }

  setScale(v: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = v; }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color, size: number, life: number, grav = 0, alpha = 1, drag = 0, grow = 0, land = false) {
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.s0[i] = size; this.life[i] = life; this.max[i] = life; this.grav[i] = grav; this.a0[i] = alpha; this.drag[i] = drag; this.grow[i] = grow;
    this.land[i] = land ? 1 : 0;
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      const j = i * 3;
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= dr; this.vel[j + 2] *= dr;
      this.vel[j + 1] = this.vel[j + 1] * dr - this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.land[i] && this.pos[j + 1] < .02 && this.pos[j + 1] > -.5) {
        this.onLand?.(this.pos[j], this.pos[j + 2], this.s0[i]);
        this.life[i] = 0;
      }
      this.alpha[i] = this.a0[i] * Math.min(1, k * 2.2) * Math.min(1, (1 - k) * 12 + .25);
      this.size[i] = this.s0[i] * (1 + this.grow[i] * (1 - k));
    }
    for (const a of ["position", "color", "size", "alpha"]) this.geo.attributes[a].needsUpdate = true;
  }
}

// ---------- blood decals ----------
function splatTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * 256 + 128, oy = Math.floor(v / 2) * 256 + 128;
    g.fillStyle = "#fff";
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 40;
      g.beginPath(); g.arc(ox + Math.cos(a) * r, oy + Math.sin(a) * r, 8 + Math.random() * 24, 0, 6.29); g.fill();
    }
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * 6.28, r = 45 + Math.random() * 70;
      g.beginPath(); g.arc(ox + Math.cos(a) * r, oy + Math.sin(a) * r, Math.max(1, (120 - r) / 9 * Math.random()), 0, 6.29); g.fill();
      if (i % 5 === 0) {
        g.strokeStyle = "#fff"; g.lineWidth = 2 + Math.random() * 4;
        g.beginPath(); g.moveTo(ox + Math.cos(a) * 25, oy + Math.sin(a) * 25); g.lineTo(ox + Math.cos(a) * r, oy + Math.sin(a) * r); g.stroke();
      }
    }
  }
  return new THREE.CanvasTexture(c);
}

class Decals {
  meshes: THREE.InstancedMesh[] = [];
  private idx = 0;
  private counts = [0, 0, 0, 0];
  constructor(private cap = 160) {
    const tex = splatTexture();
    for (let v = 0; v < 4; v++) {
      const g = new THREE.PlaneGeometry(1, 1);
      g.rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .5 + (v % 2) * .5, uv.getY(i) * .5 + (1 - Math.floor(v / 2)) * .5);
      const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({
        color: 0x2a0103, alphaMap: tex, transparent: true, opacity: .92, depthWrite: false, roughness: .08, metalness: .2,
        polygonOffset: true, polygonOffsetFactor: -4, envMapIntensity: .8,
      }), cap);
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.renderOrder = 1;
      this.meshes.push(m);
    }
  }
  private d = new THREE.Object3D();
  add(x: number, z: number, size: number) {
    const v = this.idx % 4;
    const slot = this.counts[v] % this.cap;
    this.counts[v]++;
    this.idx++;
    const m = this.meshes[v];
    this.d.position.set(x, .022 + Math.random() * .006, z);
    this.d.rotation.y = Math.random() * 6.28;
    this.d.scale.set(size, 1, size);
    this.d.updateMatrix();
    m.setMatrixAt(slot, this.d.matrix);
    m.count = Math.min(this.cap, this.counts[v]);
    m.instanceMatrix.needsUpdate = true;
  }
}

// ---------- weapon trails ----------
export class Trail {
  static N = 14;
  mesh: THREE.Mesh;
  private pts: { a: THREE.Vector3; b: THREE.Vector3; t: number }[] = [];
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(Trail.N * 2 * 3);
  private al = new Float32Array(Trail.N * 2);
  mat: THREE.ShaderMaterial;
  constructor(color: number) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("alpha", new THREE.BufferAttribute(this.al, 1).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < Trail.N - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    this.geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float alpha; varying float vA; void main(){ vA=alpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ gl_FragColor=vec4(uColor, vA);} `,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }
  push(a: THREE.Vector3, b: THREE.Vector3) { this.pts.unshift({ a: a.clone(), b: b.clone(), t: 0 }); if (this.pts.length > Trail.N) this.pts.pop(); }
  update(dt: number) {
    for (const p of this.pts) p.t += dt;
    while (this.pts.length && this.pts[this.pts.length - 1].t > .18) this.pts.pop();
    this.mesh.visible = this.pts.length > 1;
    if (!this.mesh.visible) return;
    for (let i = 0; i < Trail.N; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      this.pos.set([p.a.x, p.a.y, p.a.z, p.b.x, p.b.y, p.b.z], i * 6);
      const f = Math.max(0, 1 - p.t / .18) * (i < this.pts.length ? 1 : 0);
      this.al[i * 2] = 0; this.al[i * 2 + 1] = f * .55;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
  }
}

interface Ring { mesh: THREE.Mesh; t: number; dur: number; r0: number; r1: number; op: number; }
interface Chunk { obj: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; t: number; rest: boolean; }

export class FX {
  group = new THREE.Group();
  glow = new Particles(2600, true);
  solid = new Particles(1800, false);
  decals = new Decals();
  rings: Ring[] = [];
  chunks: Chunk[] = [];
  gore = 2; // 0 off, 1 normal, 2 brutal
  private ringGeo = new THREE.RingGeometry(.86, 1, 48).rotateX(-Math.PI / 2);
  private thinGeo = new THREE.RingGeometry(.965, 1, 64).rotateX(-Math.PI / 2);
  private discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  private c = new THREE.Color();

  constructor() {
    this.group.add(this.solid.points, this.glow.points, ...this.decals.meshes);
    this.solid.onLand = (x, z, s) => { if (Math.random() < .25 * this.gore) this.decals.add(x, z, s * (2.5 + Math.random() * 3)); };
  }

  private col(hex: number) { return this.c.set(hex); }
  private r(s: number) { return (Math.random() - .5) * s; }

  blood(x: number, y: number, z: number, dx: number, dz: number, amount: number) {
    if (!this.gore) { this.sparks(x, y, z, 0xffffff, 6); return; }
    const n = Math.round(amount * this.gore * .7);
    for (let i = 0; i < n; i++) {
      const sp = 2 + Math.random() * 5;
      this.solid.emit(x, y, z, dx * sp + this.r(3), Math.random() * 3.5, dz * sp + this.r(3), this.col(Math.random() < .5 ? 0x6a0205 : 0x3a0002), .08 + Math.random() * .14, 1.2, 14, 1, .6, 0, true);
    }
    for (let i = 0; i < 3; i++) this.solid.emit(x, y, z, dx * 1.5 + this.r(1), this.r(1), dz * 1.5 + this.r(1), this.col(0x500204), .55, .35, 2, .55, 3, 1.6);
    this.decals.add(x + dx * (.6 + Math.random()), z + dz * (.6 + Math.random()), .5 + Math.random() * .9 * this.gore);
  }

  sparks(x: number, y: number, z: number, color: number, n: number, speed = 7) {
    for (let i = 0; i < n; i++)
      this.glow.emit(x, y, z, this.r(speed), Math.random() * speed * .6, this.r(speed), this.col(color), .1 + Math.random() * .08, .25 + Math.random() * .35, 16, 1, 2);
    this.glow.emit(x, y, z, 0, 0, 0, this.col(color), 1.3, .12);
  }

  burst(x: number, y: number, z: number, color: number, n: number, size = .25, speed = 4, life = .8) {
    for (let i = 0; i < n; i++)
      this.glow.emit(x + this.r(.4), y + this.r(.4), z + this.r(.4), this.r(speed), this.r(speed) * .6 + .8, this.r(speed), this.col(color), size * (.5 + Math.random()), life * (.6 + Math.random() * .7), -.5, .9, 2.5);
  }

  smoke(x: number, y: number, z: number, color: number, n: number, size = 1.4, alpha = .35) {
    for (let i = 0; i < n; i++)
      this.solid.emit(x + this.r(.8), y + this.r(.5), z + this.r(.8), this.r(1.4), .3 + Math.random(), this.r(1.4), this.col(color), size * (.6 + Math.random() * .8), 1 + Math.random(), -.2, alpha, 1.2, 1.2);
  }

  flame(x: number, y: number, z: number, spread = .5, color = 0xff6a18, size = .45) {
    this.glow.emit(x + this.r(spread), y + Math.random() * .2, z + this.r(spread), this.r(.3), .9 + Math.random() * 1.4, this.r(.3), this.col(color), size * (.5 + Math.random()), .4 + Math.random() * .5, -1, .7, .5, -.5);
  }

  ring(x: number, z: number, r1: number, color: number, dur = .5, r0 = .3, filled = false, op = .65) {
    const mesh = new THREE.Mesh(filled ? this.discGeo : r1 > 4 ? this.thinGeo : this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mesh.position.set(x, .08, z);
    mesh.scale.setScalar(r0);
    this.group.add(mesh);
    this.rings.push({ mesh, t: 0, dur, r0, r1, op });
  }

  chunk(obj: THREE.Object3D, vx: number, vy: number, vz: number) {
    this.group.add(obj);
    this.chunks.push({ obj, v: new THREE.Vector3(vx, vy, vz), w: new THREE.Vector3(this.r(12), this.r(12), this.r(12)), t: 0, rest: false });
    if (this.chunks.length > 24) this.group.remove(this.chunks.shift()!.obj);
  }

  update(dt: number) {
    this.glow.update(dt);
    this.solid.update(dt);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * (1 - (1 - k) ** 3));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.op * (1 - k * k);
      if (k >= 1) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      }
    }
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      c.t += dt;
      if (!c.rest) {
        c.v.y -= 16 * dt;
        c.obj.position.addScaledVector(c.v, dt);
        c.obj.rotation.x += c.w.x * dt; c.obj.rotation.y += c.w.y * dt; c.obj.rotation.z += c.w.z * dt;
        if (c.obj.position.y < .12 && c.v.y < 0 && c.obj.position.y > -1) {
          c.obj.position.y = .12;
          this.decals.add(c.obj.position.x, c.obj.position.z, 1 + Math.random());
          if (c.v.y > -3) c.rest = true;
          c.v.y *= -.3; c.v.x *= .5; c.v.z *= .5; c.w.multiplyScalar(.4);
        }
      }
      if (c.t > 14) { this.group.remove(c.obj); this.chunks.splice(i, 1); }
    }
  }
}
