import { hydrate, mount } from "svelte";
import Walk from "./Walk.svelte";
import "./walk.css";

const target = document.getElementById("walk")!;
if (target.hasChildNodes()) hydrate(Walk, { target });
else mount(Walk, { target });
