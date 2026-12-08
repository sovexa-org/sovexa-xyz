import {
  BufferGeometry,
  ExtrudeGeometry,
  Line,
  LineBasicMaterial,
  Shape,
  Vector3,
  type Object3D,
} from "three";

/** Builds the rounded-corner slab the reference uses for device bodies.
 *
 * The reference never draws a device panel as a plain box. It builds a
 * rectangle whose corners are rounded by a radius and extrudes it to a
 * shallow depth with a small bevel, which is why its panels read as solid
 * plates under the ASCII sampler rather than as bare boxes.
 *
 * @param width number full width of the slab
 * @param height number full height of the slab
 * @param radius number corner radius, clamped to keep the shape valid
 * @param depth number extrusion depth
 * @returns ExtrudeGeometry the rounded slab, centred on its own origin
 */
export function slabGeometry(
  width: number,
  height: number,
  radius = 0.13,
  depth = 0.15,
): ExtrudeGeometry {
  const left = -width / 2;
  const bottom = -height / 2;
  const corner = Math.max(0, Math.min(radius, width / 2, height / 2));
  const shape = new Shape();
  shape.moveTo(left + corner, bottom);
  shape.lineTo(left + width - corner, bottom);
  shape.quadraticCurveTo(left + width, bottom, left + width, bottom + corner);
  shape.lineTo(left + width, bottom + height - corner);
  shape.quadraticCurveTo(left + width, bottom + height, left + width - corner, bottom + height);
  shape.lineTo(left + corner, bottom + height);
  shape.quadraticCurveTo(left, bottom + height, left, bottom + height - corner);
  shape.lineTo(left, bottom + corner);
  shape.quadraticCurveTo(left, bottom, left + corner, bottom);
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 1,
    bevelSize: 0.035,
    bevelThickness: 0.035,
    steps: 1,
    curveSegments: 7,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** Builds a stroked polyline through a list of points.
 *
 * The reference draws cable runs, laptop key rows, screen text rows and the
 * ground line as lines rather than as thin solids. A line covers a whole cell
 * it crosses, where a thin solid of the same span covers far less once the
 * ASCII sampler downsamples the frame.
 *
 * @param points Array<[number, number, number]> polyline vertices
 * @param tone number 0-1 greyscale tone for the stroke
 * @returns Line the stroked line, ready to add to a group
 */
export function strokeLine(
  points: Array<[number, number, number]>,
  tone: number,
): Line {
  const geometry = new BufferGeometry().setFromPoints(
    points.map(([x, y, z]) => new Vector3(x, y, z)),
  );
  const channel = Math.round(Math.max(0, Math.min(1, tone)) * 255);
  const color = (channel << 16) | (channel << 8) | channel;
  return new Line(geometry, new LineBasicMaterial({ color }));
}

/** Adds a polyline to a parent without disposing the shared tone material.
 * @param parent Object3D receiving the line
 * @param points Array<[number, number, number]> polyline vertices
 * @param tone number 0-1 greyscale tone for the stroke
 * @returns Line the added line
 */
export function addLine(
  parent: Object3D,
  points: Array<[number, number, number]>,
  tone: number,
): Line {
  const line = strokeLine(points, tone);
  parent.add(line);
  return line;
}
