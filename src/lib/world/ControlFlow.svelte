<script lang="ts">
  import { T, useTask } from "@threlte/core";
  import WireLink from "./WireLink.svelte";
  import WireShape from "./WireShape.svelte";
  import { strokeLine } from "./wire-geometry.svelte";

  interface Props {
    variant: "entry" | "branch" | "loop";
    reduced: boolean;
  }

  let { variant, reduced }: Props = $props();

  // The world is a control-flow graph, drawn the way a disassembler draws one:
  // basic blocks as plates with their instructions inside, edges between them,
  // and a packet travelling the edge to show which way control moves.
  //
  // This is the signature of a reversing tool. The wireframe it replaces - a
  // laptop, three collaborators, elastic compute bars - described a cloud
  // product, and no amount of new copy could make that read as a lab.
  interface Block {
    x: number;
    y: number;
    w: number;
    h: number;
    lines: number;
    tone: number;
  }

  interface Edge {
    points: Array<[number, number, number]>;
    phase: number;
  }

  interface Graph {
    blocks: Block[];
    edges: Edge[];
  }

  // A block is 2.6 x 1.15 world units, which lands at roughly nine character
  // cells across and three down: enough for a header bar and two instruction
  // lines to survive the ASCII sampler.
  const BLOCK = { w: 2.6, h: 1.15, depth: 0.045 };

  const GRAPHS: Record<Props["variant"], Graph> = {
    // Entry, a straight run, then a call that returns into the next block.
    entry: {
      blocks: [
        { x: -5.0, y: 1.45, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.13 },
        { x: -1.9, y: 1.45, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.15 },
        { x: 1.4, y: 1.45, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.12 },
        { x: 4.5, y: 1.45, w: 2.2, h: BLOCK.h, lines: 2, tone: 0.2 },
        { x: -1.35, y: -0.35, w: 1.9, h: 0.95, lines: 1, tone: 0.09 },
      ],
      edges: [
        { points: [[-3.68, 1.45, 0.2], [-3.22, 1.45, 0.2]], phase: 0 },
        { points: [[-0.58, 1.45, 0.2], [-0.12, 1.45, 0.2]], phase: 0.25 },
        { points: [[2.72, 1.45, 0.2], [3.18, 1.45, 0.2]], phase: 0.5 },
        { points: [[-0.6, 1.05, 0.2], [-0.6, 0.6, 0.2], [-0.6, 0.2, 0.2]], phase: 0.75 },
      ],
    },
    // A conditional: two arms, then a merge.
    branch: {
      blocks: [
        { x: -5.0, y: 1.6, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.13 },
        { x: -1.8, y: 2.35, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.17 },
        { x: -1.8, y: 0.2, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.1 },
        { x: 1.5, y: 1.25, w: 2.7, h: 1.2, lines: 3, tone: 0.14 },
        { x: 4.7, y: 0.35, w: 2.2, h: 1.05, lines: 2, tone: 0.21 },
      ],
      edges: [
        { points: [[-3.68, 1.75, 0.2], [-3.22, 2.1, 0.2], [-3.12, 2.35, 0.2]], phase: 0 },
        { points: [[-3.68, 1.4, 0.2], [-3.3, 0.85, 0.2], [-3.12, 0.4, 0.2]], phase: 0.34 },
        { points: [[-0.48, 2.35, 0.2], [0.1, 2.0, 0.2], [0.1, 1.55, 0.2]], phase: 0.62 },
        { points: [[-0.48, 0.35, 0.2], [0.1, 0.75, 0.2], [0.1, 1.0, 0.2]], phase: 0.82 },
        { points: [[2.86, 1.1, 0.2], [3.55, 0.8, 0.2]], phase: 0.95 },
      ],
    },
    // A loop: the back edge is the shape everyone recognises.
    loop: {
      blocks: [
        { x: -5.0, y: 1.35, w: BLOCK.w, h: BLOCK.h, lines: 2, tone: 0.13 },
        { x: -1.9, y: 1.35, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.16 },
        { x: 1.4, y: 1.35, w: 2.2, h: BLOCK.h, lines: 2, tone: 0.24 },
        { x: 1.15, y: -0.5, w: BLOCK.w, h: BLOCK.h, lines: 3, tone: 0.11 },
        { x: 4.7, y: 0.4, w: 2.2, h: 1.05, lines: 2, tone: 0.19 },
      ],
      edges: [
        { points: [[-3.68, 1.35, 0.2], [-3.22, 1.35, 0.2]], phase: 0 },
        { points: [[-0.58, 1.35, 0.2], [0.28, 1.35, 0.2]], phase: 0.22 },
        { points: [[1.4, 0.76, 0.2], [1.4, 0.1, 0.2]], phase: 0.46 },
        // the back edge, climbing from the loop body to the header
        // climbs from the loop body and re-enters the header block from below
        { points: [[1.15, -1.12, 0.2], [1.15, -1.55, 0.2], [-1.9, -1.55, 0.2], [-1.9, 0.72, 0.2]], phase: 0.7 },
        { points: [[2.52, 1.0, 0.2], [3.55, 0.75, 0.2]], phase: 0.9 },
      ],
    },
  };

  const graph = $derived(GRAPHS[variant]);

  /** Instruction lines inside one block, drawn as strokes so the sampler sees
   * them as text filling a node rather than as a solid plate.
   * @param block Block the node being drawn
   * @returns Line[] one stroke per instruction line
   */
  function blockLines(block: Block) {
    const lines = [];
    for (let index = 0; index < block.lines; index += 1) {
      const top = block.y + block.h / 2 - 0.34 - index * 0.24;
      const width = index === block.lines - 1 ? block.w * 0.42 : block.w * 0.66;
      lines.push(
        strokeLine(
          [
            [block.x - block.w / 2 + 0.2, top, 0.12],
            [block.x - block.w / 2 + 0.2 + width, top, 0.12],
          ],
          0.3,
        ),
      );
    }
    return lines;
  }

  /** Heading of the final segment of an edge, so its arrowhead points the way
   * control actually leaves the block.
   * @param points Array of world-space points along the edge
   * @returns number rotation about Z in radians
   */
  function heading(points: Array<[number, number, number]>): number {
    const last = points[points.length - 1];
    const previous = points[points.length - 2] ?? points[0];
    return Math.atan2(last[1] - previous[1], last[0] - previous[0]);
  }

  /** Where an arrowhead sits: just short of the block it enters.
   * @param points Array of world-space points along the edge
   * @returns [number, number, number] world-space position
   */
  function tip(points: Array<[number, number, number]>): [number, number, number] {
    const last = points[points.length - 1];
    const previous = points[points.length - 2] ?? points[0];
    const length = Math.hypot(last[0] - previous[0], last[1] - previous[1]) || 1;
    const inset = 0.13;
    return [last[0] - ((last[0] - previous[0]) / length) * inset, last[1] - ((last[1] - previous[1]) / length) * inset, 0.2];
  }

  let elapsed = $state(0);
  useTask((delta) => {
    if (reduced) return;
    elapsed += delta;
  });

  $effect(() => () => {
    for (const line of graph.blocks.flatMap(blockLines)) {
      line.geometry.dispose();
      const material = line.material;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material.dispose();
    }
  });
</script>

<T.Group
  name="Control-flow graph: basic blocks, edges and a travelling packet"
  scale={[1.46, 1.46, 1.46]}
  position={[0, -0.4, 0]}
>
  {#each graph.blocks as block}
    <T.Group>
      <WireShape
        kind="slab"
        size={[block.w, block.h, BLOCK.depth]}
        radius={0.06}
        position={[block.x, block.y, 0]}
        tone={block.tone}
        edge={0.88}
      />
      <WireShape
        kind="box"
        size={[block.w * 0.88, 0.13, 0.02]}
        position={[block.x, block.y + block.h / 2 - 0.12, 0.11]}
        tone={0.34}
        edge={0}
      />
      {#each blockLines(block) as line}
        <T is={line} />
      {/each}
      <!-- the block's own address, the way a disassembler labels a basic block -->
      <T.Group position={[block.x, block.y - block.h / 2 - 0.22, 0.12]}>
        <WireShape
          kind="box"
          size={[0.82, 0.05, 0.015]}
          tone={0.62}
          edge={0}
        />
      </T.Group>
    </T.Group>
  {/each}

  {#each graph.edges as edge}
    <WireLink points={edge.points} phase={edge.phase} {reduced} packetSize={0.062} />
    <T.Mesh position={tip(edge.points)} rotation={[0, 0, heading(edge.points)]}>
      <T.ConeGeometry args={[0.075, 0.2, 4]} />
      <T.MeshBasicMaterial color={0xc8c8c8} />
    </T.Mesh>
  {/each}
</T.Group>
