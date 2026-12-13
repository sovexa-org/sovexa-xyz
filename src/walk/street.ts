/** Builds the street as a plain three.js graph: the buildings and their
 * shopfronts, poles and wires, lanterns, vending machines, the gallery window,
 * the Sovexa shop and its two cabinets, and every light. World.svelte mounts
 * the result and drives `update` from Threlte's frame loop. */
import {
  Box3,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  type Light,
  PlaneGeometry,
  PointLight,
  RectAreaLight,
  SpotLight,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  Vector4,
  type Material,
  type Texture,
  type Scene,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { EMBLEM_CELLS } from "../lib/emblem";
import { tiled, type Assets, type ModelId } from "./assets";
import {
  BLOCKS,
  EDGES,
  GARLANDS,
  LOTS,
  POLES,
  SHOP_Z,
  SPECIMENS,
  STREET,
  TERMINALS,
  type Lot,
  type Terminal,
  PLANT_SPOTS,
} from "./layout";
import { floorReflection, reflective } from "./reflector";
import { drizzle } from "./rain";
import { drips, type DripEdge } from "./drips";
import { steam } from "./steam";
import { groundClutter } from "./clutter";
import { bicycle, menuBoard } from "./props";
import { weathered } from "./weathering";
import { roomWindow, tickInteriors } from "./interior";
import { lightBox, tickSigns } from "./signs";
import { Kit, acBracket, balcony, entrance, facadeMaterials, piers, rooftop, services, slidingWindow } from "./facade";
import { helix, sponge, trefoil } from "./specimens";
import {
  blockDecal,
  fascia,
  lanternSkin,
  marquee,
  norenCloth,
  placard,
  puddles,
  stencil,
  terminalScreen,
  vendingFront,
  verticalSign,
} from "./textures";

const FLOOR = 3;
const DEPTH = 9;
const ROAD_W = STREET.half * 2;
const ROAD_L = STREET.maxZ - STREET.minZ;
const ROAD_CZ = (STREET.maxZ + STREET.minZ) / 2;

export interface Street {
  root: Group;
  /** Objects to hide while baking light: the rain and the reflector. */
  transient: Object3D[];
  /** Lights whose glow shows in the misty air. */
  halos: Light[];
  /** The flat sky fill used when no baked light is available. */
  fill: HemisphereLight;
  screens: Map<Mesh, Terminal>;
  update(dt: number, px: number, pz: number, focused: Terminal | null): void;
}

function shadowed<T extends Object3D>(object: T, cast = true, receive = true): T {
  object.traverse((child) => {
    if ((child as Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
  return object;
}

/** A seeded random stream, so the street is the same on every visit. */
function stream(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

export function buildStreet(assets: Assets, scene: Scene): Street {
  RectAreaLightUniformsLib.init();
  scene.fog = new FogExp2("#2a3144", 0.016);
  const root = new Group();
  const halos: Light[] = [];
  const vents: Vector3[] = [];
  // Street-facing lips that water drips from, and the ledges that catch it
  // on the way down (flat boxes in world space; only x/z extent and max.y matter).
  const dripEdges: DripEdge[] = [];
  const catchers: Box3[] = [];
  const rand = stream(20261213);
  const animated: ((t: number, dt: number) => void)[] = [];

  /** A clone of a model, or of one named part of a kit, sat on the floor at its origin. */
  const model = (id: ModelId, part?: string): Group => {
    const source = part ? assets.models[id].getObjectByName(part) : assets.models[id];
    const holder = new Group();
    if (!source) return holder;
    const copy = source.clone(true);
    copy.position.set(0, 0, 0);
    copy.rotation.set(0, 0, 0);
    holder.add(copy);
    const box = new Box3().setFromObject(holder);
    const center = box.getCenter(new Vector3());
    copy.position.set(-center.x, -box.min.y, -center.z);
    return shadowed(holder);
  };

  /** Every root of a kit whose name starts with a prefix, kept in its kit layout. */
  const kitPreset = (id: ModelId, prefix: string, originX: number): Group => {
    const group = new Group();
    for (const child of assets.models[id].children) {
      if (!child.name.startsWith(prefix)) continue;
      const copy = child.clone(true);
      copy.position.x -= originX;
      group.add(copy);
    }
    return shadowed(group);
  };

  // ---- materials ---------------------------------------------------------
  const sf = assets.surfaces;
  const cache = new Map<string, Material>();
  const facadeMat = (lot: Lot, w: number, h: number): MeshStandardMaterial => {
    const key = `${lot.facade}|${lot.tint}|${w.toFixed(1)}|${h.toFixed(1)}`;
    const hit = cache.get(key);
    if (hit) return hit as MeshStandardMaterial;
    const set =
      lot.facade === "tiles" ? tiled(sf.rectangular_facade_tiles, w / 1.6, h / 1.6)
      : lot.facade === "cedar" ? tiled(sf.japanese_cedar_planks, w / 0.9, h / 1.8)
      : lot.facade === "iron" ? tiled(sf.corrugated_iron, w / 1.5, h / 1.5)
      : tiled(sf.grey_plaster_02, w / 3, h / 3);
    const m = new MeshStandardMaterial({
      ...set,
      color: lot.facade === "cedar" ? "#8c6c55" : lot.tint,
      roughness: 1,
      metalness: lot.facade === "iron" ? 0.6 : 0,
    });
    weathered(m, { floor: FLOOR, amount: lot.facade === "iron" ? 0.55 : lot.facade === "cedar" ? 0.6 : 0.9 });
    cache.set(key, m);
    return m;
  };
  const concrete = new MeshStandardMaterial({ ...tiled(sf.grey_plaster_02, 0.6, 0.2), color: "#9a9893", roughness: 0.9 });
  weathered(concrete, { floor: FLOOR, amount: 0.8 });
  const roofMat = new MeshStandardMaterial({ color: "#2a2b2e", roughness: 0.9 });
  const aluminium = new MeshStandardMaterial({ color: "#a9adb3", metalness: 0.9, roughness: 0.35 });
  const darkMetal = new MeshStandardMaterial({ color: "#1b1c1f", metalness: 0.6, roughness: 0.45 });
  const blackWire = new MeshStandardMaterial({ color: "#0c0c0d", roughness: 0.6 });
  const darkGlass = new MeshStandardMaterial({ color: "#0c1018", metalness: 0.2, roughness: 0.08, envMapIntensity: 1.6 });
  const pvc = new MeshStandardMaterial({ color: "#b8b9b4", roughness: 0.55 });
  const timber = new MeshStandardMaterial({ ...tiled(sf.japanese_cedar_planks, 0.3, 1), color: "#6b4a2e", roughness: 0.7 });
  const roofTile = new MeshStandardMaterial({ color: "#3a3d42", roughness: 0.5, metalness: 0.3 });
  const glass = new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.03, transparent: true, opacity: 0.1, envMapIntensity: 1.5, depthWrite: false });
  const paint = new MeshStandardMaterial({ color: "#e8e6dd", roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const chrome = new MeshPhysicalMaterial({ color: "#f2f2f4", metalness: 1, roughness: 0.07, clearcoat: 0.6 });
  const FM = facadeMaterials({ aluminium, concrete, darkMetal, pvc, blackWire });
  const emissive = (map: Texture, intensity = 1.6, color = "#ffffff") =>
    new MeshStandardMaterial({ color: "#000000", emissive: new Color(color), emissiveMap: map, emissiveIntensity: intensity, roughness: 0.4 });
  /** A backlit sign face: an emissive material patched as an acrylic light box or neon. */
  let signSeed = 0;
  const litSign = (map: Texture, intensity: number, size: [number, number], kind: "acrylic" | "neon" = "acrylic", flicker?: boolean) =>
    lightBox(emissive(map, intensity), { seed: 101 + 37 * signSeed++, kind, size, flicker });

  // ---- road --------------------------------------------------------------
  const roadMat = new MeshStandardMaterial({ ...tiled(sf.asphalt_02, ROAD_W / 3.2, ROAD_L / 3.2), color: "#6e6e72", roughness: 1 });
  const road = new Mesh(new PlaneGeometry(ROAD_W, ROAD_L), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.z = ROAD_CZ;
  road.receiveShadow = true;
  root.add(road);
  const reflector = floorReflection(ROAD_W, ROAD_L, 1024);
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, 0.0005, ROAD_CZ);
  root.add(reflector);
  const rainTime = { value: 0 };
  reflective(roadMat, reflector, 0.75, {
    time: rainTime,
    puddles: puddles(),
    rect: new Vector4(-STREET.half, STREET.minZ, ROAD_W, ROAD_L),
    damp: 0.45,
  });

  const flat = (mat: Material, w: number, d: number, x: number, z: number, y = 0.002, ry = 0) => {
    const m = new Mesh(new PlaneGeometry(w, d), mat);
    m.rotation.set(-Math.PI / 2, 0, ry);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  // White edge lines, the painted graph and its blocks.
  for (const x of [-2.45, 2.45]) flat(paint, 0.12, ROAD_L, x, ROAD_CZ);
  for (const edge of EDGES) {
    edge.points.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = edge.points[i];
      flat(paint, Math.abs(bx - ax) + 0.08, Math.abs(bz - az) + 0.08, (ax + bx) / 2, (az + bz) / 2, 0.0025);
    });
  }
  const decalMat = (map: Texture) =>
    new MeshStandardMaterial({ map, transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -3 });
  for (const b of BLOCKS) flat(decalMat(blockDecal(b.address, b.instruction)), 2.2, 0.82, b.x, b.z, 0.003);
  flat(decalMat(stencil("T")), 0.4, 0.4, -1.0, -39, 0.003);
  flat(decalMat(stencil("F")), 0.4, 0.4, 1.0, -39, 0.003);
  // 止まれ, stretched long the way road lettering is.
  {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 768;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ecebe4";
    ctx.font = '700 220px "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "IPAGothic", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ["止", "ま", "れ"].forEach((ch, i) => ctx.fillText(ch, 128, 128 + i * 256));
    const t = new CanvasTexture(c);
    t.needsUpdate = true;
    const m = flat(decalMat(t), 0.9, 2.7, 1.25, -28, 0.003);
    m.rotation.z = Math.PI;
  }
  // Gutters along the facades.
  const gutter = new MeshStandardMaterial({ ...tiled(sf.grey_plaster_02, 0.2, ROAD_L / 2), color: "#77797c", roughness: 0.8 });
  for (const s of [-1, 1]) {
    const g = new Mesh(new BoxGeometry(0.32, 0.04, ROAD_L), gutter);
    g.position.set(s * (STREET.half - 0.16), 0.02, ROAD_CZ);
    g.receiveShadow = true;
    root.add(g);
  }

  // ---- lights shared by everything ---------------------------------------
  const fill = new HemisphereLight("#6f82bd", "#221e1c", 0.16);
  root.add(fill);
  const rectLight = (color: string, intensity: number, w: number, h: number, pos: Vector3, look: Vector3) => {
    const l = new RectAreaLight(color, intensity, w, h);
    l.position.copy(pos);
    l.lookAt(look);
    root.add(l);
    return l;
  };

  // ---- buildings ---------------------------------------------------------
  const lanternGeo = (() => {
    const pts: Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new Vector2(Math.sin(t * Math.PI) * 0.5 + 0.06, t - 0.5));
    }
    return new LatheGeometry(pts, 28);
  })();
  const lantern = (text: string, scale: number, paper?: string) => {
    const g = new Group();
    const body = new Mesh(lanternGeo, emissive(lanternSkin(text, paper), 2.2));
    body.scale.set(scale, scale * 1.35, scale);
    g.add(body);
    for (const y of [-0.5, 0.5]) {
      const ring = new Mesh(new CylinderGeometry(0.075, 0.075, 0.05, 20), blackWire);
      ring.position.y = y * scale * 1.35;
      ring.scale.setScalar(scale / 0.42);
      g.add(ring);
    }
    return g;
  };

  for (const lot of LOTS) {
    const L = lot.from - lot.to;
    const zc = (lot.from + lot.to) / 2;
    const H = lot.floors * FLOOR + 0.5;
    const s = lot.side;
    const group = new Group();
    group.position.set(s * STREET.half, 0, zc);
    group.rotation.y = -s * Math.PI / 2;
    root.add(group);
    const local = (x: number, y: number, z: number) => group.localToWorld(new Vector3(x, y, z));
    /** A drip lip from x0 to x1 at height y, depth z (lot coordinates). */
    const lip = (x0: number, x1: number, y: number, z: number, rate: number, spacing = 0.3, regular = false) =>
      dripEdges.push({ a: local(x0, y, z), b: local(x1, y, z), rate, spacing, regular });
    /** A surface that catches falling drips, top at y. */
    const shelf = (x0: number, x1: number, z0: number, z1: number, y: number) =>
      catchers.push(new Box3().setFromPoints([local(x0, y, z0), local(x1, y, z1)]));
    /** The front lip of a window hood (facade.ts slidingWindow) and its top. */
    const hoodDrips = (x: number, y: number, w: number, h: number, surround: boolean) => {
      const top = y + h / 2 + (surround ? 0.26 : 0.18);
      lip(x - w / 2 - 0.22, x + w / 2 + 0.22, top - 0.075, 0.42, 0.55);
      shelf(x - w / 2 - 0.25, x + w / 2 + 0.25, 0, 0.44, top + 0.035);
    };

    // The volume: facade material on the street face, plain on the rest.
    const front = facadeMat(lot, L, H);
    const side = facadeMat(lot, DEPTH, H);
    const body = new Mesh(new BoxGeometry(L, H, DEPTH), [side, side, roofMat, roofMat, front, front]);
    body.position.set(0, H / 2, -DEPTH / 2);
    shadowed(body);
    group.add(body);

    // Parapet coping and a rooftop water tank on some.
    const coping = new Mesh(new BoxGeometry(L + 0.04, 0.1, 0.3), darkMetal);
    coping.position.set(0, H + 0.05, -0.12);
    group.add(shadowed(coping));
    if (rand() < 0.45) {
      const tank = new Mesh(new CylinderGeometry(0.6, 0.6, 1.3, 20), new MeshStandardMaterial({ color: "#b9b6ab", roughness: 0.6 }));
      tank.position.set((rand() - 0.5) * (L - 1.5), H + 1.05, -2.5 - rand() * 3);
      group.add(shadowed(tank));
      const stand = new Mesh(new BoxGeometry(1.2, 0.4, 1.2), darkMetal);
      stand.position.set(tank.position.x, H + 0.2, tank.position.z);
      group.add(shadowed(stand));
    }

    // A shallow ledge at each floor line.
    if (lot.facade !== "iron") {
      for (let f = 1; f < lot.floors; f++) {
        const ledge = new Mesh(new BoxGeometry(L, 0.12, 0.1), concrete);
        ledge.position.set(0, f * FLOOR - 0.02, 0.05);
        group.add(shadowed(ledge));
      }
    }

    // Downpipe at one edge.
    const pipe = new Mesh(new CylinderGeometry(0.05, 0.05, H), pvc);
    pipe.position.set(-L / 2 + 0.42, H / 2, 0.08);
    group.add(shadowed(pipe));

    // Upper floors: framed sliding windows, balconies, air-conditioner units.
    const kit = new Kit();
    const masonry = lot.facade !== "iron";
    if (masonry && lot.facade !== "cedar") piers(kit, FM, L, H);
    rooftop(kit, FM, L, H, rand);
    const count = Math.max(1, Math.floor((L - 0.6) / 1.9));
    for (let f = 1; f < lot.floors; f++) {
      const balc = lot.kind === "residential" && rand() < 0.6;
      if (balc) {
        balcony(kit, FM, L, f * FLOOR, count, rand);
        // The drip groove under the slab's front, the slab and the rail below.
        const bw = (L - 0.3) / 2;
        lip(-bw + 0.05, bw - 0.05, f * FLOOR - 0.055, 0.985, 1);
        shelf(-bw, bw, 0, 0.9, f * FLOOR + 0.16);
        shelf(-bw, bw, 0.9, 1.0, f * FLOOR + 1.145);
      }
      for (let i = 0; i < count; i++) {
        const x = -L / 2 + (L / count) * (i + 0.5);
        // Behind a balcony the opening is a full-height sliding door.
        const w = balc ? 1.5 : 1.2, h = balc ? 2.05 : 1.1;
        const y = balc ? f * FLOOR + 0.16 + h / 2 + 0.02 : f * FLOOR + 1.45;
        // A room behind the glass, or a dark window reflecting the street.
        const lit = roomWindow(Math.floor(rand() * 100000), w - 0.06, h - 0.06, balc ? 0.02 : y - h / 2 - f * FLOOR);
        const pane = new Mesh(new PlaneGeometry(w - 0.06, h - 0.06), lit ?? darkGlass);
        pane.position.set(x, y, 0.02);
        group.add(pane);
        const grille = !balc && (f === 1 ? rand() < 0.6 : rand() < 0.2);
        const hood = !balc && masonry && rand() < 0.45;
        slidingWindow(kit, FM, {
          x, y, w, h,
          surround: masonry && !balc,
          sill: !balc,
          grille,
          hood,
        });
        if (hood) hoodDrips(x, y, w, h, masonry && !balc);
        if (lit && rand() < 0.25) {
          const glow = new PointLight(rand() < 0.5 ? "#ffcf8a" : "#cfe3ff", 0.6, 4, 2);
          glow.position.copy(local(x, y, 0.6));
          root.add(glow);
        }
        if (balc && i === count - 1) {
          const ac = model("exterior_aircon_unit", "exterior_aircon_unit");
          ac.scale.setScalar(0.62);
          ac.position.set(x + w / 2 + 0.05 > L / 2 - 0.5 ? x - w / 2 - 0.3 : x + w / 2 + 0.35, f * FLOOR + 0.16, 0.45);
          group.add(ac);
        } else if (!balc && rand() < 0.35) {
          const ac = model("exterior_aircon_unit", rand() < 0.5 ? "exterior_aircon_unit" : "exterior_aircon_unit_rusted");
          ac.scale.setScalar(0.62);
          ac.position.set(x + (rand() - 0.5) * 0.4, f * FLOOR + 0.25, 0.3);
          group.add(ac);
          acBracket(kit, FM, ac.position.x, ac.position.y, 0.5, ac.position.x < 0 ? 1 : -1);
        }
      }
    }
    if (lot.kind === "residential") services(kit, FM, -L / 2 + 0.75, H, rand);

    // A slim projecting vertical sign, lit both sides.
    if (lot.sign && lot.kind !== "gallery") {
      const colors: Record<string, [string, string]> = {
        izakaya: ["#f4efe2", "#a3150f"],
        ramen: ["#c81d12", "#ffe14a"],
        kissa: ["#173a2b", "#f3e7c6"],
        yakitori: ["#f7f3ea", "#141414"],
        laundry: ["#1f5fd6", "#ffffff"],
        shutters: ["#2a0f3d", "#ff6bd5"],
      };
      const [bg, ink] = colors[lot.kind] ?? ["#1a1a1a", "#ffffff"];
      const tex = verticalSign(lot.sign, bg, ink);
      const h = Math.min(H - 3.4, Math.max(1.6, [...lot.sign].length * 0.55));
      const box = new Group();
      // The snack bars and tobacconists get neon; the rest are light boxes.
      const neon = !(lot.kind in colors) || lot.kind === "shutters";
      const mat = litSign(tex, 1.5, [0.5, h], neon ? "neon" : "acrylic", neon && lot.side === 1 && lot.sign === "スナック" ? true : undefined);
      for (const side2 of [-1, 1]) {
        const face = new Mesh(new PlaneGeometry(0.5, h), mat);
        face.position.x = side2 * 0.06;
        face.rotation.y = side2 * Math.PI / 2;
        box.add(face);
      }
      const frame = new Mesh(new BoxGeometry(0.1, h + 0.06, 0.54), darkMetal);
      box.add(frame);
      box.position.set(L / 2 - 0.35, 3.3 + h / 2, 0.45);
      group.add(box);
    }

    // ---- ground floor, by kind -------------------------------------------
    const doorLight = (color: string, intensity: number, w: number) =>
      rectLight(color, intensity, w, 2.1, local(0, 1.2, 0.08), local(0, 1.0, 3));

    if (lot.kind === "izakaya" || lot.kind === "yakitori" || lot.kind === "kissa" || lot.kind === "ramen") {
      const warm = lot.kind === "kissa" ? "#ffd59a" : "#ffb874";
      // Kitchen exhaust above the door.
      if (lot.kind === "ramen" || lot.kind === "yakitori") vents.push(local(-L / 2 + 0.5, 2.85, 0.35));
      // Sliding doors: frosted, lit from inside, behind a timber lattice.
      const interior = document.createElement("canvas");
      interior.width = 256;
      interior.height = 256;
      const ictx = interior.getContext("2d")!;
      const g = ictx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, "#ffe2b0");
      g.addColorStop(1, "#c77a35");
      ictx.fillStyle = g;
      ictx.fillRect(0, 0, 256, 256);
      ictx.fillStyle = "rgba(60,30,10,0.35)";
      for (let i = 0; i < 5; i++) ictx.fillRect(20 + i * 50, 120 + Math.random() * 40, 26, 136);
      const itex = new CanvasTexture(interior);
      itex.colorSpace = SRGBColorSpace;
      itex.needsUpdate = true;
      const doorW = Math.min(L - 1.2, 3.4);
      const door = new Mesh(new PlaneGeometry(doorW, 2.2), emissive(itex, 1.3));
      door.position.set(0, 1.1, 0.03);
      group.add(door);
      for (let x = -doorW / 2; x <= doorW / 2 + 0.001; x += 0.09) {
        const slat = new Mesh(new BoxGeometry(0.025, 2.2, 0.03), timber);
        slat.position.set(x, 1.1, 0.06);
        group.add(slat);
      }
      for (const y of [0.04, 2.22]) {
        const rail = new Mesh(new BoxGeometry(doorW + 0.1, 0.08, 0.08), timber);
        rail.position.set(0, y, 0.06);
        group.add(rail);
      }
      // Hisashi: a short tiled canopy over the entrance.
      const canopy = new Mesh(new BoxGeometry(L - 0.2, 0.05, 0.75), roofTile);
      canopy.position.set(0, 2.75, 0.36);
      canopy.rotation.x = 0.22;
      group.add(shadowed(canopy));
      // Its lower front edge: rain runs down the tile channels and drips
      // from their ends, so the points are regular and quick.
      lip(-(L - 0.2) / 2 + 0.08, (L - 0.2) / 2 - 0.08, 2.644, 0.72, 1.7, 0.26, true);
      shelf(-(L - 0.2) / 2, (L - 0.2) / 2, 0, 0.72, 2.76);
      // Noren across the door.
      const cloth = norenCloth(lot.sign ?? "", lot.kind === "ramen" ? "#7a1410" : "#1d2a4a");
      const panels = 4;
      for (let i = 0; i < panels; i++) {
        const pw = doorW / panels - 0.03;
        const geo = new PlaneGeometry(pw, 0.75);
        const uv = geo.attributes.uv;
        for (let v = 0; v < uv.count; v++) uv.setX(v, (i + uv.getX(v)) / panels);
        const p = new Mesh(geo, new MeshStandardMaterial({ map: cloth, roughness: 0.9, side: DoubleSide }));
        const pivot = new Group();
        pivot.position.set(-doorW / 2 + (doorW / panels) * (i + 0.5), 2.62, 0.16);
        p.position.y = -0.375;
        pivot.add(p);
        group.add(pivot);
        const phase = rand() * 6;
        animated.push((t) => (pivot.rotation.x = 0.04 * Math.sin(t * 1.3 + phase) + 0.02 * Math.sin(t * 3.1 + phase)));
      }
      // Fascia board.
      const sign = new Mesh(new PlaneGeometry(Math.min(L - 0.6, 3.2), 0.55), litSign(fascia(lot.sign ?? "", "#f2ede1", "#151515"), 1.2, [Math.min(L - 0.6, 3.2), 0.55]));
      sign.position.set(0, 3.25, 0.05);
      group.add(sign);
      // Red lanterns either side of the door for the drinking spots.
      if (lot.kind === "izakaya" || lot.kind === "yakitori") {
        for (const x of [-doorW / 2 - 0.35, doorW / 2 + 0.35]) {
          const l = lantern(lot.kind === "izakaya" ? "酒" : "焼鳥", 0.42);
          l.position.set(x, 2.15, 0.45);
          group.add(l);
          const phase = rand() * 6;
          animated.push((t) => (l.rotation.z = 0.03 * Math.sin(t * 0.9 + phase)));
        }
        const glow = new PointLight("#ff6a3a", 4, 7, 1.8);
        glow.position.copy(local(0, 2.1, 0.9));
        root.add(glow);
        halos.push(glow);
        const crates = model("plastic_crate_01");
        crates.position.set(L / 2 - 0.4, 0, 0.35);
        group.add(crates);
        const crates2 = model("plastic_crate_01");
        crates2.position.set(L / 2 - 0.4, 0.26, 0.35);
        crates2.rotation.y = 0.15;
        group.add(crates2);
      }
      doorLight(warm, lot.kind === "kissa" ? 5 : 6, doorW);
    } else if (lot.kind === "shutters") {
      const n = Math.max(1, Math.floor((L - 0.4) / 1.08));
      for (let i = 0; i < n; i++) {
        const sh = model("rollershutter_door", rand() < 0.35 ? "rollershutter_door_graffiti" : "rollershutter_door");
        sh.position.set(-((n - 1) * 1.08) / 2 + i * 1.08, 0, 0);
        group.add(sh);
      }
      if (lot.floors > 2) {
        const w = model("rollershutter_window_01", "rollershutter_window_01");
        w.position.set(-L / 2 + 1.4, FLOOR + 0.6, 0);
        group.add(w);
      }
      const bag = model("trashbag");
      bag.position.set(L / 2 - 0.5, 0, 0.45);
      bag.rotation.y = rand() * 3;
      group.add(bag);
      if (lot.sign) {
        const sign = new Mesh(new PlaneGeometry(Math.min(L - 0.6, 1.8), 0.34), litSign(fascia(lot.sign, "#ddd6c8", "#b4121a"), 0.6, [Math.min(L - 0.6, 1.8), 0.34]));
        sign.position.set(0, 2.75, 0.32);
        group.add(sign);
      }
    } else if (lot.kind === "vending") {
      const n = 3;
      const bodies = ["#d8dde3", "#1f4fa8", "#c4161c"];
      for (let i = 0; i < n; i++) {
        const vm = new Group();
        const color = bodies[(((i + Math.floor(zc)) % bodies.length) + bodies.length) % bodies.length];
        const shell = new Mesh(new RoundedBoxGeometry(1.0, 1.83, 0.72, 3, 0.03), new MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.3 }));
        shell.position.y = 0.915;
        vm.add(shadowed(shell));
        const face = new Mesh(new PlaneGeometry(0.94, 1.74), emissive(vendingFront(i + Math.floor(-zc * 7), color), 1.35));
        face.position.set(0, 0.93, 0.362);
        vm.add(face);
        const top = new Mesh(new BoxGeometry(1.0, 0.08, 0.74), darkMetal);
        top.position.y = 1.87;
        vm.add(top);
        vm.position.set(-1.05 + i * 1.05, 0, 0.42);
        group.add(vm);
      }
      rectLight("#eaf2ff", 7, 3.1, 1.6, local(0, 1.0, 0.82), local(0, 0.7, 4));
      const bin = model("metal_trash_can", "metal_trash_can");
      bin.scale.setScalar(0.8);
      bin.position.set(L / 2 - 0.25, 0, 0.35);
      group.add(bin);
    } else if (lot.kind === "laundry") {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 256;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#e9f1ff";
      ctx.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = "#c9d2de";
        ctx.fillRect(14 + i * 82, 90, 72, 150);
        ctx.fillStyle = "#3b4656";
        ctx.beginPath();
        ctx.arc(50 + i * 82, 150, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#9fb4cc";
        ctx.beginPath();
        ctx.arc(50 + i * 82, 150, 16, 0, Math.PI * 2);
        ctx.fill();
      }
      const t = new CanvasTexture(c);
      t.colorSpace = SRGBColorSpace;
      t.needsUpdate = true;
      const front2 = new Mesh(new PlaneGeometry(L - 1, 2.4), emissive(t, 1.5));
      front2.position.set(0, 1.25, 0.03);
      group.add(front2);
      const pane = new Mesh(new PlaneGeometry(L - 1, 2.4), glass);
      pane.position.set(0, 1.25, 0.06);
      group.add(pane);
      const sign = new Mesh(new PlaneGeometry(L - 1.2, 0.5), litSign(fascia("コインランドリー", "#1f5fd6", "#ffffff", "24H"), 1.4, [L - 1.2, 0.5]));
      sign.position.set(0, 2.85, 0.05);
      group.add(sign);
      rectLight("#e3eeff", 9, L - 1, 2.2, local(0, 1.25, 0.1), local(0, 1.0, 4));
    } else if (lot.kind === "gallery") {
      buildGallery(group, L, local);
      // The display case's top frame: a slow drip onto the plinth's ledge.
      const W2 = L - 1.4;
      lip(-W2 / 2, W2 / 2, 2.75, 0.97, 0.5);
      shelf(-W2 / 2 - 0.05, W2 / 2 + 0.05, 0, 0.975, 0.45);
    } else {
      // Residential entrance: portal and canopy, steel door, letterboxes,
      // and barred windows either side on the ground floor.
      const dx = L / 2 - 1.3;
      const { lamp, plate } = entrance(kit, FM, dx, `${Math.floor(1 + rand() * 9)}-${Math.floor(1 + rand() * 30)}`);
      // The portal's flat concrete canopy (facade.ts entrance).
      lip(dx - 0.92, dx + 0.92, 2.47, 0.99, 1.1);
      shelf(dx - 0.975, dx + 0.975, 0, 1.0, 2.71);
      group.add(plate);
      const bulb = new Mesh(new BoxGeometry(0.24, 0.06, 0.24), emissive(lanternSkin(" ", "#fff2d6"), 2.2));
      bulb.position.copy(lamp);
      group.add(bulb);
      for (let x = -L / 2 + 2.9; x < dx - 2.6; x += 2.1) {
        const pane = new Mesh(new PlaneGeometry(1.0, 0.8), darkGlass);
        pane.position.set(x, 1.6, 0.02);
        group.add(pane);
        slidingWindow(kit, FM, { x, y: 1.6, w: 1.06, h: 0.86, surround: lot.facade !== "iron", grille: true, hood: true });
        hoodDrips(x, 1.6, 1.06, 0.86, lot.facade !== "iron");
      }
      const glow = new PointLight("#ffe2b0", 1.4, 4, 2);
      glow.position.copy(local(dx, 2.3, 0.7));
      root.add(glow);
    }
    kit.into(group, new Set([FM.frosted, ...FM.cloth]));
  }

  // The specimens behind glass: a deep shop window with three lit plinths.
  function buildGallery(group: Group, L: number, local: (x: number, y: number, z: number) => Vector3): void {
    const W2 = L - 1.4, Hh = 2.3, Dd = 0.95, base = 0.45;
    const case_ = new Group();
    case_.position.set(0, 0, 0);
    group.add(case_);
    const plinthBase = new Mesh(new BoxGeometry(W2 + 0.1, base, Dd + 0.05), darkMetal);
    plinthBase.position.set(0, base / 2, Dd / 2);
    case_.add(shadowed(plinthBase));
    const back = new Mesh(new PlaneGeometry(W2, Hh), new MeshStandardMaterial({ color: "#e6e4de", roughness: 0.85 }));
    back.position.set(0, base + Hh / 2, 0.02);
    back.receiveShadow = true;
    case_.add(back);
    for (const [w, h, x, y, z] of [
      [W2 + 0.1, 0.12, 0, base + Hh + 0.06, Dd / 2],
      [0.06, Hh, -W2 / 2, base + Hh / 2, Dd],
      [0.06, Hh, W2 / 2, base + Hh / 2, Dd],
    ]) {
      const bar = new Mesh(new BoxGeometry(w, h, w > 1 ? Dd + 0.05 : 0.06), darkMetal);
      bar.position.set(x, y, z);
      case_.add(shadowed(bar));
    }
    const front = new Mesh(new PlaneGeometry(W2, Hh), glass);
    front.position.set(0, base + Hh / 2, Dd);
    case_.add(front);
    const header = new Mesh(new PlaneGeometry(W2 * 0.7, 0.42), litSign(fascia("SOVEXA 展示室", "#0b0b0d", "#f4f4f8", "SPECIMENS"), 1.4, [W2 * 0.7, 0.42]));
    header.position.set(0, base + Hh + 0.42, 0.04);
    group.add(header);

    SPECIMENS.forEach((sp, i) => {
      const x = (i - 1) * (W2 / 3);
      const stand = new Mesh(new BoxGeometry(0.42, 0.55, 0.42), new MeshStandardMaterial({ color: "#f4f3ef", roughness: 0.5 }));
      stand.position.set(x, base + 0.275, Dd / 2);
      case_.add(shadowed(stand));
      let mesh: Object3D;
      if (sp.id === "trefoil") {
        mesh = new Mesh(trefoil(), chrome);
        mesh.scale.setScalar(0.27);
      } else if (sp.id === "sponge") {
        mesh = sponge(chrome, 0.42);
      } else {
        mesh = new Mesh(helix(), chrome);
        mesh.scale.setScalar(0.17);
      }
      shadowed(mesh);
      mesh.position.set(x, base + 1.05, Dd / 2);
      case_.add(mesh);
      const rate = sp.id === "helix" ? new Vector3(0.4, 0, 0) : sp.id === "trefoil" ? new Vector3(0.12, 0.3, 0) : new Vector3(0, 0.25, 0);
      animated.push((_t, dt) => {
        mesh.rotation.x += rate.x * dt;
        mesh.rotation.y += rate.y * dt;
      });
      const label = new Mesh(new PlaneGeometry(0.34, 0.17), new MeshStandardMaterial({ map: placard(`SPECIMEN 0${i + 1}`, sp.title, sp.note), roughness: 0.35 }));
      label.position.set(x, base + 0.42, Dd / 2 + 0.211);
      case_.add(label);
      const light = new SpotLight("#fff1dc", 9, 3, 0.55, 0.6, 1.5);
      light.position.copy(local(x, base + Hh - 0.05, Dd * 0.75));
      light.target.position.copy(local(x, base + 0.9, Dd / 2));
      light.castShadow = i === 1;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.0005;
      root.add(light, light.target);
    });
    rectLight("#f4f1ea", 3, W2, Hh, local(0, base + Hh / 2, Dd + 0.05), local(0, base + Hh / 2, 4));
  }

  // ---- poles, wires, garlands --------------------------------------------
  const presetX: Record<number, number> = { 1: -2.5, 2: -4.5, 3: -6.5 };
  const anchors: Vector3[][] = [];
  for (const [x, z, preset] of POLES) {
    const pole = kitPreset("modular_electricity_poles", `preset_0${preset}_`, presetX[preset]);
    pole.position.set(x, 0, z);
    root.add(pole);
    const top = 5.62;
    anchors.push([
      new Vector3(x - 0.55, top, z),
      new Vector3(x + 0.55, top, z),
      new Vector3(x, top + 0.3, z),
      new Vector3(x - 0.3, 4.55, z),
      new Vector3(x + 0.3, 4.55, z),
    ]);
    // A street lamp on an arm, reaching over the lane.
    const arm = new Mesh(new CylinderGeometry(0.025, 0.025, 1.1), darkMetal);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(x - Math.sign(x) * 0.55, 4.1, z);
    root.add(shadowed(arm));
    const head = new Mesh(new BoxGeometry(0.42, 0.08, 0.2), darkMetal);
    head.position.set(x - Math.sign(x) * 1.1, 4.06, z);
    root.add(head);
    const lens = new Mesh(new PlaneGeometry(0.36, 0.14), new MeshBasicMaterial({ color: new Color(4, 4.2, 4.6) }));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(head.position.x, 4.015, z);
    root.add(lens);
    const lamp = new SpotLight("#dfe8ff", 70, 16, 1.0, 0.75, 1.6);
    lamp.position.set(head.position.x, 3.98, z);
    lamp.target.position.set(head.position.x * 0.2, 0, z);
    halos.push(lamp);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.02;
    lamp.shadow.radius = 3;
    root.add(lamp, lamp.target);
    const box = model("utility_box_01");
    box.position.set(x + (x < 0 ? 0.05 : -0.05), 0, z - 0.55);
    box.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    box.scale.setScalar(0.8);
    root.add(box);
  }
  const wireMat = blackWire;
  const wire = (a: Vector3, b: Vector3, sag: number, radius = 0.009) => {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new Vector3().lerpVectors(a, b, t).add(new Vector3(0, -sag * 4 * t * (1 - t), 0)));
    }
    const m = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 24, radius, 5), wireMat);
    m.castShadow = true;
    root.add(m);
  };
  for (let p = 0; p + 1 < anchors.length; p++) {
    anchors[p].forEach((a, i) => wire(a, anchors[p + 1][i], 0.35 + 0.08 * i, i < 3 ? 0.011 : 0.008));
  }
  // Service drops from each pole to the buildings beside it.
  for (const a of anchors) {
    for (let k = 0; k < 3; k++) {
      const z = a[3].z + (rand() - 0.5) * 7;
      const sideX = rand() < 0.5 ? -STREET.half : STREET.half;
      wire(a[3 + (k % 2)], new Vector3(sideX, 3.4 + rand() * 2.6, z), 0.25 + rand() * 0.3, 0.006);
    }
  }
  // Lantern garlands across the lane.
  for (const gz of GARLANDS) {
    const a = new Vector3(-STREET.half, 4.5, gz), b = new Vector3(STREET.half, 4.5, gz + 0.6);
    wire(a, b, 0.6, 0.006);
    const n = 9;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const p = new Vector3().lerpVectors(a, b, t).add(new Vector3(0, -0.6 * 4 * t * (1 - t), 0));
      const l = lantern(i % 2 ? "祭" : "", 0.16, i % 2 ? "#e23a24" : "#f6efe0");
      l.position.copy(p).add(new Vector3(0, -0.2, 0));
      root.add(l);
      const phase = rand() * 6;
      animated.push((time) => (l.rotation.x = 0.06 * Math.sin(time * 1.1 + phase)));
    }
    const glow = new PointLight("#ff9a5a", 2.2, 7, 1.8);
    glow.position.set(0, 3.7, gz + 0.3);
    root.add(glow);
    halos.push(glow);
  }

  // ---- clutter along the walls ------------------------------------------
  const bikes: [number, number, string][] = [
    [-2.55, 8.5, "#b8b2a6"], [-2.55, 7.6, "#2b4a7a"], [2.55, -12.2, "#8a1f22"],
    [2.55, -13.1, "#d8d4c8"], [-2.55, -24.2, "#3a3a3a"], [2.55, -34.4, "#2e5a3c"],
  ];
  for (const [x, z, c] of bikes) {
    const b = bicycle(c);
    b.position.set(x, 0, z);
    b.rotation.y = Math.PI / 2 + (x < 0 ? 0.12 : -0.12);
    b.rotation.z = x < 0 ? 0.05 : -0.05;
    root.add(b);
  }
  // Pot gardens: a planter of ferns, a leafy potted plant, terracotta pots
  // and succulents, crowded against the wall the way they are outside homes.
  const placed = (id: ModelId, x: number, y: number, z: number, scale: number, ry = 0, part?: string) => {
    const m = model(id, part);
    m.scale.setScalar(scale);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    return m;
  };
  const ferns = ["fern_02_a", "fern_02_b", "fern_02_c", "fern_02_d"];
  PLANT_SPOTS.forEach(([x, z], i) => {
    const g = new Group();
    const r = stream(i * 7919 + 13);
    const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
    if (i % 2 === 0) {
      // A long planter with ferns in it, a big potted plant beside.
      g.add(placed("planter_box_02", -0.25, 0, 0.26, 1));
      for (const fx of [-0.7, -0.25, 0.2]) g.add(placed("fern_02", fx, 0.36, 0.26, 0.42 + r() * 0.12, r() * 6, pick(ferns)));
      g.add(placed("potted_plant_02", 0.75, 0, 0.3, 1.05 + r() * 0.2, r() * 6));
    } else {
      g.add(placed("potted_plant_02", -0.55, 0, 0.3, 0.95 + r() * 0.2, r() * 6));
      g.add(placed("planter_pot_clay", 0.2, 0, 0.22, 1.4));
      g.add(placed("fern_02", 0.2, 0.27, 0.22, 0.28, r() * 6, pick(ferns)));
      g.add(placed("planter_box_01", 0.45, 0, 0.62, 0.8, 0.1));
      for (const fx of [0.25, 0.65]) g.add(placed("fern_02", fx, 0.3, 0.62, 0.3, r() * 6, pick(ferns)));
    }
    // Small succulents along the front edge.
    for (let k = 0; k < 3; k++) {
      const s = placed("potted_plant_04", -0.8 + k * 0.45 + r() * 0.1, 0, 0.58 + r() * 0.08, 1.3 + r() * 0.5, r() * 6);
      s.traverse((o) => { if (o.name.includes("ground")) o.visible = false; });
      g.add(s);
    }
    g.position.set(x, 0, z);
    g.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    root.add(g);
  });
  const boards: [number, number, string[]][] = [
    [-2.2, -3.6, ["本日のおすすめ", "生ビール 500", "焼き鳥 180", "枝豆 300"]],
    [2.25, -7.2, ["喫茶", "珈琲 450", "ナポリタン", "モーニング"]],
    [-2.2, -21.3, ["らーめん", "醤油 850", "味噌 900", "餃子 400"]],
  ];
  for (const [x, z, lines] of boards) {
    const b = menuBoard(lines);
    b.position.set(x, 0, z);
    b.rotation.y = Math.PI / 2 * (x < 0 ? 1 : -1) + Math.PI / 2;
    root.add(b);
  }

  // ---- props on the road --------------------------------------------------
  for (const [x, z] of [[-0.9, -10.5], [1.1, -24.5], [-0.4, -40.5]]) {
    const cover = model("water_manhole_cover");
    cover.position.set(x, -0.025, z);
    root.add(cover);
  }

  // ---- the Sovexa shop at the end -----------------------------------------
  const screens = new Map<Mesh, Terminal>();
  const painters: { terminal: Terminal; paint: (t: number, f: boolean) => void; clock: number }[] = [];
  {
    const shopLot: Lot = { side: 1, from: 0, to: 0, floors: 3, kind: "residential", facade: "tiles", tint: "#2b2c30" };
    const H = 3 * FLOOR + 0.5;
    const shop = new Mesh(new BoxGeometry(ROAD_W + 0.2, H, DEPTH), facadeMat(shopLot, ROAD_W, H));
    shop.position.set(0, H / 2, SHOP_Z - DEPTH / 2);
    root.add(shadowed(shop));
    // Storefront: a dark lab glimpsed through glass, terminals glowing inside.
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 384;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, 384);
    g.addColorStop(0, "#151826");
    g.addColorStop(1, "#06070b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 384);
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 3 === 0 ? "#9fb0ff" : "#3a4166";
      ctx.globalAlpha = 0.85;
      ctx.fillRect(60 + i * 104, 180, 70, 52);
      ctx.globalAlpha = 0.25;
      ctx.fillRect(60 + i * 104, 236, 70, 6);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0b0c10";
    ctx.fillRect(0, 250, 1024, 134);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    const store = new Mesh(new PlaneGeometry(ROAD_W - 0.6, 2.5), emissive(t, 1.2));
    store.position.set(0, 1.3, SHOP_Z + 0.03);
    root.add(store);
    const pane = new Mesh(new PlaneGeometry(ROAD_W - 0.6, 2.5), glass);
    pane.position.set(0, 1.3, SHOP_Z + 0.06);
    root.add(pane);
    for (const x of [-STREET.half + 0.3, -1, 1, STREET.half - 0.3]) {
      const m = new Mesh(new BoxGeometry(0.08, 2.6, 0.08), darkMetal);
      m.position.set(x, 1.3, SHOP_Z + 0.06);
      root.add(m);
    }
    const sign = new Mesh(new PlaneGeometry(4.2, 0.7), litSign(fascia("SOVEXA 研究所", "#08080a", "#f4f4f8", "REVERSING TOOLS / MODIFIED WEIGHTS"), 1.8, [4.2, 0.7]));
    sign.position.set(0, 3.15, SHOP_Z + 0.05);
    root.add(sign);
    // The owl, in aluminium blocks above the fascia.
    const owl = new Group();
    const voxel = 0.14;
    const block = new BoxGeometry(voxel * 0.95, voxel * 0.95, 0.06);
    const owlMat = new MeshStandardMaterial({ color: "#e4e6ea", metalness: 1, roughness: 0.28, emissive: new Color("#8b98ff"), emissiveIntensity: 0.15 });
    EMBLEM_CELLS.forEach((line, row) => {
      [...line].forEach((ch, col) => {
        const cells: number[] = [];
        if (ch === "▀" || ch === "█") cells.push(row * 2);
        if (ch === "▄" || ch === "█") cells.push(row * 2 + 1);
        for (const r of cells) {
          const m = new Mesh(block, owlMat);
          m.position.set((col - 6.5) * voxel, (2.5 - r) * voxel, 0.04);
          m.castShadow = true;
          owl.add(m);
        }
      });
    });
    owl.position.set(0, 4.35, SHOP_Z);
    root.add(owl);
    rectLight("#aab4ff", 4, ROAD_W - 0.6, 2.4, new Vector3(0, 1.3, SHOP_Z + 0.1), new Vector3(0, 1.0, 0));
    const wash = new SpotLight("#c8ceff", 25, 6, 0.6, 0.8, 1.5);
    wash.position.set(0, 2.4, SHOP_Z + 1.6);
    wash.target.position.set(0, 4.3, SHOP_Z);
    root.add(wash, wash.target);
    const noren = norenCloth("研究所", "#14161f");
    for (let i = 0; i < 3; i++) {
      const geo = new PlaneGeometry(0.62, 0.7);
      const uv = geo.attributes.uv;
      for (let v = 0; v < uv.count; v++) uv.setX(v, (i + uv.getX(v)) / 3);
      const p = new Mesh(geo, new MeshStandardMaterial({ map: noren, roughness: 0.9, side: DoubleSide }));
      const pivot = new Group();
      pivot.position.set(-0.64 + i * 0.64, 2.55, SHOP_Z + 0.2);
      p.position.y = -0.35;
      pivot.add(p);
      root.add(pivot);
      const phase = rand() * 6;
      animated.push((time) => (pivot.rotation.x = 0.04 * Math.sin(time * 1.2 + phase)));
    }
  }

  TERMINALS.forEach((t) => {
    const cab = new Group();
    const bodyMat = new MeshStandardMaterial({ color: "#121216", roughness: 0.45, metalness: 0.2 });
    const shell = new Mesh(new RoundedBoxGeometry(0.72, 1.78, 0.8, 3, 0.02), bodyMat);
    shell.position.y = 0.89;
    cab.add(shadowed(shell));
    // Side stripes in the tool's phosphor.
    const stripe = new MeshStandardMaterial({ color: "#000", emissive: new Color(t.glow), emissiveIntensity: 1.6 });
    for (const sx of [-0.362, 0.362]) {
      const st = new Mesh(new BoxGeometry(0.004, 1.6, 0.03), stripe);
      st.position.set(sx, 0.9, 0.3);
      cab.add(st);
    }
    // The CRT, tilted back in its recess.
    const face = new PlaneGeometry(0.5, 0.38, 24, 18);
    const pos = face.attributes.position;
    for (let v = 0; v < pos.count; v++) pos.setZ(v, -0.3 * (pos.getX(v) ** 2 + pos.getY(v) ** 2));
    face.computeVertexNormals();
    const painter = terminalScreen(t);
    const screen = new Mesh(
      face,
      new MeshStandardMaterial({ color: "#050506", emissive: new Color("#ffffff"), emissiveMap: painter.texture, emissiveIntensity: 1.8, roughness: 0.1 }),
    );
    const tube = new Group();
    tube.add(screen);
    const bezel = new Mesh(new BoxGeometry(0.62, 0.5, 0.02), new MeshStandardMaterial({ color: "#050505", roughness: 0.6 }));
    bezel.position.z = -0.03;
    tube.add(bezel);
    tube.position.set(0, 1.36, 0.41);
    tube.rotation.x = -0.22;
    cab.add(tube);
    screens.set(screen, t);
    painters.push({ terminal: t, paint: painter.paint, clock: 0 });
    // Marquee.
    const mq = new Mesh(new PlaneGeometry(0.66, 0.17), litSign(marquee(t.tool.name, t.glow), 2, [0.66, 0.17]));
    mq.position.set(0, 1.7, 0.405);
    cab.add(mq);
    // Control panel with a stick and buttons.
    const panel = new Mesh(new BoxGeometry(0.72, 0.06, 0.32), bodyMat);
    panel.position.set(0, 1.0, 0.5);
    panel.rotation.x = 0.25;
    cab.add(shadowed(panel));
    const stick = new Mesh(new CylinderGeometry(0.008, 0.008, 0.09), darkMetal);
    stick.position.set(-0.18, 1.07, 0.5);
    cab.add(stick);
    const ball = new Mesh(new RoundedBoxGeometry(0.04, 0.04, 0.04, 3, 0.02), new MeshStandardMaterial({ color: "#d12a2a", roughness: 0.3 }));
    ball.position.set(-0.18, 1.12, 0.5);
    cab.add(ball);
    [0, 1, 2, 3].forEach((i) => {
      const b = new Mesh(new CylinderGeometry(0.02, 0.02, 0.02, 16), new MeshStandardMaterial({ color: ["#f2c230", "#2ab3e0", "#e04a8a", "#7ad04a"][i], roughness: 0.3 }));
      b.position.set(0.02 + (i % 2) * 0.08 + Math.floor(i / 2) * 0.03, 1.035 + Math.floor(i / 2) * 0.01, 0.46 + Math.floor(i / 2) * 0.07);
      b.rotation.x = 0.25;
      cab.add(b);
    });
    // Coin door.
    const coin = new Mesh(new PlaneGeometry(0.1, 0.05), new MeshBasicMaterial({ color: new Color(3, 1.4, 0.3) }));
    coin.position.set(0, 0.62, 0.402);
    cab.add(coin);
    const glow = new PointLight(t.glow, 1.2, 3, 2);
    glow.position.set(0, 1.4, 0.8);
    cab.add(glow);
    cab.position.set(t.x, 0, t.z);
    root.add(cab);
  });

  // Placard on the first building, by the start.
  const intro = new Mesh(
    new PlaneGeometry(0.8, 0.4),
    new MeshStandardMaterial({ map: placard("SOVEXA", "裏路地 / BACKSTREET", "FOLLOW THE PAINT TO THE SHOP"), roughness: 0.35 }),
  );
  intro.position.set(STREET.half - 0.01, 1.6, 3.2);
  intro.rotation.y = -Math.PI / 2;
  root.add(intro);

  const rain = drizzle(halos, STREET.half - 0.15);
  // Grates, manholes, patched asphalt, wet litter, leaves and weeds.
  root.add(groundClutter());
  const plume = steam(vents);
  root.add(plume.mesh);
  root.add(rain.lines);
  // Drops land on the highest catcher under them, else the gutter or the road.
  const landing = (p: Vector3): number => {
    let y = Math.abs(p.x) > STREET.half - 0.32 ? 0.04 : 0;
    for (const c of catchers) {
      if (c.max.y < p.y - 0.02 && c.max.y > y && p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z) y = c.max.y;
    }
    return y;
  };
  const drip = drips(dripEdges, halos, landing);
  root.add(drip.mesh);

  let time = 0;
  function update(dt: number, px: number, pz: number, focused: Terminal | null): void {
    time += dt;
    rainTime.value = time;
    tickInteriors(time);
    tickSigns(time);
    rain.update(dt, px, pz);
    plume.update(time);
    drip.update(time, dt, px, pz);
    for (const fn of animated) fn(time, dt);
    for (const p of painters) {
      const near = Math.hypot(px - p.terminal.x, pz - p.terminal.z) < 10;
      if (near || p.clock > 0) p.clock += dt;
      p.paint(p.clock, focused === p.terminal);
    }
  }

  return { root, screens, update, transient: [rain.lines, plume.mesh, drip.mesh, reflector], fill, halos };
}
