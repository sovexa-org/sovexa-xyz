import {
  BackSide,
  Color,
  CubeCamera,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FogExp2,
  HalfFloatType,
  SphereGeometry,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  PMREMGenerator,
  Scene,
  type Texture,
  WebGLRenderer,
  WebGLCubeRenderTarget,
} from "three";
import { N8AOPostPass } from "n8ao";
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import { FilmEffect } from "../film";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import type { Player } from "../player.svelte";
import { drizzle } from "../rain";
import { Builder } from "./builder";
import type { District, Sky } from "./catalog";
import { surfaces } from "./materials";
import { streetMirror } from "./reflections";

const lighting = {
  Daylight: { sun: "#fff1d6", power: 3.4, height: 36, sky: "#c2d8ff", ambient: 1.1, lamps: 0.14 },
  Overcast: { sun: "#e1efff", power: 0.65, height: 26, sky: "#c1cddf", ambient: 1, lamps: 0.4 },
  Sunrise: { sun: "#ffbe84", power: 3, height: 3.4, sky: "#ffd5b9", ambient: 0.65, lamps: 0.68 },
  Sunset: { sun: "#ffa15a", power: 2.8, height: 3.4, sky: "#ea9b87", ambient: 0.48, lamps: 1 },
  Night: { sun: "#95baff", power: 0.25, height: 23, sky: "#203258", ambient: 0.09, lamps: 1.4 },
};

export async function renderDistrict(
  host: HTMLElement,
  district: District,
  player: Player,
  state: () => { active: boolean; intensity: number; sky: Sky },
  signal: AbortSignal,
  progress: (value: number) => void,
  ready: () => void,
) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(66, 1, 0.055, 230);
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  host.appendChild(renderer.domElement);
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 2 });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, 256, 256);
  ao.configuration.halfRes = true;
  ao.configuration.aoRadius = 1.25;
  ao.configuration.intensity = 2.8;
  ao.configuration.distanceFalloff = 0.42;
  ao.autoDetectTransparency = false;
  ao.configuration.transparencyAware = false;
  ao.setQualityMode("Medium");
  composer.addPass(ao);
  composer.addPass(
    new EffectPass(
      camera,
      new BloomEffect({ intensity: 0.19, luminanceThreshold: 1, mipmapBlur: true }),
      new FilmEffect({ exposure: 1.14, saturation: 0.96 }),
    ),
  );
  const resize = () => {
    const w = host.clientWidth,
      h = Math.max(host.clientHeight, 1);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5, Math.sqrt(2400000 / (w * h))));
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = Math.min(96, Math.max(66, 75 / camera.aspect));
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener("resize", resize, { signal });
  const builder = new Builder(scene, district.seed);
  builder.box(0, district.waterfront ? -1.55 : -0.11, 0, 260, 0.1, 260, "#655e50", "grass");
  const skyFile = (sky: Sky, intensity: number) =>
    intensity >= 1 || sky === "Overcast" || sky === "Night" ? "sky" : sky === "Daylight" ? "day" : "dusk";
  const initial = state();
  let requested = skyFile(initial.sky, initial.intensity);
  const skies = new Map<string, Texture>();
  async function skyMap(name: string) {
    const cached = skies.get(name);
    if (cached) return cached;
    const map = await new HDRLoader().loadAsync(`/walk/regions/${name}-hdri.hdr`);
    map.mapping = EquirectangularReflectionMapping;
    if (signal.aborted) map.dispose();
    else skies.set(name, map);
    return map;
  }
  const [assets, firstSky] = await Promise.all([
    district.load().then((build) => {
      build(builder);
      return surfaces(builder.finishes(), (fraction) => progress(fraction * 0.9));
    }),
    skyMap(requested),
  ]);
  const hasWater = builder.finishes().has("water");
  builder.finish(assets.materials);
  let hdr = firstSky;
  scene.environment = hdr;
  const clouds = new MeshBasicMaterial({ map: hdr, side: BackSide, fog: false, depthWrite: false });
  clouds.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
      #include <map_fragment>
      float horizon = smoothstep(.47,.61,vMapUv.y);
      // Direct sun is already provided by the shadow-casting key light.
      diffuseColor.rgb = mix(fogTint,min(diffuseColor.rgb,vec3(12.)),.46+.54*horizon);
    `,
      )
      .replace("#include <common>", "#include <common>\nuniform vec3 fogTint;");
    shader.uniforms.fogTint = { value: fog.color };
  };
  const dome = new Mesh(new SphereGeometry(170, 48, 24), clouds);
  dome.renderOrder = -1;
  scene.add(dome);
  scene.fog = new FogExp2("#d7d7da", 0.015);
  const skyLight = new HemisphereLight("#c5dbff", "#e6c8aa", 1);
  const sun = new DirectionalLight();
  sun.target.position.set(0, 0, -7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 0.1, far: 130 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.025;
  sun.shadow.bias = -0.00015;
  scene.add(sun, sun.target, skyLight);
  const lamps = scene.children.filter((o): o is PointLight => o instanceof PointLight);
  const strengths = lamps.map((l) => l.intensity);
  const rain = drizzle(lamps, 2.4);
  scene.add(rain.lines);
  const mirror = streetMirror(scene, !!district.waterfront, rain.lines, hasWater);
  mirror.receive(assets.materials.water, true);
  mirror.receive(assets.materials.road, false);
  mirror.receive(assets.materials.stone, false);
  // Capture nearby facades and practical lights once per lighting change.
  // The original sky lights the capture, preventing recursive brightening.
  const cube = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
  const eye = new CubeCamera(0.08, 135, cube);
  const pmrem = new PMREMGenerator(renderer);
  let local: WebGLCubeRenderTarget | undefined;
  function capture() {
    scene.environment = hdr;
    const shown = rain.lines.visible;
    rain.lines.visible = false;
    mirror.object.visible = false;
    const clear = renderer.autoClear;
    renderer.autoClear = true;
    eye.position.set(0, 1.9, -3);
    try {
      eye.update(renderer, scene);
      local = pmrem.fromCubemap(cube.texture, local);
      scene.environment = local.texture;
      scene.environmentIntensity = 0.84;
    } finally {
      renderer.autoClear = clear;
      rain.lines.visible = shown;
    }
  }
  let frame = 0;
  function dispose() {
    cancelAnimationFrame(frame);
    mirror.dispose();
    cube.dispose();
    local?.dispose();
    pmrem.dispose();
    scene.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose();
      if (o instanceof Mesh) {
        o.geometry.dispose();
        if (o.material instanceof MeshBasicMaterial) o.material.map?.dispose();
        if (!(o instanceof InstancedMesh)) o.material.dispose();
      }
    });
    sun.shadow.dispose();
    for (const map of skies.values()) map.dispose();
    assets.dispose();
    composer.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }
  if (signal.aborted) return dispose();
  signal.addEventListener("abort", dispose, { once: true });
  let last = performance.now(),
    previous = "";
  const fog = scene.fog;
  function draw(now: number) {
    const { active, sky, intensity } = state();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const settings = sky + intensity;
    if (previous !== settings) {
      previous = settings;
      const l = lighting[sky];
      const cloud = Math.min(1, intensity);
      sun.color.set(l.sun);
      sun.intensity = l.power * (1 - 0.78 * cloud);
      sun.position.set(sky === "Sunrise" ? -26 : 26, l.height, -24);
      // The two clear-sky captures have the sun around u=.60, facing +X/-Z.
      dome.rotation.y = sky === "Sunrise" ? Math.PI - 2 * Math.atan2(17, 26) : 0;
      const file = skyFile(sky, intensity);
      if (file !== requested) {
        requested = file;
        void skyMap(file)
          .then((map) => {
            if (signal.aborted || requested !== file) return;
            hdr = clouds.map = map;
            previous = "";
          })
          .catch((error) => console.warn("walk: keeping previous sky", error));
      }
      skyLight.intensity = l.ambient;
      skyLight.color.set(sky === "Night" ? "#7a9bff" : "#c8dcff");
      scene.environmentIntensity = l.ambient * 0.46;
      if (file === "sky")
        clouds.color.set(sky === "Night" ? "#192445" : "#cad1de").multiplyScalar(sky === "Night" ? 0.18 : 1.1);
      else clouds.color.setScalar(file === "day" ? 2.8 : 1.35);
      fog.color
        .set(l.sky)
        .lerp(new Color("#929ba3"), cloud * 0.38)
        .multiplyScalar(sky === "Night" ? 0.35 : 0.85);
      fog.density = 0.009 + 0.006 * cloud;
      lamps.forEach((light, i) => (light.intensity = strengths[i] * l.lamps));
      assets.glow.color.setScalar(0.7 + 1.6 * l.lamps);
      assets.rain.value = Math.min(1, intensity * 0.8);
      rain.setIntensity(intensity);
      rain.lines.material.uniforms.ambient.value.setScalar(l.ambient * 0.34);
      renderer.shadowMap.needsUpdate = true;
      capture();
    }
    if (active) player.update(dt, [], () => assets.rain.value * 0.65);
    camera.position.set(player.eyeX, player.eyeY, player.eyeZ);
    camera.rotation.set(player.viewPitch, player.viewYaw, player.roll, "YXZ");
    rain.update(dt, player.x, player.z);
    assets.time.value += dt;
    dome.position.copy(camera.position);
    camera.updateMatrixWorld();
    mirror.update(dt, intensity);
    composer.render(dt);
    frame = requestAnimationFrame(draw);
  }
  progress(1);
  draw(performance.now());
  ready();
}
