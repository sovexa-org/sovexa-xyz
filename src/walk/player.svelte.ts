/** First-person walker: yaw/pitch look, WASD or a touch stick, and circle-vs-box
 * collision against the floor plan. No physics engine; the lab is flat and every
 * obstacle is an axis-aligned box, so pushing out on each axis is enough.
 *
 * On top of the body sits a "handheld" head: eased starts and stops, a stride
 * driven bob/sway/roll that fades with speed, slow breathing when standing, and
 * lightly smoothed look.
 *
 * Wiring (World.svelte, camera.rotation.order = "YXZ"):
 *
 *   camera.position.set(player.eyeX, player.eyeY, player.eyeZ);
 *   camera.rotation.set(player.viewPitch, player.viewYaw, player.roll);
 *
 * `x`, `z` stay the body centre used for collisions and lookups, `y` is the eye
 * height including the vertical bob and breathing (as before), and `yaw`/`pitch`
 * are the smoothed look angles. So the old
 * `camera.position.set(player.x, player.y, player.z); camera.rotation.set(player.pitch, player.yaw, 0)`
 * still works, just without the sideways sway, nod and roll. */
import { BOUNDS, EYE, START, type Box } from "./layout";

const RADIUS = 0.35;
/** A relaxed stroll, and an unhurried jog with Shift (m/s). */
const WALK = 1.8;
const RUN = 3.6;
/** Exponential rates (1/s): pick up speed over ~0.4 s, settle over ~0.3 s. */
const ACCEL = 5.5;
const DECEL = 7.5;
const LOOK = 0.0022;
const PITCH = Math.PI / 2 - 0.05;
/** Look smoothing rate: ~35 ms time constant, enough to take the edge off mouse steps. */
const LOOK_RATE = 28;
/** Head motion amplitudes at walking pace. */
const BOB = 0.02; // vertical, m
const SWAY = 0.01; // lateral, m
const ROLL = 0.0045; // rad (~0.26 deg); total roll is clamped to MAX_ROLL
const MAX_ROLL = 0.007; // rad (~0.4 deg)

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class Player {
  bounds = BOUNDS;
  x = START.x;
  z = START.z;
  y = EYE;
  /** Camera position including the stride's sideways sway (y matches `y`). */
  eyeX = START.x;
  eyeY = EYE;
  eyeZ = START.z;
  /** View angles including stride nod and breathing micro-rotation. */
  viewYaw = START.yaw;
  viewPitch = 0;
  /** Camera roll (rad), within ±0.4°. */
  roll = 0;
  /** Look targets driven by input; `yaw`/`pitch` ease toward them. */
  private aimYaw = START.yaw;
  private aimPitch = 0;
  private lookYaw = START.yaw;
  private lookPitch = 0;
  private vx = 0;
  private vz = 0;
  /** Stride phase: advances by π per footstep; bob is lowest at multiples of π. */
  private cycle = 0;
  /** 0 standing .. 1 walking .. ~1.3 running; scales all gait motion. */
  private weight = 0;
  private strafe = 0;
  private time = 0;
  private readonly keys = new Set<string>();
  /** Analog input from the touch stick, -1..1 on each axis. */
  stick = { x: 0, y: 0 };
  bob = $state(true);
  /** Called once per footfall while walking, at the bottom of the bob. */
  onStep: ((water: number) => void) | null = null;

  /** Smoothed view yaw. Assigning snaps the view (no easing). */
  get yaw(): number {
    return this.lookYaw;
  }
  set yaw(v: number) {
    this.aimYaw = this.lookYaw = this.viewYaw = v;
  }

  /** Smoothed view pitch. Assigning snaps the view (no easing). */
  get pitch(): number {
    return this.lookPitch;
  }
  set pitch(v: number) {
    this.aimPitch = this.lookPitch = this.viewPitch = v;
  }

  key(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  clearKeys(): void {
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
  }

  look(dx: number, dy: number, scale = 1): void {
    this.aimYaw -= dx * LOOK * scale;
    this.aimPitch = clamp(this.aimPitch - dy * LOOK * scale, -PITCH, PITCH);
  }

  update(dt: number, boxes: readonly Box[], footfall: (x: number, z: number) => number): void {
    this.time += dt;
    const t = this.time;

    // Look: ease toward the input target.
    const prevYaw = this.lookYaw;
    this.lookYaw = damp(this.lookYaw, this.aimYaw, LOOK_RATE, dt);
    this.lookPitch = damp(this.lookPitch, this.aimPitch, LOOK_RATE, dt);

    const k = this.keys;
    let fx = Number(k.has("KeyD") || k.has("ArrowRight")) - Number(k.has("KeyA") || k.has("ArrowLeft")) + this.stick.x;
    let fz = Number(k.has("KeyS") || k.has("ArrowDown")) - Number(k.has("KeyW") || k.has("ArrowUp")) - this.stick.y;
    const length = Math.hypot(fx, fz);
    if (length > 1) {
      fx /= length;
      fz /= length;
    }
    const running = k.has("ShiftLeft") || k.has("ShiftRight");
    const speed = running ? RUN : WALK;
    const sin = Math.sin(this.lookYaw), cos = Math.cos(this.lookYaw);
    // Rotate the input into world space around the camera's yaw.
    const tx = (fx * cos + fz * sin) * speed;
    const tz = (-fx * sin + fz * cos) * speed;
    const rate = length > 0.05 ? ACCEL : DECEL;
    const blend = 1 - Math.exp(-rate * dt);
    this.vx += (tx - this.vx) * blend;
    this.vz += (tz - this.vz) * blend;

    const px = this.x, pz = this.z;
    this.x += this.vx * dt;
    this.resolve("x", boxes);
    this.z += this.vz * dt;
    this.resolve("z", boxes);

    // Gait from distance actually covered, so pressing into a wall doesn't bob.
    const travelled = Math.hypot(this.x - px, this.z - pz);
    const moving = dt > 0 ? travelled / dt : 0;
    const stride = 0.63 + 0.09 * moving; // metres per step, longer when faster
    const before = Math.floor(this.cycle / Math.PI);
    this.cycle += (travelled * Math.PI) / stride;
    this.weight = damp(this.weight, clamp(moving / WALK, 0, 1.3), 8, dt);
    if (Math.floor(this.cycle / Math.PI) !== before && this.weight > 0.3) {
      // Place each shoe ahead along actual travel, including backward steps.
      const side = before % 2 ? 0.1 : -0.1;
      const reach = (stride * 0.28) / travelled;
      const water = footfall(this.x + side * cos + (this.x - px) * reach, this.z - side * sin + (this.z - pz) * reach);
      this.onStep?.(water);
    }
    this.strafe = damp(this.strafe, clamp(fx, -1, 1) * Math.min(1, moving / WALK), 6, dt);

    if (!this.bob) {
      this.y = this.eyeY = EYE;
      this.eyeX = this.x;
      this.eyeZ = this.z;
      this.viewYaw = this.lookYaw;
      this.viewPitch = this.lookPitch;
      this.roll = 0;
      return;
    }

    const w = this.weight;
    // Bob: two dips per stride cycle, lowest exactly when a foot lands (cycle = nπ).
    const dip = -Math.cos(this.cycle * 2);
    const shift = Math.sin(this.cycle); // weight moving over the left/right foot
    // Breathing fades out as the gait takes over.
    const rest = 1 - Math.min(1, w);
    const breath = Math.sin(t * 1.65) * (0.0025 + 0.0015 * rest);

    this.y = this.eyeY = EYE + w * (BOB * dip + 0.003 * Math.sin(this.cycle * 4)) + breath;
    const sway = w * SWAY * shift + 0.0015 * Math.sin(t * 0.9) * rest;
    // Sideways is the camera's local +x: (cos yaw, 0, -sin yaw).
    this.eyeX = this.x + cos * sway;
    this.eyeZ = this.z - sin * sway;

    this.viewPitch = this.lookPitch + w * 0.004 * dip + breath * 0.35 + 0.0006 * Math.sin(t * 0.53) * rest;
    this.viewYaw = this.lookYaw + w * 0.004 * shift + 0.0009 * Math.sin(t * 0.71) * rest;
    // Roll: lean into the stepping foot, a touch into strafes and fast turns.
    const turn = dt > 0 ? (this.lookYaw - prevYaw) / dt : 0;
    const target = -ROLL * w * shift - 0.003 * this.strafe + clamp(turn * 0.0015, -0.002, 0.002) + 0.0008 * Math.cos(t * 0.84);
    this.roll = damp(this.roll, clamp(target, -MAX_ROLL, MAX_ROLL), 12, dt);
  }

  private resolve(axis: "x" | "z", boxes: readonly Box[]): void {
    this.x = clamp(this.x, this.bounds.minX + RADIUS, this.bounds.maxX - RADIUS);
    this.z = clamp(this.z, this.bounds.minZ + RADIUS, this.bounds.maxZ - RADIUS);
    for (const b of boxes) {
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
