#!/usr/bin/env node
// Renders a Remotion composition and keeps, beside the video, what it was made from:
//   <name>.steps.json  composition, project, fps, frames, and the scenes the composition passes as props.scenes
//   <name>.src/        a copy of the project's src/ as it was at render time
// The scenes come from the same data the composition renders, so they can't drift from the video.
// usage: node render.mjs <remotion-project> <composition-id> <out.mp4>
import { cpSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [project, id, out] = process.argv.slice(2).map((a, i) => (i === 1 ? a : a && resolve(a)));
if (!project || !id || !out) throw new Error("usage: node render.mjs <remotion-project> <composition-id> <out.mp4>");
// steps.mjs finds the files beside it by this name, and takes only .mp4
if (!/\.mp4$/i.test(out)) throw new Error(`出力の名前は .mp4 で終える：${out}`);
const base = out.slice(0, -4);
// Remotion downloads its browser beside the nearest package.json above the working directory: the base's, not ours.
process.chdir(project);
// The project's own Remotion, not one of ours.
const need = createRequire(join(project, "package.json")); // found in the folders above too (the base)
const { bundle } = need("@remotion/bundler");
const { selectComposition, renderMedia } = need("@remotion/renderer");

// Copy the source first: the copy is what was bundled even if src/ changes while it renders. It replaces the old
// copy only once the video is made, so a failed render leaves the old video with its own source.
const src = `${base}.src.${process.pid}`;
cpSync(join(project, "src"), src, { recursive: true });
// Our own folder for the bundle (Remotion's default is a new one in $TMPDIR each time, never removed).
const bundleDir = mkdtempSync(join(tmpdir(), "explain-video-bundle-"));
// Both go however it ends: made, failed, or ^C.
process.on("exit", () => {
  rmSync(src, { recursive: true, force: true });
  rmSync(bundleDir, { recursive: true, force: true });
});
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) process.on(signal, () => process.exit(code));

// No cache: Remotion keeps one of ~250 MB per entry point, and every topic has its own.
// The topic's public/: by default Remotion takes the one beside the base's package.json.
const serveUrl = await bundle({ entryPoint: join(project, "src", "index.ts"), enableCaching: false, outDir: bundleDir, publicDir: join(project, "public") });
const composition = await selectComposition({ serveUrl, id });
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
rmSync(`${base}.src`, { recursive: true, force: true });
renameSync(src, `${base}.src`);
const { fps, durationInFrames, props } = composition;
writeFileSync(
  `${base}.steps.json`,
  JSON.stringify({ composition: id, project: resolve(project), fps, durationInFrames, renderedAt: new Date().toISOString(), src: resolve(`${base}.src`), scenes: props.scenes ?? null }, null, 2),
);
console.log(`\n${out}\n${base}.steps.json${props.scenes ? "" : "  (no props.scenes: steps will be guessed from the picture)"}`);
// A voiced scene should step a line at a time: said here, or two lines play as one step and no one sees it.
// The video is made by now: a failure here is said, not taken for the render's.
try {
  const off = (await import("./steps.mjs")).unlike(out);
  if (off.length) console.log(`\n一歩が字幕の行と合わない（SKILL.md の「声を付ける」）：\n${off.join("\n")}`);
} catch (e) {
  console.log(`\n一歩と字幕の行を比べられなかった：${String(e.message).split("\n")[0]}`);
}
