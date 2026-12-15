/** A single HDR capture of the retreating storm feeds the dome, reflections
 * and light transport. Only the capture traces the cloud volume. */
import {
  BackSide, CubeCamera, DataTexture, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, RepeatWrapping,
  Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry,
  WebGLCubeRenderTarget, WebGLRenderTarget, type WebGLRenderer,
} from "three";

const domeVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = clip.xyww;
  }
`;

const dusk = /* glsl */ `
  varying vec3 vDir;
  uniform int steps;

  float hash(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  uniform sampler2D lattice;
  float noise3(vec3 p) {
    vec3 a = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    vec2 uv = a.xy + vec2(37,17)*a.z + f.xy + .5;
    vec2 pair = textureLod(lattice, uv / 256.0, 0.0).rg;
    return mix(pair.x, pair.y, f.z);
  }

  // A broad low shelf with taller convective cells punching through it.
  // Positions and extinction distances are in kilometres.
  float density(vec3 p) {
    float r = length(p.xz);
    if (r < 4.0) return 0.0;
    p.x -= .12 * p.z;
    float tower = noise3(vec3(p.xz * .31, 4.3));
    float top = 1.3 + 4.8 * smoothstep(.48, .88, tower);
    float edge = min(min(p.y - 1.05, top - p.y), r - 4.6);
    if (edge < -.55) return 0.0;
    float n = noise3(p * 1.25);
    n += .47 * noise3(p * 2.9 + 7.2);
    n += .22 * noise3(p * 6.7 + 13.8);
    n += .11 * noise3(p * 15.1);
    return smoothstep(.99, 1.33, n + .36 * min(edge, .65) + .47 * (tower - .5));
  }

  void main() {
    vec3 ray = normalize(vDir);
    vec3 sun = normalize(vec3(-.32, .105, -1.0));
    float h = max(ray.y, 0.0);
    float west = pow(max(dot(ray, sun), 0.0), 5.0);
    vec3 horizon = mix(vec3(.76,.39,.52), vec3(2.4,.83,.28), west);
    vec3 sky = mix(horizon, vec3(.44,.32,.68), smoothstep(.02,.39,h));
    sky = mix(sky, vec3(.025,.087,.35), smoothstep(.22,.85,h));
    sky += vec3(1.3,.46,.17) * west * exp(-6.0*h);
    if (ray.y < .04) {
      gl_FragColor = vec4(sky * mix(.042, 1.0, smoothstep(-.14,.04,ray.y)), 1.0);
      return;
    }

    float start = 4.0;
    float stepSize = (min(14.0, 7.8 / h) - start) / float(steps);
    float distanceAlong = start + stepSize * hash(floor(ray * 8192.0));
    vec3 cloud = vec3(0);
    float through = 1.0;
    for (int i = 0; i < steps; i++) {
      vec3 p = ray * distanceAlong;
      float d = density(p);
      if (d > .001) {
        float shade = .55*density(p + sun*.18) + density(p + sun*.57) + 1.5*density(p + sun*1.28);
        float lit = exp(-2.6 * shade);
        vec3 ambient = mix(vec3(.108,.105,.224), vec3(.39,.33,.53), smoothstep(.8,5.0,p.y));
        vec3 rim = mix(vec3(2.05,.26,.26), vec3(3.1,.89,.22), lit);
        vec3 light = ambient + rim * lit * (.35 + .85*west) * smoothstep(.52,1.95,p.y);
        light = mix(light, horizon, .26 * smoothstep(4.0,14.0,distanceAlong));
        float absorb = 1.0 - exp(-3.7*d*stepSize);
        cloud += through * absorb * light;
        through *= 1.0 - absorb;
        if (through < .008) break;
      }
      distanceAlong += stepSize;
    }
    gl_FragColor = vec4(mix(sky, cloud + through*sky, smoothstep(.04,.15,h)), 1.0);
  }
`;

export function cloudSky(renderer: WebGLRenderer) {
  const geometry = new SphereGeometry(1, 48, 24);
  const shared = { depthWrite: false, fog: false, toneMapped: false, side: BackSide };
  // Adjacent Z slices share a texel. The GPU filters XY in one lookup.
  const data = new Uint8Array(256 * 256 * 4);
  let seed = 349;
  for (let i = 0; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      data[(256 * y + x) * 4 + 1] = data[(256 * ((y + 17) & 255) + ((x + 37) & 255)) * 4];
    }
  }
  const lattice = new DataTexture(data, 256, 256);
  lattice.wrapS = lattice.wrapT = RepeatWrapping;
  lattice.minFilter = lattice.magFilter = LinearFilter;
  lattice.needsUpdate = true;
  const volume = new ShaderMaterial({
    ...shared, uniforms: { steps: { value: 64 }, lattice: { value: lattice } }, vertexShader: domeVertex, fragmentShader: dusk,
  });
  // Match street capture resolution so the PMREM swap reuses warmed programs.
  const cube = new WebGLCubeRenderTarget(256, { type: HalfFloatType, generateMipmaps: false, minFilter: LinearFilter });
  const capture = new Mesh(geometry, volume);
  capture.frustumCulled = false;
  try {
    new CubeCamera(.1, 10, cube).update(renderer, new Scene().add(capture));
  } finally {
    volume.dispose();
    lattice.dispose();
  }

  const uniforms = { skyMap: { value: cube.texture }, drift: { value: 0 } };
  const material = new ShaderMaterial({
    ...shared, uniforms, vertexShader: domeVertex,
    fragmentShader: /* glsl */ `
      uniform samplerCube skyMap;
      uniform float drift;
      varying vec3 vDir;
      void main() {
        vec3 ray = normalize(vDir);
        ray.x += drift * max(ray.y, 0.0);
        gl_FragColor = textureCube(skyMap, ray);
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "cloud-sky";
  mesh.renderOrder = -1;
  material.depthTest = false;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};

  return {
    mesh,
    cube: cube.texture,
    update(time: number) {
      // Keep movement small enough to stay aligned with the baked sky lighting.
      uniforms.drift.value = .055 * Math.sin(time * .012);
    },
    renderEquirect() {
      // The probe tracer takes ownership of this half-float readback target.
      const target = new WebGLRenderTarget(512, 256, { type: HalfFloatType, depthBuffer: false });
      const shader = new ShaderMaterial({
        uniforms,
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
        fragmentShader: /* glsl */ `
          uniform samplerCube skyMap;
          varying vec2 vUv;
          void main() {
            float phi = (vUv.x - .5) * 6.283185307;
            float theta = (vUv.y - .5) * 3.141592654;
            vec3 dir = vec3(cos(phi)*cos(theta), sin(theta), sin(phi)*cos(theta));
            gl_FragColor = textureCube(skyMap, dir);
          }
        `,
      });
      const quad = new Mesh(new PlaneGeometry(2, 2), shader);
      quad.frustumCulled = false;
      const bound = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(new Scene().add(quad), new OrthographicCamera());
      } finally {
        renderer.setRenderTarget(bound);
        quad.geometry.dispose();
        shader.dispose();
      }
      target.texture.mapping = EquirectangularReflectionMapping;
      target.texture.addEventListener("dispose", () => target.dispose());
      return target.texture;
    },
    dispose() {
      cube.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
