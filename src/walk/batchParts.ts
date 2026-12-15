import { BoxGeometry, BufferGeometry, CylinderGeometry, PlaneGeometry } from "three";

// These parts live only until mergeGeometries copies them into a batch. The index
// and UVs stay read-only. Each transform writes its own positions and normals.
const box = new BoxGeometry();
const plane = new PlaneGeometry();

function part(template: BufferGeometry, w: number, h: number, d: number): BufferGeometry {
  const position = template.attributes.position.clone();
  const p = position.array;
  for (let i = 0; i < p.length; i += 3) {
    p[i] *= w;
    p[i + 1] *= h;
    p[i + 2] *= d;
  }
  const g = new BufferGeometry();
  g.setIndex(template.index);
  g.setAttribute("position", position);
  g.setAttribute("normal", template.attributes.normal.clone());
  g.setAttribute("uv", template.attributes.uv);
  return g;
}

export function boxPart(w: number, h: number, d: number): BufferGeometry {
  return part(box, w, h, d);
}

export function planePart(w: number, h: number): BufferGeometry {
  return part(plane, w, h, 1);
}

// Railings and grilles repeat a radius with many lengths. Keep only the latest
// radius per topology and let Three round each ring to float32 at its real size.
const tubes = new Map<number, CylinderGeometry>();
const bars = new Map<number, CylinderGeometry>();

export function rodPart(radius: number, length: number, segments: number, open: boolean): BufferGeometry {
  const cache = open ? tubes : bars;
  let template = cache.get(segments);
  if (template?.parameters.radiusTop !== radius) {
    template = new CylinderGeometry(radius, radius, 1, segments, 1, open);
    cache.set(segments, template);
  }
  return part(template, 1, length, 1);
}
