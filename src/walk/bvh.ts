/** The scene's triangles as the light tracer (gpt.ts) reads them: a BVH
 * built with binned SAH, flattened into rows of float vectors (storage
 * buffers there), and the triangles reordered into its leaves. Plain arrays only, so it also runs in a worker
 * (bvh.worker.ts) off the main thread. */

/** Rows are padded to this many vectors (a power of two). */
export const TEX_SHIFT = 11;
export const TEX_WIDTH = 1 << TEX_SHIFT;
/** Leaf size cap (every leaf holds 1 to 8 triangles: the count is packed
 * into three bits) and SAH bins. */
export const MAX_LEAF = 8;
const BINS = 16;
/** Past this depth nodes are halved without SAH until they fit in a leaf. */
const SAH_DEPTH = 40;
/** Albedo is clamped here, as the offline tracer did: no surface returns more. */
const MAX_ALBEDO = 0.84;
/** Packed indices must stay exact integers in a float. */
const EXACT = 1 << 24;

export interface PackedScene {
  /** Four vectors per triangle: (v0, albedo r) (e1, albedo g) (e2, albedo b) (emission, 0). */
  triData: Float32Array;
  /** Two vectors per node (see buildBVH). */
  nodeData: Float32Array;
  triangles: number;
  nodes: number;
  /** Deepest node and largest leaf, for the tracer's loop caps. */
  depth: number;
  ms: number;
}

/** A binned-SAH BVH over the triangles, flattened for a stackless walk
 * along skip links (a "threaded" BVH): every node, interior or leaf, is two
 * vectors, numbered depth first, so an interior node's first child follows
 * it:
 *
 *   (min, escape)  the node to visit when this one is missed or done: the
 *                  next node after its subtree in that order, -1 past the end
 *   (max, leaf)    0 for an interior node; a leaf:
 *                  -(1 + first triangle × 8 + count - 1)
 *
 * A ray that hits a box steps to the next node; one that misses (or has
 * finished a leaf) jumps to the escape. No stack, and every step is one box.
 * The triangles come back in leaf order. */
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
  let deepest = 0;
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
    if (depth > deepest) deepest = depth;
    if (count <= 1 || (depth >= SAH_DEPTH && count <= MAX_LEAF)) continue;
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
    if (extent > 1e-9 && depth < SAH_DEPTH) {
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

  // Number every node depth first, left child straight after its parent.
  const out = new Int32Array(nodes);
  const order: number[] = [];
  const stack = [0];
  while (stack.length) {
    const id = stack.pop()!;
    out[id] = order.length;
    order.push(id);
    if (nLeft[id] >= 0) stack.push(nRight[id], nLeft[id]);
  }
  const nodeCount = order.length;
  if (nodeCount >= EXACT || n * MAX_LEAF >= EXACT) throw new Error("bvh: scene too large to index");
  const nodeData = new Float32Array(Math.max(1, Math.ceil((nodeCount * 2) / TEX_WIDTH)) * TEX_WIDTH * 4);
  // A left child escapes to its sibling, a right child where its parent does.
  const escape = new Int32Array(nodeCount).fill(-1);
  for (let k = 0; k < nodeCount; k++) {
    const id = order[k], o = k * 8;
    nodeData[o] = nLo[id * 3];
    nodeData[o + 1] = nLo[id * 3 + 1];
    nodeData[o + 2] = nLo[id * 3 + 2];
    nodeData[o + 3] = escape[k];
    nodeData[o + 4] = nHi[id * 3];
    nodeData[o + 5] = nHi[id * 3 + 1];
    nodeData[o + 6] = nHi[id * 3 + 2];
    if (nLeft[id] >= 0) {
      const right = out[nRight[id]];
      escape[k + 1] = right;
      escape[right] = escape[k];
      nodeData[o + 7] = 0;
    } else nodeData[o + 7] = -(1 + nStart[id] * 8 + nCount[id] - 1);
  }
  return { order: idx, nodeData, nodeCount, deepest };
}

/** Build the BVH and lay triangles and nodes out as rows of vectors.
 * positions: nine floats per triangle; albedo and emit: three each. */
export function packScene(positions: Float32Array, albedo: Float32Array, emit: Float32Array): PackedScene {
  const start = performance.now();
  const { order, nodeData, nodeCount, deepest } = buildBVH(positions);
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
  return { triData, nodeData, triangles: tris, nodes: nodeCount, depth: deepest, ms: performance.now() - start };
}
