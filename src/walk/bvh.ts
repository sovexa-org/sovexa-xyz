/** The scene's triangles as the GPU tracer (gi.ts) reads them: a BVH built
 * with binned SAH, flattened into float texture rows, and the triangles
 * reordered into its leaves. Plain arrays only, so it also runs in a worker
 * (bvh.worker.ts) off the main thread. */

/** Texture rows are this wide (a power of two, so texel addressing is a shift). */
export const TEX_SHIFT = 11;
export const TEX_WIDTH = 1 << TEX_SHIFT;
/** Leaf size cap, SAH bins, and the depth (and traversal stack) limit. */
const MAX_LEAF = 8;
const BINS = 16;
export const MAX_DEPTH = 40;
/** Albedo is clamped here, as the offline tracer did: no surface returns more. */
const MAX_ALBEDO = 0.84;

export interface PackedScene {
  /** Four texels per triangle: (v0, albedo r) (e1, albedo g) (e2, albedo b) (emission, 0). */
  triData: Float32Array;
  /** Four texels per interior node (see buildBVH). */
  nodeData: Float32Array;
  triangles: number;
  nodes: number;
  ms: number;
}

/** A binned-SAH BVH over the triangles, flattened for the shader: every
 * interior node is four texels, the bounds and reference of each child
 * ((min, ref) (max, count)); a child with count > 0 is a leaf of `count`
 * triangles from `ref`, otherwise `ref` is the child's node index. The
 * triangles come back in leaf order. */
function buildBVH(positions: Float32Array) {
  const n = positions.length / 9;
  const lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const a = positions[i * 9 + k], b = positions[i * 9 + 3 + k], c = positions[i * 9 + 6 + k];
      lo[i * 3 + k] = Math.min(a, b, c);
      hi[i * 3 + k] = Math.max(a, b, c);
      cen[i * 3 + k] = (a + b + c) / 3;
    }
  }
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;

  // Build nodes: bounds, children (or a leaf's range).
  const cap = Math.max(1, 2 * n);
  const nLo = new Float32Array(cap * 3), nHi = new Float32Array(cap * 3);
  const nLeft = new Int32Array(cap), nRight = new Int32Array(cap), nStart = new Int32Array(cap), nCount = new Int32Array(cap);
  let nodes = 0;
  const binLo = new Float32Array(BINS * 3), binHi = new Float32Array(BINS * 3), binN = new Int32Array(BINS);
  const accArea = new Float64Array(BINS), accN = new Int32Array(BINS);
  const area = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    return dx < 0 ? 0 : dx * dy + dy * dz + dz * dx;
  };
  const makeNode = (start: number, end: number) => {
    const id = nodes++;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = start; i < end; i++) {
      const t = idx[i] * 3;
      if (lo[t] < x0) x0 = lo[t];
      if (lo[t + 1] < y0) y0 = lo[t + 1];
      if (lo[t + 2] < z0) z0 = lo[t + 2];
      if (hi[t] > x1) x1 = hi[t];
      if (hi[t + 1] > y1) y1 = hi[t + 1];
      if (hi[t + 2] > z1) z1 = hi[t + 2];
    }
    nLo[id * 3] = x0;
    nLo[id * 3 + 1] = y0;
    nLo[id * 3 + 2] = z0;
    nHi[id * 3] = x1;
    nHi[id * 3 + 1] = y1;
    nHi[id * 3 + 2] = z1;
    nStart[id] = start;
    nCount[id] = end - start;
    nLeft[id] = nRight[id] = -1;
    return id;
  };
  const work: number[] = [makeNode(0, n), 0];
  while (work.length) {
    const depth = work.pop()!, id = work.pop()!;
    const start = nStart[id], count = nCount[id], end = start + count;
    if (count <= 1 || depth >= MAX_DEPTH - 1) continue;
    // Split along the longest axis of the centroids' bounds.
    let c0x = Infinity, c0y = Infinity, c0z = Infinity, c1x = -Infinity, c1y = -Infinity, c1z = -Infinity;
    for (let i = start; i < end; i++) {
      const t = idx[i] * 3;
      const x = cen[t], y = cen[t + 1], z = cen[t + 2];
      if (x < c0x) c0x = x;
      if (y < c0y) c0y = y;
      if (z < c0z) c0z = z;
      if (x > c1x) c1x = x;
      if (y > c1y) c1y = y;
      if (z > c1z) c1z = z;
    }
    const ex = c1x - c0x, ey = c1y - c0y, ez = c1z - c0z;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const cmin = axis === 0 ? c0x : axis === 1 ? c0y : c0z;
    const extent = axis === 0 ? ex : axis === 1 ? ey : ez;
    let mid = -1;
    if (extent > 1e-9) {
      binLo.fill(Infinity);
      binHi.fill(-Infinity);
      binN.fill(0);
      const scale = BINS / extent;
      for (let i = start; i < end; i++) {
        const t = idx[i] * 3;
        const bin = Math.min(BINS - 1, Math.floor((cen[t + axis] - cmin) * scale));
        binN[bin]++;
        for (let k = 0; k < 3; k++) {
          if (lo[t + k] < binLo[bin * 3 + k]) binLo[bin * 3 + k] = lo[t + k];
          if (hi[t + k] > binHi[bin * 3 + k]) binHi[bin * 3 + k] = hi[t + k];
        }
      }
      // Sweep from the left, then from the right, costing each plane.
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, cnt = 0;
      for (let b = 0; b < BINS - 1; b++) {
        x0 = Math.min(x0, binLo[b * 3]);
        y0 = Math.min(y0, binLo[b * 3 + 1]);
        z0 = Math.min(z0, binLo[b * 3 + 2]);
        x1 = Math.max(x1, binHi[b * 3]);
        y1 = Math.max(y1, binHi[b * 3 + 1]);
        z1 = Math.max(z1, binHi[b * 3 + 2]);
        cnt += binN[b];
        accArea[b] = cnt ? area(x0, y0, z0, x1, y1, z1) : 0;
        accN[b] = cnt;
      }
      x0 = y0 = z0 = Infinity;
      x1 = y1 = z1 = -Infinity;
      cnt = 0;
      let best = Infinity, bestPlane = -1;
      for (let b = BINS - 1; b > 0; b--) {
        x0 = Math.min(x0, binLo[b * 3]);
        y0 = Math.min(y0, binLo[b * 3 + 1]);
        z0 = Math.min(z0, binLo[b * 3 + 2]);
        x1 = Math.max(x1, binHi[b * 3]);
        y1 = Math.max(y1, binHi[b * 3 + 1]);
        z1 = Math.max(z1, binHi[b * 3 + 2]);
        cnt += binN[b];
        const left = accN[b - 1];
        if (!cnt || !left) continue;
        const cost = accArea[b - 1] * left + area(x0, y0, z0, x1, y1, z1) * cnt;
        if (cost < best) {
          best = cost;
          bestPlane = b;
        }
      }
      const parent = area(nLo[id * 3], nLo[id * 3 + 1], nLo[id * 3 + 2], nHi[id * 3], nHi[id * 3 + 1], nHi[id * 3 + 2]);
      // Traversal costs about one triangle test; a small node that would not
      // gain from a split stays a leaf.
      const leafCost = count;
      const splitCost = 1 + (parent > 0 ? best / parent : count);
      if (bestPlane > 0 && !(count <= MAX_LEAF && leafCost <= splitCost)) {
        let i = start, j = end - 1;
        while (i <= j) {
          const t = idx[i] * 3;
          const bin = Math.min(BINS - 1, Math.floor((cen[t + axis] - cmin) * scale));
          if (bin < bestPlane) i++;
          else {
            const tmp = idx[i];
            idx[i] = idx[j];
            idx[j] = tmp;
            j--;
          }
        }
        mid = i;
      }
    }
    if (mid <= start || mid >= end) {
      if (count <= MAX_LEAF) continue;
      // Degenerate (all centroids together): halve by position in the list.
      mid = (start + end) >> 1;
    }
    const left = makeNode(start, mid);
    const right = makeNode(mid, end);
    nLeft[id] = left;
    nRight[id] = right;
    work.push(right, depth + 1, left, depth + 1);
  }

  // Number the interior nodes depth first, so the left child tends to follow.
  const out = new Int32Array(nodes).fill(-1);
  let interior = 0;
  const order: number[] = [];
  const stack = [0];
  while (stack.length) {
    const id = stack.pop()!;
    if (nLeft[id] < 0) continue;
    out[id] = interior++;
    order.push(id);
    stack.push(nRight[id], nLeft[id]);
  }
  // A one-leaf scene still needs an interior root.
  const rootIsLeaf = nLeft[0] < 0;
  const nodeCount = rootIsLeaf ? 1 : interior;
  const nodeData = new Float32Array(Math.ceil((nodeCount * 4) / TEX_WIDTH) * TEX_WIDTH * 4);
  const writeChild = (o: number, child: number) => {
    nodeData.set([nLo[child * 3], nLo[child * 3 + 1], nLo[child * 3 + 2]], o);
    nodeData.set([nHi[child * 3], nHi[child * 3 + 1], nHi[child * 3 + 2]], o + 4);
    const leaf = nLeft[child] < 0;
    nodeData[o + 3] = leaf ? nStart[child] : out[child];
    nodeData[o + 7] = leaf ? nCount[child] : 0;
  };
  if (rootIsLeaf) {
    writeChild(0, 0);
    // An empty right child: a box no ray reaches.
    nodeData.set([1e30, 1e30, 1e30, 0, 1e30, 1e30, 1e30, 0], 8);
  } else {
    for (let k = 0; k < order.length; k++) {
      const id = order[k];
      writeChild(k * 16, nLeft[id]);
      writeChild(k * 16 + 8, nRight[id]);
    }
  }
  return { order: idx, nodeData, nodeCount };
}

/** Build the BVH and lay triangles and nodes out as texture rows.
 * positions: nine floats per triangle; albedo and emit: three each. */
export function packScene(positions: Float32Array, albedo: Float32Array, emit: Float32Array): PackedScene {
  const start = performance.now();
  const { order, nodeData, nodeCount } = buildBVH(positions);
  const tris = order.length;
  const triData = new Float32Array(Math.max(1, Math.ceil((tris * 4) / TEX_WIDTH)) * TEX_WIDTH * 4);
  for (let k = 0; k < tris; k++) {
    const i = order[k], o = k * 16, p = i * 9;
    const ax = positions[p], ay = positions[p + 1], az = positions[p + 2];
    triData[o] = ax;
    triData[o + 1] = ay;
    triData[o + 2] = az;
    triData[o + 4] = positions[p + 3] - ax;
    triData[o + 5] = positions[p + 4] - ay;
    triData[o + 6] = positions[p + 5] - az;
    triData[o + 8] = positions[p + 6] - ax;
    triData[o + 9] = positions[p + 7] - ay;
    triData[o + 10] = positions[p + 8] - az;
    triData[o + 3] = Math.min(albedo[i * 3], MAX_ALBEDO);
    triData[o + 7] = Math.min(albedo[i * 3 + 1], MAX_ALBEDO);
    triData[o + 11] = Math.min(albedo[i * 3 + 2], MAX_ALBEDO);
    triData[o + 12] = emit[i * 3];
    triData[o + 13] = emit[i * 3 + 1];
    triData[o + 14] = emit[i * 3 + 2];
  }
  return { triData, nodeData, triangles: tris, nodes: nodeCount, ms: performance.now() - start };
}
