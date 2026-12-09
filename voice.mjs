#!/usr/bin/env node
// Optional: speaks a topic's lines with VOICEVOX (ずんだもん), for voice.tsx.
//   in:  <topic>/src/lines.json  {"Scene": ["画面の字", {"text": "画面の字", "yomi": "読み"}, …]}
//   out: <topic>/public/voice/<key>.wav   one per line (kept while the line, reading and engine stay the same)
//        <topic>/src/voice.json           {"Scene": [{"text", "wav", "sec"}]}  (made here: don't edit)
//        <topic>/src/voice.tsx            the parts that play them (copied once; the topic's copy may be changed)
// The engine: VOICEVOX_URL if set; else 127.0.0.1:50021 if one answers there; else the one under
// ~/.explain-video/voicevox/, started here and stopped when this ends.
// usage: node voice.mjs <topic>  |  node voice.mjs --self-test
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SPEAKER = "ずんだもん"; // voice.tsx shows the credit the terms ask for: "VOICEVOX:ずんだもん"
const STYLE = "ノーマル";
const here = dirname(fileURLToPath(import.meta.url));

// Seconds of sound in a WAV: the data chunk's bytes over the fmt chunk's byte rate. The chunks are walked,
// since a header may carry others (LIST) before data.
export const wavSeconds = (b) => {
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error("WAV ではない");
  let rate;
  for (let o = 12; o + 8 <= b.length; ) {
    const id = b.toString("ascii", o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === "fmt ") rate = b.readUInt32LE(o + 16);
    if (id === "data") {
      if (!rate) throw new Error("WAV に fmt がない");
      return Math.round((Math.min(size, b.length - o - 8) / rate) * 1000) / 1000;
    }
    o += 8 + size + (size & 1);
  }
  throw new Error("WAV に data がない");
};

// The scenes and their lines, each as {text, yomi}.
export const readLines = (json) => {
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error('lines.json は {"場面名": ["字幕", …]} の形');
  return Object.entries(json).map(([scene, lines]) => {
    if (!Array.isArray(lines) || !lines.length) throw new Error(`${scene}：字幕の配列（1 行以上）を書く`);
    return [
      scene,
      lines.map((l) => {
        const { text, yomi = text } = typeof l === "string" ? { text: l } : (l ?? {});
        if (typeof text !== "string" || !text.trim() || typeof yomi !== "string" || !yomi.trim())
          throw new Error(`${scene}：字幕は文字列か {"text", "yomi"}：${JSON.stringify(l)}`);
        return { text, yomi };
      }),
    ];
  });
};

// Everything that changes the sound is in the key.
export const keyOf = (engine, speaker, yomi) => createHash("sha256").update(JSON.stringify([engine, speaker, yomi])).digest("hex").slice(0, 16);

const answers = async (url) => {
  try {
    return (await fetch(`${url}/version`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

// The engine's run, under ~/.explain-video/voicevox/ (where the SKILL unpacks it).
const findRun = (dir, depth = 3) => {
  if (!existsSync(dir)) return null;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f === "run" && statSync(p).isFile()) return p;
    if (depth > 1 && statSync(p).isDirectory()) {
      const r = findRun(p, depth - 1);
      if (r) return r;
    }
  }
  return null;
};

async function engine() {
  if (process.env.VOICEVOX_URL) return { url: process.env.VOICEVOX_URL.replace(/\/$/, ""), stop() {} };
  const url = "http://127.0.0.1:50021";
  if (await answers(url)) return { url, stop() {} };
  const run = findRun(join(homedir(), ".explain-video", "voicevox"));
  if (!run) throw new Error("VOICEVOX のエンジンがない。SKILL の「声を付ける」のとおり ~/.explain-video/voicevox/ に入れる");
  const child = spawn(run, ["--host", "127.0.0.1", "--port", "50021"], { stdio: "ignore" });
  const stop = () => child.exitCode === null && child.kill();
  process.on("exit", stop);
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) process.on(signal, () => process.exit(code));
  for (let i = 0; i < 240 && child.exitCode === null; i++) {
    if (await answers(url)) return { url, stop };
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error(`VOICEVOX のエンジンが起動しない：${run}`);
}

async function call(url, path, init) {
  const r = await fetch(`${url}${path}`, init);
  if (!r.ok) throw new Error(`VOICEVOX ${path.split("?")[0]}：${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function main(topic) {
  const linesFile = join(topic, "src", "lines.json");
  if (!existsSync(linesFile)) throw new Error(`${linesFile} がない`);
  const scenes = readLines(JSON.parse(readFileSync(linesFile, "utf8")));
  const { url, stop } = await engine();
  try {
    const version = await (await call(url, "/version")).json();
    const speakers = await (await call(url, "/speakers")).json();
    const id = speakers.find((s) => s.name === SPEAKER)?.styles.find((s) => s.name === STYLE)?.id;
    if (id === undefined) throw new Error(`VOICEVOX に ${SPEAKER}（${STYLE}）がいない`);
    const dir = join(topic, "public", "voice");
    mkdirSync(dir, { recursive: true });
    const out = {};
    const used = new Set();
    let made = 0;
    for (const [scene, lines] of scenes) {
      out[scene] = [];
      for (const { text, yomi } of lines) {
        const name = `${keyOf(version, id, yomi)}.wav`;
        const file = join(dir, name);
        if (!existsSync(file)) {
          const q = await (await call(url, `/audio_query?speaker=${id}&text=${encodeURIComponent(yomi)}`, { method: "POST" })).json();
          const wav = Buffer.from(await (await call(url, `/synthesis?speaker=${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q) })).arrayBuffer());
          writeFileSync(file, wav);
          made++;
        }
        used.add(name);
        out[scene].push({ text, wav: `voice/${name}`, sec: wavSeconds(readFileSync(file)) });
      }
    }
    // Lines that were changed or dropped
    for (const f of readdirSync(dir)) if (f.endsWith(".wav") && !used.has(f)) rmSync(join(dir, f));
    writeFileSync(join(topic, "src", "voice.json"), `${JSON.stringify(out, null, 2)}\n`);
    const parts = join(topic, "src", "voice.tsx");
    if (!existsSync(parts)) copyFileSync(join(here, "voice", "voice.tsx"), parts);
    const n = Object.values(out).flat();
    console.log(`${n.length} 行（新しく ${made}）、${n.reduce((s, l) => s + l.sec, 0).toFixed(1)} 秒 → src/voice.json`);
  } finally {
    stop();
  }
}

function selfTest() {
  const eq = (a, b, what) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  };
  const throws = (f, what) => {
    try {
      f();
    } catch {
      return;
    }
    throw new Error(`${what}: 通ってしまった`);
  };
  // 24000 Hz mono 16 bit = 48000 bytes/s; a LIST chunk (odd size, padded) before data
  const chunk = (id, body) => Buffer.concat([Buffer.from(id, "ascii"), Buffer.from(Uint32Array.of(body.length).buffer), body, Buffer.alloc(body.length & 1)]);
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0), fmt.writeUInt16LE(1, 2), fmt.writeUInt32LE(24000, 4), fmt.writeUInt32LE(48000, 8), fmt.writeUInt16LE(2, 12), fmt.writeUInt16LE(16, 14);
  const body = Buffer.concat([Buffer.from("WAVE"), chunk("fmt ", fmt), chunk("LIST", Buffer.alloc(5)), chunk("data", Buffer.alloc(72000))]);
  eq(wavSeconds(Buffer.concat([Buffer.from("RIFF"), Buffer.from(Uint32Array.of(body.length).buffer), body])), 1.5, "wavSeconds");
  throws(() => wavSeconds(Buffer.from("RIFF0000WAVEdata")), "not a WAV with data");
  eq(readLines({ A: ["あ", { text: "steps.mjs", yomi: "ステップス" }] }), [["A", [{ text: "あ", yomi: "あ" }, { text: "steps.mjs", yomi: "ステップス" }]]], "readLines");
  for (const bad of [[], { A: [] }, { A: "あ" }, { A: [""] }, { A: [{ yomi: "あ" }] }, { A: [{ text: "あ", yomi: " " }] }, { A: [null] }])
    throws(() => readLines(bad), `readLines ${JSON.stringify(bad)}`);
  eq(keyOf("0.26.2", 3, "あ") === keyOf("0.26.2", 3, "あ"), true, "keyOf same");
  eq(new Set([keyOf("0.26.2", 3, "あ"), keyOf("0.26.3", 3, "あ"), keyOf("0.26.2", 1, "あ"), keyOf("0.26.2", 3, "い")]).size, 4, "keyOf differs");
  console.log("voice self-test ok");
}

if (process.argv[2] === "--self-test") selfTest();
else if (process.argv[2]) await main(resolve(process.argv[2]));
else throw new Error("usage: node voice.mjs <topic>  |  node voice.mjs --self-test");
