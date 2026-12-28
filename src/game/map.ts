// Pure gameplay geometry: walkable areas, chasm, obstacles, pathfinding.
export interface Rect { x0: number; x1: number; z0: number; z1: number; kind: "base" | "bridge" | "field" | "cata" | "link" | "lair"; }

export const RECTS: Rect[] = [
  { x0: -112, x1: -68, z0: -52, z1: 58, kind: "base" },
  { x0: 68, x1: 112, z0: -52, z1: 58, kind: "base" },
  // cathedral bridge lane
  { x0: -70, x1: 70, z0: -51, z1: -43, kind: "bridge" },
  { x0: -10, x1: 10, z0: -57, z1: -37, kind: "bridge" },
  // bone field
  { x0: -70, x1: 70, z0: -19, z1: 19, kind: "field" },
  // catacombs
  { x0: -70, x1: 70, z0: 34, z1: 56, kind: "cata" },
  { x0: -14, x1: 14, z0: 52, z1: 70, kind: "lair" },
  // passages field <-> catacombs
  { x0: -40, x1: -32, z0: 18, z1: 35, kind: "link" },
  { x0: 32, x1: 40, z0: 18, z1: 35, kind: "link" },
  // narrow side bridges field <-> cathedral bridge
  { x0: -36, x1: -31, z0: -44, z1: -18, kind: "link" },
  { x0: 31, x1: 36, z0: -44, z1: -18, kind: "link" },
];

export const CHASM = { x0: -68, x1: 68, z0: -68, z1: -19 };

export interface Obstacle { x: number; z: number; r: number; type: "pillar" | "rock" | "tree" | "gallows" | "statue" | "tomb"; }

export const OBSTACLES: Obstacle[] = [];
const mirror = (x: number, z: number, r: number, type: Obstacle["type"]) => {
  OBSTACLES.push({ x, z, r, type });
  if (x !== 0) OBSTACLES.push({ x: -x, z, r, type });
};
// field
mirror(-54, -9, 1.6, "rock"); mirror(-50, 12, 1, "gallows"); mirror(-27, -11, 2.2, "rock");
mirror(-22, 8, 1.4, "statue"); mirror(-13, -5, 1, "tree"); mirror(-9, 15, 1.6, "rock");
mirror(-44, -1.5, 1, "tree"); mirror(-18, -16, 1, "gallows"); mirror(-60, 15, 1.5, "tomb");
// catacombs pillars
for (const x of [-58, -46, -24, -12]) { mirror(x, 39, 1.3, "pillar"); mirror(x, 51, 1.3, "pillar"); }
mirror(-30, 46, 1.6, "tomb"); mirror(-4, 41, 1.2, "tomb"); mirror(-52, 45, 1.4, "tomb");
mirror(-12, 57, 1.3, "pillar"); mirror(-12, 67, 1.3, "pillar");
// bases
mirror(-74, -30, 2, "statue"); mirror(-74, 28, 2, "statue"); mirror(-106, -20, 2.2, "tomb"); mirror(-106, 22, 2.2, "tomb");

export const TRAPS = [
  { x: -38, z: 45 }, { x: 38, z: 45 }, { x: -18, z: 45 }, { x: 18, z: 45 }, { x: -36, z: 27 }, { x: 36, z: 27 },
];

/** Black blood river crossing the field. */
export const inRiver = (x: number, z: number) => {
  if (z < -19 || z > 19) return false;
  const cx = Math.sin(z * 0.16) * 3.2;
  return Math.abs(x - cx) < 2.6;
};

export function rectAt(x: number, z: number): Rect | null {
  for (const r of RECTS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  return null;
}
export const inChasm = (x: number, z: number) => x > CHASM.x0 && x < CHASM.x1 && z > CHASM.z0 && z < CHASM.z1 && !rectAt(x, z);

export function walkable(x: number, z: number, radius = 0.5) {
  if (radius <= 0) return !!rectAt(x, z);
  return !!rectAt(x - radius, z) && !!rectAt(x + radius, z) && !!rectAt(x, z - radius) && !!rectAt(x, z + radius);
}

export function pushOutObstacles(p: { x: number; z: number }, radius: number) {
  let hit: Obstacle | null = null;
  for (const o of OBSTACLES) {
    const dx = p.x - o.x, dz = p.z - o.z;
    const min = o.r + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      p.x = o.x + (dx / d) * min;
      p.z = o.z + (dz / d) * min;
      hit = o;
    }
  }
  return hit;
}

// ---------- grid A* ----------
const CELL = 2;
const GX0 = -114, GZ0 = -70;
const W = 115, H = 72;
const grid = new Uint8Array(W * H);
let gridReady = false;
function buildGrid() {
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const x = GX0 + i * CELL, z = GZ0 + j * CELL;
      let ok = walkable(x, z, 0.7);
      if (ok) for (const o of OBSTACLES) if (Math.hypot(x - o.x, z - o.z) < o.r + 0.8) { ok = false; break; }
      grid[j * W + i] = ok ? 1 : 0;
    }
  gridReady = true;
}

export function lineClear(ax: number, az: number, bx: number, bz: number) {
  const d = Math.hypot(bx - ax, bz - az);
  const n = Math.ceil(d / 1.2);
  for (let i = 1; i < n; i++) {
    const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
    if (!rectAt(x, z)) return false;
    for (const o of OBSTACLES) if ((x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + 0.4) ** 2) return false;
  }
  return true;
}

function nearestFree(i: number, j: number) {
  for (let r = 0; r < 8; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const a = i + di, b = j + dj;
        if (a >= 0 && b >= 0 && a < W && b < H && grid[b * W + a]) return b * W + a;
      }
  return -1;
}

const gScore = new Float32Array(W * H);
const came = new Int32Array(W * H);
const state = new Uint8Array(W * H);

export function findPath(ax: number, az: number, bx: number, bz: number): [number, number][] {
  if (!gridReady) buildGrid();
  if (lineClear(ax, az, bx, bz)) return [[bx, bz]];
  const clampI = (x: number) => Math.max(0, Math.min(W - 1, Math.round((x - GX0) / CELL)));
  const clampJ = (z: number) => Math.max(0, Math.min(H - 1, Math.round((z - GZ0) / CELL)));
  const s = nearestFree(clampI(ax), clampJ(az));
  const t = nearestFree(clampI(bx), clampJ(bz));
  if (s < 0 || t < 0) return [[bx, bz]];
  state.fill(0);
  const open: [number, number][] = [];
  const push = (f: number, n: number) => {
    open.push([f, n]);
    let i = open.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (open[p][0] <= open[i][0]) break;
      [open[p], open[i]] = [open[i], open[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = open[0];
    const last = open.pop()!;
    if (open.length) {
      open[0] = last;
      let i = 0;
      for (;;) {
        let m = i;
        const l = i * 2 + 1, r = l + 1;
        if (l < open.length && open[l][0] < open[m][0]) m = l;
        if (r < open.length && open[r][0] < open[m][0]) m = r;
        if (m === i) break;
        [open[m], open[i]] = [open[i], open[m]];
        i = m;
      }
    }
    return top;
  };
  const ti = t % W, tj = Math.floor(t / W);
  const h = (n: number) => Math.hypot((n % W) - ti, Math.floor(n / W) - tj);
  gScore[s] = 0; came[s] = -1; state[s] = 1;
  push(h(s), s);
  while (open.length) {
    const [, n] = pop();
    if (n === t) break;
    if (state[n] === 2) continue;
    state[n] = 2;
    const i = n % W, j = Math.floor(n / W);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const m = b * W + a;
        if (!grid[m] || state[m] === 2) continue;
        if (di && dj && (!grid[j * W + a] || !grid[b * W + i])) continue;
        const g = gScore[n] + (di && dj ? 1.414 : 1);
        if (state[m] === 0 || g < gScore[m]) {
          gScore[m] = g; came[m] = n; state[m] = 1;
          push(g + h(m), m);
        }
      }
  }
  if (state[t] === 0) return [[bx, bz]];
  const cells: [number, number][] = [[bx, bz]];
  let n = came[t];
  while (n >= 0 && n !== s) {
    cells.push([GX0 + (n % W) * CELL, GZ0 + Math.floor(n / W) * CELL]);
    n = came[n];
  }
  cells.reverse();
  // smooth
  const out: [number, number][] = [];
  let cx = ax, cz = az;
  for (let i = 0; i < cells.length; ) {
    let far = i;
    for (let k = Math.min(cells.length - 1, i + 14); k > i; k--)
      if (lineClear(cx, cz, cells[k][0], cells[k][1])) { far = k; break; }
    out.push(cells[far]);
    [cx, cz] = cells[far];
    i = far + 1;
  }
  return out;
}

export const BASE_POS = [{ x: -78, z: 2 }, { x: 78, z: 2 }];
export const RELIQUARY_POS = [{ x: -90, z: 0 }, { x: 90, z: 0 }];
export const OBELISK_POS = [
  [{ x: -48, z: -47, lane: 0 }, { x: -38, z: 0, lane: 1 }, { x: -44, z: 45, lane: 2 }],
  [{ x: 48, z: -47, lane: 0 }, { x: 38, z: 0, lane: 1 }, { x: 44, z: 45, lane: 2 }],
];
export const BONFIRE_POS = [
  { x: -86, z: 18, team: 0, fixed: true, name: "Очаг Тлеющих" },
  { x: 86, z: 18, team: 1, fixed: true, name: "Купель Утопших" },
  { x: 0, z: -53, team: -1, fixed: false, name: "Костёр Соборного моста" },
  { x: 0, z: 9, team: -1, fixed: false, name: "Костёр Поля костей" },
  { x: 0, z: 37, team: -1, fixed: false, name: "Костёр Катакомб" },
];
export const BOSS_POS = { x: 0, z: 62 };
export const LANE_PATHS: [number, number][][] = [
  [[-84, -8], [-72, -47], [-48, -47], [0, -47], [48, -47], [72, -47], [90, 0]],
  [[-84, 0], [-55, 0], [-38, 2], [-18, 0], [0, -1], [18, 0], [38, 2], [55, 0], [90, 0]],
  [[-84, 10], [-70, 45], [-44, 45], [-18, 45], [0, 46], [18, 45], [44, 45], [70, 45], [90, 0]],
];
export const LANE_NAMES = ["Соборный мост", "Поле костей", "Катакомбы"];
