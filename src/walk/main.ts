import { mount } from "svelte";
import Walk from "./Walk.svelte";
import "./walk.css";

// Screens and placards are painted into canvases once, so the terminal face has
// to be loaded before the first paint or they fall back to the system monospace.
document.fonts
  .load('500 32px "Terminal"')
  .catch(() => undefined)
  .then(() => mount(Walk, { target: document.getElementById("walk")! }));
