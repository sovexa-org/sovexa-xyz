<script lang="ts">
  import { T } from "@threlte/core";
  import { onDestroy } from "svelte";
  import { ConeGeometry, LineBasicMaterial, MeshBasicMaterial } from "three";
  import WireLink from "./WireLink.svelte";
  import WireShape from "./WireShape.svelte";
  import { greyTone, lineGeometry } from "./wire-geometry.svelte";
  import { BLOCK, GRAPHS, type Block, type GraphVariant } from "./control-flow-graph";

  interface Props {
    variant: GraphVariant;
    reduced: boolean;
  }

  let { variant, reduced }: Props = $props();

  // The world is a control-flow graph, drawn the way a disassembler draws one:
  // basic blocks as plates with their instructions inside, edges between them,
  // and a packet travelling the edge to show which way control moves.
  //
  // The geometry lives in control-flow-graph.ts so the terminal can read the same
  // block and edge counts the view draws, instead of restating them by hand.

  const graph = $derived(GRAPHS[variant]);

  const lineMaterial = new LineBasicMaterial({ color: greyTone(0.3) });
  const arrowGeometry = new ConeGeometry(0.075, 0.2, 4);
  const arrowMaterial = new MeshBasicMaterial({ color: 0xffffff });

  /** Instruction lines inside one block, drawn as strokes so the sampler sees
   * them as text filling a node rather than as a solid plate.
   * @param block Block the node being drawn
   * @returns BufferGeometry[] one stroke geometry per instruction line
   */
  function blockLineGeometries(block: Block) {
    const geometries = [];
    for (let index = 0; index < block.lines; index += 1) {
      const top = block.y + block.h / 2 - 0.34 - index * 0.24;
      const width = index === block.lines - 1 ? block.w * 0.42 : block.w * 0.66;
      geometries.push(
        lineGeometry([
          [block.x - block.w / 2 + 0.2, top, 0.12],
          [block.x - block.w / 2 + 0.2 + width, top, 0.12],
        ]),
      );
    }
    return geometries;
  }

  const blockGeometries = $derived(graph.blocks.map(blockLineGeometries));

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

  $effect(() => {
    const groups = blockGeometries;
    return () => {
      for (const geometries of groups) {
        for (const geometry of geometries) geometry.dispose();
      }
    };
  });

  onDestroy(() => {
    lineMaterial.dispose();
    arrowGeometry.dispose();
    arrowMaterial.dispose();
  });
</script>

<T.Group
  name="Control-flow graph: basic blocks, edges and a travelling packet"
  scale={[1.46, 1.46, 1.46]}
  position={[0, -0.4, 0]}
>
  {#each graph.blocks as block, blockIndex (block)}
    <T.Group>
      <WireShape
        kind="slab"
        size={[block.w, block.h, BLOCK.depth]}
        radius={0.06}
        position={[block.x, block.y, 0]}
        tone={block.tone}
        edge={1}
      />
      <WireShape
        kind="box"
        size={[block.w * 0.88, 0.13, 0.02]}
        position={[block.x, block.y + block.h / 2 - 0.12, 0.11]}
        tone={0.62}
        edge={0}
      />
      {#each blockGeometries[blockIndex] as lineGeo (lineGeo)}
        <T.Line geometry={lineGeo} material={lineMaterial} />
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

  {#each graph.edges as edge (edge)}
    <WireLink points={edge.points} phase={edge.phase} {reduced} packetSize={0.062} />
    <T.Mesh
      geometry={arrowGeometry}
      material={arrowMaterial}
      position={tip(edge.points)}
      rotation={[0, 0, heading(edge.points)]}
    />
  {/each}
</T.Group>
