#!/usr/bin/env node
// Renders a Remotion composition and keeps, beside the video, what it was made from:
//   <name>.steps.json  composition, project, fps, frames, and the scenes the composition passes as props.scenes
//   <name>.src/        a copy of the project's src/ as it was at render time
// The scenes come from the same data the composition renders, so they can't drift from the video.
// usage: node render.mjs <remotion-project> <composition-id> <out.mp4>
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const [project, id, out] = process.argv.slice(2).map((a, i) => (i === 1 ? a : a && resolve(a)));
if (!project || !id || !out) throw new Error("usage: node render.mjs <remotion-project> <composition-id> <out.mp4>");
// Remotion downloads its browser beside the nearest package.json above the working directory: the base's, not ours.
process.chdir(project);
// The project's own Remotion, not one of ours.
const need = createRequire(join(project, "package.json")); // found in the folders above too (the base)
const { bundle } = need("@remotion/bundler");
const { selectComposition, renderMedia } = need("@remotion/renderer");

// No cache: Remotion keeps one of ~250 MB per entry point, and every topic has its own.
const serveUrl = await bundle({ entryPoint: join(project, "src", "index.ts"), enableCaching: false });
const composition = await selectComposition({ serveUrl, id });
const base = out.replace(/\.mp4$/, "");
// Copy the source first: the copy is what was bundled even if src/ changes while it renders.
rmSync(`${base}.src`, { recursive: true, force: true });
cpSync(join(project, "src"), `${base}.src`, { recursive: true });
let shown = -1;
await renderMedia({
  serveUrl,
  composition,
  codec: "h264",
  outputLocation: out,
  onProgress: ({ progress }) => {
    const p = Math.floor(progress * 10);
    if (p !== shown) process.stdout.write(`${(shown = p) * 10}% `);
  },
});
const { fps, durationInFrames, props } = composition;
writeFileSync(
  `${base}.steps.json`,
  JSON.stringify({ composition: id, project: resolve(project), fps, durationInFrames, renderedAt: new Date().toISOString(), src: resolve(`${base}.src`), scenes: props.scenes ?? null }, null, 2),
);
console.log(`\n${out}\n${base}.steps.json${props.scenes ? "" : "  (no props.scenes: steps will be guessed from the picture)"}`);
