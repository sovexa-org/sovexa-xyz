/** A light drizzle: streaks that fall around the walker and wrap when they
 * reach the ground, so the volume follows the camera at no cost. */
import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments } from "three";

const COUNT = 1400;
const RADIUS = 9;
const HEIGHT = 9;

export function drizzle() {
  const positions = new Float32Array(COUNT * 6);
  const seeds = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    seeds[i * 3] = (Math.random() * 2 - 1) * RADIUS;
    seeds[i * 3 + 1] = Math.random() * HEIGHT;
    seeds[i * 3 + 2] = (Math.random() * 2 - 1) * RADIUS;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ color: new Color(0.62, 0.68, 0.8), transparent: true, opacity: 0.22, depthWrite: false });
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  const speed = 7.5;
  const slant = 0.6;

  function update(dt: number, cx: number, cz: number): void {
    for (let i = 0; i < COUNT; i++) {
      let y = seeds[i * 3 + 1] - speed * dt;
      if (y < 0) y += HEIGHT;
      seeds[i * 3 + 1] = y;
      // Wrap the column around the camera so the drizzle never runs out.
      let x = seeds[i * 3], z = seeds[i * 3 + 2];
      const wx = cx + ((((x - cx) % (2 * RADIUS)) + 3 * RADIUS) % (2 * RADIUS)) - RADIUS;
      const wz = cz + ((((z - cz) % (2 * RADIUS)) + 3 * RADIUS) % (2 * RADIUS)) - RADIUS;
      x = wx;
      z = wz;
      const o = i * 6;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z;
      positions[o + 3] = x + slant * 0.04;
      positions[o + 4] = y + 0.32;
      positions[o + 5] = z;
    }
    geometry.attributes.position.needsUpdate = true;
  }

  return { lines, update };
}
