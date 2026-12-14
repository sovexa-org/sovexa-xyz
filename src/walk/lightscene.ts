/** The static street as the light tracer (gpt.ts) sees it: one world-space
 * triangle soup with a per-triangle albedo and emission, and the lamps,
 * spotlights and area lights. Read once at load, before the light and
 * detail budgets change what is visible. */
import { Color, Quaternion, Vector3, type BufferGeometry, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type PointLight, type RectAreaLight, type SpotLight, type Texture } from "three";

/** One average colour per texture, sampled through a 1x1 canvas. */
const averages = new WeakMap<CanvasImageSource, Color>();
const white = new Color(1, 1, 1);
let sampler: CanvasRenderingContext2D | undefined;
function averageColor(t: Texture | null | undefined): Color {
  // Maps generated on the GPU (surfaces.ts) carry their mean (linear RGB).
  const mean = t?.userData?.average as number[] | undefined;
  if (mean) return new Color(mean[0], mean[1], mean[2]);
  const image = t?.image as CanvasImageSource | undefined;
  if (!image || !(image instanceof HTMLImageElement || image instanceof HTMLCanvasElement || image instanceof ImageBitmap)) return white;
  const hit = averages.get(image);
  if (hit) return hit;
  if (!sampler) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    sampler = c.getContext("2d", { willReadFrequently: true })!;
  }
  // Transparent decals must not pick up the previous texture's colour.
  sampler.clearRect(0, 0, 1, 1);
  sampler.drawImage(image, 0, 0, 1, 1);
  const d = sampler.getImageData(0, 0, 1, 1).data;
  const col = new Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, "srgb");
  averages.set(image, col);
  return col;
}

function describe(material: Material): { albedo: Color; emit: Color } | null {
  const m = material as MeshStandardMaterial & { userData: { emit?: number[] } };
  if (m.userData?.emit) return { albedo: new Color(0, 0, 0), emit: new Color().fromArray(m.userData.emit) };
  if (m.transparent && m.opacity < 0.6) return null;
  const albedo = m.color ? m.color.clone() : new Color(0.5, 0.5, 0.5);
  albedo.multiply(averageColor(m.map));
  albedo.multiplyScalar(1 - 0.5 * (m.metalness ?? 0));
  const emit = new Color(0, 0, 0);
  if (m.emissive && m.emissiveIntensity > 0) emit.copy(m.emissive).multiplyScalar(m.emissiveIntensity).multiply(averageColor(m.emissiveMap));
  return { albedo, emit };
}

/** Flatten the scene into one world-space triangle soup with per-triangle
 * albedo and emission. Sub-centimetre triangles are dropped; instanced
 * meshes and the skipped subtrees are left out. */
export function collect(root: Object3D, skip: Set<Object3D>) {
  // Growable typed arrays: nine floats per triangle, three each for albedo
  // and emission.
  let positions = new Float32Array(9 * 65536), albedo = new Float32Array(3 * 65536), emit = new Float32Array(3 * 65536);
  let count = 0;
  const grow = () => {
    const more = (a: Float32Array) => {
      const b = new Float32Array(a.length * 2);
      b.set(a);
      return b;
    };
    positions = more(positions);
    albedo = more(albedo);
    emit = more(emit);
  };
  let world = new Float64Array(0);
  root.updateMatrixWorld(true);
  const walk = (o: Object3D) => {
    if (skip.has(o) || !o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !(mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) {
      const g = mesh.geometry as BufferGeometry;
      const pos = g.attributes.position;
      if (pos) {
        // Every vertex to world space once.
        if (world.length < pos.count * 3) world = new Float64Array(pos.count * 3);
        const e = mesh.matrixWorld.elements;
        for (let v = 0; v < pos.count; v++) {
          const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
          const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
          world[v * 3] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
          world[v * 3 + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
          world[v * 3 + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
        }
        const index = g.index;
        const n = index ? index.count : pos.count;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const groups = g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
        for (const group of groups) {
          const info = describe(mats[group.materialIndex ?? 0] ?? mats[0]);
          if (!info) continue;
          const emissive = info.emit.r + info.emit.g + info.emit.b > 0;
          const end = Math.min(n, group.start + group.count);
          for (let k = group.start; k + 2 < end; k += 3) {
            const i0 = (index ? index.getX(k) : k) * 3, i1 = (index ? index.getX(k + 1) : k + 1) * 3, i2 = (index ? index.getX(k + 2) : k + 2) * 3;
            const abx = world[i1] - world[i0], aby = world[i1 + 1] - world[i0 + 1], abz = world[i1 + 2] - world[i0 + 2];
            const acx = world[i2] - world[i0], acy = world[i2 + 1] - world[i0 + 1], acz = world[i2 + 2] - world[i0 + 2];
            const cx = aby * acz - abz * acy, cy = abz * acx - abx * acz, cz = abx * acy - aby * acx;
            if (cx * cx + cy * cy + cz * cz < (emissive ? 1e-9 : 4e-8)) continue;
            if (count * 9 >= positions.length) grow();
            const o9 = count * 9, o3 = count * 3;
            positions[o9] = world[i0];
            positions[o9 + 1] = world[i0 + 1];
            positions[o9 + 2] = world[i0 + 2];
            positions[o9 + 3] = world[i1];
            positions[o9 + 4] = world[i1 + 1];
            positions[o9 + 5] = world[i1 + 2];
            positions[o9 + 6] = world[i2];
            positions[o9 + 7] = world[i2 + 1];
            positions[o9 + 8] = world[i2 + 2];
            albedo[o3] = info.albedo.r;
            albedo[o3 + 1] = info.albedo.g;
            albedo[o3 + 2] = info.albedo.b;
            emit[o3] = info.emit.r;
            emit[o3 + 1] = info.emit.g;
            emit[o3 + 2] = info.emit.b;
            count++;
          }
        }
      }
    }
    for (const child of o.children) walk(child);
  };
  walk(root);
  return { positions: positions.slice(0, count * 9), albedo: albedo.slice(0, count * 3), emit: emit.slice(0, count * 3) };
}

/** Every visible point, spot and area light, four vectors each:
 * (position, kind) (colour × intensity, cutoff) (direction, decay)
 * (cos cone, cos penumbra, area, reach along z). */
export function gatherLights(root: Object3D): Float32Array {
  const out: number[] = [];
  const p = new Vector3(), t = new Vector3(), q = new Quaternion();
  root.traverse((o) => {
    if (!o.visible) return;
    const light = o as PointLight | SpotLight | RectAreaLight;
    if (!(light as PointLight).isLight) return;
    o.getWorldPosition(p);
    const r = light.color.r * light.intensity, g = light.color.g * light.intensity, b = light.color.b * light.intensity;
    // Fixtures further along the lane than this from a probe's slice are left
    // out of its rays (they reach neither it nor what its rays land on).
    const reach = (cutoff: number) => (cutoff > 0 ? cutoff : 14) + 4;
    if ((light as SpotLight).isSpotLight) {
      const s = light as SpotLight;
      s.target.updateMatrixWorld();
      s.target.getWorldPosition(t);
      t.sub(p).normalize();
      out.push(p.x, p.y, p.z, 1, r, g, b, s.distance, t.x, t.y, t.z, s.decay, Math.cos(s.angle), Math.cos(s.angle * (1 - s.penumbra)), 0, reach(s.distance));
    } else if ((light as PointLight).isPointLight) {
      const s = light as PointLight;
      out.push(p.x, p.y, p.z, 0, r, g, b, s.distance, 0, 0, 0, s.decay, 0, 0, 0, reach(s.distance));
    } else if ((light as RectAreaLight).isRectAreaLight) {
      const s = light as RectAreaLight;
      // Lights look down their -Z axis once aimed with lookAt.
      t.set(0, 0, -1).applyQuaternion(o.getWorldQuaternion(q));
      out.push(p.x, p.y, p.z, 2, r, g, b, 0, t.x, t.y, t.z, 2, 0, 0, s.width * s.height, reach(0));
    }
  });
  return new Float32Array(out);
}
