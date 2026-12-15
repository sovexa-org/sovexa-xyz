import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from "three";

// Keep botanical detail independent of the district stream. A change to
// leaf spacing should never relocate a streetlamp or reset a shop sign.
function sequence(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Two alpha-cut sprigs share the same draw and shadow texture. */
export function foliageMaterial() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const rand = sequence(9893);
  for (const pine of [false, true]) {
    ctx.save();
    ctx.translate(pine ? 768 : 256, 498);
    ctx.strokeStyle = "#82704f";
    ctx.lineCap = "round";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-8, -214, 0, -421);
    ctx.stroke();
    const count = pine ? 27 : 17;
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? -1 : 1;
      const t = i / count;
      const dx = side * (120 + rand() * 70) * Math.sqrt(1 - t);
      const dy = -70 - rand() * 56;
      const y = -28 - t * 302;
      ctx.lineWidth = pine ? 3 : 4;
      ctx.beginPath();
      ctx.moveTo(-3, y);
      ctx.lineTo(dx, y + dy);
      ctx.stroke();
      const n = pine ? 46 : 16;
      for (let j = 0; j < n; j++) {
        const f = j / n;
        const a = Math.atan2(dy, dx) + (j % 2 ? 1 : -1) * (0.48 + rand() * 0.87);
        const length = (pine ? 22 : 38) + rand() * 25;
        const width = length * (pine ? 0.07 : 0.25 + rand() * 0.2);
        const tone = 124 + rand() * 98 + 30 * f;
        ctx.save();
        ctx.translate(-3 + (dx + 3) * f, y + dy * f);
        ctx.rotate(a);
        ctx.fillStyle = `rgb(${tone},${tone},${tone * 0.91})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(length * 0.35, -width, length, 0);
        ctx.quadraticCurveTo(length * 0.42, width, 0, 0);
        ctx.fill();
        ctx.fillStyle = "rgba(40,45,22,.25)";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(length * 0.42, width, length, 0);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({
    map,
    vertexColors: true,
    roughness: 0.83,
    side: DoubleSide,
    alphaTest: 0.31,
  });
}

/** Bend each spray away from its branch. Smooth radial normals shade the
 * canopy as a volume instead of exposing the planes of the individual cards. */
export function crown(pine: boolean) {
  const vertices: number[] = [],
    colors: number[] = [],
    normals: number[] = [],
    uvs: number[] = [];
  const rand = sequence(231);
  const count = pine ? 34 : 51;
  for (let i = 0; i < count; i++) {
    const y = 2 * ((i + 0.5) / count) - 1;
    const phi = i * 2.4 + rand() * 0.24;
    const r = Math.sqrt(1 - y * y);
    const n = new Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r);
    const root = n.clone().multiplyScalar(0.05 + 0.26 * rand());
    const axis = new Vector3(-Math.sin(phi), 0, Math.cos(phi));
    const cross = new Vector3().crossVectors(n, axis);
    const angle = rand() * Math.PI;
    axis.multiplyScalar(Math.cos(angle)).addScaledVector(cross, Math.sin(angle));
    const length = 0.73 + rand() * 0.38;
    const width = length * (0.35 + rand() * 0.24);
    const tone = (1.45 + 0.56 * rand()) * (1 + 0.32 * y);
    for (const index of [0, 1, 2, 2, 1, 3]) {
      const u = index % 2,
        v = index >> 1;
      const p = root
        .clone()
        .addScaledVector(n, v * length)
        .addScaledVector(axis, (u * 2 - 1) * width);
      p.y += v * (pine ? -0.2 : 0.1);
      vertices.push(...p.toArray());
      normals.push(...p.normalize().toArray());
      const t = tone * (v ? 1.35 : 0.5);
      colors.push(t, t, t);
      uvs.push((Number(pine) + u * 0.99 + 0.005) * 0.5, v);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return g;
}
