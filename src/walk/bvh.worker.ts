/** Builds the light tracer's BVH (bvh.ts) off the main thread. */
import { packScene } from "./bvh";

self.onmessage = (event: MessageEvent<{ positions: Float32Array; albedo: Float32Array; emit: Float32Array }>) => {
  const { positions, albedo, emit } = event.data;
  const packed = packScene(positions, albedo, emit);
  (self as unknown as Worker).postMessage(packed, [packed.triData.buffer, packed.nodeData.buffer]);
};
