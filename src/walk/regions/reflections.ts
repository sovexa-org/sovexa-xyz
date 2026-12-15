import type { Material, Matrix4, Object3D, Scene, Texture } from "three";
import { floorReflection, reflectionControl } from "../reflector";

// All receivers in a district share one horizontal reflection capture. The
// quays stand above the water, so only the canal uses that lower projection.
export function streetMirror(scene: Scene, waterfront: boolean, spray: Object3D, water: boolean) {
  const mirror = floorReflection(108, 128, 768);
  const height = waterfront ? -0.55 : 0;
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = height;
  mirror.renderOrder = -2;
  const control = reflectionControl(mirror)!;
  control.hideInReflection([spray]);
  const target = mirror.getRenderTarget();
  const image: { value: Texture | null } = { value: target.texture };
  const matrix = (mirror.material as unknown as { uniforms: { textureMatrix: { value: Matrix4 } } }).uniforms.textureMatrix;
  // The same material batch also contains vertical stone walls. Keep those
  // in the reflected scene, but never read the active framebuffer.
  const draw = mirror.onBeforeRender;
  mirror.onBeforeRender = function (...args) {
    image.value = null;
    try {
      draw.apply(this, args);
    } finally {
      image.value = target.texture;
    }
  };
  scene.add(mirror);

  function receive(material: Material, liquid: boolean) {
    if (waterfront && !liquid) return;
    const before = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + (liquid ? "|canal" : "|film");
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      shader.uniforms.mirrorView = image;
      shader.uniforms.mirrorMatrix = matrix;
      shader.fragmentShader =
        "uniform sampler2D mirrorView; uniform mat4 mirrorMatrix;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        {
          vec3 worldNormal = inverseTransformDirection(normal,viewMatrix);
          vec3 viewRay = normalize(vViewPosition);
          vec3 positionWS = cameraPosition - (vec4(vViewPosition,0.)*viewMatrix).xyz;
          float facing = clamp(dot(normal,viewRay),0.,1.);
          float fresnel = .021+.979*pow(1.-facing,5.);
          float distanceFade = 1.-smoothstep(25.,62.,length(vViewPosition));
          ${
            liquid
              ? `
          float coat = distanceFade;
          float strength = .18+.76*fresnel;
          float blur = 1.1;
          `
              : `
          float coat = (1.-smoothstep(.035,.16,abs(positionWS.y))) * smoothstep(.65,.95,worldNormal.y)
            * distanceFade * wet;
          float strength = .14+.8*fresnel;
          float blur = mix(4.7,1.2,smoothstep(.22,.92,wet));
          `
          }
          if (coat > .01) {
            vec4 projected = mirrorMatrix * vec4(positionWS.x,-positionWS.z,0.,1.);
            vec2 screen = projected.xy/projected.w;
            vec2 distortion = (mat3(viewMatrix)*vec3(worldNormal.x,0.,worldNormal.z)).xy;
            screen += distortion*vec2(.049,.11)*distanceFade;
            vec2 border = min(screen,1.-screen);
            vec3 reflected = textureLod(mirrorView,screen,blur).rgb;
            outgoingLight = mix(outgoingLight,reflected,coat*strength*smoothstep(0.,.024,min(border.x,border.y)));
          }
        }
        #include <opaque_fragment>`,
        );
    };
  }
  return {
    object: mirror,
    receive,
    update(dt: number, rain: number) {
      mirror.visible = water || rain > 0;
      if (mirror.visible) control.tick(dt);
    },
    dispose() {
      scene.remove(mirror);
      mirror.geometry.dispose();
      mirror.dispose();
    },
  };
}
