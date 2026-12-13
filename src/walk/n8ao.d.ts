/** n8ao ships no types. This covers the part of its API the lab uses. */
declare module "n8ao" {
  import type { Pass } from "postprocessing";
  import type { Camera, Scene } from "three";

  export class N8AOPostPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: {
      aoRadius: number;
      distanceFalloff: number;
      intensity: number;
      halfRes: boolean;
      aoSamples: number;
      denoiseSamples: number;
      denoiseRadius: number;
      color: import("three").Color;
      screenSpaceRadius: boolean;
      gammaCorrection: boolean;
      transparencyAware: boolean;
    };
    autoDetectTransparency: boolean;
    setQualityMode(mode: "Performance" | "Low" | "Medium" | "High" | "Ultra"): void;
  }
}
