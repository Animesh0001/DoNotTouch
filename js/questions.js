// Round definitions now live in shared/levels.js so the browser and the multiplayer server
// use one source of truth. Add new levels there; this module re-exports them under the
// original names for backwards compatibility.
export { LEVELS as rounds, LEVEL_COUNT as ROUND_COUNT } from "../shared/levels.js";
