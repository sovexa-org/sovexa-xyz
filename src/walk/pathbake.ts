/** Offline diffuse light transport for the street, for probes.ts.
 *
 * Modelled on tokyo-platform's bake: rays leave every probe in an even
 * spread of directions, follow the real geometry through a BVH, and bounce
 * diffusely off surfaces with their average albedo. Where tokyo-platform's
 * station is lit by the sun, this lane is lit at night by its own fixtures,
 * so at every bounce the tracer adds the direct light of each nearby lamp,
 * spotlight and area light (with a shadow ray), plus whatever emissive sign,
 * lantern or window the ray strikes, plus the dusk sky where it escapes.
 *
 * Each ray's radiance is gathered into six cosine-weighted lobes, one per
 * axis direction (an ambient cube). It runs on the CPU, so it needs no GPU:
 * the BVH keeps each ray to a few microseconds.
 *
 * Loaded only by the ?bake page, so none of this ships to visitors. */
import {
  BufferGeometry,
  Color,
  DataTexture,
  DataUtils,
  DoubleSide,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  PointLight,
  Quaternion,
  Ray,
  RectAreaLight,
  SpotLight,
  Vector3,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from "three";
import { MeshBVH } from "three-mesh-bvh";
import { GRID, HALVES_PER_PROBE, PROBE_COUNT, lobeOffset, probePosition } from "./probes";

interface Emitter {
  kind: 0 | 1 | 2;
  pos: Vector3;
  color: Vector3;
  cutoff: number;
  decay: number;
  dir: Vector3;
  coneCos: number;
  penumbraCos: number;
  area: number;
}

export interface BakeOptions {
  rays: number;
  bounces: number;
  sky: { texture: DataTexture; turn: number; scale: number };
  skip: Object3D[];
  onProgress: (done: number, total: number) => void;
}

/** One average colour per texture, sampled through a 1x1 canvas. */
const averages = new Map<unknown, Color>();
function averageColor(t: Texture | null | undefined): Color {
  const white = new Color(1, 1, 1);
  const image = t?.image as CanvasImageSource | undefined;
  if (!image || !(image instanceof HTMLImageElement || image instanceof HTMLCanvasElement || image instanceof ImageBitmap)) return white;
  const hit = averages.get(image);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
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
 * albedo and emission. Sub-centimetre triangles are dropped. */
function collect(root: Object3D, skip: Set<Object3D>) {
  const positions: number[] = [];
  const albedo: number[] = [];
  const emit: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
  const world = new Matrix4();
  root.updateMatrixWorld(true);
  const walk = (o: Object3D) => {
    if (skip.has(o) || !o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && !(mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) {
      const g = mesh.geometry as BufferGeometry;
      const pos = g.attributes.position;
      if (pos) {
        world.copy(mesh.matrixWorld);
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
            const i0 = index ? index.getX(k) : k, i1 = index ? index.getX(k + 1) : k + 1, i2 = index ? index.getX(k + 2) : k + 2;
            a.fromBufferAttribute(pos, i0).applyMatrix4(world);
            b.fromBufferAttribute(pos, i1).applyMatrix4(world);
            c.fromBufferAttribute(pos, i2).applyMatrix4(world);
            const area2 = ab.subVectors(b, a).cross(ac.subVectors(c, a)).lengthSq();
            if (area2 < (emissive ? 1e-9 : 4e-8)) continue;
            positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
            albedo.push(info.albedo.r, info.albedo.g, info.albedo.b);
            emit.push(info.emit.r, info.emit.g, info.emit.b);
          }
        }
      }
    }
    for (const child of o.children) walk(child);
  };
  walk(root);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  return { geometry, albedo: new Float32Array(albedo), emit: new Float32Array(emit) };
}

function gatherLights(root: Object3D): Emitter[] {
  const out: Emitter[] = [];
  const p = new Vector3(), t = new Vector3();
  root.traverse((o) => {
    if (!o.visible) return;
    const light = o as PointLight | SpotLight | RectAreaLight;
    if (!(light as PointLight).isLight) return;
    o.getWorldPosition(p);
    const color = new Vector3(light.color.r, light.color.g, light.color.b).multiplyScalar(light.intensity);
    if ((light as SpotLight).isSpotLight) {
      const s = light as SpotLight;
      s.target.updateMatrixWorld();
      s.target.getWorldPosition(t);
      out.push({ kind: 1, pos: p.clone(), color, cutoff: s.distance, decay: s.decay, dir: t.clone().sub(p).normalize(), coneCos: Math.cos(s.angle), penumbraCos: Math.cos(s.angle * (1 - s.penumbra)), area: 0 });
    } else if ((light as PointLight).isPointLight) {
      const s = light as PointLight;
      out.push({ kind: 0, pos: p.clone(), color, cutoff: s.distance, decay: s.decay, dir: new Vector3(), coneCos: 0, penumbraCos: 0, area: 0 });
    } else if ((light as RectAreaLight).isRectAreaLight) {
      const s = light as RectAreaLight;
      // Lights look down their -Z axis once aimed with lookAt.
      const dir = new Vector3(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new Quaternion()));
      out.push({ kind: 2, pos: p.clone(), color, cutoff: 0, decay: 2, dir, coneCos: 0, penumbraCos: 0, area: s.width * s.height });
    }
  });
  return out;
}

/** Equirectangular sky lookup, matching three's equirectUv and the turn the
 * page applies to its background. */
function skySampler(texture: DataTexture, turn: number, scale: number) {
  const { data, width, height } = texture.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const half = data instanceof Uint16Array;
  const channels = data.length / (width * height);
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const value = (i: number) => (half ? DataUtils.fromHalfFloat(data[i]) : data[i]);
  return (dx: number, dy: number, dz: number, out: Vector3) => {
    const x = dx * cos - dz * sin, z = dx * sin + dz * cos;
    const u = Math.atan2(z, x) / (2 * Math.PI) + 0.5;
    const v = Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI + 0.5;
    const col = Math.min(width - 1, Math.floor(u * width));
    const row = Math.min(height - 1, Math.floor((texture.flipY ? 1 - v : v) * height));
    const i = (row * width + col) * channels;
    return out.set(value(i), value(i + 1), value(i + 2)).multiplyScalar(scale);
  };
}

const yield_ = () => new Promise<void>((r) => setTimeout(r, 0));

export async function pathBake(root: Object3D, options: BakeOptions): Promise<Uint16Array> {
  const skip = new Set(options.skip);
  const { geometry, albedo, emit } = collect(root, skip);
  const triangles = albedo.length / 3;
  const bvh = new MeshBVH(geometry, { targetLeafSize: 8 });
  const lights = gatherLights(root);
  const sky = skySampler(options.sky.texture, options.sky.turn, options.sky.scale);
  console.log(`baking ${PROBE_COUNT} probes against ${triangles} triangles and ${lights.length} lights`);

  // An even spiral of directions, rotated randomly per probe.
  const R = options.rays;
  const dirs = new Float32Array(R * 3);
  for (let i = 0; i < R; i++) {
    const y = 1 - ((i + 0.5) * 2) / R, r = Math.sqrt(1 - y * y), az = i * 2.39996323;
    dirs.set([Math.cos(az) * r, y, Math.sin(az) * r], i * 3);
  }

  let seed = 1234567;
  const rng = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };

  const ray = new Ray();
  const hitPos = new Vector3(), n = new Vector3(), toLight = new Vector3(), skyCol = new Vector3();
  const sum = new Vector3(), weight = new Vector3();
  const tri = new Vector3();
  const cast = (o: Vector3, d: Vector3, far = Infinity) => {
    ray.origin.copy(o);
    ray.direction.copy(d);
    return bvh.raycastFirst(ray, DoubleSide, 0, far);
  };

  /** Direct irradiance at a surface point from the nearby fixtures. */
  const direct = (p: Vector3, normal: Vector3, near: Emitter[], out: Vector3) => {
    out.set(0, 0, 0);
    for (const L of near) {
      toLight.subVectors(L.pos, p);
      const d = toLight.length();
      if (d < 1e-3) continue;
      if (L.cutoff > 0 && d >= L.cutoff) continue;
      toLight.divideScalar(d);
      const cosS = normal.dot(toLight);
      if (cosS <= 0) continue;
      let k: number;
      if (L.kind === 2) {
        const cosL = -toLight.dot(L.dir);
        if (cosL <= 0) continue;
        k = (L.area * cosL * cosS) / Math.max(d * d, L.area);
      } else {
        k = (cosS / Math.max(Math.pow(d, L.decay), 0.01)) * (L.cutoff > 0 ? Math.pow(Math.max(0, 1 - Math.pow(d / L.cutoff, 4)), 2) : 1);
        if (L.kind === 1) {
          const c = -toLight.dot(L.dir);
          const t = Math.min(1, Math.max(0, (c - L.coneCos) / (L.penumbraCos - L.coneCos)));
          k *= t * t * (3 - 2 * t);
        }
      }
      if (k < 1e-4) continue;
      if (cast(p, toLight, d - 0.03)) continue;
      out.x += L.color.x * k;
      out.y += L.color.y * k;
      out.z += L.color.z * k;
    }
    return out;
  };

  const lit = new Vector3(), dir = new Vector3(), pos = new Vector3();
  /** Radiance arriving at `origin` from direction `d0`, or null if the ray
   * starts inside geometry. */
  const trace = (origin: Vector3, d0: Vector3, near: Emitter[], out: Vector3): Vector3 | null => {
    sum.set(0, 0, 0);
    weight.set(1, 1, 1);
    pos.copy(origin);
    dir.copy(d0);
    for (let bounce = 0; bounce <= options.bounces; bounce++) {
      const hit = cast(pos, dir);
      if (!hit) {
        sky(dir.x, dir.y, dir.z, skyCol);
        sum.x += weight.x * skyCol.x;
        sum.y += weight.y * skyCol.y;
        sum.z += weight.z * skyCol.z;
        break;
      }
      n.copy(hit.face!.normal);
      const back = n.dot(dir) > 0;
      if (back) {
        if (bounce === 0 && hit.distance < 0.3) return null;
        n.negate();
      }
      hitPos.copy(hit.point).addScaledVector(n, 0.002);
      const t = Math.floor(hit.face!.a / 3);
      sum.x += weight.x * emit[t * 3];
      sum.y += weight.y * emit[t * 3 + 1];
      sum.z += weight.z * emit[t * 3 + 2];
      tri.set(Math.min(albedo[t * 3], 0.84), Math.min(albedo[t * 3 + 1], 0.84), Math.min(albedo[t * 3 + 2], 0.84));
      weight.multiply(tri);
      if (weight.x + weight.y + weight.z < 0.003) break;
      direct(hitPos, n, near, lit);
      sum.x += (weight.x * lit.x) / Math.PI;
      sum.y += (weight.y * lit.y) / Math.PI;
      sum.z += (weight.z * lit.z) / Math.PI;
      if (bounce === options.bounces) break;
      // Cosine-weighted next direction.
      const y = rng() * 2 - 1, phi = rng() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      dir.set(n.x + Math.cos(phi) * r, n.y + y, n.z + Math.sin(phi) * r).normalize();
      pos.copy(hitPos);
    }
    return out.copy(sum);
  };

  const data = new Uint16Array(PROBE_COUNT * HALVES_PER_PROBE);
  const probe = new Vector3(), d = new Vector3(), L = new Vector3();
  const lobes = new Float64Array(24);
  const start = performance.now();
  for (let iz = 0; iz < GRID.nz; iz++) {
    const z = GRID.z0 + iz * GRID.step;
    // Fixtures that can reach this slice of the lane (and the surfaces its
    // rays land on, a few metres either side).
    const near = lights.filter((l) => Math.abs(l.pos.z - z) < (l.cutoff > 0 ? l.cutoff : 14) + 4);
    for (let iy = 0; iy < GRID.ys.length; iy++) {
      for (let ix = 0; ix < GRID.nx; ix++) {
        probePosition(ix, iy, iz, probe);
        lobes.fill(0);
        const ca = rng() * Math.PI * 2, cc = Math.cos(ca), sc = Math.sin(ca);
        for (let s = 0; s < R; s++) {
          d.set(dirs[s * 3] * cc - dirs[s * 3 + 2] * sc, dirs[s * 3 + 1], dirs[s * 3] * sc + dirs[s * 3 + 2] * cc);
          if (!trace(probe, d, near, L)) continue;
          const comps = [d.x, d.y, d.z];
          for (let axis = 0; axis < 3; axis++) {
            const w = Math.abs(comps[axis]);
            const k = (axis * 2 + (comps[axis] < 0 ? 1 : 0)) * 4;
            lobes[k] += w * L.x;
            lobes[k + 1] += w * L.y;
            lobes[k + 2] += w * L.z;
            lobes[k + 3] += w;
          }
        }
        for (let lobe = 0; lobe < 6; lobe++) {
          const count = lobes[lobe * 4 + 3];
          const o = lobeOffset(ix, iy, iz, lobe);
          for (let j = 0; j < 3; j++) {
            const v = count > 0.5 ? lobes[lobe * 4 + j] / count : 0.01;
            data[o + j] = DataUtils.toHalfFloat(Math.min(v, 60000));
          }
          data[o + 3] = DataUtils.toHalfFloat(1);
        }
      }
    }
    options.onProgress(iz + 1, GRID.nz);
    if (iz === 0) console.log(`first slice took ${((performance.now() - start) / 1000).toFixed(1)}s`);
    await yield_();
  }
  geometry.dispose();
  return data;
}
