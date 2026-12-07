import {
  AmbientLight,
  BoxGeometry,
  CatmullRomCurve3,
  EdgesGeometry,
  ExtrudeGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Scene,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Camera,
  type WebGLRenderer,
  WebGLRenderTarget,
  LinearFilter,
} from "three";
import type { ModeId } from "./content";

/** Builds a grey solid whose faces read as flat ink and whose edges are drawn
 * brighter, which is what makes the ASCII projection resolve into a wireframe.
 * @param geometry BufferGeometry the shape to render
 * @param tone number 0-1 face tone fed into the density ramp
 * @param edge number 0-1 edge tone; 0 skips the edge overlay
 * @returns Group containing the face mesh and its edge lines
 */
function solid(geometry: BufferGeometry, tone = 0.24, edge = 0.62): Group {
  const group = new Group();
  const face = new MeshBasicMaterial({ color: grey(tone) });
  group.add(new Mesh(geometry, face));
  if (edge) {
    group.add(
      new LineSegments(new EdgesGeometry(geometry, 28), new LineBasicMaterial({ color: grey(edge) })),
    );
  }
  return group;
}

/** Maps a 0-1 tone to a greyscale hex colour the shader reads as luminance.
 * @param value number 0-1 tone
 * @returns number packed RGB colour
 */
function grey(value: number): number {
  const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
  return (channel << 16) | (channel << 8) | channel;
}

/** Builds and animates the three wireframe worlds rendered into the CRT.
 * Every group is built up front so mode changes are pure visibility swaps,
 * and the scene renders through the compositor's own WebGL context so its
 * texture can be sampled by the ASCII projection pass.
 */
export class WorldScene {
  readonly scene = new Scene();
  readonly target: WebGLRenderTarget;
  readonly groups: Record<ModeId, Group>;
  mode: ModeId = "cloud";
  auto = true;
  private readonly cloudBody: Group;
  private readonly cloudCore: Group;
  private readonly lid: Group;
  private readonly laptop: Group;
  private readonly appBars: Group[] = [];
  private readonly people: Group[] = [];
  private readonly cells: Group[] = [];
  private readonly cursors: Group[] = [];
  private readonly packets: Array<{ curve: CatmullRomCurve3; packet: Group; phase: number }> = [];
  private readonly reduced: boolean;
  private elapsed = 0;
  private rotationY = 0.3;
  private fade = 1;
  private pendingMode: ModeId | null = null;
  private swapAt = 0;

  /** Builds every world and adds them to the scene.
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
    this.scene.add(new AmbientLight(0xffffff, 2.2));
    const key = new PointLight(0xffffff, 2.6);
    key.position.set(0, 2.6, 5.2);
    this.scene.add(key);
    const cloud = new Group();
    cloud.name = "Cloud computer, closing laptop and phone";
    const built = this.buildCloud(cloud);
    this.cloudBody = built.body;
    this.cloudCore = built.core;
    this.laptop = built.laptop;
    this.lid = built.lid;
    const team = new Group();
    team.name = "Private team workspace";
    this.buildTeam(team);
    const apps = new Group();
    apps.name = "Production application and elastic serverless compute";
    this.buildApps(apps);
    this.groups = { cloud, team, apps };
    for (const [id, group] of Object.entries(this.groups)) {
      group.visible = id === this.mode;
      this.scene.add(group);
    }
  }

  /** Places a solid box inside a parent group.
   * @param parent Group destination
   * @param x number local x
   * @param y number local y
   * @param z number local z
   * @param w number width
   * @param h number height
   * @param d number depth
   * @param tone number face tone
   * @param edge number edge tone
   * @returns Group the placed solid
   */
  private box(
    parent: Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tone = 0.2,
    edge = 0.6,
  ): Group {
    const placed = solid(new BoxGeometry(w, h, d), tone, edge);
    placed.position.set(x, y, z);
    parent.add(placed);
    return placed;
  }

  /** Draws a tube along a control-point path plus a travelling packet.
   * @param parent Group destination
   * @param points Array<[number,number,number]> control points
   * @param phase number 0-1 offset along the path
   * @returns void
   */
  private link(parent: Group, points: Array<[number, number, number]>, phase = 0): void {
    const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
    parent.add(solid(new TubeGeometry(curve, 44, 0.34, 6, false), 0.18, 0));
    const packet = solid(new SphereGeometry(0.085, 10, 8), 0.95, 0);
    parent.add(packet);
    this.packets.push({ curve, packet, phase });
  }

  /** Builds the cloud world: an extruded cloud, a closing laptop and a phone.
   * @param group Group destination group
   * @returns the animated parts the draw loop drives
   */
  private buildCloud(group: Group): { body: Group; core: Group; laptop: Group; lid: Group } {
    const outline = new Shape();
    outline.moveTo(-1.8, 0);
    outline.bezierCurveTo(-3, 0, -3, 1.6, -1.75, 1.7);
    outline.bezierCurveTo(-1.9, 3.15, 0.6, 3.3, 0.9, 1.95);
    outline.bezierCurveTo(2.25, 2.6, 3.2, 0.35, 1.8, 0);
    outline.lineTo(-1.8, 0);
    const cloudGeometry = new ExtrudeGeometry(outline, {
      depth: 0.5,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.09,
      bevelThickness: 0.08,
      curveSegments: 14,
      steps: 1,
    });
    cloudGeometry.translate(0, -0.8, -0.25);
    const body = solid(cloudGeometry, 0.21, 0.78);
    body.position.set(0, 2.5, -0.75);
    group.add(body);
    const core = solid(new SphereGeometry(0.42, 20, 14), 0.7, 0.8);
    core.position.set(0, 2.6, -0.29);
    group.add(core);

    const laptop = new Group();
    laptop.position.set(-3, -1.05, 1.35);
    laptop.rotation.y = 0.1;
    group.add(laptop);
    this.box(laptop, 0, 0, 0, 3, 0.13, 1.85, 0.18, 0.76);
    this.box(laptop, 0, 0.083, 0.48, 0.65, 0.015, 0.33, 0.15, 0.43);
    for (let row = 0; row < 3; row += 1) {
      const line = solid(new SphereGeometry(0.34, 8, 6), 0.3, 0.5);
      line.scale.set(1, 0.02, 0.02);
      line.position.set(0, 0.085, -0.61 + row * 0.21);
      laptop.add(line);
    }
    const lid = new Group();
    lid.position.set(0, 0.06, -0.85);
    laptop.add(lid);
    const screen = solid(new SphereGeometry(0.1, 8, 6), 0.12, 0.85);
    screen.scale.set(15, 0.92, 0.5);
    screen.position.y = 0.94;
    lid.add(screen);
    this.box(lid, 0, 1, 0.087, 2.6, 1.45, 0.018, 0.065, 0.26);
    for (let row = 0; row < 3; row += 1) {
      const line = solid(new SphereGeometry(0.5, 8, 6), 0.3, 0.5);
      line.scale.set(1, 0.02, 0.02);
      line.position.set(-0.14, 0.63 + row * 0.28, 0.107);
      lid.add(line);
    }

    const phone = new Group();
    phone.position.set(3.1, 0.08, 1.1);
    phone.rotation.y = -0.12;
    phone.rotation.z = -0.075;
    group.add(phone);
    const shell = solid(new SphereGeometry(0.5, 8, 6), 0.19, 0.9);
    shell.scale.set(1.43, 2.65, 0.23);
    phone.add(shell);
    this.box(phone, 0, 0.06, 0.13, 1.15, 2.1, 0.022, 0.075, 0.38);
    this.box(phone, 0, 0.83, 0.16, 0.65, 0.15, 0.02, 0.6, 0);
    for (let row = 0; row < 3; row += 1) {
      this.box(phone, -0.05, 0.38 - row * 0.38, 0.16, 0.82 - row * 0.1, 0.1, 0.02, 0.4, 0);
    }
    this.box(phone, 0, -0.87, 0.16, 0.42, 0.09, 0.02, 0.72, 0);

    this.link(group, [
      [-2.1, 0.1, 0.7],
      [-2.5, 1, 0.2],
      [-1.1, 1.9, -0.5],
    ], 0);
    this.link(group, [
      [2.6, 0.4, 0.9],
      [2.2, 1.4, 0.4],
      [1, 2.1, -0.5],
    ], 0.4);
    return { body, core, laptop, lid };
  }

  /** Builds the team world: avatars round a shared rail with editing cursors.
   * @param group Group destination group
   * @returns void
   */
  private buildTeam(group: Group): void {
    this.people.push(this.avatar(group, -3.35, 0.45, 1.55));
    this.people.push(this.avatar(group, 3.35, 0.45, 1.55));
    this.people.push(this.avatar(group, 0, -0.85, 2.2));
    this.link(group, [
      [-3.2, 0.65, 1.3],
      [-2.7, 1.8, 0.55],
      [-1.8, 2.2, -0.4],
    ], 0.1);
    this.link(group, [
      [3.2, 0.65, 1.3],
      [2.7, 1.7, 0.55],
      [1.8, 2.2, -0.4],
    ], 0.5);
    this.link(group, [
      [0, -0.55, 1.9],
      [0.2, 0.2, 0.55],
      [0, 0.3, -0.4],
    ], 0.8);
    const board = new Group();
    board.position.set(2, 3.36, -0.34);
    this.box(board, 0, 0, 0, 0.83, 0.67, 0.23, 0.45, 0.82);
    const mic = solid(new SphereGeometry(0.27, 12, 8), 0.6, 0);
    mic.scale.set(1, 0.28, 1);
    mic.position.y = 0.33;
    board.add(mic);
    this.box(board, 0, -0.01, 0.15, 0.1, 0.24, 0.018, 0.04, 0);
    group.add(board);
    for (let index = 0; index < 2; index += 1) {
      const cursor = solid(new SphereGeometry(0.2, 6, 5), 0.9, 0);
      cursor.scale.set(0.3, 1.1, 0.3);
      cursor.position.z = 0.25;
      this.cursors.push(cursor);
      group.add(cursor);
    }
  }

  /** Builds one avatar: head, shoulders and a floor ring.
   * @param parent Group destination group
   * @param x number world x
   * @param y number world y
   * @param z number world z
   * @returns Group the avatar group
   */
  private avatar(parent: Group, x: number, y: number, z: number): Group {
    const person = new Group();
    person.position.set(x, y, z);
    person.add(solid(new SphereGeometry(0.32, 16, 12), 0.63, 0));
    const torso = solid(new SphereGeometry(1, 16, 10), 0.31, 0);
    torso.scale.set(0.6, 0.38, 0.28);
    torso.position.y = -0.58;
    person.add(torso);
    const ring: Array<[number, number, number]> = [];
    for (let index = 0; index < 44; index += 1) {
      const angle = (index / 44) * Math.PI * 2;
      ring.push([Math.cos(angle) * 0.86, -1.03, Math.sin(angle) * 0.54]);
    }
    const curve = new CatmullRomCurve3(ring.map(([px, py, pz]) => new Vector3(px, py, pz)), true);
    person.add(solid(new TubeGeometry(curve, 44, 0.29, 6, true), 0.2, 0.7));
    parent.add(person);
    return person;
  }

  /** Builds the apps world: stacked serverless layers over elastic compute.
   * @param group Group destination group
   * @returns void
   */
  private buildApps(group: Group): void {
    const frame = new Group();
    frame.position.set(0, 1.92, -0.45);
    group.add(frame);
    for (let layer = 2; layer >= 0; layer -= 1) {
      const slab = solid(new BoxGeometry(5.15, 3.15, 0.13), layer === 0 ? 0.1 : 0.07, layer === 0 ? 0.85 : 0.31);
      slab.position.set(layer * 0.22, layer * 0.17, -layer * 0.43);
      frame.add(slab);
    }
    this.box(frame, 0, 1.17, 0.11, 4.73, 0.36, 0.027, 0.22, 0);
    for (let index = 0; index < 3; index += 1) {
      this.box(frame, -2.07 + index * 0.28, 1.17, 0.14, 0.09, 0.09, 0.02, 0.65, 0);
    }
    for (let bar = 0; bar < 4; bar += 1) {
      const placed = this.box(
        frame,
        -1.7 + bar * 0.49,
        -0.12,
        0.14,
        0.27,
        0.72 + bar * 0.19,
        0.04,
        0.35 + bar * 0.09,
        0.31,
      );
      this.appBars.push(placed);
    }
    for (let row = 0; row < 4; row += 1) {
      this.box(frame, 1.2, 0.55 - row * 0.4, 0.14, 1.45 - (row % 2) * 0.35, 0.12, 0.028, 0.39, 0);
    }
    this.box(frame, 1.1, -1.09, 0.14, 1.43, 0.3, 0.035, 0.59, 0);
    for (let index = 0; index < 5; index += 1) {
      const cell = solid(new SphereGeometry(0.27, 6, 5), 0.27, 0.61);
      cell.position.set(-2.65 + index * 1.31, -1.12, 1.43 + (index % 2) * 0.17);
      this.cells.push(cell);
      group.add(cell);
      const x = cell.position.x;
      this.link(group, [
        [x, -0.85, cell.position.z],
        [x * 0.85, -0.2, 0.6],
        [x * 0.7, 0.5, -0.22],
      ], index * 0.19);
    }
    const ring: Array<[number, number, number]> = [];
    for (let index = 0; index < 64; index += 1) {
      const angle = (index / 64) * Math.PI * 2;
      ring.push([Math.cos(angle) * 3.9, -1.37, Math.sin(angle) * 1.3 + 0.8]);
    }
    const curve = new CatmullRomCurve3(ring.map(([px, py, pz]) => new Vector3(px, py, pz)), true);
    group.add(solid(new TubeGeometry(curve, 64, 0.15, 6, true), 0.2, 0.7));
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

  /** Returns the world to its default framing.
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

  /** Fade amount the compositor multiplies world visibility by.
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
  draw(renderer: WebGLRenderer, camera: Camera, now: number, delta: number): void {
    if (this.pendingMode && now - this.swapAt > 210) this.swap();
    if (this.auto && !this.reduced) this.rotationY += delta * 0.16;
    if (!this.reduced) this.elapsed += delta;
    this.fade += (0 - this.fade) * (1 - Math.exp(-delta * 15));
    const time = this.elapsed;
    for (const group of Object.values(this.groups)) group.rotation.y = this.rotationY;
    const look = this.mode === "cloud" ? 1.4 : 1.05;
    const yaw = 0.3;
    const pitch = 0.22;
    const distance = 13.2;
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      Math.sin(pitch) * distance + look,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    camera.lookAt(0, look, 0.25);
    this.cloudBody.position.y = 2.5 + Math.sin(time * 0.63) * 0.08;
    this.cloudCore.rotation.y = time * 0.7;
    this.cloudCore.rotation.z = time * 0.25;
    const cycle = (time % 12) / 12;
    const lidOpen = (1 - Math.cos(cycle * Math.PI * 2)) * 0.5;
    this.lid.rotation.x = 0.1 + Math.pow(lidOpen, 0.62) * 1.43;
    this.laptop.rotation.y = 0.1;
    this.cursors.forEach((cursor, index) => {
      cursor.position.x = Math.sin(time * 0.5 + index * 2.5) * 1.25;
      cursor.position.y = Math.cos(time * 0.62 + index * 2.2) * 0.54;
    });
    this.people.forEach((person, index) => {
      person.position.y = (index === 2 ? -0.85 : 0.45) + Math.sin(time * 0.7 + index) * 0.06;
    });
    this.appBars.forEach((bar, index) => {
      bar.scale.y = 0.84 + Math.sin(time * 0.65 + index * 0.8) * 0.16;
    });
    this.cells.forEach((cell, index) => {
      cell.scale.y = 0.7 + Math.pow((Math.sin(time * 1.7 - index * 1.25) + 1) * 0.5, 2) * 0.72;
    });
    for (const { curve, packet, phase } of this.packets) {
      packet.position.copy(curve.getPoint((time * 0.19 + phase) % 1));
      packet.rotation.y = time;
    }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(previous);
  }

  /** Releases geometry, materials and render target resources.
   * @returns void
   */
  dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof Mesh || object instanceof LineSegments) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
    });
    this.target.dispose();
  }
}
