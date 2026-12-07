import {
  AmbientLight,
  Box3,
  BoxGeometry,
  CapsuleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Scene,
  SphereGeometry,
  type WebGLRenderer,
  WebGLRenderTarget,
  LinearFilter,
} from "three";
import type { ModeId } from "./content";

const WIRE_WHITE = 0xffffff;
const MID_GREY = 0x787878;

/** Builds and animates the three wireframe worlds rendered into the CRT.
 * All geometry lives in one scene whose groups are swapped on mode change,
 * and it renders through the compositor's own WebGL context so its texture
 * can be sampled by the ASCII projection pass.
 */
export class WorldScene {
  readonly scene = new Scene();
  readonly target: WebGLRenderTarget;
  private readonly groups: Record<ModeId, Group>;
  private readonly cloudBody: Group;
  private readonly appBars: Mesh[] = [];
  private readonly people: Group[] = [];
  private readonly cells: Mesh[] = [];
  private elapsed = 0;
  private rotationY = 0;
  private fade = 1;
  private pendingMode: ModeId | null = null;
  private swapAt = 0;
  mode: ModeId = "cloud";
  auto = true;
  reduced = false;

  /** Builds every world group up front so mode changes are visibility swaps.
   * @param width number render target width in pixels
   * @param height number render target height in pixels
   * @param reduced boolean whether motion should be frozen
   */
  constructor(width: number, height: number, reduced: boolean) {
    this.reduced = reduced;
    this.target = new WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
    });
    this.scene.add(new AmbientLight(0xffffff, 1.6));
    const key = new PointLight(0xffffff, 2.4);
    key.position.set(0, 2.6, 5.2);
    this.scene.add(key);
    const cloud = new Group();
    cloud.name = "Cloud computer, laptop and phone";
    this.cloudBody = new Group();
    this.buildCloud(cloud, this.cloudBody);
    const team = new Group();
    team.name = "Private team workspace";
    this.buildTeam(team);
    const apps = new Group();
    apps.name = "Production application and elastic serverless compute";
    this.buildApps(apps);
    this.groups = { cloud, team, apps };
    for (const group of Object.values(this.groups)) {
      group.visible = false;
      this.scene.add(group);
    }
    this.groups[this.mode].visible = true;
  }

  /** Adds a wireframe box to a parent group.
   * @param parent Group destination group
   * @param x number local x offset
   * @param y number local y offset
   * @param z number local z offset
   * @param w number box width
   * @param h number box height
   * @param d number box depth
   * @param solid boolean whether to fill the box instead of outlining it
   * @returns Mesh the created mesh
   */
  private box(
    parent: Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    solid = false,
  ): Mesh {
    const mesh = new Mesh(
      new BoxGeometry(w, h, d),
      new MeshBasicMaterial({ color: solid ? MID_GREY : WIRE_WHITE, wireframe: !solid }),
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /** Builds the cloud world: orbiting blobs, a laptop and a phone.
   * @param group Group destination group
   * @param body Group floating cloud body
   * @returns void
   */
  private buildCloud(group: Group, body: Group): void {
    const blobs: Array<[number, number, number]> = [
      [-0.66, 0, 0.5],
      [-0.24, 0.28, 0.68],
      [0.32, 0.18, 0.62],
      [0.73, -0.02, 0.43],
      [0.04, -0.16, 0.67],
    ];
    for (const [x, y, radius] of blobs) {
      const mesh = new Mesh(new SphereGeometry(radius, 12, 8), new MeshBasicMaterial({ color: WIRE_WHITE }));
      mesh.position.set(x, y, 0);
      body.add(mesh);
    }
    group.add(body);
    const laptop = new Group();
    laptop.position.set(-1.8, -0.9, 0);
    laptop.rotation.set(-0.08, 0, -0.08);
    this.box(laptop, 0, 0.48, 0.08, 1.35, 0.84, 0.02, true);
    this.box(laptop, 0, 0.48, 0, 1.58, 1.08, 0.12);
    this.box(laptop, 0, -0.12, 0.16, 1.9, 0.14, 1.1);
    this.box(laptop, 0, -0.04, 0.12, 1.25, 0.035, 0.5);
    group.add(laptop);
    const phone = new Group();
    phone.position.set(1.75, -0.62, 0.12);
    phone.rotation.z = -0.08;
    this.box(phone, 0, 0.02, 0.08, 0.48, 0.95, 0.02, true);
    this.box(phone, 0, 0, 0, 0.62, 1.25, 0.12);
    const dot = new Mesh(
      new SphereGeometry(0.035, 8, 6),
      new MeshBasicMaterial({ color: WIRE_WHITE }),
    );
    dot.position.set(0, -0.52, 0.09);
    phone.add(dot);
    group.add(phone);
    group.scale.setScalar(2.9);
  }

  /** Builds the team world: three avatars linked by a shared workspace rail.
   * @param group Group destination group
   * @returns void
   */
  private buildTeam(group: Group): void {
    for (let index = 0; index < 3; index += 1) {
      const person = new Group();
      person.position.x = [-1.65, 0, 1.65][index];
      const head = new Mesh(
        new SphereGeometry(0.42, 12, 9),
        new MeshBasicMaterial({ color: WIRE_WHITE, wireframe: true }),
      );
      head.position.y = 0.88;
      person.add(head);
      const torso = new Mesh(
        new CapsuleGeometry(0.46, 0.82, 5, 10),
        new MeshBasicMaterial({ color: WIRE_WHITE, wireframe: true }),
      );
      torso.position.y = -0.15;
      person.add(torso);
      this.people.push(person);
      group.add(person);
    }
    this.box(group, 0, -1.4, 0, 5.8, 0.08, 0.08);
    group.scale.setScalar(2.9);
  }

  /** Builds the apps world: stacked serverless layers over elastic compute cells.
   * @param group Group destination group
   * @returns void
   */
  private buildApps(group: Group): void {
    const frame = new Group();
    frame.position.set(0, 1.92, -0.45);
    for (let layer = 2; layer >= 0; layer -= 1) {
      this.box(frame, layer * 0.22, layer * 0.17, -layer * 0.43, 5.15, 3.15, 0.13, layer > 0);
    }
    this.box(frame, 0, 1.17, 0.11, 4.73, 0.36, 0.027);
    for (let bar = 0; bar < 4; bar += 1) {
      this.appBars.push(
        this.box(frame, -1.7 + bar * 0.49, -0.12, 0.14, 0.27, 0.72 + bar * 0.19, 0.04),
      );
    }
    for (let row = 0; row < 4; row += 1) {
      this.box(frame, 1.2, 0.55 - row * 0.4, 0.14, 1.45 - (row % 2) * 0.35, 0.12, 0.028);
    }
    this.box(frame, 1.1, -1.09, 0.14, 1.43, 0.3, 0.035);
    group.add(frame);
    group.scale.setScalar(2.9);
    for (let index = 0; index < 5; index += 1) {
      const cell = new Mesh(
        new SphereGeometry(0.32, 6, 5),
        new MeshBasicMaterial({ color: WIRE_WHITE, wireframe: true }),
      );
      cell.position.set(-2.65 + index * 1.31, -1.12, 1.43 + (index % 2) * 0.17);
      this.cells.push(cell);
      group.add(cell);
    }
    group.scale.setScalar(2.9);
  }

  /** Schedules a world swap with the reference's fade timing.
   * @param mode ModeId world to show next
   * @returns void
   */
  setMode(mode: ModeId): void {
    if (this.mode === mode && !this.pendingMode) return;
    this.pendingMode = mode;
    this.fade = 1;
    this.swapAt = performance.now();
    if (this.reduced) this.swap();
  }

  /** Applies a scheduled swap immediately.
   * @returns void
   */
  private swap(): void {
    if (!this.pendingMode) return;
    this.mode = this.pendingMode;
    this.pendingMode = null;
    for (const [id, group] of Object.entries(this.groups)) group.visible = id === this.mode;
    this.fade = 0;
  }

  /** Returns the camera back to its default framing.
   * @returns void
   */
  reset(): void {
    this.rotationY = 0.3;
  }

  /** Sets an explicit world rotation applied on top of auto rotation.
   * @param value number radians of user-driven orbit
   * @returns void
   */
  setRotation(value: number): void {
    this.rotationY = value;
  }

  /** Current user-visible world rotation.
   * @returns number radians
   */
  get rotation(): number {
    return this.rotationY;
  }

  /** Resizes the render target after a viewport or breakpoint change.
   * @param width number target width in pixels
   * @param height number target height in pixels
   * @returns void
   */
  resize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  }

  /** Reports the current fade amount the compositor multiplies visibility by.
   * @returns number 0-1 fade level
   */
  get fadeLevel(): number {
    return this.fade;
  }

  /** Advances animation and renders the world into its render target.
   * @param renderer WebGLRenderer shared with the CRT compositor
   * @param camera Camera used for the projection
   * @param now number animation-frame timestamp
   * @param delta number seconds since the previous frame
   * @returns void
   */
  draw(
    renderer: WebGLRenderer,
    camera: { position: { set(x: number, y: number, z: number): void }; lookAt(x: number, y: number, z: number): void },
    now: number,
    delta: number,
  ): void {
    if (this.pendingMode && now - this.swapAt > 210) this.swap();
    if (this.auto && !this.reduced) this.rotationY += delta * 0.16;
    this.elapsed += this.reduced ? 0 : delta;
    this.fade += (0 - this.fade) * (1 - Math.exp(-delta * 15));
    const time = this.elapsed;
    for (const group of Object.values(this.groups)) group.rotation.y = this.rotationY;
    const look = this.mode === "cloud" ? 1.4 : 1.05;
    const distance = 10.4;
    camera.position.set(
      Math.sin(this.rotationY * 0.18) * distance,
      Math.sin(0.22) * distance + look,
      Math.cos(0.22) * distance,
    );
    camera.lookAt(0, look, 0.25);
    this.cloudBody.position.y = 2.5 + Math.sin(time * 0.63) * 0.08;
    this.appBars.forEach((bar, index) => {
      bar.scale.y = 0.84 + Math.sin(time * 0.65 + index * 0.8) * 0.16;
    });
    this.people.forEach((person, index) => {
      person.position.y = (index === 2 ? -0.85 : 0.45) + Math.sin(time * 0.7 + index) * 0.06;
    });
    this.cells.forEach((cell, index) => {
      cell.scale.y = 0.7 + Math.pow((Math.sin(time * 1.7 - index * 1.25) + 1) * 0.5, 2) * 0.72;
    });
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, camera as never);
    renderer.setRenderTarget(previous);
  }

  /** Releases geometry and render target resources.
   * @returns void
   */
  dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
    });
    this.target.dispose();
  }

  /** Bounding box of the active world, used by probes to assert content exists.
   * @returns Box3 world-space bounds
   */
  bounds(): Box3 {
    return new Box3().setFromObject(this.groups[this.mode]);
  }
}
