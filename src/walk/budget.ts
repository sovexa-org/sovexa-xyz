/** Per-tier budgets for lights and small detail (quality.ts holds the numbers).
 *
 * Lights: three shades every fragment with every visible light, and a
 * RectAreaLight costs several point lights (two LTC lookups and a polygon
 * integral). The lower tiers keep only the nearest few area lights, fading
 * each by how close it is to dropping out of that set, so one hands over to
 * the next without a pop; and they drop the minor fill lights tagged
 * `userData.minor` (entrance bulbs, the gallery's specimen spots), whose
 * emissive fittings still glow. The number of visible lights of each type
 * stays fixed at a tier, so walking never recompiles a shader; only a tier
 * change does (see `lightCounts` to precompile it).
 *
 * Detail: small static meshes (crates, bottles, fittings) far from the eye
 * are skipped in the main view, and the floor reflection, which shows the
 * lane through a blurred, rippled mirror, gets only the large ones. */
import { Sphere, Vector3, type InstancedMesh, type Light, type Mesh, type Object3D, type RectAreaLight } from "three";

/** Metres over which an area light fades out before the next one takes its place. */
const HANDOVER = 4;

export class LightBudget {
  private readonly rects: RectAreaLight[] = [];
  private readonly minor: Light[] = [];
  /** Intensity each area light was given by its owner, and what we last wrote. */
  private readonly base: number[] = [];
  private readonly written: number[] = [];
  private readonly dist: number[] = [];
  private readonly order: number[] = [];
  private readonly v = new Vector3();
  private rectMax = Number.POSITIVE_INFINITY;

  constructor(root: Object3D) {
    root.traverse((o) => {
      const l = o as Light;
      if (!l.isLight) return;
      if ((l as RectAreaLight).isRectAreaLight) {
        this.rects.push(l as RectAreaLight);
        this.base.push(l.intensity);
        this.written.push(Number.NaN);
      } else if (l.userData.minor) this.minor.push(l);
    });
  }

  /** At most `rects` area lights; minor lights on or off. */
  configure(rects: number, minor: boolean): void {
    this.rectMax = Math.max(0, Math.floor(rects));
    for (const l of this.minor) l.visible = minor;
    if (this.rectMax >= this.rects.length) {
      // Everything on, at the owners' own intensities.
      this.rects.forEach((l, i) => {
        this.adopt(i);
        l.visible = true;
        l.intensity = this.base[i];
        this.written[i] = Number.NaN;
      });
    }
  }

  /** Visible area lights at the current budget (for precompiling a tier). */
  get rectCount(): number {
    return Math.min(this.rectMax, this.rects.length);
  }

  /** The owner may animate an area light's intensity: take that as its new base. */
  private adopt(i: number): void {
    const l = this.rects[i];
    if (l.intensity !== this.written[i]) this.base[i] = l.intensity;
  }

  /** Once a frame, after the lane's own update, before rendering. No allocation. */
  update(eye: Vector3): void {
    const n = this.rects.length;
    const k = this.rectMax;
    if (k >= n) return;
    const { dist, order } = this;
    for (let i = 0; i < n; i++) {
      this.adopt(i);
      dist[i] = this.rects[i].getWorldPosition(this.v).distanceTo(eye);
      // Insertion sort of indices by distance (n is ~10).
      let j = i;
      while (j > 0 && dist[order[j - 1]] > dist[i]) {
        order[j] = order[j - 1];
        j--;
      }
      order[j] = i;
    }
    const cut = dist[order[k]];
    for (let r = 0; r < n; r++) {
      const i = order[r];
      const l = this.rects[i];
      if (r < k) {
        l.visible = true;
        // Full well inside the set, zero where it would swap with the next.
        const w = Math.min(1, (cut - dist[i]) / HANDOVER);
        l.intensity = this.base[i] * w;
        this.written[i] = l.intensity;
      } else {
        l.visible = false;
        l.intensity = this.base[i];
        this.written[i] = l.intensity;
      }
    }
  }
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
