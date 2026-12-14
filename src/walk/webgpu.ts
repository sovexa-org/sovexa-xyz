/** The small part of the WebGPU API the light tracer (gpt.ts) uses, typed
 * here because the TypeScript DOM library does not describe WebGPU yet,
 * and the few flag values it needs. Names carry a `W` so they can never
 * clash with the DOM's own once it gains them. */

export interface WGpu {
  requestAdapter(options?: { powerPreference?: "low-power" | "high-performance" }): Promise<WAdapter | null>;
}

export interface WAdapterInfo {
  vendor?: string;
  architecture?: string;
  description?: string;
  isFallbackAdapter?: boolean;
}

export interface WAdapter {
  readonly features: ReadonlySet<string>;
  readonly limits: Record<string, number>;
  readonly info?: WAdapterInfo;
  requestDevice(descriptor?: { requiredFeatures?: string[]; requiredLimits?: Record<string, number>; label?: string }): Promise<WDevice>;
}

export interface WDeviceLostInfo {
  reason: "unknown" | "destroyed";
  message: string;
}

export interface WError {
  message: string;
}

export interface WDevice extends EventTarget {
  readonly features: ReadonlySet<string>;
  readonly limits: Record<string, number>;
  readonly queue: WQueue;
  readonly lost: Promise<WDeviceLostInfo>;
  createBuffer(descriptor: { size: number; usage: number; mappedAtCreation?: boolean; label?: string }): WBuffer;
  createShaderModule(descriptor: { code: string; label?: string }): WShaderModule;
  createBindGroupLayout(descriptor: { entries: WBindGroupLayoutEntry[]; label?: string }): WBindGroupLayout;
  createPipelineLayout(descriptor: { bindGroupLayouts: WBindGroupLayout[]; label?: string }): WPipelineLayout;
  createComputePipelineAsync(descriptor: { layout: WPipelineLayout; compute: { module: WShaderModule; entryPoint: string }; label?: string }): Promise<WComputePipeline>;
  createBindGroup(descriptor: { layout: WBindGroupLayout; entries: { binding: number; resource: { buffer: WBuffer; offset?: number; size?: number } }[]; label?: string }): WBindGroup;
  createCommandEncoder(descriptor?: { label?: string }): WCommandEncoder;
  createQuerySet(descriptor: { type: "timestamp"; count: number; label?: string }): WQuerySet;
  pushErrorScope(filter: "validation" | "out-of-memory" | "internal"): void;
  popErrorScope(): Promise<WError | null>;
  destroy(): void;
}

export interface WBindGroupLayoutEntry {
  binding: number;
  visibility: number;
  buffer: { type: "uniform" | "storage" | "read-only-storage"; hasDynamicOffset?: boolean; minBindingSize?: number };
}

export interface WQueue {
  writeBuffer(buffer: WBuffer, offset: number, data: ArrayBufferView | ArrayBuffer, dataOffset?: number, size?: number): void;
  submit(buffers: WCommandBuffer[]): void;
  onSubmittedWorkDone(): Promise<void>;
}

export interface WBuffer {
  readonly size: number;
  mapAsync(mode: number, offset?: number, size?: number): Promise<void>;
  getMappedRange(offset?: number, size?: number): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

export interface WCompilationMessage {
  type: "error" | "warning" | "info";
  message: string;
  lineNum: number;
  linePos: number;
}

export interface WShaderModule {
  getCompilationInfo(): Promise<{ messages: readonly WCompilationMessage[] }>;
}

export type WBindGroupLayout = object;
export type WPipelineLayout = object;
export type WBindGroup = object;
export type WCommandBuffer = object;

export interface WComputePipeline {
  getBindGroupLayout(index: number): WBindGroupLayout;
}

export interface WQuerySet {
  destroy(): void;
}

export interface WCommandEncoder {
  beginComputePass(descriptor?: { timestampWrites?: { querySet: WQuerySet; beginningOfPassWriteIndex?: number; endOfPassWriteIndex?: number }; label?: string }): WComputePass;
  copyBufferToBuffer(source: WBuffer, sourceOffset: number, destination: WBuffer, destinationOffset: number, size: number): void;
  resolveQuerySet(querySet: WQuerySet, firstQuery: number, queryCount: number, destination: WBuffer, destinationOffset: number): void;
  finish(): WCommandBuffer;
}

export interface WComputePass {
  setPipeline(pipeline: WComputePipeline): void;
  setBindGroup(index: number, group: WBindGroup, dynamicOffsets?: number[]): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  end(): void;
}

/** GPUBufferUsage, GPUMapMode and GPUShaderStage values (fixed by the spec). */
export const BufferUsage = {
  MAP_READ: 0x0001,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  QUERY_RESOLVE: 0x0200,
} as const;
export const MAP_READ = 0x0001;
export const STAGE_COMPUTE = 0x4;
