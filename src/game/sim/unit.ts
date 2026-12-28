import * as THREE from "three";
import type { Model } from "../render/models";
import type { Trail } from "../render/fx";
import type { AttackDef, ArmorKind, FlaskKind, HeroDef, WeaponKind } from "../data";
import type { Mods } from "../tree";

export type Kind = "hero" | "pilgrim" | "boss" | "beast" | "double" | "echo" | "obelisk" | "reliquary" | "bell";

export interface Action {
  name: string; t: number; wind: number; active: number; rec: number; combo: number;
  def?: AttackDef; hit: Set<number>; seq: number; dmgMul: number; flags: string[]; fired: boolean;
}

export interface HeroState {
  def: HeroDef; isPlayer: boolean;
  weaponId: string; flaskKind: FlaskKind; template: number[];
  level: number; xp: number; wallet: number; points: number; taken: Set<number>;
  mods: Mods; flags: Set<string>; scars: Set<string>;
  stats: Record<string, number>;
  kills: number; deaths: number; assists: number;
  flasks: number; maxFlasks: number; talismans: string[]; weaponLvl: number; armorLvl: number;
  relic: boolean; muts: (number | null)[];
  lane: number; arrows: number; maxArrows: number;
  stolen: { hero: string; slot: number; name: string } | null;
  words: number[]; dualT: number; furnace: number; swordWeight: number; thrown: boolean; debt: number;
  carrying: number | null; boxed: number | null; bellIds: number[]; pet: number | null; dbl: number | null;
  dblMode: number; merged: number; baseModel?: Model; disguise: number; transform: number;
  history: { t: number; x: number; z: number; yaw: number }[];
  events: { t: number; heavy: boolean; combo: number; yaw: number }[];
}

export interface Brain {
  think: number; path: [number, number][]; pathT: number; goalX: number; goalZ: number;
  target: number | null; mode: string; reactSeq: number; strafe: number; strafeT: number;
  skill: number; retreatT: number; chargeHold: number; stuckT: number; lx: number; lz: number;
}

export interface Unit {
  id: number; kind: Kind; team: number; name: string;
  x: number; z: number; y: number; vx: number; vz: number; yaw: number; aimYaw: number; radius: number;
  hp: number; maxHp: number; stam: number; maxStam: number; poise: number; maxPoise: number; res: number; maxRes: number;
  dead: boolean; deadT: number; respawnT: number; gone: boolean; falling: boolean;
  action: Action; buffer: string | null;
  hitstop: number; iframes: number; openT: number; blocking: boolean; blockT: number; blockHeld: boolean; charging: boolean;
  moveX: number; moveZ: number; sprint: boolean; speed: number; phase: number; stepAcc: number;
  model: Model; weapon: WeaponKind; armor: ArmorKind;
  cd: number[];
  st: {
    burn: number; bleed: number; poison: number; slow: number; vamp: number; fire: number; undying: number; link: number; linkId: number;
    reveal: number; shade: number; armorUp: number; shieldOn: number; boxed: number; desperation: number; regenDelay: number;
    dotBy: number; dark: number; mark: number;
  };
  lastHitBy: number; lastHitT: number; lastPoiseBy: number; lastPoiseT: number; combatT: number; flash: number;
  attackers: Map<number, number>;
  trail?: Trail; ring?: THREE.Mesh;
  hero?: HeroState; brain?: Brain;
  ownerId?: number; life?: number; lane?: number; wp?: number; mutated?: boolean; power: number;
  extra?: THREE.Object3D; arrowsIn: number; dormant?: boolean; specialT: number; bloodiness: number; notTodayUsed: boolean;
}

export const newAction = (name = "none"): Action => ({ name, t: 0, wind: 0, active: 0, rec: 0, combo: 0, hit: new Set(), seq: 0, dmgMul: 1, flags: [], fired: false });

export const newSt = (): Unit["st"] => ({ burn: 0, bleed: 0, poison: 0, slow: 0, vamp: 0, fire: 0, undying: 0, link: 0, linkId: 0, reveal: 0, shade: 0, armorUp: 0, shieldOn: 0, boxed: 0, desperation: 0, regenDelay: 0, dotBy: 0, dark: 0, mark: 0 });
