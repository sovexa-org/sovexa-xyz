import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Scene,
} from "three";
import { crown } from "./foliage";

export type Finish =
  | "paint"
  | "stone"
  | "brick"
  | "wood"
  | "metal"
  | "glass"
  | "glow"
  | "road"
  | "grass"
  | "water"
  | "roof"
  | "foliage";
type Batch = { geometry: BufferGeometry; finish: Finish; matrices: Matrix4[]; colors: Color[] };

// A unit pitched roof with its eaves on y=0. Hip roofs are rotated to run along X.
function roof(hip: boolean) {
  const l = hip ? -0.28 : -0.5;
  const a = [-0.5, 0, -0.5],
    b = [0.5, 0, -0.5],
    c = [0.5, 0, 0.5],
    d = [-0.5, 0, 0.5];
  const p = [0, 1, l],
    q = [0, 1, -l];
  const geo = new BufferGeometry();
  const vertices = [a, p, b, d, c, q, a, d, q, a, q, p, b, p, q, b, q, c, a, b, c, a, c, d];
  geo.setAttribute("position", new Float32BufferAttribute(vertices.flat(), 3));
  geo.computeVertexNormals();
  return geo;
}

export class Builder {
  private batches = new Map<string, Batch>();
  private shapes = {
    box: new BoxGeometry(),
    rod: new CylinderGeometry(1, 1, 1, 8),
    crown: crown(false),
    pine: crown(true),
    limb: new CylinderGeometry(0.61, 1, 1, 8),
    ball: new IcosahedronGeometry(1, 1),
    gable: roof(false),
    hip: roof(true),
  };
  private seed: number;
  constructor(
    private scene: Scene,
    seed: number,
  ) {
    this.seed = seed;
  }

  rand = () => (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  private add(
    shape: keyof typeof this.shapes,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    finish: Finish,
    rotation: Quaternion,
  ) {
    const key = shape + finish;
    let batch = this.batches.get(key);
    if (!batch) {
      batch = { geometry: this.shapes[shape], finish, matrices: [], colors: [] };
      this.batches.set(key, batch);
    }
    batch.matrices.push(new Matrix4().compose(new Vector3(x, y, z), rotation, new Vector3(w, h, d)));
    batch.colors.push(new Color(color));
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    finish: Finish = "paint",
    yaw = 0,
    pitch = 0,
    roll = 0,
  ) {
    this.add("box", x, y, z, w, h, d, color, finish, new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, "YXZ")));
  }

  gable(x: number, y: number, z: number, w: number, h: number, d: number, color: string, finish: Finish = "roof", yaw = 0) {
    this.add("gable", x, y, z, w, h, d, color, finish, new Quaternion().setFromEuler(new Euler(0, yaw, 0)));
  }

  hip(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    this.add("hip", x, y, z, d, h, w, color, "roof", new Quaternion().setFromEuler(new Euler(0, Math.PI / 2, 0)));
  }

  rod(x: number, y: number, z: number, u: number, v: number, t: number, r: number, color: string, finish: Finish = "metal") {
    const dir = new Vector3(u - x, v - y, t - z);
    const len = dir.length();
    if (len < 1e-6) return;
    this.add(
      "rod",
      (x + u) / 2,
      (y + v) / 2,
      (z + t) / 2,
      r,
      len,
      r,
      color,
      finish,
      new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize()),
    );
  }

  ball(x: number, y: number, z: number, w: number, h: number, d: number, color: string, finish: Finish = "paint") {
    if (finish === "grass" && w < 5) {
      // The same small branch mesh is shared by the entire canopy.
      this.add("crown", x, y, z, w, h, d, color, "foliage", new Quaternion().setFromEuler(new Euler(0, x + z, 0)));
      return;
    }
    this.add("ball", x, y, z, w, h, d, color, finish, new Quaternion());
  }

  light(x: number, y: number, z: number, color: string, intensity: number, distance: number) {
    const light = new PointLight(color, intensity, distance);
    light.position.set(x, y, z);
    this.scene.add(light);
  }

  sign(x: number, y: number, z: number, w: number, h: number, text: string, bg: string, fg: string, yaw = 0, caption?: string) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(512 * Math.min(1, w / h));
    canvas.height = Math.round(512 * Math.min(1, h / w));
    const ctx = canvas.getContext("2d")!;
    const { width, height } = canvas;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (caption) {
      // Print the keyline, lettering and enamel highlights in one texture.
      const rim = Math.min(width, height) * 0.045;
      ctx.strokeStyle = fg;
      ctx.lineWidth = rim * 0.35;
      ctx.strokeRect(rim, rim, width - 2 * rim, height - 2 * rim);
      ctx.font = `900 ${height * 0.48}px sans-serif`;
      ctx.fillText(text, width / 2, height * 0.394, width * 0.84);
      ctx.font = `bold ${height * 0.19}px sans-serif`;
      ctx.fillText(caption, width / 2, height * 0.761, width * 0.81);
      const sheen = ctx.createLinearGradient(0, 0, 0, height);
      sheen.addColorStop(0, "rgba(255,255,255,.22)");
      sheen.addColorStop(0.33, "rgba(255,255,255,0)");
      sheen.addColorStop(1, "rgba(12,6,3,.24)");
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, width, height);
    } else {
      const lines = h > w * 1.6 && !text.includes("\n") ? [...text] : text.split("\n");
      ctx.font = "bold " + Math.round((height * 0.75) / lines.length) + "px sans-serif";
      lines.forEach((s, i) => ctx.fillText(s, width / 2, (height * (i + 0.5)) / lines.length, width * 0.93));
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map, toneMapped: false }));
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    this.scene.add(mesh);
  }

  tree(x: number, z: number, h: number, kind: "leaf" | "pine" | "palm" = "leaf") {
    const palm = kind === "palm",
      pine = kind === "pine";
    const phase = x * 3.41 + z * 1.77;
    const bark = pine ? "#695949" : "#5b4939";
    const limb = (a: Vector3, b: Vector3, radius: number) => {
      const dir = b.clone().sub(a);
      const mid = a.clone().lerp(b, 0.5);
      this.add(
        "limb",
        mid.x,
        mid.y,
        mid.z,
        radius,
        dir.length(),
        radius,
        bark,
        "wood",
        new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize()),
      );
    };
    const trunk = new Vector3(x, -0.12, z);
    const fork = new Vector3(x + h * 0.017 * Math.sin(phase), h * (palm ? 0.78 : pine ? 0.16 : 0.33), z);
    const top = new Vector3(x, h * (palm ? 0.92 : pine ? 0.95 : 0.82), z + h * 0.021 * Math.cos(phase));
    limb(trunk, fork, h * 0.022);
    limb(fork, top, h * 0.014);
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4 + phase;
      const reach = h * (pine ? 0.13 - i * 0.01 : palm ? 0.22 : 0.06 + this.rand() * 0.15);
      const y = h * (palm ? 0.91 : (pine ? 0.28 : 0.52) + i * (pine ? 0.06 : 0.032));
      const u = x + Math.cos(angle) * reach,
        v = z + Math.sin(angle) * reach;
      const start = fork.clone().lerp(top, i / 13);
      const tip = new Vector3(u, y, v);
      const bend = start.clone().lerp(tip, 0.54);
      bend.y -= h * 0.025;
      limb(start, bend, h * 0.008);
      limb(bend, tip, h * 0.005);
      const r = h * (pine ? 0.145 - i * 0.007 : palm ? 0.085 : 0.154);
      const tint = new Color().setHSL(
        (pine ? 0.275 : 0.205) + this.rand() * 0.072,
        0.37,
        (pine ? 0.175 : 0.245) + this.rand() * 0.12,
      );
      this.add(
        pine ? "pine" : "crown",
        u,
        y,
        v,
        r,
        palm ? r * 0.38 : pine ? r * 0.68 : r * 1.04,
        r,
        "#" + tint.getHexString(),
        "foliage",
        new Quaternion().setFromEuler(new Euler(0, angle, 0)),
      );
    }
  }

  finishes() {
    return new Set(Array.from(this.batches.values(), (batch) => batch.finish));
  }

  finish(materials: Record<Finish, Material>) {
    for (const { geometry, finish, matrices, colors } of this.batches.values()) {
      const mesh = new InstancedMesh(geometry, materials[finish], matrices.length);
      matrices.forEach((matrix, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, colors[i]);
      });
      mesh.castShadow = !["glow", "glass", "water", "road"].includes(finish);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    this.batches.clear();
  }
}
