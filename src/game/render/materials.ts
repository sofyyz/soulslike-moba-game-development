import * as THREE from "three";
import cobbleUrl from "../../assets/cobble.jpg";
import groundUrl from "../../assets/ground.jpg";
import wallUrl from "../../assets/wall.jpg";
import metalUrl from "../../assets/metal.jpg";
import skyUrl from "../../assets/sky.jpg";

// ---------- height + distance fog, injected into every material ----------
THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;
THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float fn = sin(vFogWorld.x*.21 + sin(vFogWorld.z*.13)*2.) * sin(vFogWorld.z*.17 + vFogWorld.x*.05);
  float hf = smoothstep(2.6 + fn*1.4, -2.5, vFogWorld.y) * smoothstep(6.0, 45.0, vFogDepth) * .55;
  fogFactor = clamp(fogFactor + hf * (1.0 - fogFactor), 0.0, 1.0);
  vec3 fc = fogColor * (1.0 + fn * .18);
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fc, fogFactor );
#endif`;

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
}

function canvasTex(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCanvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

/** Derive albedo, normal and roughness maps from a photo texture. */
function pbrSet(img: HTMLImageElement, strength: number, wet: number, baseRough: number) {
  const S = 512;
  const c = makeCanvas(S);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, S, S);
  const src = g.getImageData(0, 0, S, S).data;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) lum[i] = (src[i * 4] * .3 + src[i * 4 + 1] * .59 + src[i * 4 + 2] * .11) / 255;
  const nc = makeCanvas(S), rc = makeCanvas(S);
  const ng = nc.getContext("2d")!, rg = rc.getContext("2d")!;
  const nd = ng.createImageData(S, S), rd = rg.createImageData(S, S);
  const at = (x: number, y: number) => lum[((y + S) % S) * S + ((x + S) % S)];
  // tileable value noise for irregular puddles
  const hash = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const vnoise = (x: number, y: number, cells: number) => {
    const fx = (x / S) * cells, fy = (y / S) * cells;
    const i = Math.floor(fx), j = Math.floor(fy);
    const u = (fx - i) * (fx - i) * (3 - 2 * (fx - i)), v = (fy - j) * (fy - j) * (3 - 2 * (fy - j));
    const h = (a: number, b: number) => hash(a % cells, b % cells);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  };
  const puddle = (x: number, y: number) => vnoise(x, y, 4) * .65 + vnoise(x, y, 11) * .35;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      nd.data[i] = (dx / l) * 127 + 128;
      nd.data[i + 1] = (dy / l) * 127 + 128;
      nd.data[i + 2] = (1 / l) * 127 + 128;
      nd.data[i + 3] = 255;
      let r = baseRough - (at(x, y) - .35) * .35;
      const p = puddle(x, y);
      if (wet > 0 && p > .66) r -= wet * .7 * Math.min(1, (p - .66) * 5);
      if (wet > 0 && at(x, y) < .16) r -= wet * .5;
      const v = Math.max(.06, Math.min(1, r)) * 255;
      rd.data[i] = rd.data[i + 1] = rd.data[i + 2] = v;
      rd.data[i + 3] = 255;
    }
  ng.putImageData(nd, 0, 0);
  rg.putImageData(rd, 0, 0);
  return { map: canvasTex(c, true), normalMap: canvasTex(nc, false), roughnessMap: canvasTex(rc, false) };
}

export interface Mats {
  cobble: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  cata: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  metalTex: ReturnType<typeof pbrSet>;
  sky: THREE.Texture;
}

export let MATS: Mats;

export async function loadMaterials(): Promise<Mats> {
  if (MATS) return MATS;
  const [cob, gr, wa, me, sk] = await Promise.all([cobbleUrl, groundUrl, wallUrl, metalUrl, skyUrl].map(loadImage));
  const cobble = pbrSet(cob, 3.2, .7, .78);
  const ground = pbrSet(gr, 2.6, .55, .94);
  const wall = pbrSet(wa, 3.4, .25, .86);
  const metal = pbrSet(me, 1.6, 0, .5);
  const rock = pbrSet(wa, 4, 0, .95);
  const sky = new THREE.Texture(sk);
  sky.colorSpace = THREE.SRGBColorSpace;
  sky.wrapS = THREE.MirroredRepeatWrapping;
  sky.needsUpdate = true;
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  MATS = {
    cobble: std({ ...cobble, color: 0xb6b0aa, roughness: 1, metalness: .08, envMapIntensity: 1.3 }),
    ground: std({ ...ground, color: 0xbdb3a6, roughness: 1, metalness: .04 }),
    cata: std({ ...cobble, color: 0x76807a, roughness: .85, metalness: .12, envMapIntensity: 1.2 }),
    wall: std({ ...wall, color: 0xa29a94, roughness: 1, metalness: .03 }),
    stone: std({ ...wall, color: 0x8b8682, roughness: 1 }),
    bone: std({ normalMap: rock.normalMap, map: rock.map, color: 0xe9dcbc, roughness: .75, emissive: 0x0d0a06 }),
    wood: std({ map: rock.map, color: 0x5a3f2a, roughness: .95 }),
    iron: std({ ...metal, color: 0x6f6a66, roughness: .9, metalness: .75 }),
    rock: std({ ...rock, color: 0x6e6862, roughness: 1, flatShading: true }),
    metalTex: metal,
    sky,
  };
  return MATS;
}

export interface CharUniforms { uBlood: { value: number }; uRim: { value: THREE.Color }; uFlash: { value: number }; }
export const charUniforms = (rim = 0x000000): CharUniforms => ({ uBlood: { value: 0 }, uRim: { value: new THREE.Color(rim) }, uFlash: { value: 0 } });

/** Character material: rim light for readability + persistent blood splatter + hit flash. */
export function charMat(u: CharUniforms, o: THREE.MeshStandardMaterialParameters) {
  const m = new THREE.MeshStandardMaterial(o);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vObj; uniform float uBlood; uniform vec3 uRim; uniform float uFlash;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
        float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        float bn = vn(vObj*11.)*.6 + vn(vObj*27.)*.4;
        float bm = smoothstep(.88 - uBlood*.55, .94 - uBlood*.55, bn) * step(.01, uBlood);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12,.004,.002), bm*.93);
        roughnessFactor = mix(roughnessFactor, .18, bm);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))),0.,1.), 2.6);
        totalEmissiveRadiance += uRim * rim * .9 + vec3(uFlash);`);
  };
  m.customProgramCacheKey = () => "char";
  return m;
}
