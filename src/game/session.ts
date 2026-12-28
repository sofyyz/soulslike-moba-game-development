import * as THREE from "three";
import { Engine } from "./render/engine";
import { loadMaterials } from "./render/materials";
import { Game, type Settings, type Loadout, dist } from "./sim/game";
import type { Unit } from "./sim/unit";
import { audio } from "./audio";
import { RECTS, inRiver, rectAt, inChasm, BOSS_POS } from "./map";

export type Panel = null | "tree" | "shop" | "score" | "pause" | "mutate";

export interface HudState {
  time: number; score: [number, number]; eclipse: boolean; eclipseT: number;
  obelisks: [number, number]; reliq: [number, number];
  hp: number; maxHp: number; stam: number; maxStam: number; poise: number; maxPoise: number; res: number; maxRes: number; resName: string;
  level: number; xp: number; xpPrev: number; xpNext: number; wallet: number; points: number; recommended: string | null; recommendedDesc: string;
  flasks: number; maxFlasks: number; flaskKind: string; arrows: number; maxArrows: number; bow: boolean;
  abilities: { key: string; name: string; icon: string; cd: number; max: number; cost: number; ready: boolean; desc: string; mut: string | null }[];
  talismans: string[]; scars: string[]; relic: boolean; dead: boolean; respawn: number;
  feed: { id: number; text: string; color: string; age: number }[];
  announce: { title: string; sub: string } | null;
  nearFire: boolean; pendingMut: number; status: string[];
  boss: { hp: number; max: number; poise: number } | null;
  target: { name: string; hp: number; max: number; poise: number; maxPoise: number; level: number; scars: string[]; open: boolean } | null;
  hint: string; over: { winner: number } | null; dbl: string | null; locked: boolean;
}

export class Session {
  engine!: Engine;
  game!: Game;
  yaw = Math.PI / 2;
  pitch = .3;
  camDist = 5.8;
  keys = new Set<string>();
  panel: Panel = null;
  private raf = 0;
  private last = 0;
  private hudT = 0;
  private spaceT = 0;
  private spaceDown = false;
  private lockTarget: Unit | null = null;
  private pointerFailed = false;
  private everLocked = false;
  private mouseX = .5;
  private disposers: (() => void)[] = [];
  private overlay!: CanvasRenderingContext2D;
  minimap: HTMLCanvasElement | null = null;
  private mmBg: HTMLCanvasElement | null = null;
  private camPos = new THREE.Vector3(-110, 8, 0);
  private running = false;
  private disposed = false;
  fps = 60;

  constructor(
    private canvas: HTMLCanvasElement,
    private overlayCanvas: HTMLCanvasElement,
    private settings: Settings,
    private onHud: (h: HudState) => void,
    private onPanel: (p: Panel) => void,
  ) {}

  async start(loadout: Loadout, onProgress: (s: string) => void) {
    onProgress("Куём текстуры…");
    await loadMaterials();
    await new Promise((r) => setTimeout(r, 30));
    if (this.disposed) return;
    onProgress("Возводим соборы из рёбер мёртвого бога…");
    await new Promise((r) => setTimeout(r, 30));
    this.engine = new Engine(this.canvas, this.settings.quality);
    onProgress("Поднимаем мертвецов…");
    await new Promise((r) => setTimeout(r, 30));
    if (this.disposed) return;
    this.game = new Game(this.engine, this.settings, loadout);
    this.overlay = this.overlayCanvas.getContext("2d")!;
    audio.init();
    audio.setVolume(this.settings.volume);
    audio.startAmbient();
    this.bind();
    this.resize();
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.disposers.forEach((d) => d());
    audio.stopAmbient();
    if (document.pointerLockElement) document.exitPointerLock();
    this.game?.dispose();
    this.engine?.dispose();
  }

  setPanel(p: Panel) {
    this.panel = p;
    this.onPanel(p);
    if (p && p !== "score") {
      this.keys.clear();
      if (this.game) this.game.setBlock(this.game.player, false);
      if (document.pointerLockElement) document.exitPointerLock();
    }
    if (!p) this.lock();
  }

  lock() {
    try {
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => { if (!this.everLocked) this.pointerFailed = true; });
    } catch { if (!this.everLocked) this.pointerFailed = true; }
  }

  private on<K extends keyof WindowEventMap>(t: Window | Document, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions) {
    t.addEventListener(type, fn as EventListener, opts);
    this.disposers.push(() => t.removeEventListener(type, fn as EventListener, opts));
  }

  private resize = () => {
    this.engine.resize();
    this.overlayCanvas.width = window.innerWidth;
    this.overlayCanvas.height = window.innerHeight;
  };

  private bind() {
    this.on(window, "resize", this.resize);
    this.on(document, "pointerlockerror", () => { if (!this.everLocked) this.pointerFailed = true; });
    this.on(document, "pointerlockchange", () => {
      if (document.pointerLockElement) this.everLocked = true;
      if (!document.pointerLockElement && !this.panel && !this.pointerFailed && this.running && !this.game.over) this.setPanel("pause");
    });
    this.on(window, "contextmenu", (e: MouseEvent) => e.preventDefault());
    this.on(window, "blur", () => { this.keys.clear(); this.game.setBlock(this.game.player, false); });
    this.on(window, "mousemove", (e: MouseEvent) => {
      this.mouseX = e.clientX / window.innerWidth;
      if (this.panel && this.panel !== "score") return;
      if (document.pointerLockElement === this.canvas || this.pointerFailed) {
        const s = .0024 * this.settings.sens;
        this.yaw -= e.movementX * s;
        this.pitch = Math.max(-.12, Math.min(.95, this.pitch + e.movementY * s * .8));
        if (Math.abs(e.movementX) > 40) this.lockTarget = null;
      }
    });
    this.on(window, "wheel", (e: WheelEvent) => { if (!this.panel) this.camDist = Math.max(3.6, Math.min(11, this.camDist + Math.sign(e.deltaY) * .6)); });
    this.on(window, "mousedown", (e: MouseEvent) => {
      if (e.target !== this.canvas && e.target !== this.overlayCanvas) return;
      if (this.panel || this.game.over) return;
      e.preventDefault();
      audio.init();
      if (document.pointerLockElement !== this.canvas && !this.pointerFailed) { this.lock(); return; }
      const p = this.game.player;
      p.aimYaw = this.aim();
      if (e.button === 0) {
        if (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) this.game.startCharge(p);
        else this.game.attack(p, false);
      } else if (e.button === 2) this.game.setBlock(p, true);
      else if (e.button === 1) this.toggleLock();
      else if (e.button === 3 || e.button === 4) this.game.kick(p);
    });
    this.on(window, "mouseup", (e: MouseEvent) => {
      const p = this.game.player;
      if (e.button === 0 && p.action.name === "charge" && !this.keys.has("KeyC")) this.game.releaseCharge(p);
      if (e.button === 2) this.game.setBlock(p, false);
    });
    this.on(window, "keydown", (e: KeyboardEvent) => {
      if (["Tab", "Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
      if (this.game.over) return;
      if (e.code === "Escape" || e.code === "KeyP") {
        if (this.panel) this.setPanel(null);
        else this.setPanel("pause");
        return;
      }
      if (e.repeat) return;
      if (e.code === "Tab") { if (!this.panel) this.setPanel("score"); return; }
      if (e.code === "KeyT") { this.setPanel(this.panel === "tree" ? null : "tree"); return; }
      if (e.code === "KeyB") {
        if (this.panel === "shop") this.setPanel(null);
        else if (this.game.nearBonfire(this.game.player)) this.setPanel("shop");
        else this.game.message("Снаряжение доступно только у своего костра", "#ffb080");
        return;
      }
      if (e.code === "Digit7") { if (this.game.pendingMutations(this.game.player) > 0) this.setPanel(this.panel === "mutate" ? null : "mutate"); return; }
      if (this.panel) return;
      this.keys.add(e.code);
      const p = this.game.player, g = this.game;
      p.aimYaw = this.aim();
      switch (e.code) {
        case "Space": this.spaceDown = true; this.spaceT = 0; break;
        case "KeyQ": g.cast(p, 0); break;
        case "KeyE": g.cast(p, 1); break;
        case "KeyF": g.cast(p, 2); break;
        case "KeyR": g.cast(p, 3); break;
        case "KeyV": g.kick(p); break;
        case "KeyC": g.startCharge(p); break;
        case "Digit1": g.flask(p); break;
        case "KeyG": if (!g.spendRecommended(p)) g.message("Нет свободных очков", "#c0b090"); break;
        case "KeyZ": case "KeyX": this.toggleLock(); break;
        case "KeyJ": g.attack(p, false); break;
        case "KeyK": g.setBlock(p, true); break;
      }
    });
    this.on(window, "keyup", (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      const p = this.game.player;
      if (e.code === "Tab" && this.panel === "score") this.setPanel(null);
      if (e.code === "Space" && this.spaceDown) {
        this.spaceDown = false;
        if (this.spaceT < .22 && !this.panel) {
          const [mx, mz] = this.moveVec();
          this.game.dodge(p, mx, mz);
        }
      }
      if (e.code === "KeyC") this.game.releaseCharge(p);
      if (e.code === "KeyK") this.game.setBlock(p, false);
    });
  }

  private moveVec(): [number, number] {
    let f = 0, s = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) f += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) f -= 1;
    if (this.keys.has("KeyA")) s += 1;
    if (this.keys.has("KeyD")) s -= 1;
    const x = Math.sin(this.yaw) * f + Math.cos(this.yaw) * s;
    const z = Math.cos(this.yaw) * f - Math.sin(this.yaw) * s;
    const l = Math.hypot(x, z) || 1;
    return f || s ? [x / l, z / l] : [0, 0];
  }

  private aim() {
    const p = this.game.player;
    if (this.lockTarget && !this.lockTarget.dead) return Math.atan2(this.lockTarget.x - p.x, this.lockTarget.z - p.z);
    return this.yaw;
  }

  toggleLock() {
    const p = this.game.player;
    if (this.lockTarget) { this.lockTarget = null; return; }
    let best: Unit | null = null, bs = 1e9;
    for (const t of this.game.units) {
      if (t.team === p.team || t.dead || t.kind === "echo" || t.kind === "bell" || (t.hero?.disguise ?? 0) > 0) continue;
      const d = dist(p, t);
      if (d > 26) continue;
      const a = Math.abs(Math.atan2(Math.sin(Math.atan2(t.x - p.x, t.z - p.z) - this.yaw), Math.cos(Math.atan2(t.x - p.x, t.z - p.z) - this.yaw)));
      if (a > 1) continue;
      const s = a * 18 + d - (t.kind === "hero" ? 10 : 0);
      if (s < bs) { bs = s; best = t; }
    }
    this.lockTarget = best;
    if (best) audio.play("ui");
  }

  private frame = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    this.fps += (1 / Math.max(raw, .001) - this.fps) * .05;
    let dt = Math.min(raw, .1);
    const g = this.game, p = g.player;
    const paused = this.panel === "pause" || this.panel === "mutate";
    if (paused) dt = 0;

    if (dt > 0) {
      // ----- input -----
      if (!this.panel || this.panel === "score") {
        if (this.keys.has("ArrowLeft")) this.yaw += dt * 2.4;
        if (this.keys.has("ArrowRight")) this.yaw -= dt * 2.4;
        if (this.pointerFailed) {
          if (this.mouseX < .04) this.yaw += dt * 2.2;
          if (this.mouseX > .96) this.yaw -= dt * 2.2;
        }
        const [mx, mz] = this.moveVec();
        p.moveX = mx; p.moveZ = mz;
        if (this.spaceDown) this.spaceT += dt;
        p.sprint = this.spaceDown && this.spaceT > .22;
      } else { p.moveX = p.moveZ = 0; p.sprint = false; }
      if (this.lockTarget && (this.lockTarget.dead || this.lockTarget.gone || dist(p, this.lockTarget) > 32)) this.lockTarget = null;
      if (this.lockTarget) {
        const want = Math.atan2(this.lockTarget.x - p.x, this.lockTarget.z - p.z);
        this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 8);
      }
      if (p.hero) p.hero.stats.lock = this.lockTarget ? 1 : 0;
      p.aimYaw = this.aim();
      // simulate in small steps so fast swings never skip
      let left = dt;
      while (left > 0) { const s = Math.min(left, 1 / 40); g.update(s); left -= s; }
    }
    if (g.over && document.pointerLockElement) document.exitPointerLock();
    this.updateCamera(dt || .016);
    audio.lx = p.x; audio.lz = p.z; audio.lyaw = this.yaw;
    this.engine.update(dt, p.x, p.z, g.eclipse);
    const lowHp = p.dead ? 0 : Math.max(0, 1 - p.hp / p.maxHp / .35);
    this.engine.render(Math.min(.7, g.hurtFx + (p.st.dark > 0 ? .9 : 0)), lowHp, p.dead);
    this.drawOverlay();
    this.hudT -= raw;
    if (this.hudT <= 0) {
      this.hudT = .08;
      this.onHud(this.snapshot());
      this.drawMinimap();
    }
  };

  private updateCamera(dt: number) {
    const g = this.game, p = g.player;
    const cam = this.engine.camera;
    let tx = p.x, tz = p.z, ty = 1.65 + Math.max(p.y, -6);
    let yaw = this.yaw, pitch = this.pitch, d = this.camDist;
    if (g.over) {
      const r = g.reliquaries[1 - g.over.winner];
      tx = r.x; tz = r.z; ty = 4; d = 18; pitch = .35;
      this.yaw += dt * .25;
    } else if (p.dead) { d = 9; pitch = .7; }
    const shoulder = g.over ? 0 : .65;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    // shorten the boom when it would end up inside a wall
    let use = d;
    for (let k = 1; k <= 10; k++) {
      const dd = (d * k) / 10;
      const x = tx - sy * Math.cos(pitch) * dd - cy * shoulder, z = tz - cy * Math.cos(pitch) * dd + sy * shoulder;
      const y = ty + Math.sin(pitch) * dd + .25;
      if (!rectAt(x, z) && !inChasm(x, z) && y < 4.2 && !g.over) { use = Math.max(2.6, dd - .7); pitch = Math.max(pitch, this.pitch + .18); break; }
    }
    const want = new THREE.Vector3(tx - sy * Math.cos(pitch) * use - cy * shoulder, ty + Math.sin(pitch) * use + .25, tz - cy * Math.cos(pitch) * use + sy * shoulder);
    this.camPos.lerp(want, Math.min(1, dt * 18));
    cam.position.copy(this.camPos);
    const sh = g.shake;
    cam.position.x += (Math.random() - .5) * sh * .25;
    cam.position.y += (Math.random() - .5) * sh * .25;
    cam.lookAt(tx - cy * shoulder + sy * 3, ty - Math.sin(this.pitch) * 1.2 + (g.over ? 0 : .1), tz + sy * shoulder + cy * 3);
    const fov = p.sprint && p.speed > 7 ? 65 : 58;
    if (Math.abs(cam.fov - fov) > .1) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 5); cam.updateProjectionMatrix(); }
    this.engine.playerLight.position.set(p.x - sy * 1.2, 3.2, p.z - cy * 1.2);
  }

  private v = new THREE.Vector3();
  private project(x: number, y: number, z: number): [number, number] | null {
    this.v.set(x, y, z).project(this.engine.camera);
    if (this.v.z > 1 || Math.abs(this.v.x) > 1.15 || Math.abs(this.v.y) > 1.15) return null;
    return [(this.v.x * .5 + .5) * this.overlayCanvas.width, (-this.v.y * .5 + .5) * this.overlayCanvas.height];
  }

  private drawOverlay() {
    const c = this.overlay, g = this.game, p = g.player;
    c.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    if (g.over) return;
    c.textAlign = "center";
    for (const u of g.units) {
      if (u === p || u.dead || u.gone || u.kind === "echo") continue;
      const d = dist(u, p);
      const big = u.kind === "obelisk" || u.kind === "reliquary";
      if (d > (big ? 45 : u.kind === "hero" ? 40 : 18)) continue;
      if (u.st.boxed > 0) continue;
      const enemy = u.team !== p.team;
      const disguised = (u.hero?.disguise ?? 0) > 0 && enemy;
      const pos = this.project(u.x, u.kind === "reliquary" ? 6 : u.kind === "obelisk" ? 7.4 : u.model.height + .35 + (u.kind === "bell" ? 1 : 0), u.z);
      if (!pos) continue;
      const [x, y] = pos;
      const hero = u.kind === "hero" || u.kind === "boss";
      const w = big ? 90 : hero ? Math.max(48, 90 - d) : 32;
      const h = hero || big ? 6 : 3;
      const showEnemy = disguised ? false : enemy;
      c.fillStyle = "rgba(0,0,0,.75)";
      c.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
      c.fillStyle = u.team === 2 ? "#a050e0" : showEnemy ? "#d0301c" : "#3a9ad8";
      c.fillRect(x - w / 2, y, w * Math.max(0, u.hp / u.maxHp), h);
      if (hero && u.kind === "hero") {
        c.fillStyle = "#d8a830";
        c.fillRect(x - w / 2, y + h + 1, w * Math.max(0, u.poise / u.maxPoise), 2);
        c.font = "600 12px 'Alegreya SC', serif";
        c.fillStyle = showEnemy ? "#ffb0a0" : "#b8e0ff";
        c.shadowColor = "#000"; c.shadowBlur = 4;
        const name = disguised ? g.units.find((a) => a.kind === "hero" && a.team === p.team && a !== p)?.name ?? u.name : u.name;
        c.fillText(`${name} ${u.hero!.level}${u.hero!.scars.size ? " " + "✦".repeat(u.hero!.scars.size) : ""}`, x, y - 5);
        c.shadowBlur = 0;
      }
      if (u.openT > 0) {
        c.font = "bold 18px serif"; c.fillStyle = "#ffd040"; c.shadowColor = "#000"; c.shadowBlur = 6;
        c.fillText("◆ КАЗНЬ ◆", x, y - 20); c.shadowBlur = 0;
      }
    }
    // souls & bonfires markers
    for (const s of g.stains) {
      if (s.team !== p.team || s.carrier) continue;
      const pos = this.project(s.x, 1.6, s.z);
      if (!pos) continue;
      c.font = "13px 'Alegreya SC', serif"; c.fillStyle = s.owner === p.id ? "#ffd890" : "#a0d8ff";
      c.fillText(s.owner === p.id ? `✧ ваша душа · ${Math.round(Math.hypot(s.x - p.x, s.z - p.z))}м` : "✧", pos[0], pos[1]);
    }
    if (this.lockTarget) {
      const t = this.lockTarget;
      const pos = this.project(t.x, t.model.height * .6, t.z);
      if (pos) {
        c.strokeStyle = "#fff4d0"; c.lineWidth = 1.5;
        c.beginPath(); c.arc(pos[0], pos[1], 7, 0, 6.29); c.stroke();
        c.fillStyle = "#fff4d0"; c.beginPath(); c.arc(pos[0], pos[1], 2, 0, 6.29); c.fill();
      }
    }
    for (const f of g.floats) {
      const pos = this.project(f.x, f.y + f.t * .9, f.z);
      if (!pos) continue;
      c.globalAlpha = Math.max(0, Math.min(1, (1.3 - f.t) * 2));
      const pop = 1 + Math.max(0, .15 - f.t) * 3;
      c.font = `700 ${Math.round(f.size * pop)}px 'Alegreya SC', serif`;
      c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,.8)";
      c.strokeText(f.text, pos[0], pos[1]);
      c.fillStyle = f.color;
      c.fillText(f.text, pos[0], pos[1]);
      c.globalAlpha = 1;
    }
  }

  private drawMinimap() {
    const cv = this.minimap;
    if (!cv) return;
    const W = cv.width, H = cv.height;
    const s = W / 232;
    const X = (x: number) => (x + 116) * s;
    const Z = (z: number) => (z + 72) * s;
    if (!this.mmBg) {
      this.mmBg = document.createElement("canvas");
      this.mmBg.width = W; this.mmBg.height = H;
      const b = this.mmBg.getContext("2d")!;
      b.fillStyle = "rgba(10,8,9,.85)"; b.fillRect(0, 0, W, H);
      for (const r of RECTS) {
        b.fillStyle = r.kind === "cata" || r.kind === "lair" ? "#26302e" : r.kind === "field" ? "#4a4036" : r.kind === "base" ? "#3a322c" : "#55504a";
        b.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
      }
      b.fillStyle = "#4a080c";
      for (let z = -19; z < 19; z += 1) for (let x = -7; x < 7; x += 1) if (inRiver(x, z)) b.fillRect(X(x), Z(z), s + .5, s + .5);
    }
    const c = cv.getContext("2d")!;
    const g = this.game, p = g.player;
    c.clearRect(0, 0, W, H);
    c.drawImage(this.mmBg, 0, 0);
    const dot = (x: number, z: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(X(x), Z(z), r, 0, 6.29); c.fill(); };
    for (const b of g.bonfires) {
      dot(b.x, b.z, 4, b.owner === -1 ? "#999" : b.owner === 0 ? "#40a0ff" : "#ff4030");
      dot(b.x, b.z, 2, "#ffb040");
    }
    for (const o of [...g.obelisks, ...g.reliquaries]) {
      if (o.dead) continue;
      const r = o.kind === "reliquary" ? 6 : 4;
      c.fillStyle = o.team === 0 ? "#2f86e0" : "#e03a28";
      c.save(); c.translate(X(o.x), Z(o.z)); c.rotate(Math.PI / 4); c.fillRect(-r / 1.4, -r / 1.4, r * 1.4, r * 1.4); c.restore();
    }
    for (const u of g.units) {
      if (u.dead) continue;
      const enemy = u.team !== p.team;
      // fog of war: enemies are only shown when a friendly eye can see them
      if (enemy && u.st.reveal <= 0 && !g.units.some((a) => a.team === p.team && !a.dead && dist(a, u) < (u.z > 30 ? 13 : 24))) continue;
      if (u.kind === "pilgrim") dot(u.x, u.z, 1.3, enemy ? "#b05040" : "#5090b0");
      else if (u.kind === "hero" && u !== p) dot(u.x, u.z, 3.4, enemy && !(u.hero!.disguise > 0) ? "#ff5040" : "#50b8ff");
    }
    if (!g.boss.dead) dot(BOSS_POS.x === g.boss.x ? BOSS_POS.x : g.boss.x, g.boss.z, g.boss.dormant ? 3 : 5, "#b060ff");
    for (const st of g.stains) if (st.team === p.team) dot(st.x, st.z, 2, "#ffe0a0");
    c.save();
    c.translate(X(p.x), Z(p.z));
    c.rotate(Math.atan2(Math.cos(this.yaw), Math.sin(this.yaw)));
    c.fillStyle = "#fff2c8"; c.beginPath(); c.moveTo(7, 0); c.lineTo(-4, -4.5); c.lineTo(-2, 0); c.lineTo(-4, 4.5); c.fill();
    c.restore();
  }

  private snapshot(): HudState {
    const g = this.game, p = g.player, h = p.hero!;
    const recId = h.points > 0 ? g.recommended(p) : null;
    const nodes = recId !== null ? treeNodes(h.def) : null;
    const status: string[] = [];
    if (p.st.fire > 0) status.push("🔥 Огненное оружие");
    if (p.st.vamp > 0) status.push("🩸 Вампиризм");
    if (p.st.burn > 0) status.push("Горение");
    if (p.st.bleed > 0) status.push("Кровотечение");
    if (p.st.poison > 0) status.push("Яд");
    if (p.st.desperation > 0) status.push("Отчаяние");
    if (p.st.armorUp > 0) status.push("Панцирь");
    if (p.st.dark > 0) status.push("Тьма");
    if (h.swordWeight) status.push(`Вес меча ${h.swordWeight}`);
    if (h.dualT > 0) status.push("Двуязычие");
    if (h.merged > 0) status.push("Чудовище");
    if (h.disguise > 0) status.push("Личина");
    let target: HudState["target"] = null;
    const t = this.lockTarget;
    if (t && t.kind !== "obelisk" && t.kind !== "reliquary" && t.kind !== "boss")
      target = { name: t.name, hp: t.hp, max: t.maxHp, poise: t.poise, maxPoise: t.maxPoise, level: t.hero?.level ?? 0, scars: t.hero ? [...t.hero.scars] : [], open: t.openT > 0 };
    let hint = "";
    if (g.time < 12) hint = "Кликните по игре, чтобы захватить мышь · WASD — движение · ЛКМ — удар · ПКМ — блок/парирование · ПРОБЕЛ — уклонение";
    else if (g.time < 24) hint = "Shift+ЛКМ или C — заряженный удар · V — пинок против блока · Z — захват цели · Q E F R — умения";
    else if (g.nearBonfire(p)) hint = "B — костёр: фляги, снаряжение, стойка древа";
    else if (h.points > 0) hint = "G — потратить очко по шаблону · T — Созвездие Шрамов";
    else if (p.hp < p.maxHp * .35 && h.flasks > 0) hint = "1 — выпить флягу";
    const dbl = h.dbl ? ["Блок", "Следует", "Атакует"][h.dblMode] : null;
    return {
      time: g.time, score: [g.score[0], g.score[1]], eclipse: g.eclipse, eclipseT: g.eclipseT,
      obelisks: [g.obelisks.filter((o) => o.team === 0 && !o.dead).length, g.obelisks.filter((o) => o.team === 1 && !o.dead).length],
      reliq: [g.reliquaries[0].hp / g.reliquaries[0].maxHp, g.reliquaries[1].hp / g.reliquaries[1].maxHp],
      hp: p.hp, maxHp: p.maxHp, stam: p.stam, maxStam: p.maxStam, poise: p.poise, maxPoise: p.maxPoise, res: p.res, maxRes: p.maxRes, resName: h.def.resName,
      level: h.level, xp: h.xp, xpPrev: h.level > 1 ? g.xpFor(h.level - 1) : 0, xpNext: g.xpFor(h.level), wallet: h.wallet, points: h.points,
      recommended: recId !== null ? nodes![recId].name : null, recommendedDesc: recId !== null ? nodes![recId].desc : "",
      flasks: h.flasks, maxFlasks: h.maxFlasks, flaskKind: h.flaskKind, arrows: h.arrows, maxArrows: h.maxArrows, bow: p.weapon === "bow",
      abilities: h.def.abilities.map((a, i) => ({
        key: a.key, name: h.def.id === "faceless" && i === 1 && h.stolen ? h.stolen.name : a.name, icon: a.icon, cd: p.cd[i], max: a.cd || 1, cost: a.cost,
        ready: p.cd[i] <= 0 && p.res >= a.cost, desc: a.desc, mut: h.muts[i] !== null ? a.muts[h.muts[i]!].name : null,
      })),
      talismans: [...h.talismans], scars: [...h.scars], relic: h.relic, dead: p.dead, respawn: p.respawnT,
      feed: g.feed.filter((f) => g.time - f.t < 9).map((f) => ({ id: f.id, text: f.text, color: f.color, age: g.time - f.t })),
      announce: g.announce ? { title: g.announce.title, sub: g.announce.sub } : null,
      nearFire: !!g.nearBonfire(p), pendingMut: g.pendingMutations(p), status,
      boss: !g.boss.dead && !g.boss.dormant && dist(p, g.boss) < 24 ? { hp: g.boss.hp, max: g.boss.maxHp, poise: g.boss.poise / g.boss.maxPoise } : null,
      target, hint, over: g.over && g.overT > 2 ? g.over : null, dbl, locked: !!document.pointerLockElement,
    };
  }
}

import { buildTree as treeNodes } from "./tree";
