#!/usr/bin/env node
// Makes a page that shows an mp4 one step at a time, like slides.
// A step plays until the picture stops changing (a caption has finished appearing), then pauses there.
// usage: node steps.mjs <video.mp4> <out-dir>   → <out-dir>/index.html and a link to the video
//        node steps.mjs --term <video.mp4>       → the same steps in this terminal (P sends it to ArtiTail)
//        node steps.mjs --send <video.mp4> [project] [title]   → sends it to ArtiTail, says where it is
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { appendFileSync, existsSync, realpathSync, mkdirSync, readdirSync, readFileSync, symlinkSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Freezes from ffmpeg's freezedetect log → the times a step should stop at.
// A freeze that starts within `blip` s of the previous one's end is the same pause (a one-frame flicker), not a new step.
// ponytail: stops are guessed from the picture; once a video has a timeline, take the stops from it instead.
export function stops(log, blip = 0.25) {
  const out = [];
  let lastEnd = -Infinity;
  for (const m of log.matchAll(/freeze_(start|end): ([\d.]+)/g)) {
    const t = Number(m[2]);
    if (m[1] === "end") lastEnd = t;
    else if (t - lastEnd >= blip) out.push(t);
  }
  return out;
}

// What render.mjs wrote beside the video, if it was rendered that way: the scenes are certain, not guessed.
const sidecar = (video) => {
  const f = video.replace(/\.mp4$/, ".steps.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
};

// The scene on screen at t seconds: the last one started by then (a stop is never inside a fade, the picture is still).
export const sceneAt = (side, t) => side?.scenes?.findLast((c) => c.from <= Math.round(t * side.fps))?.name ?? null;

// The component a scene renders, from the literal ["Name", seconds, Component] in the source the video was rendered from,
// and that component's definition: up to the next top-level declaration.
export function componentOf(files, scene) {
  for (const [file, text] of files) {
    // The length may be an expression (length(L7)): the component is what comes last before the ].
    const comp = text.match(new RegExp(`\\[\\s*"${scene}"\\s*,[^\\]]*,\\s*(\\w+)\\s*\\]`))?.[1];
    if (!comp) continue;
    const lines = text.split("\n");
    const a = lines.findIndex((l) => new RegExp(`^(export )?(const|function) ${comp}\\b`).test(l));
    if (a < 0) return { file, comp, from: 0, to: 0, code: "" };
    let b = lines.findIndex((l, i) => i > a && /^(export )?(const|function|type|interface) /.test(l));
    if (b < 0) b = lines.length;
    while (b > a && !lines[b - 1].trim()) b--;
    return { file, comp, from: a + 1, to: b, code: lines.slice(a, b).join("\n") };
  }
  return null;
}

// The file that holds a composition's component: <Composition id="…" component={X}> and X's import in the same file.
export function compositionFile(files, id) {
  for (const [, text] of files) {
    const at = text.indexOf(`id="${id}"`);
    if (at < 0) continue;
    const comp = text.slice(at).match(/component=\{(\w+)\}/)?.[1];
    const from = comp && text.match(new RegExp(`import\\s*\\{[^}]*\\b${comp}\\b[^}]*\\}\\s*from\\s*"\\./([\\w.-]+)"`))?.[1];
    if (from) return files.find(([f]) => f === from || f.replace(/\.tsx?$/, "") === from)?.[0] ?? null;
  }
  return null;
}

// ArtiTail (the owner's artifact viewer, on their tailnet): the video with what it was made from, so its "Ask AI"
// answers from the scenes' code, the reader and the checks, not only the frame. Sent with curl as diagwalk's P does:
// a video is too big for the MCP tool. Where to: ARTITAIL_URL, else diagwalk's ~/.diagwalk/artitail-url.
const artitailUrl = () => {
  let u = process.env.ARTITAIL_URL;
  if (!u) try { u = readFileSync(join(homedir(), ".diagwalk", "artitail-url"), "utf8").split("\n")[0]; } catch {}
  u = u?.trim().replace(/\/+$/, "");
  return u && /^https?:\/\/\S+$/.test(u) ? u : null;
};
// -q first: no ~/.curlrc. No proxy: the code goes only to ArtiTail. Text with --form-string: -F reads a file for a value
// starting with @ or <. The video first: the viewer opens the first file.
export const curlArgs = (url, { title, project, id }, files) => [
  "-q", "-sS", "--noproxy", "*", "--proto", "=http,https", "--connect-timeout", "5", "--max-time", "600", "-w", "\n%{http_code}",
  "--form-string", `title=${title}`, "--form-string", "description=/explain-video の解説動画。src/ は場面の TSX、reader.md は読み手、checks.json は確かめたこと、qa.md は見ながらの問答。",
  "--form-string", "tags=explain-video,video", "--form-string", `project=${project}`, ...(id ? ["--form-string", `id=${id}`] : []),
  ...files.flatMap(([path, name]) => ["-F", `file=@${path};filename=${name}`]),
  `${url}/api/artifacts`,
];
// What ArtiTail stored: its id (12 lowercase hex digits), version and viewer URL.
export function artitailReply(code, body) {
  if (code < 200 || code >= 300) throw new Error(`ArtiTail が受け付けない（${code}）：${body.trim().slice(0, 200)}`);
  let v = null;
  try { v = JSON.parse(body); } catch {}
  const [id, version, view] = [v?.artifact?.id, v?.artifact?.version, v?.view_url];
  if (!/^[0-9a-f]{12}$/.test(id ?? "") || !Number.isInteger(version) || typeof view !== "string") throw new Error("ArtiTail の答えが読めない");
  return { id, version, view };
}
// Sends it as a new version of what was sent before (the id, project and title are kept beside the video).
export async function send(video, { project, title } = {}) {
  const url = artitailUrl();
  if (!url) throw new Error("ArtiTail の URL がない。ARTITAIL_URL に入れるか、~/.diagwalk/artitail-url に書く");
  video = resolve(video);
  const side = sidecar(video);
  const memoFile = video.replace(/\.mp4$/, ".artitail.json");
  const memo = existsSync(memoFile) ? JSON.parse(readFileSync(memoFile, "utf8")) : {};
  const meta = { title: title || memo.title || basename(video, ".mp4"), project: project ?? memo.project ?? "" };
  const files = [[video, basename(video)]];
  if (side?.src && existsSync(side.src)) for (const f of readdirSync(side.src).filter((f) => /\.tsx?$/.test(f))) files.push([join(side.src, f), `src/${f}`]);
  for (const f of ["reader.md", "checks.json"]) if (side?.project && existsSync(join(side.project, f))) files.push([join(side.project, f), f]);
  const qaFile = video.replace(/\.mp4$/, ".qa.jsonl");
  const qa = existsSync(qaFile) ? readFileSync(qaFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.video === video) : [];
  const qaMd = join(tmpdir(), `steps-qa-${process.pid}.md`);
  if (qa.length) {
    writeFileSync(qaMd, `# 見ながらの問答\n\n${qa.map((e) => `## ${e.step} 歩目${e.scene ? `（${e.scene}）` : ""}：${e.q}\n\n${e.a}\n`).join("\n")}`);
    files.push([qaMd, "qa.md"]);
  }
  // curl's -F ends a path at ; and takes , and " as its own
  const odd = files.find(([path]) => /[;,"]/.test(path));
  if (odd) throw new Error(`送れない名前のファイル：${odd[0]}`);
  const post = (id) =>
    new Promise((ok, fail) => {
      const p = spawn("curl", curlArgs(url, { ...meta, id }, files), { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.on("error", fail);
      p.on("close", () => {
        const i = out.lastIndexOf("\n");
        const code = Number(out.slice(i + 1));
        if (code) ok([code, out.slice(0, i)]);
        else fail(new Error(`ArtiTail に届かない（Tailscale はつながっている？）：${err.trim()}`));
      });
    });
  try {
    const known = /^[0-9a-f]{12}$/.test(memo.id ?? "") ? memo.id : null;
    let [code, body] = await post(known);
    // Deleted in ArtiTail: a new artifact. Only ArtiTail's own "not found" (a wrong URL's 404 says something else)
    if (known && code === 404 && body.trim() === "not found") [code, body] = await post(null);
    const r = artitailReply(code, body);
    writeFileSync(memoFile, JSON.stringify({ id: r.id, ...meta, view: r.view }, null, 2) + "\n");
    return r;
  } finally {
    rmSync(qaMd, { force: true });
  }
}

// Keys in what the terminal sent: one read can hold several (pressed during playback, or pasted), and a key's escape
// sequence can come split over two reads. An unfinished one at the end is held for the rest, unless `all` (then it's esc).
export function splitKeys(text, all = false) {
  const held = all ? "" : (text.match(/\x1b(\[[?0-9;]*|O|_[^\x1b]*\x1b?)?$/)?.[0] ?? "");
  const rest = text.slice(0, text.length - held.length);
  return { keys: rest.match(/\x1b_[^\x1b]*\x1b\\|\x1b\[[?0-9;]*[A-Za-z~]|\x1bO[A-Za-z]|[\s\S]/gu) ?? [], held };
}

// Each scene's heading, as the viewer shows it: the title="…" in its component (parts.tsx's <Scene title>), if it has one.
export function headings(files, side) {
  const file = side ? compositionFile(files, side.composition) : null;
  const mine = file ? files.filter(([f]) => f === file) : files;
  return Object.fromEntries((side?.scenes ?? []).map(({ name }) => [name, componentOf(mine, name)?.code.match(/\btitle="([^"]+)"/)?.[1]]).filter(([, t]) => t));
}
// "送り方と、確かめたこと（Safety）": the heading for the person, the name for finding its code.
export const label = (heads, scene) => (scene ? (heads[scene] ? `${heads[scene]}（${scene}）` : scene) : "");

function demo() {
  const src = 'const A = 1;\nconst What: React.FC = () => (\n  <div/>\n);\n\nconst SCENES = [\n  ["What", 10.5, What],\n];\n';
  const c = componentOf([["x.tsx", src]], "What");
  if (componentOf([["x.tsx", src.replace("10.5", "length(L7, 2)")]], "What")?.comp !== "What") throw new Error("componentOf: an expression for the length");
  if (c?.comp !== "What" || c.from !== 2 || c.to !== 4) throw new Error(`componentOf: ${JSON.stringify(c)}`);
  const root = 'import { Other } from "./Other";\nimport { X, xFrames } from "./X";\n<Composition id="A" component={Other} />\n<Composition\n  id="XJa"\n  component={X}\n/>';
  const f = compositionFile([["Root.tsx", root], ["X.tsx", ""], ["Other.tsx", ""]], "XJa");
  if (f !== "X.tsx") throw new Error(`compositionFile: ${f}`);
  const side = { fps: 30, scenes: [{ name: "Title", from: 0, to: 108 }, { name: "What", from: 93, to: 408 }] };
  if (sceneAt(side, 1) !== "Title" || sceneAt(side, 3.2) !== "What" || sceneAt(null, 1) !== null) throw new Error("sceneAt");
  const log = "freeze_start: 0.8\nfreeze_end: 3.1\nfreeze_start: 3.6\nfreeze_end: 16.3\nfreeze_start: 16.3\nfreeze_end: 17\nfreeze_start: 18\n";
  const s = stops(log);
  if (JSON.stringify(s) !== "[0.8,3.6,18]") throw new Error(`stops: ${s}`);
  const a = curlArgs("https://a.example", { title: "T", project: "p", id: "0123456789ab" }, [["/v/x.mp4", "x.mp4"], ["/v/x.src/A.tsx", "src/A.tsx"]]);
  if (a.at(-1) !== "https://a.example/api/artifacts" || !a.includes("id=0123456789ab") || a.indexOf("file=@/v/x.mp4;filename=x.mp4") > a.indexOf("file=@/v/x.src/A.tsx;filename=src/A.tsx")) throw new Error(`curlArgs: ${a}`);
  if (curlArgs("u", { title: "T", project: "" }, []).some((x) => x.startsWith("id="))) throw new Error("curlArgs: id");
  const r = artitailReply(201, '{"artifact":{"id":"0123456789ab","version":2},"view_url":"https://a/v"}');
  if (r.id !== "0123456789ab" || r.version !== 2 || r.view !== "https://a/v") throw new Error(`artitailReply: ${JSON.stringify(r)}`);
  for (const [c, b] of [[404, "not found"], [200, '{"artifact":{"id":"x"}}']]) {
    try { artitailReply(c, b); throw new Error(`artitailReply took ${c} ${b}`); } catch (e) { if (e.message.startsWith("artitailReply")) throw e; }
  }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (!eq(splitKeys("a\x1b[C "), { keys: ["a", "\x1b[C", " "], held: "" })) throw new Error("splitKeys: whole");
  if (!eq(splitKeys("a\x1b"), { keys: ["a"], held: "\x1b" }) || !eq(splitKeys("\x1b["), { keys: [], held: "\x1b[" })) throw new Error("splitKeys: held");
  if (!eq(splitKeys("\x1b[" + "C"), { keys: ["\x1b[C"], held: "" }) || !eq(splitKeys("\x1b", true), { keys: ["\x1b"], held: "" })) throw new Error("splitKeys: joined");
  if (!eq(splitKeys("\x1b_Gi=31;OK\x1b\\\x1b[?1;2c"), { keys: ["\x1b_Gi=31;OK\x1b\\", "\x1b[?1;2c"], held: "" })) throw new Error("splitKeys: replies");
  const h = headings([["Root.tsx", root], ["X.tsx", 'const Y = () => <Scene title="見出し" chapter="1">;\nconst S = [["Y", 3, Y]];']], { composition: "XJa", scenes: [{ name: "Y" }, { name: "Z" }] });
  if (!eq(h, { Y: "見出し" }) || label(h, "Y") !== "見出し（Y）" || label(h, "Z") !== "Z" || label(h, null) !== "") throw new Error(`headings: ${JSON.stringify(h)}`);
  console.log("ok");
}

// How to draw: TIMG_PIXELATION if set, else from the terminal: kitty's image protocol in Ghostty, WezTerm and kitty,
// iTerm2's in iTerm, and quarter blocks elsewhere, tmux included.
// Kitty's protocol is spoken here, not by timg: timg asks the terminal whether it's in tmux every time it starts
// with kitty (timg's src/timg.cc), saving the terminal's mode first and putting it back after with TCSAFLUSH
// (src/term-query.cc). Keys typed meanwhile are dropped, and a mode it saved at the wrong moment comes back
// (in Ghostty, arrows then showed as ^[[C). For the others, timg is told how to draw and what the background is,
// so it asks nothing (with -b auto it asks for the background color, the same way).
// Whether the terminal draws kitty images is asked, not guessed from its name (Rex speaks it too, under no name of its own).
let speaksKitty = false;
const pixelation = () => process.env.TIMG_PIXELATION ?? (speaksKitty ? "k" : { "iTerm.app": "i" }[process.env.TERM_PROGRAM] ?? "q");
// -b: told the background too. Left to find it, timg asks the terminal at start and reads the keys pressed meanwhile
// as the reply; they never arrive. The video has no transparency, so the color never shows.
const timg = (args) => ["-p", pixelation(), "-b", "black", ...args];

// How to answer: diagwalk's rule (answer in the first sentence, short sentences, prose), for the same reasons.
const HOW =
  "最初の 1 文で、問いに直接答える。「どこ」「どれ」「はい・いいえ」の問いは、その 1 文で終える。" +
  "聞かれていないことは足さない。「なぜ」「どう動く」は 3〜5 文まで。詳しくと頼まれたら長くてよい。" +
  "1 文に 1 つのことを、60 字くらいまでで書く。箇条書きにせず、文で書く。";

const findStops = (video) =>
  // ffmpeg writes the freezedetect log to stderr. -80dB: at -50dB a 30-px caption appearing on a 1080p frame is "still" and two steps merge.
  stops(execFileSync("sh", ["-c", `ffmpeg -hide_banner -nostats -i "$1" -vf freezedetect=n=-80dB:d=0.6 -an -f null - 2>&1`, "sh", video], { encoding: "utf8" }));

// The same steps in the terminal, drawn by timg (pixels in terminals that speak the kitty or iTerm image protocols).
// Where it stands goes to ~/.cache/steps/<video>/state.json, with the stopped frame as a PNG, for the agent to read.
function term(video) {
  process.stdin.setRawMode(true);
  process.stdout.write("\x1b[16t"); // the size of a character cell in pixels; the reply comes in with the keys
  // Can it draw a kitty image from a file (t=t, as the frames are sent)? A terminal that can answers OK.
  // The device attributes asked after it are answered by every terminal, so their reply says the answers are all in.
  const probe1 = join(tmpdir(), `tty-graphics-protocol-steps-${process.pid}-probe.png`);
  writeFileSync(probe1, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
  process.stdout.write(`\x1b_Gi=31,a=q,f=100,t=t;${Buffer.from(probe1).toString("base64")}\x1b\\\x1b[c`);
  process.stdout.write("探しています…");
  const s = findStops(video);
  const total = s.length + 1;
  const probe = (entry) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", entry, "-of", "csv=p=0", video], { encoding: "utf8" }).trim();
  const [num, den] = probe("stream=r_frame_rate").split("/").map(Number);
  const fps = num / den;
  const duration = Number(probe("format=duration"));
  const [vw, vh] = probe("stream=width,height").split(",").map(Number);
  let cell = null; // [width, height] in pixels, once the terminal has said
  const dir = join(homedir(), ".cache", "steps", basename(video, ".mp4")); // one per video, so two viewers don't share a frame
  mkdirSync(dir, { recursive: true });
  const startOf = (n) => (n <= 1 ? 0 : s[n - 2]);
  const endOf = (n) => (n <= s.length ? s[n - 1] + 0.15 : duration - 0.05);
  const frame = (t) => Math.round(t * fps);
  const side = sidecar(video);
  const qaFile = video.replace(/\.mp4$/, ".qa.jsonl");
  const sources = side?.src ? readdirSync(side.src).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(side.src, f), "utf8")]) : [];
  const heads = headings(sources, side);
  let step = 0;
  let mode = "watch"; // watch | input | answering
  let typed = "";
  let child = null;
  let sending = false;
  let auto = null; // while playing to the end: the timer moving the step on
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  let speed = 1;
  // When timg asks the terminal something (always, when drawing with kitty's protocol: it wants to know if it's in
  // tmux), it saves the terminal's mode, changes it, and puts the saved one back, dropping keys typed meanwhile.
  // Put raw mode back after each timg, never while one runs: a mode changed under it is the one it would restore.
  // setRawMode(true) does nothing when node thinks it's already raw, hence off and on.
  const reraw = () => { process.stdin.setRawMode(false); process.stdin.setRawMode(true); };
  const keys = () => `→ 次へ   ← 前へ   r もう一度   ${auto ? "a 止める" : "a 自動再生"}   < > 速さ   ? 質問   P ArtiTail へ   q 終わる`;

  // Shows `count` frames from frame `from` in the top `rows` rows, in real time; returns the process doing it,
  // with halt() to stop it. With kitty: ffmpeg makes PNGs, each goes to a temp file, and the terminal is told
  // its path (t=t: it reads the file and deletes it). The name must hold "tty-graphics-protocol" for it to.
  let kitty = false; // set when the terminal has answered
  let shot = 0;
  let used = 0; // rows the last picture took; what comes under it starts below
  // The columns and rows that hold the video at its own shape. Kitty stretches an image to the cells it's given.
  // Without the cell size, cells are taken as twice as tall as wide.
  const fit = (cols, rows) => {
    const [cw, ch] = cell ?? [1, 2];
    const scale = Math.min((cols * cw) / vw, (rows * ch) / vh);
    return [Math.max(1, Math.floor((vw * scale) / cw)), Math.max(1, Math.floor((vh * scale) / ch))];
  };
  // `under` goes below the picture before it plays, so the keys show while it does.
  const picture = (from, count, box, realtime, under = "") => {
    const width = process.stdout.columns || 120;
    const below = () => under && process.stdout.write(`\x1b[${used + 1};1H\x1b[2K${under}\x1b[H`);
    if (!kitty) {
      used = box;
      below();
      const p = spawn("timg", timg(["-g", `${width}x${box}`, `--frame-offset=${from}`, `--frames=${Math.max(count, 1)}`, video]), { stdio: ["ignore", "inherit", "ignore"] });
      p.halt = () => {
        p.kill("SIGINT"); // timg stops at a frame boundary
        setTimeout(() => p.kill("SIGKILL"), 500).unref();
      };
      return p;
    }
    const [cols, rows] = fit(width, box);
    used = rows;
    below();
    // Faster: read the video that much faster, and keep as many frames a second as at 1×, not more than the terminal takes.
    const fast = realtime && speed > 1;
    const p = spawn("ffmpeg", ["-v", "error", ...(realtime ? ["-readrate", String(speed)] : []), "-ss", String(from / fps), "-i", video, "-frames:v", String(Math.max(Math.ceil(count / (fast ? speed : 1)), 1)), "-vf", `${fast ? `fps=${fps / speed},` : ""}scale=1280:-2`, "-f", "image2pipe", "-c:v", "png", "-"], { stdio: ["ignore", "pipe", "ignore"] });
    const IEND = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]); // where each PNG ends
    let buf = Buffer.alloc(0);
    let live = true;
    p.stdout.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (let i; (i = buf.indexOf(IEND)) >= 0; ) {
        const image = buf.subarray(0, i + IEND.length);
        buf = buf.subarray(i + IEND.length);
        if (!live) continue;
        const file = join(tmpdir(), `tty-graphics-protocol-steps-${process.pid}-${shot++}.png`);
        writeFileSync(file, image);
        // Two ids in turn: place the new frame, then delete the one before, so nothing blinks between them.
        const id = (shot % 2) + 1;
        process.stdout.write(`\x1b[H\x1b_Ga=T,f=100,t=t,i=${id},p=1,c=${cols},r=${rows},C=1,q=2;${Buffer.from(file).toString("base64")}\x1b\\\x1b_Ga=d,d=I,i=${3 - id},q=2\x1b\\`);
      }
    });
    p.halt = () => {
      live = false;
      p.kill("SIGKILL");
    };
    return p;
  };
  const clear = () => process.stdout.write(`${kitty ? "\x1b_Ga=d,d=A,q=2\x1b\\" : ""}\x1b[2J\x1b[H`);

  // Playback runs in the background, so a key never waits for it: the next key stops it and moves on.
  // Raw mode stays on, so keys don't echo.
  let player = null;
  let framer = null;
  let shown = 0; // goes up with every draw; a draw that has been overtaken leaves the screen alone
  const png = join(dir, "frame.png");
  const stop = () =>
    new Promise((done) => {
      const p = player;
      if (!p) return done();
      p.once("close", done);
      p.halt();
    });
  const footer = () => {
    const scene = sceneAt(side, endOf(step));
    return ` ${auto ? "▶ " : ""}${speed !== 1 ? `×${speed} ` : ""}${scene ? `${label(heads, scene)} · ` : ""}${step} / ${total}    ${keys()}`;
  };
  const under = () => (mode === "watch" ? footer() : mode === "input" ? ` 質問> ${typed}` : "");
  const rows = () => (process.stdout.rows || 40) - 2;
  // toEnd: plays on to the end of the video at its own pace (it was made to be read at that pace), the step moving with it.
  const draw = async (n, play, toEnd = false) => {
    const me = ++shown;
    step = Math.min(Math.max(n, 1), total); // at once, so → → → goes three steps even while drawing
    await stop();
    if (me !== shown) return;
    const [from, to] = [frame(play ? startOf(step) : endOf(step)), frame(toEnd ? duration : endOf(step))];
    if (toEnd) {
      const [t0, s0] = [Date.now(), startOf(step)];
      auto = setInterval(() => {
        const n = Math.min(s.filter((x) => x <= s0 + ((Date.now() - t0) / 1000) * speed).length + 1, total);
        if (n === step) return;
        step = n;
        // Only between kitty frames: timg writes to the terminal on its own, and the two would mix.
        if (kitty) process.stdout.write(`\x1b7\x1b[${used + 1};1H\x1b[2K${under()}\x1b8`);
      }, 100);
    }
    clear();
    const p = (player = picture(from, to - from, rows(), play, under()));
    p.on("close", () => {
      reraw();
      if (toEnd) {
        clearInterval(auto);
        auto = null;
      }
      if (player === p) player = null;
      if (me !== shown) return;
      if (toEnd) where();
      // Again, and the cursor left there: timg may have drawn over it, and a typed question goes on from it.
      if (mode !== "answering") process.stdout.write(`\x1b[${used + 1};1H\x1b[2K${under()}`);
    });
    where();
  };
  // Where it stands, for the agent: the step, and its stopped frame.
  const where = () => {
    writeFileSync(join(dir, "state.json"), JSON.stringify({ video: resolve(video), step, of: total, start: startOf(step), end: endOf(step), frame: png, composition: side?.composition ?? null, scene: sceneAt(side, endOf(step)), heading: heads[sceneAt(side, endOf(step))] ?? null, src: side?.src ?? null }, null, 2));
    framer?.kill();
    framer = spawn("ffmpeg", ["-v", "error", "-y", "-ss", String(endOf(step)), "-i", video, "-frames:v", "1", png], { stdio: "ignore" });
  };

  // Asks the agent about the step on screen, with the stopped frame and the source the video was rendered from.
  const ask = async (q) => {
    mode = "answering";
    await stop();
    framer?.kill();
    spawnSync("ffmpeg", ["-v", "error", "-y", "-ss", String(endOf(step)), "-i", video, "-frames:v", "1", png]); // the frame the question is about, surely written
    const scene = sceneAt(side, endOf(step));
    const file = side ? compositionFile(sources, side.composition) : null;
    const comp = scene && file ? componentOf(sources.filter(([f]) => f === file), scene) : null;
    const earlier = existsSync(qaFile)
      ? readFileSync(qaFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.step === step && e.video === resolve(video))
      : [];
    const prompt = [
      "解説動画を一歩ずつ止めながら見ている人から、いま止まっている所について質問が来ました。",
      `動画：${resolve(video)}${side ? `（Remotion の ${side.composition} を描画したもの）` : ""}`,
      `止まっている所：${step} / ${total} 歩目、${startOf(step).toFixed(1)}〜${endOf(step).toFixed(1)} 秒${scene ? `、場面 ${scene}` : ""}`,
      `止まっている画面：${join(dir, "frame.png")}（まず Read で見てください）`,
      side?.src ? `描画したときのソースは ${side.src} にあり、Read と Grep で読めます。` : "この動画のソースはわかりません。画面から答えてください。",
      side?.project ? `動画を作ったフォルダー ${side.project} も読めます（今の状態で、描画したときのものとは限らない）。調べた記録（checks.json、reader.md、メモ）はここにあります。「確かめたか」と聞かれたら、まずここを探す。` : "",
      comp?.code ? `場面 ${scene} を描くコンポーネント（${comp.file}:${comp.from}-${comp.to}）：\n\`\`\`tsx\n${comp.code}\n\`\`\`` : "",
      "動画に書かれていることの根拠を聞かれたら、ソースのコメントや出典を示す。ソースにも画面にもないことは、推測だと断る。",
      ...earlier.map((e) => `前の質問：${e.q}\n前の答え：${e.a}`),
      `質問：${q}`,
    ].filter(Boolean).join("\n\n");
    clear();
    const half = Math.floor((process.stdout.rows || 40) * 0.45);
    await new Promise((done) => picture(frame(endOf(step)), 1, half, false).on("close", done));
    reraw();
    process.stdout.write(`\x1b[${used + 1};1H\n\x1b[1mQ: ${q}\x1b[0m\n\n`);
    let answer = "";
    let buf = "";
    child = spawn(process.env.STEPS_CLAUDE ?? "claude", [
      "-p", "--model", process.env.STEPS_MODEL ?? "sonnet", "--effort", "low", "--append-system-prompt", HOW,
      "--tools", "Read,Grep,Glob", "--disallowedTools", "mcp__*", "--permission-mode", "dontAsk", "--add-dir", dir, ...(side?.project ? ["--add-dir", side.project] : []),
      "--settings", '{"disableAllHooks": true}', "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence",
      "--output-format", "stream-json", "--include-partial-messages", "--verbose",
    ], { cwd: side?.src ?? dir, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.end(prompt);
    let err = "";
    child.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let v;
        try { v = JSON.parse(line); } catch { continue; }
        if (v.type === "stream_event" && v.event?.delta?.type === "text_delta") {
          answer += v.event.delta.text;
          process.stdout.write(v.event.delta.text);
        } else if (v.type === "assistant") {
          for (const c of v.message?.content ?? []) {
            if (c.type === "tool_use") process.stdout.write(`\x1b[2m（${c.name} ${c.input?.file_path ?? c.input?.pattern ?? ""}）\x1b[0m\n`);
          }
        } else if (v.type === "result" && v.is_error) process.stdout.write(`\n失敗しました：${v.result ?? ""}`);
      }
    });
    child.on("close", (code) => {
      child = null;
      if (code && !answer) process.stdout.write(`\n失敗しました（${code}）：${err.trim()}`);
      if (answer) appendFileSync(qaFile, JSON.stringify({ video: resolve(video), step, scene, start: startOf(step), end: endOf(step), q, a: answer.trim(), at: new Date().toISOString() }) + "\n");
      mode = "watch";
      process.stdout.write(`\n\n ${scene ? `${label(heads, scene)} · ` : ""}${step} / ${total}    ${keys()}   esc 画面に戻る`);
    });
  };

  let held = "";
  let flush = null;
  process.stdin.on("data", (d) => {
    if (process.env.STEPS_KEYLOG) appendFileSync(process.env.STEPS_KEYLOG, `${Date.now() % 100000} ${JSON.stringify(d.toString())} step ${step}\n`);
    clearTimeout(flush);
    const r = splitKeys(held + d.toString());
    held = r.held;
    if (held) flush = setTimeout(() => { const h = held; held = ""; splitKeys(h, true).keys.forEach(key); }, 50);
    r.keys.forEach(key);
  });
  const key = (k) => {
    const size = k.match(/^\x1b\[6;(\d+);(\d+)t$/); // the reply to \x1b[16t: height, then width
    if (size) return void (cell = [Number(size[2]), Number(size[1])]);
    if (/^\x1b_Gi=31;OK\x1b\\$/.test(k)) return void (speaksKitty = true);
    if (k.startsWith("\x1b_")) return;
    if (/^\x1b\[\?[0-9;]*c$/.test(k)) return void start(); // the device attributes: every answer is in
    if (k === "\x03") { child?.kill(); player?.kill("SIGKILL"); process.stdout.write("\x1b[2J\x1b[H"); process.exit(0); }
    if (mode === "answering") return;
    if (mode === "input") {
      if (k === "\r") { mode = "watch"; if (typed.trim()) ask(typed.trim()); else draw(step, false); }
      else if (k === "\x1b") { mode = "watch"; draw(step, false); }
      else if (k === "\x7f") typed = [...typed].slice(0, -1).join("");
      else if (!k.startsWith("\x1b")) typed += k.replace(/[\x00-\x1f]/g, "");
      if (mode === "input") process.stdout.write(`\r\x1b[2K 質問> ${typed}`);
      return;
    }
    // Any key stops playing to the end: a stops it here, the others go on from here.
    if (auto && k === "a") return void draw(step, false);
    if (k === "a") return void draw(step < total ? step + 1 : 1, true, true);
    if (k === "<" || k === ">") {
      // timg plays at the video's own pace only.
      if (!kitty) return void process.stdout.write(`\x1b7\x1b[${used + 2};1H\x1b[2K この端末では速さを変えられません（timg で描いているため）\x1b8`);
      speed = SPEEDS[Math.min(Math.max(SPEEDS.indexOf(speed) + (k === ">" ? 1 : -1), 0), SPEEDS.length - 1)];
      // Playing to the end: again from this step at the new pace. Else from the next step played; the line says so at once.
      if (auto) return void draw(step, true, true);
      return void process.stdout.write(`\x1b7\x1b[${used + 1};1H\x1b[2K${under()}\x1b8`);
    }
    if (k === "q") { player?.kill("SIGKILL"); process.stdout.write("\x1b[2J\x1b[H"); process.exit(0); }
    // The question is about where this step stops: show that frame, and the prompt under it.
    else if (k === "?") { mode = "input"; typed = ""; draw(step, false); }
    else if (k === "\x1b") draw(step, false);
    else if (k === "\x1b[C" || k === "\x1bOC" || k === " " || k === "\r") draw(step + 1, true);
    else if (k === "\x1b[D" || k === "\x1bOD") draw(step - 1, false);
    else if (k === "r") draw(step, true);
    else if (k === "P" && !sending) { // Shift, as in diagwalk: sending goes out, so not on a slip
      // Under the keys; the next step's drawing clears it, the URL stays in <video>.artitail.json.
      const say = (m) => process.stdout.write(`\x1b7\x1b[${used + 2};1H\x1b[2K ${m}\x1b8`);
      sending = true;
      say("ArtiTail に送っています…");
      send(video).then((r) => say(`ArtiTail に送りました（v${r.version}）：${r.view}`), (e) => say(e.message)).finally(() => (sending = false));
    }
  };
  // The first step is drawn once the terminal has answered (cell size, kitty), or after a second without.
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    rmSync(probe1, { force: true });
    kitty = pixelation() === "k";
    draw(1, true);
  };
  setTimeout(start, 1000);
}

if (process.argv[2] === "--self-test") demo();
else if (process.argv[2] === "--term") term(process.argv[3]);
else if (process.argv[2] === "--send") {
  const [video, project, title] = process.argv.slice(3);
  if (!video) throw new Error("usage: node steps.mjs --send <video.mp4> [project] [title]");
  send(video, { project, title }).then((r) => console.log(`ArtiTail に送りました（v${r.version}）：${r.view}`), (e) => { console.error(e.message); process.exit(1); });
}
// Run as `node ~/.claude/skills/explain-video/steps.mjs` too: through the link, argv[1] is the link's path.
else if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [video, outDir] = process.argv.slice(2);
  if (!video || !outDir) throw new Error("usage: node steps.mjs <video.mp4> <out-dir>  |  node steps.mjs --term <video.mp4>");
  const s = findStops(video);
  const side = sidecar(video);
  mkdirSync(outDir, { recursive: true });
  const link = join(outDir, basename(video));
  rmSync(link, { force: true });
  symlinkSync(resolve(video), link);
  const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "viewer.html"), "utf8")
    .replace("__VIDEO__", basename(video))
    .replace("__STOPS__", JSON.stringify(s))
    .replace("__SIDE__", JSON.stringify(side && { ...side, headings: headings(side.src && existsSync(side.src) ? readdirSync(side.src).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(side.src, f), "utf8")]) : [], side) }));
  writeFileSync(join(outDir, "index.html"), page);
  console.log(`${s.length + 1} steps → ${join(outDir, "index.html")}`);
}
