/** 艦の床。甲板は舷弧があるので、前後位置ごとの高さを持てる */
export interface Floor {
  name: string;
  y: number;
  /** [z, y] の列。z の昇順。無ければ高さは一定 */
  curve?: [number, number][];
  poly: [number, number][];
  holes: [number, number][][];
  outdoor?: boolean;
  /** その床がある部屋。甲板と艦橋は無し */
  room?: 'turret';
}

/** 一度に上り下りできる高さの差 */
export const STEP_HEIGHT = 0.35;

export function floorHeight(f: Floor, z: number): number {
  const c = f.curve;
  if (!c) return f.y;
  if (z <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (z <= c[i][0]) {
      const [z0, y0] = c[i - 1];
      const [z1, y1] = c[i];
      return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
    }
  }
  return c[c.length - 1][1];
}

function inPoly(poly: [number, number][], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** 高さ y 付近で (x, z) に立てる床と、その点の床の高さ */
export function floorAt(floors: Floor[], x: number, z: number, y: number, reach = STEP_HEIGHT): { floor: Floor; y: number } | null {
  let best: { floor: Floor; y: number } | null = null;
  for (const floor of floors) {
    const h = floorHeight(floor, z);
    if (Math.abs(h - y) > reach || (best && Math.abs(best.y - y) <= Math.abs(h - y))) continue;
    if (inPoly(floor.poly, x, z) && !floor.holes.some((p) => inPoly(p, x, z))) best = { floor, y: h };
  }
  return best;
}
