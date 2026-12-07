<script lang="ts">
  import { Canvas, T } from "@threlte/core";

  let powered = $state(true);
  let booted = $state(false);
  let dragOrigin = $state<number | null>(null);
  let rotation = $state(0);

  /** Toggles the computer power state and resets its boot screen. */
  function togglePower(): void {
    powered = !powered;
    booted = false;
  }

  /** Boots the computer when power is available. */
  function bootSystem(): void {
    if (powered) booted = !booted;
  }
  /** Starts pointer tracking for horizontal computer rotation. */
  function beginDrag(event: PointerEvent): void {
    dragOrigin = event.clientX;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  /** Rotates the computer within a restrained viewing angle. */
  function moveDrag(event: PointerEvent): void {
    if (dragOrigin === null) return;
    rotation = Math.max(
      -0.28,
      Math.min(0.28, rotation + (event.clientX - dragOrigin) * 0.001),
    );
    dragOrigin = event.clientX;
  }

  /** Ends pointer tracking and preserves the selected viewing angle. */
  function endDrag(): void {
    dragOrigin = null;
  }
</script>

<svelte:head>
  <title>Ardor Retro Computer — Explore on a Phosphor CRT</title>
  <meta
    name="description"
    content="An interactive phosphor-lit portrait of a computer from another era."
  />
</svelte:head>

<main class:off={!powered}>
  <header class="topbar">
    <a class="wordmark" href="#home" aria-label="Ardor home">
      <span class="mark">A</span><span>
        ARDOR<span class="wordmark-period">.</span>
      </span>
    </a>
    <div class="top-meta">
      <span class="status-light"></span><span>
        {powered ? "SYSTEM ONLINE" : "SYSTEM OFFLINE"}
      </span><span class="meta-divider">/</span><span>MODEL 01 — 1984</span>
    </div>
    <button
      class="power-button"
      onclick={togglePower}
      aria-label={powered ? "Turn computer off" : "Turn computer on"}
    >
      <span class:lit={powered}></span>{powered ? "POWER OFF" : "POWER ON"}
    </button>
  </header>

  <section class="experience" id="home" aria-label="Interactive retro computer">
    <div class="scene-label label-left">
      <span>FIG. 001</span><span>PERSONAL COMPUTING</span>
    </div>
    <div class="scene-label label-right">
      <span>45° 31′ N</span><span>MEMORY / 64 KB</span>
    </div>
    <div
      class="computer-stage"
      role="img"
      aria-label="Amber phosphor illustration of a vintage computer"
      onpointerdown={beginDrag}
      onpointermove={moveDrag}
      onpointerup={endDrag}
      onpointercancel={endDrag}
      style:--rotation={rotation + "rad"}
    >
      {#if powered}
        <div class="computer">
          <div class="monitor-shell">
            <div class="screen-bezel">
              <div class="screen">
                {#if booted}<div class="boot-message">
                    <span>ARDOR OS 1.0</span><span>READY_</span><span>
                      PRESS ANY KEY TO CONTINUE
                    </span>
                  </div>{:else}<div class="terminal-art">
                    <div class="terminal-title">A R D O R</div>
                    <div class="terminal-glyphs">
                      ▐▌ ▐▌ ▄▄▄ ▐▌ ▐▌<br />▐▌ ▐▌ █ █ ▐▌ ▐▌<br />▐▌▄▐▌ █▄▄▄█
                      ▐▌▄▐▌<br />▐▌ ▐▌ █ █ ▐▌ ▐▌
                    </div>
                    <div class="terminal-lines">
                      <span>ARDOR SYSTEMS MODEL 01</span><span>
                        MEMORY CHECK ....... 64K OK
                      </span><span>PHOSPHOR DISPLAY ONLINE</span><span>
                        A MACHINE REMEMBERED.
                      </span>
                    </div>
                    <div class="cursor"></div>
                  </div>{/if}
                <div class="scanlines"></div>
              </div>
              <span class="screen-led"></span>
            </div>
          </div>
          <div class="monitor-neck"></div>
          <div class="computer-base">
            <div class="vents">
              {#each Array(11) as _}<i></i>{/each}
            </div>
            <div class="brand-stamp">ARDOR <span>®</span></div>
            <button
              class="disk-slot"
              onclick={bootSystem}
              aria-label="Boot computer"
            >
              <span></span>
            </button>
          </div>
          <div class="keyboard">
            <div class="keyboard-keys">
              {#each Array(36) as _}<span></span>{/each}
            </div>
            <div class="keyboard-front"></div>
          </div>
        </div>
      {:else}<button class="wake-screen" onclick={togglePower}>
          PRESS TO WAKE
        </button>{/if}
      <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0, 8], fov: 40 }}>
        <T.AmbientLight intensity={0.12} /><T.PointLight
          position={[0, 1.5, 2]}
          intensity={powered ? 1.6 : 0.05}
          color={0xff6b22}
          distance={8}
        /><T.Mesh position={[-2.15, 0.45, -0.15]}>
          <T.SphereGeometry args={[0.035, 8, 8]} /><T.MeshBasicMaterial
            color={0xff8a35}
          />
        </T.Mesh>
      </Canvas>
    </div>
    <div class="hero-copy">
      <p class="eyebrow"><span></span> AN EXERCISE IN REMEMBERING</p>
      <h1>Before the<br /><em>blue light.</em></h1>
      <p class="intro">
        A small window into a not-so-distant past.<br />Built for curiosity.
        Kept alive by light.
      </p>
      <button class="explore-button" onclick={bootSystem}>
        <span>{booted ? "SYSTEM READY" : "EXPLORE THE MACHINE"}</span><span
          class="button-arrow"
        >
          ↗
        </span>
      </button>
    </div>
    <div class="bottom-note">
      <span>DRAG TO EXPLORE</span><span class="note-line"></span><span>
        EST. SOMEWHERE IN 1984
      </span>
    </div>
    <div class="scroll-mark"><span>SCROLL TO DISCOVER</span><i></i></div>
  </section>
  <footer>
    <span>AN ARDOR ORIGINAL</span><span>MADE OF MEMORY &amp; PHOSPHOR</span><a
      href="#home"
    >
      BACK TO TOP ↑
    </a>
  </footer>
</main>
