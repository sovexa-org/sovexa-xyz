/** Per-tier budgets for lights and small detail (quality.ts holds the numbers).
 *
 * Lights: three shades every fragment with every visible light, and a
 * RectAreaLight costs several point lights (two LTC lookups and a polygon
 * integral). The lower tiers keep only the few area lights that matter most
 * from where the walker stands (nearest and ahead, weighted by their power).
 * The others get a stand-in: a plain spot light just behind the panel, aimed
 * out of it with a cone so wide it falls off much as a panel does, so far
 * shopfronts still throw light on the road and the pavement at their feet,
 * and the facade behind a panel stays all but dark. The
 * panel at the lane's end, facing down it, is always kept. Each light fades
 * as it nears the edge of its set, and one leaving the area set hands over to
 * its stand-in, so nothing pops. The minor fills tagged `userData.minor`
 * (entrance bulbs, the gallery's specimen spots) are dropped; their emissive
 * fittings still glow.
 *
 * The number of visible lights of each type stays fixed at a tier, so walking
 * never recompiles a shader; only a tier change does.
 *
 * Detail: small static meshes (crates, bottles, fittings) far from the eye
 * are skipped in the main view, and the floor reflection, which shows the
 * lane through a blurred, rippled mirror, gets only the large ones. */
import {
  Sphere,
  SpotLight,
  Vector3,
  type InstancedMesh,
  type Light,
  type Material,
  type Mesh,
  type MeshLambertMaterial,
  type MeshPhongMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type RectAreaLight,
} from "three";

/** Metres (weighted) over which a light fades out before the next takes its place. */
const HANDOVER = 4;
/** A light straight behind the walker counts as this many times further away
 * as one straight ahead: what it lights is mostly out of view. */
const BEHIND = 2;
/** Stand-in spot light: candela per nit and square metre of the panel it
 * replaces (a lambertian panel's on-axis intensity is exactly that), where it
 * sits along the panel's normal (negative: behind it), its range and its cone
 * (half-angle, radians).
 *
 * The cone is the whole front hemisphere with a full penumbra: three's spot
 * profile is then smoothstep(0, 1, cos θ), which carries exactly the flux of
 * a lambertian panel's cos θ (both integrate to π over the hemisphere). The
 * point sits half a metre behind the panel, inside the wall, so the pavement
 * at a door's foot sees it at about the angles it sees the panel's lower
 * half. Integrated for a 3.4 x 2.1 m shop door: ground irradiance 133% of
 * the panel's at 0.2 m out, 122% at 1 m, 91% at 2.5 m, about 80% beyond.
 * Further back would scorch less of what stands right in front of the panel
 * (frames, a lattice: 5x the panel's light there, 10x with the point 0.3 m
 * back) but light the facade round the door more (about 15% of the pool at
 * the door's edge here). The former stand-in (1.4 rad cone, 0.15 m in front,
 * gain 0.8) gave 0–15% in the first half metre: on the lower tiers the warm
 * strip along the pavement in front of a far shop door (the yakitori's, seen
 * down the lane) vanished. */
const STAND_IN_GAIN = 0.9;
const STAND_IN_OFFSET = -0.5;
const STAND_IN_RANGE = 12;
const STAND_IN_CONE = Math.PI / 2;
/** Panels whose normal is closer than this (cosine) to the lane's axis are kept. */
const ALONG = 0.7;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class LightBudget {
  private readonly rects: RectAreaLight[] = [];
  private readonly minor: Light[] = [];
  /** Intensity each area light was given by its owner, and what we last wrote. */
  private readonly base: number[] = [];
  private readonly written: number[] = [];
  /** Distance divided by relative brightness, so big panels count from further. */
  private readonly weight: number[] = [];
  private readonly eff: number[] = [];
  private readonly order: number[] = [];
  /** Where each panel's stand-in sits, and the pool of stand-ins. */
  private readonly spots: Vector3[] = [];
  private readonly aims: Vector3[] = [];
  private readonly pool: SpotLight[] = [];
  private readonly v = new Vector3();
  private rectMax = Number.POSITIVE_INFINITY;
  private standIns = 0;

  constructor(root: Object3D) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const l = o as Light;
      if (!l.isLight) return;
      if ((l as RectAreaLight).isRectAreaLight) {
        // A panel facing down the lane (the shop at its end) lights the road
        // the walker looks along from anywhere in it: always kept.
        if (Math.abs(l.getWorldDirection(this.v).z) < ALONG) this.rects.push(l as RectAreaLight);
      } else if (l.userData.minor) this.minor.push(l);
    });
    const power = this.rects.map((l) => Math.sqrt(l.intensity * l.width * l.height));
    const mean = power.reduce((a, b) => a + b, 0) / Math.max(1, power.length);
    this.rects.forEach((l, i) => {
      this.base.push(l.intensity);
      this.written.push(Number.NaN);
      this.weight.push(mean / Math.max(1e-3, power[i]));
      // A light faces down its -z. The stand-in sits on its axis (behind it).
      const forward = l.getWorldDirection(new Vector3()).negate();
      const at = l.getWorldPosition(new Vector3()).addScaledVector(forward, STAND_IN_OFFSET);
      this.spots.push(at);
      this.aims.push(at.clone().add(forward));
      const p = new SpotLight(l.color, 0, STAND_IN_RANGE, STAND_IN_CONE, 1, 2);
      p.visible = false;
      this.pool.push(p);
      root.add(p, p.target);
    });
  }

  /** At most `rects` area lights and `standIns` point stand-ins; minor fills on or off. */
  configure(rects: number, standIns: number, minor: boolean): void {
    const n = this.rects.length;
    this.rectMax = Math.min(n, Math.max(0, Math.floor(rects)));
    this.standIns = this.rectMax >= n ? 0 : Math.min(n, Math.max(0, Math.floor(standIns)));
    for (const l of this.minor) l.visible = minor;
    this.pool.forEach((p, i) => (p.visible = i < this.standIns));
    if (this.rectMax >= n) {
      // Everything on, at the owners' own intensities.
      this.rects.forEach((l, i) => {
        this.adopt(i);
        l.visible = true;
        l.intensity = this.base[i];
        this.written[i] = Number.NaN;
      });
    }
  }

  /** The owner may animate an area light's intensity: take that as its new base. */
  private adopt(i: number): void {
    const l = this.rects[i];
    if (l.intensity !== this.written[i]) this.base[i] = l.intensity;
  }

  private stand(slot: number, i: number, w: number): void {
    const p = this.pool[slot];
    const l = this.rects[i];
    p.position.copy(this.spots[i]);
    p.target.position.copy(this.aims[i]);
    p.target.updateMatrixWorld();
    p.color.copy(l.color);
    p.intensity = this.base[i] * l.width * l.height * STAND_IN_GAIN * w;
  }

  /** Once a frame, after the lane's own update, before rendering, with the
   * eye and its unit view direction. No allocation. */
  update(eye: Vector3, forward: Vector3): void {
    const n = this.rects.length;
    const k = this.rectMax;
    if (k >= n) return;
    const { eff, order } = this;
    for (let i = 0; i < n; i++) {
      this.adopt(i);
      const d = this.rects[i].getWorldPosition(this.v).sub(eye).length();
      const ahead = d > 1e-3 ? this.v.dot(forward) / d : 1;
      eff[i] = d * this.weight[i] * (1 + ((BEHIND - 1) * (1 - ahead)) / 2);
      // Insertion sort of indices (n is ~10).
      let j = i;
      while (j > 0 && eff[order[j - 1]] > eff[i]) {
        order[j] = order[j - 1];
        j--;
      }
      order[j] = i;
    }
    // Area lights: full well inside the set, zero where one would swap with
    // the next; what an area light loses on the way out, its stand-in takes.
    const cut = eff[order[k]];
    let slot = 0;
    for (let r = 0; r < k; r++) {
      const i = order[r];
      const l = this.rects[i];
      const a = clamp01((cut - eff[i]) / HANDOVER);
      l.visible = true;
      l.intensity = this.written[i] = this.base[i] * a;
      if (a < 1 && slot < this.standIns) this.stand(slot++, i, 1 - a);
    }
    // Then stand-ins for the next ones, the last fading against the first left out.
    let r = k;
    const first = slot;
    for (; r < n && slot < this.standIns; r++) this.stand(slot++, order[r], 1);
    const after = r < n ? eff[order[r]] : Number.POSITIVE_INFINITY;
    for (let s = first, q = k; s < slot; s++, q++) {
      const i = order[q];
      this.pool[s].intensity *= clamp01((after - eff[i]) / HANDOVER);
    }
    // Unused slots stay visible (the light count is part of every shader) but dark.
    for (; slot < this.standIns; slot++) this.pool[slot].intensity = 0;
    for (let q = k; q < n; q++) {
      const i = order[q];
      this.rects[i].visible = false;
      this.rects[i].intensity = this.written[i] = this.base[i];
    }
  }
}

/** Unlit, custom-shaded or emissive: it shows in the dark however small. */
function glows(material: Material): boolean {
  const m = material as MeshStandardMaterial;
  if (!m.isMeshStandardMaterial && !(material as MeshLambertMaterial).isMeshLambertMaterial && !(material as MeshPhongMaterial).isMeshPhongMaterial) return true;
  return !!m.emissiveMap || (m.emissiveIntensity > 0 && m.emissive.getHex() !== 0);
}

interface Detail {
  mesh: Mesh;
  centre: Vector3;
  radius: number;
}

export class DetailCull {
  private readonly items: Detail[] = [];
  private farSq = Number.POSITIVE_INFINITY;
  private nearRadius = 0;
  private frame = 0;
  private readonly sphere = new Sphere();

  /** Static meshes under `root` smaller than `maxRadius` (bounding sphere, metres). */
  constructor(root: Object3D, skip: readonly Object3D[], maxRadius: number) {
    const skipped = new Set<Object3D>();
    for (const s of skip) s.traverse((o) => skipped.add(o));
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as Mesh;
      // Instanced meshes spread their instances far beyond one geometry's bounds.
      if (!m.isMesh || (m as InstancedMesh).isInstancedMesh || skipped.has(m) || !m.visible || !m.geometry) return;
      // Anything that glows (lanterns, signs, lit windows) reads at any
      // distance and paints the wet road: never culled.
      if ((Array.isArray(m.material) ? m.material : [m.material]).some(glows)) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const s = this.sphere.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
      if (!(s.radius < maxRadius)) return;
      this.items.push({ mesh: m, centre: s.center.clone(), radius: s.radius });
    });
    this.items.sort((a, b) => a.radius - b.radius);
  }

  /** Meshes under `radius` metres, for the floor reflection to leave out. */
  smallerThan(radius: number): Mesh[] {
    return this.items.filter((d) => d.radius < radius).map((d) => d.mesh);
  }

  /** Hide meshes under `radius` farther than `far` metres from the eye. */
  configure(radius: number, far: number): void {
    this.nearRadius = radius;
    this.farSq = far * far;
    for (const d of this.items) d.mesh.visible = true;
    this.frame = 0;
  }

  /** Once a frame; re-sorts a slice of the list each time. No allocation. */
  update(eye: Vector3): void {
    if (!Number.isFinite(this.farSq)) return;
    const items = this.items;
    // Every item every 4 frames: under a centimetre of eye travel at walking pace.
    const step = 4;
    const phase = this.frame++ % step;
    for (let i = phase; i < items.length; i += step) {
      const d = items[i];
      if (d.radius >= this.nearRadius) break;
      // Bigger ones stay out to a little further, so the cut is not one ring.
      const r = 1 + d.radius / this.nearRadius;
      d.mesh.visible = d.centre.distanceToSquared(eye) < this.farSq * r * r;
    }
  }
}
