/** First-person walker: yaw/pitch look, WASD or a touch stick, and circle-vs-box
 * collision against the floor plan. No physics engine; the lab is flat and every
 * obstacle is an axis-aligned box, so pushing out on each axis is enough. */
import { BOUNDS, EYE, START, colliders, type Box } from "./layout";

const RADIUS = 0.35;
const WALK = 3.2;
const RUN = 5.6;
const ACCEL = 12;
const LOOK = 0.0022;
const PITCH = Math.PI / 2 - 0.05;

export class Player {
  x = START.x;
  z = START.z;
  y = EYE;
  yaw = START.yaw;
  pitch = 0;
  private vx = 0;
  private vz = 0;
  private stride = 0;
  private readonly keys = new Set<string>();
  private readonly boxes: Box[] = colliders();
  /** Analog input from the touch stick, -1..1 on each axis. */
  stick = { x: 0, y: 0 };
  bob = $state(true);
  /** Called once per footfall while walking. */
  onStep: (() => void) | null = null;

  key(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  clearKeys(): void {
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
  }

  look(dx: number, dy: number, scale = 1): void {
    this.yaw -= dx * LOOK * scale;
    this.pitch = Math.max(-PITCH, Math.min(PITCH, this.pitch - dy * LOOK * scale));
  }

  update(dt: number): void {
    const k = this.keys;
    let fx = Number(k.has("KeyD") || k.has("ArrowRight")) - Number(k.has("KeyA") || k.has("ArrowLeft")) + this.stick.x;
    let fz = Number(k.has("KeyS") || k.has("ArrowDown")) - Number(k.has("KeyW") || k.has("ArrowUp")) - this.stick.y;
    const length = Math.hypot(fx, fz);
    if (length > 1) {
      fx /= length;
      fz /= length;
    }
    const speed = k.has("ShiftLeft") || k.has("ShiftRight") ? RUN : WALK;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // Rotate the input into world space around the camera's yaw.
    const tx = (fx * cos + fz * sin) * speed;
    const tz = (-fx * sin + fz * cos) * speed;
    const blend = 1 - Math.exp(-ACCEL * dt);
    this.vx += (tx - this.vx) * blend;
    this.vz += (tz - this.vz) * blend;

    this.x += this.vx * dt;
    this.resolve("x");
    this.z += this.vz * dt;
    this.resolve("z");

    const moving = Math.hypot(this.vx, this.vz);
    const before = Math.floor(this.stride);
    this.stride += moving * dt * 2.1;
    if (Math.floor(this.stride) !== before && moving > 0.8) this.onStep?.();
    const bob = this.bob ? Math.sin(this.stride * Math.PI) * 0.035 * Math.min(1, moving / WALK) : 0;
    this.y = EYE + bob;
  }

  private resolve(axis: "x" | "z"): void {
    this.x = Math.max(BOUNDS.minX + RADIUS, Math.min(BOUNDS.maxX - RADIUS, this.x));
    this.z = Math.max(BOUNDS.minZ + RADIUS, Math.min(BOUNDS.maxZ - RADIUS, this.z));
    for (const b of this.boxes) {
      const nx = Math.max(b.minX, Math.min(this.x, b.maxX));
      const nz = Math.max(b.minZ, Math.min(this.z, b.maxZ));
      const dx = this.x - nx, dz = this.z - nz;
      const d = Math.hypot(dx, dz);
      if (d >= RADIUS) continue;
      if (d > 0) {
        // Touching a face or corner from outside: push out along the contact normal.
        this.x = nx + (dx / d) * RADIUS;
        this.z = nz + (dz / d) * RADIUS;
      } else if (axis === "x") {
        // Centre got inside the box: back out along the axis that just moved.
        this.x = this.vx > 0 ? b.minX - RADIUS : b.maxX + RADIUS;
        this.vx = 0;
      } else {
        this.z = this.vz > 0 ? b.minZ - RADIUS : b.maxZ + RADIUS;
        this.vz = 0;
      }
    }
  }
}
