import { strict as assert } from "node:assert";
import { test } from "node:test";
import { PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { floorReflection, reflectionControl } from "../src/walk/reflector";

test("road reflection reuses still views and refreshes on motion and resize", () => {
  const mirror = floorReflection(6, 50, 64);
  const control = reflectionControl(mirror)!;
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.position.z = 2;
  let draws = 0;
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    xr: { enabled: false },
    shadowMap: { autoUpdate: true },
    state: { buffers: { depth: { setMask() {} } } },
    render() { draws++; },
  } as unknown as WebGLRenderer;

  function frame(): number {
    const before = draws;
    camera.updateMatrixWorld();
    control.tick(1 / 60);
    mirror.onBeforeRender(renderer, scene, camera, mirror.geometry, mirror.material, null);
    return draws - before;
  }

  assert.equal(frame(), 1);
  for (let i = 1; i < 60; i++) frame();
  assert.equal(draws, 12);
  camera.rotation.y += 0.2;
  assert.equal(frame(), 1);
  camera.position.x += 0.02;
  assert.equal(frame(), 0);
  camera.position.x += 0.02;
  assert.equal(frame(), 1);
  control.setResolution(128);
  assert.equal(frame(), 1);
  camera.aspect = 2;
  camera.updateProjectionMatrix();
  assert.equal(frame(), 1);
  mirror.dispose();
});
