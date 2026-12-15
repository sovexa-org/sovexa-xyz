import { hydrate, mount } from "svelte";
import Walk from "./Walk.svelte";
import "./walk.css";

const target = document.getElementById("walk")!;
// The static entry contains Tokyo's menu only.
if (new URLSearchParams(location.search).has("district")) target.replaceChildren();
if (target.hasChildNodes()) hydrate(Walk, { target });
else mount(Walk, { target });
