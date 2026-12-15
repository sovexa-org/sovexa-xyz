import {
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Material,
  type Texture,
} from "three";
import type { Finish } from "./builder";
import { foliageMaterial } from "./foliage";

export async function surfaces(used: Set<Finish>, progress: (fraction: number) => void) {
  const loader = new TextureLoader();
  const textures = new Set<Texture>();
  const time = { value: 0 };
  const rain = { value: 0 };
  const files = 3 * (1 + Number(used.has("brick")) + Number(used.has("wood")) + Number(used.has("road")));
  let loaded = 0;
  const load = async (key: string, channel: string) => {
    const map = await loader.loadAsync(`/walk/regions/${key}-${channel}.jpg`);
    if (channel === "Diffuse") map.colorSpace = SRGBColorSpace;
    map.wrapS = map.wrapT = RepeatWrapping;
    map.anisotropy = 4;
    textures.add(map);
    progress(++loaded / files);
    return map;
  };
  async function scanned(key: Finish, scale: number, mean: number, roughness: number) {
    // The grass shader shares the concrete grain even on unpaved routes.
    if (key !== "stone" && !used.has(key)) return new MeshStandardMaterial();
    const [map, normalMap, roughnessMap] = await Promise.all(["Diffuse", "nor_gl", "Rough"].map((c) => load(key, c)));
    const m = new MeshStandardMaterial({ map, normalMap, roughnessMap, roughness });
    m.normalScale.setScalar(key === "brick" ? 0.65 : 0.48);
    m.onBeforeCompile = (shader) => {
      shader.uniforms.tileMetres = { value: scale };
      shader.uniforms.meanLight = { value: mean };
      shader.uniforms.rainFilm = rain;
      shader.uniforms.clockSeconds = time;
      // Use metres rather than the unit primitive's UVs on every instance.
      shader.vertexShader =
        "uniform float tileMetres; varying vec3 site;\n" +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          `
        #include <uv_vertex>
        site = (instanceMatrix * vec4(position,1.0)).xyz;
        vec3 face = abs(normalize(mat3(instanceMatrix)*normal));
        vec2 st = face.y > 0.68 ? site.xz : vec2(face.x > face.z ? site.z : site.x,site.y);
        ${key === "road" ? "st = mat2(.9487,.3162,-.3162,.9487)*st + .33*sin(st.yx*.73) + .64*cos(st.yx*.31);" : ""}
        vMapUv = st/tileMetres;
        vNormalMapUv = vMapUv;
        vRoughnessMapUv = vMapUv;`,
        );
      shader.fragmentShader =
        "uniform float meanLight, rainFilm, clockSeconds; varying vec3 site;\n" +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
          vec3 albedo = texture2D(map,vMapUv).rgb;
          float grain = dot(albedo,vec3(.2126,.7152,.0722))/meanLight;
          vec2 wall = vec2(site.x+site.z,site.y);
          float stain = texture2D(map,site.xz*.14+site.y*.08).r;
          float runs = texture2D(map,wall*vec2(.33,.035)).g;
          float dirt = (1.0-smoothstep(.03,.65+stain,site.y)) * smoothstep(.03,.25,stain);
          float pores = clamp(grain,.42,1.6);
          float low = sin(site.x*2.9+sin(site.z*1.6))*.035+sin(site.z*3.2-site.x*.7)*.023;
          float film = smoothstep(.73,1.38,(stain+low)/meanLight+.26*(1.-pores));
          diffuseColor.rgb *= mix(1.0,pores,.49) * (1.-.26*dirt) * (.88+.21*smoothstep(.035,.17,runs));
        `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
          #include <roughnessmap_fragment>
          float up = smoothstep(.32,.94,inverseTransformDirection(normalize(vNormal),viewMatrix).y);
          float wet = rainFilm * mix(.22*smoothstep(.04,.19,runs),.11+.89*film,up);
          diffuseColor.rgb *= 1.-.37*wet;
          roughnessFactor = mix(min(1.,roughnessFactor+.08*dirt),.08,wet);
        `,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `
            #include <normal_fragment_maps>
            // A pooled film fills the aggregate. Rain disturbs the flatter
            // normal in expanding rings, faded before the waves go subpixel.
            if (wet > .3 && up > .8) {
              vec2 cell = site.xz*3.4;
              vec2 key = floor(cell);
              vec2 seed = fract(sin(vec2(dot(key,vec2(12.3,5.7)),dot(key,vec2(7.9,41.2))))*4213.7);
              float age = fract(clockSeconds*1.63+seed.x*7.);
              vec2 offset = fract(cell)-.35-.3*seed;
              float radius = length(offset);
              float wave = sin((radius-.34*age)*80.)*exp(-46.*abs(radius-.34*age))*(1.-age);
              vec2 tilt = offset/max(.01,radius)*wave*rainFilm*(1.-smoothstep(2.,10.,length(vViewPosition)));
              vec3 filmNormal = mat3(viewMatrix)*normalize(vec3(tilt.x*.11,1.,tilt.y*.11));
              normal = normalize(mix(normal,filmNormal,.8*smoothstep(.3,.95,wet)));
            }`,
          );
    };
    m.customProgramCacheKey = () => (key === "road" ? "rotated-asphalt" : "regional-scan");
    return m;
  }
  const [brick, stone, wood, road] = await Promise.all([
    scanned("brick", 1.5, 0.09, 0.96),
    scanned("stone", 2, 0.17, 1.48),
    scanned("wood", 2, 0.085, 1.04),
    scanned("road", 3, 0.105, 1.02),
  ]);
  const grass = new MeshStandardMaterial({ roughness: 0.94, map: stone.map });
  grass.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      vMapUv = (instanceMatrix*vec4(position,1.)).xz*.45;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      float speckle = texture2D(map,vMapUv).r;
      float patchTone = texture2D(map,vMapUv*.21).g;
      diffuseColor.rgb *= clamp(.23+2.*speckle+1.6*patchTone,.35,1.4);`,
    );
  };
  const water = new MeshStandardMaterial({ roughness: 0.15, metalness: 0.18 });
  water.onBeforeCompile = (shader) => {
    shader.uniforms.waveNormals = { value: stone.normalMap };
    shader.uniforms.clockSeconds = time;
    shader.uniforms.rainFilm = rain;
    shader.fragmentShader =
      "uniform float clockSeconds, rainFilm; uniform sampler2D waveNormals;\n" +
      shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `
      #include <normal_fragment_maps>
      vec3 p = (vec4(-vViewPosition,1.0)*viewMatrix).xyz + cameraPosition;
      vec2 swell = texture2D(waveNormals,p.xz*vec2(.037,.11)+clockSeconds*vec2(.017,.028)).rg-.5;
      vec2 chop = texture2D(waveNormals,p.zx*vec2(.16,.09)-clockSeconds*vec2(.04,.014)).rg-.5;
      vec2 ripple = 5.*swell+3.*chop + .55*sin(p.xz*vec2(3.,6.)+clockSeconds+chop*4.);
      normal = normalize(normal + mat3(viewMatrix)*vec3(ripple.x,.0,ripple.y)*(.045+.04*rainFilm));
    `,
      );
  };
  const glow = new MeshBasicMaterial();
  const glass = new MeshStandardMaterial({ metalness: 0.18, roughness: 0.115, envMapIntensity: 1.6 });
  glass.onBeforeCompile = (shader) => {
    shader.uniforms.rainFilm = rain;
    shader.uniforms.grime = { value: stone.map };
    const vars = "varying vec3 windowSite; varying vec4 opening;\n";
    shader.vertexShader =
      vars +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      windowSite = (instanceMatrix*vec4(position,1.)).xyz;
      bool across = length(instanceMatrix[0].xyz) > length(instanceMatrix[2].xyz);
      opening = vec4(across ? position.x : position.z, position.y,
        fract(dot(instanceMatrix[3].xyz,vec3(.67,.29,.413))),length(instanceMatrix[1].xyz));`,
      );
    shader.fragmentShader =
      vars +
      "uniform sampler2D grime; uniform float rainFilm;\n" +
      shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `
        #include <roughnessmap_fragment>
        vec2 glassUV = vec2(windowSite.x+windowSite.z, windowSite.y);
        float streak = texture2D(grime,glassUV*vec2(1.35,.18)).g;
        float silt = smoothstep(.19,.41,streak) * (.29+.7*smoothstep(.32,.49,abs(opening.y)));
        roughnessFactor += .32*silt;
        diffuseColor.rgb *= .91-.25*silt;
        if (opening.w > .8 && opening.w < 4.5) {
          // Blinds occupy only some units and darken towards the reveal.
          float shade = smoothstep(.4,.495,max(abs(opening.x),abs(opening.y)));
          float blind = smoothstep(.38,.42,opening.z)*smoothstep(.16-opening.z*.4,.18-opening.z*.4,opening.y);
          float bands = fract(glassUV.y*18.);
          float gaps = smoothstep(.7,.92,bands)*(1.-smoothstep(.18,.5,fwidth(glassUV.y)*18.));
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.19,.17,.13)*(.82-.55*gaps),blind*.58)*(1.-.68*shade);
        }
        roughnessFactor *= 1.-.46*rainFilm;
      `,
      );
  };
  // Large illuminated panes have a recessed wall and curtains. The offset
  // follows the view ray in the plane's local frame as the player walks.
  glow.onBeforeCompile = (shader) => {
    const varyings = "varying vec2 pane; varying vec3 ray; varying float room;\n";
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      vec3 axisX = instanceMatrix[0].xyz, axisZ = instanceMatrix[2].xyz;
      bool across = length(axisX) > length(axisZ);
      vec3 along = normalize(across ? axisX : axisZ);
      vec3 outwards = normalize(across ? axisZ : axisX);
      vec3 delta = (instanceMatrix * vec4(position,1.)).xyz - cameraPosition;
      pane = vec2(across ? position.x : position.z,position.y);
      ray = vec3(dot(delta,along),delta.y,dot(delta,outwards));
      room = length(instanceMatrix[1].xyz) > .78 && max(length(axisX),length(axisZ)) > .58
        ? fract(dot(instanceMatrix[3].xyz,vec3(.173,.431,.283))) : -1.;
    `,
      );
    shader.fragmentShader =
      varyings +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      if (room >= 0.) {
        vec2 rear = pane + .52*ray.xy/max(.1,abs(ray.z));
        vec2 edge = abs(rear);
        float wall = 1. - smoothstep(.64,.69,max(edge.x,edge.y));
        float pool = exp(-4.*dot(rear-vec2(room-.5,.35),rear-vec2(room-.5,.35)));
        float curtain = smoothstep(.24+.17*room,.33+.16*room,abs(pane.x));
        float shelf = 1.-smoothstep(-.24,-.21,rear.y);
        float light = (.17+.74*pool+.17*wall)*(1.-.63*shelf*wall);
        light = mix(light,.23+.085*sin(pane.x*72.),curtain);
        diffuseColor.rgb *= light;
      }
    `,
      );
  };
  const foliage = foliageMaterial();
  foliage.onBeforeCompile = (shader) => {
    shader.uniforms.clockSeconds = time;
    shader.uniforms.rainFilm = rain;
    shader.vertexShader =
      "uniform float clockSeconds, rainFilm;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz;
        float gust = sin(root.z*.51 + root.x*.32 + clockSeconds*1.7);
        transformed.x += uv.y*uv.y*(.014+.026*rainFilm)*(gust+.42*sin(5.*clockSeconds+position.y*6.));
      `,
      );
  };
  if (foliage.map) textures.add(foliage.map);
  const materials: Record<Finish, Material> = {
    paint: new MeshStandardMaterial({ roughness: 0.68 }),
    stone,
    brick,
    wood,
    metal: new MeshStandardMaterial({ metalness: 0.62, roughness: 0.39 }),
    glass,
    glow,
    road,
    water,
    grass,
    foliage,
    roof: new MeshStandardMaterial({ roughness: 0.74 }),
  };
  return {
    materials,
    glow,
    time,
    rain,
    dispose() {
      for (const t of textures) t.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
