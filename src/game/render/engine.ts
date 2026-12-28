import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { buildWorld, type World } from "./world";
import { FX } from "./fx";

export type Quality = "low" | "medium" | "high";

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 }, uLow: { value: 0 },
    uEclipse: { value: 0 }, uDead: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime,uHurt,uLow,uEclipse,uDead; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 d = vUv - .5; float r2 = dot(d,d);
      vec2 off = d * r2 * (.006 + uHurt*.03);
      vec3 c = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
      // sharpen
      vec2 px = 1./uRes;
      vec3 blur = (texture2D(tDiffuse,vUv+vec2(px.x,0.)).rgb + texture2D(tDiffuse,vUv-vec2(px.x,0.)).rgb + texture2D(tDiffuse,vUv+vec2(0.,px.y)).rgb + texture2D(tDiffuse,vUv-vec2(0.,px.y)).rgb)*.25;
      c += (c-blur)*.35;
      float l = dot(c, vec3(.299,.587,.114));
      c = mix(vec3(l), c, .9 - uLow*.45 - uDead*.8);
      c *= mix(vec3(.93,.98,1.07), vec3(1.08,1.0,.92), smoothstep(.1,.7,l));
      c = mix(c, c*c*(3.-2.*c), .22);
      c *= mix(vec3(1.), vec3(.95,.82,1.08), uEclipse);
      float vig = smoothstep(.78, .2, length(d*vec2(1.0,.95)));
      c *= mix(.52, 1.0, vig);
      float pulse = .75 + .25*sin(uTime*5.);
      c = mix(c, vec3(.35,.0,.0), smoothstep(.1,.5,r2) * clamp(uHurt + uLow*.6*pulse,0.,1.));
      c += (h(vUv*uRes + fract(uTime)*91.)-.5) * .032;
      gl_FragColor = vec4(c,1.);
    }`,
};

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, .1, 600);
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  world: World;
  fx = new FX();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  pool: THREE.PointLight[] = [];
  playerLight: THREE.PointLight;
  quality: Quality;
  private fog = new THREE.FogExp2(0x3a3034, .0115);
  eclipseAmount = 0;
  time = 0;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.5;
    this.renderer.shadowMap.enabled = quality !== "low";
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0x140f12);
    this.world = buildWorld();
    this.scene.add(this.world.group, this.fx.group);

    // image based lighting from a small procedural sky (gives wet stone and steel reflections)
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} `,
      fragmentShader: `varying vec3 vP; void main(){ vec3 n=normalize(vP);
        vec3 c = mix(vec3(.12,.07,.05), vec3(.16,.19,.28), smoothstep(-.1,.8,n.y));
        c += vec3(1.3,.55,.22)*pow(max(0.,dot(n,normalize(vec3(-.4,.25,-.85)))),8.);
        c += vec3(.25,.6,.6)*pow(max(0.,dot(n,normalize(vec3(.8,.3,.4)))),10.);
        c += vec3(.5)*smoothstep(.1,0.,abs(n.y-.05))*.4;
        gl_FragColor=vec4(c,1.);} `,
    }));
    env.add(dome);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(env, .02).texture;
    pm.dispose();
    this.scene.environmentIntensity = 1.05;

    this.hemi = new THREE.HemisphereLight(0xa0b0d8, 0x584030, 1.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffc8a0, 3.3);
    this.sun.castShadow = quality !== "low";
    const sh = this.sun.shadow;
    sh.mapSize.setScalar(quality === "high" ? 2048 : 1024);
    sh.camera.left = sh.camera.bottom = -34;
    sh.camera.right = sh.camera.top = 34;
    sh.camera.near = 1; sh.camera.far = 110;
    sh.bias = -.0004; sh.normalBias = .03;
    this.scene.add(this.sun, this.sun.target);
    const back = new THREE.DirectionalLight(0x6a90e0, 1.5);
    back.position.set(30, 20, 40);
    this.scene.add(back);

    const lightCount = quality === "low" ? 4 : quality === "medium" ? 7 : 10;
    for (let i = 0; i < lightCount; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 16, 1.7);
      this.pool.push(l);
      this.scene.add(l);
    }
    this.playerLight = new THREE.PointLight(0xffd8b8, 10, 10, 1.6);
    this.scene.add(this.playerLight);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality === "high" ? 4 : 0 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), .62, .55, .82);
    this.bloom.enabled = quality !== "low";
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const cap = this.quality === "high" ? 1.5 : this.quality === "medium" ? 1 : .75;
    const pr = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.grade.uniforms.uRes.value.set(w * pr, h * pr);
    const scale = (h * pr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.fx.glow.setScale(scale);
    this.fx.solid.setScale(scale);
  }

  /** Assign pooled lights to the nearest sources and animate ambience. */
  update(dt: number, fx: number, fz: number, eclipse: boolean) {
    this.time += dt;
    const t = this.time;
    const w = this.world;
    this.eclipseAmount += ((eclipse ? 1 : 0) - this.eclipseAmount) * Math.min(1, dt * .5);
    const e = this.eclipseAmount;
    const inCata = fz > 26 ? Math.min(1, (fz - 26) / 10) : 0;
    this.sun.position.set(fx - 24, 36, fz - 28);
    this.sun.target.position.set(fx, 0, fz);
    this.sun.intensity = (3.3 - e * 2.4) * (1 - inCata * .65);
    this.sun.color.setHex(e > .5 ? 0x9a60c0 : 0xffc8a0);
    this.hemi.intensity = (1.9 - e * .9) * (1 - inCata * .42);
    this.fog.color.setHex(0x3a3034).lerp(new THREE.Color(0x14081c), e).lerp(new THREE.Color(0x0b1412), inCata * .8);
    this.fog.density = .0105 + inCata * .008 + e * .004;
    (w.sky.material as THREE.MeshBasicMaterial).color.setHex(0xb8a8a0).lerp(new THREE.Color(0x3a1c4a), e);
    w.eclipse.scale.setScalar(.55 + e * .65);

    const sorted = w.lights
      .map((l) => ({ l, d: (l.x - fx) ** 2 + (l.z - fz) ** 2 }))
      .sort((a, b) => a.d - b.d);
    this.pool.forEach((p, i) => {
      const s = sorted[i]?.l;
      if (!s) { p.intensity = 0; return; }
      p.position.set(s.x, s.y, s.z);
      p.color.setHex(s.color);
      p.distance = s.dist;
      p.intensity = s.intensity * (1 + Math.sin(t * 9 + s.x * 3) * s.flicker * .5 + Math.sin(t * 23 + s.z) * s.flicker * .4);
    });
    for (const m of w.water) m.uniforms.uTime.value = t;
    const beat = Math.max(0, Math.sin(t * 3.2)) ** 8 + Math.max(0, Math.sin(t * 3.2 - .7)) ** 8 * .6;
    w.heart.scale.setScalar(1 + beat * .08);
    (w.heart.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + beat * 2;

    w.bonfires.forEach((b) => {
      const d = (b.light.x - fx) ** 2 + (b.light.z - fz) ** 2;
      b.flame.forEach((s, i) => {
        s.scale.set((1.1 - i * .25) * (1 + Math.sin(t * 11 + i * 2) * .15), (1.5 - i * .3) * (1 + Math.sin(t * 13 + i) * .2), 1);
        (s.material as THREE.SpriteMaterial).color.setHex(b.light.color);
      });
      if (d < 1600 && Math.random() < .7) this.fx.flame(b.light.x, .35, b.light.z, .6, b.light.color, .42);
      if (d < 900 && Math.random() < .12) this.fx.glow.emit(b.light.x, 1, b.light.z, Math.random() - .5, 1.5 + Math.random(), Math.random() - .5, new THREE.Color(0xffb060), .06, 2.5, -.3, 1, .4);
    });
    // drifting ash and ground mist around the focus point
    for (let i = 0; i < 2; i++)
      if (Math.random() < .7)
        this.fx.solid.emit(fx + (Math.random() - .5) * 36, 2 + Math.random() * 7, fz + (Math.random() - .5) * 36, .6 + Math.random() * .5, -.35 - Math.random() * .4, Math.random() * .4, new THREE.Color(Math.random() < .2 ? 0xc86a30 : 0x8a8480), .05 + Math.random() * .06, 7, 0, .8);
    if (Math.random() < dt * 5 * (this.quality === "low" ? .4 : 1))
      this.fx.solid.emit(fx + (Math.random() - .5) * 50, .3, fz + (Math.random() - .5) * 50, .4, 0, .2, new THREE.Color(inCata ? 0x2a4038 : 0x6a5c5c), 5 + Math.random() * 4, 7, 0, .1);
    this.fx.update(dt);
  }

  render(hurt: number, low: number, dead: boolean) {
    const u = this.grade.uniforms;
    u.uTime.value = this.time;
    u.uHurt.value = hurt;
    u.uLow.value = low;
    u.uDead.value = dead ? 1 : 0;
    u.uEclipse.value = this.eclipseAmount;
    this.composer.render();
  }

  dispose() {
    this.renderer.dispose();
    this.composer.dispose();
    this.scene.environment?.dispose();
  }
}
