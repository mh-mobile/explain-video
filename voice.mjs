#!/usr/bin/env node
// Optional: speaks a topic's lines with VOICEVOX (ずんだもん, and 四国めたん for a dialogue), for voice.tsx.
//   in:  <topic>/src/lines.json  {"Scene": ["画面の字", {"text": "画面の字", "yomi": "読み", "who": "四国めたん"}, …]}
//   out: <topic>/public/voice/<key>.wav   one per line (kept while its reading, the speaker and the engine's version stay)
//        <topic>/src/voice.json           {"Scene": [{"text", "yomi", "who", "wav", "sec"}]}  (made here: don't edit)
//        <topic>/src/voice.tsx            the parts that play them (copied once; the topic's copy may be changed)
// The engine: VOICEVOX_URL if set; else 127.0.0.1:50021 if one answers there (the VOICEVOX app); else
// ~/.explain-video/voicevox/engine/run, started here and stopped when this ends, however it ends.
// usage: node voice.mjs <topic>  |  node voice.mjs --self-test
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Who may speak, and in which style: both under the same terms (zunko.jp). voice.tsx shows the credit they ask for,
// "VOICEVOX:<name>", for each who speaks. A line without "who" is ずんだもん's.
export const VOICES = { ずんだもん: "ノーマル", 四国めたん: "ノーマル" };
const FIRST = "ずんだもん";
const here = dirname(fileURLToPath(import.meta.url));
const RUN = join(homedir(), ".explain-video", "voicevox", "engine", "run");
export const WAV = /^[0-9a-f]{16}\.wav(\.part)?$/; // the names made here (and one left half-written): other sounds in public/voice/ stay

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
  if (!json || typeof json !== "object" || Array.isArray(json) || !Object.keys(json).length) throw new Error('lines.json は {"場面名": ["字幕", …]} の形（場面 1 つ以上）');
  return Object.entries(json).map(([scene, lines]) => {
    if (!Array.isArray(lines) || !lines.length) throw new Error(`${scene}：字幕の配列（1 行以上）を書く`);
    return [
      scene,
      lines.map((l) => {
        const { text, yomi = text, who = FIRST } = typeof l === "string" ? { text: l } : (l ?? {});
        if (typeof text !== "string" || !text.trim() || typeof yomi !== "string" || !yomi.trim())
          throw new Error(`${scene}：字幕は文字列か {"text", "yomi", "who"}：${JSON.stringify(l)}`);
        if (!Object.hasOwn(VOICES, who)) throw new Error(`${scene}：who は ${Object.keys(VOICES).join(" か ")}：${JSON.stringify(l)}`);
        return { text, yomi, who };
      }),
    ];
  });
};

// What changes the sound is in the key: the reading, the speaker and the engine's version. Not an engine's user
// dictionary, which voice.mjs doesn't use (the VOICEVOX app's may have words in it: run with a fresh public/voice/).
export const keyOf = (engine, speaker, yomi) => createHash("sha256").update(JSON.stringify([engine, speaker, yomi])).digest("hex").slice(0, 16);

// true: VOICEVOX answers there; "other": something else does; false: nothing does.
const answers = async (url) => {
  try {
    return (await fetch(`${url}/version`, { signal: AbortSignal.timeout(2000) })).ok || "other";
  } catch {
    return false;
  }
};

async function engine() {
  if (process.env.VOICEVOX_URL) return { url: process.env.VOICEVOX_URL.replace(/\/$/, ""), stop() {} };
  const url = "http://127.0.0.1:50021";
  const there = await answers(url);
  if (there === true) return { url, stop() {}, adopted: true };
  if (there === "other") throw new Error(`${url} を VOICEVOX でないものが使っている（止めるか、VOICEVOX_URL でエンジンを指す）`);
  if (!existsSync(RUN)) throw new Error(`VOICEVOX のエンジンがない（${RUN}）。SKILL の「声を付ける」のとおり入れるか、VOICEVOX のアプリを開いておく`);
  // Through sh, which stops the engine once our end of its stdin closes: when this ends, also when it is killed (-9),
  // so no engine is left behind to be taken for the app's next time. sh ends when the engine does.
  const child = spawn("sh", ["-c", 'exec 3<&0; "$0" --host 127.0.0.1 --port 50021 </dev/null & e=$!; { read _ <&3; kill $e 2>/dev/null; } & wait $e', RUN], { stdio: ["pipe", "ignore", "pipe"] });
  let err = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d) => (err = (err + d).slice(-1500)));
  child.on("error", (e) => (err = e.message));
  const stop = () => child.stdin.end();
  for (let i = 0; i < 240 && child.exitCode === null; i++) {
    if ((await answers(url)) === true) return { url, stop };
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  // Another voice.mjs's engine took the port while this one started: use it.
  if ((await answers(url)) === true) return { url, stop() {}, adopted: true };
  throw new Error(`VOICEVOX のエンジンが起動しない（${RUN}。Apple Silicon 用）${err.trim() ? `：\n${err.trim()}` : ""}`);
}

// A minute or two for a long line on the CPU; never for ever.
async function call(url, path, init) {
  let r;
  try {
    r = await fetch(`${url}${path}`, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch (e) {
    throw new Error(`VOICEVOX（${url}）が答えない：${e.cause?.code ?? e.name}。エンジンが止まったなら、流し直す`);
  }
  if (!r.ok) throw new Error(`VOICEVOX ${path.split("?")[0]}：${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function main(topic) {
  const linesFile = join(topic, "src", "lines.json");
  if (!existsSync(linesFile)) throw new Error(`${linesFile} がない`);
  const scenes = readLines(JSON.parse(readFileSync(linesFile, "utf8")));
  const { url, stop, adopted } = await engine();
  try {
    await speak(topic, scenes, url);
  } catch (e) {
    // An engine this didn't start went away (the app was quit, or the voice.mjs that started it ended): start one
    // and go on (the lines made so far are kept, if it is the same version).
    if (!adopted || (await answers(url)) !== false) throw e;
    console.log("VOICEVOX が止まったので、起動し直して続ける");
    const again = await engine();
    try {
      await speak(topic, scenes, again.url);
    } finally {
      again.stop();
    }
  } finally {
    stop();
  }
}

async function speak(topic, scenes, url) {
  const version = await (await call(url, "/version")).json();
  const speakers = await (await call(url, "/speakers")).json();
  const ids = {};
  for (const who of new Set(scenes.flatMap(([, lines]) => lines.map((l) => l.who)))) {
    ids[who] = speakers.find((s) => s.name === who)?.styles.find((s) => s.name === VOICES[who])?.id;
    if (ids[who] === undefined) throw new Error(`VOICEVOX に ${who}（${VOICES[who]}）がいない`);
  }
  const dir = join(topic, "public", "voice");
  mkdirSync(dir, { recursive: true });
  const out = {};
  const used = new Set();
  let made = 0;
  for (const [scene, lines] of scenes) {
    out[scene] = [];
    for (const [i, { text, yomi, who }] of lines.entries()) {
      const id = ids[who];
      const name = `${keyOf(version, id, yomi)}.wav`;
      const file = join(dir, name);
      try {
        if (!existsSync(file)) {
          const q = await (await call(url, `/audio_query?speaker=${id}&text=${encodeURIComponent(yomi)}`, { method: "POST" })).json();
          // Nothing to say (「……」, 「→」): a fraction of a second of silence, too short to be a step of its own.
          if (!q.accent_phrases?.length) throw new Error("読む音がない。yomi に読みを書くか、行を消す");
          const wav = Buffer.from(await (await call(url, `/synthesis?speaker=${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(q) })).arrayBuffer());
          wavSeconds(wav); // a WAV, before it is kept: a broken one would be taken as made from then on
          writeFileSync(`${file}.part`, wav);
          renameSync(`${file}.part`, file);
          made++;
        }
        used.add(name);
        out[scene].push({ text, yomi, who, wav: `voice/${name}`, sec: wavSeconds(readFileSync(file)) });
      } catch (e) {
        throw new Error(`${scene} の ${i + 1} 行目「${text}」：${e.message}`);
      }
    }
  }
  // Lines that were changed or dropped; a .part only when old (it may be another voice.mjs's, being written)
  for (const f of readdirSync(dir))
    if (WAV.test(f) && !used.has(f) && !(f.endsWith(".part") && Date.now() - statSync(join(dir, f)).mtimeMs < 60_000)) rmSync(join(dir, f));
  writeFileSync(join(topic, "src", "voice.json"), `${JSON.stringify(out, null, 2)}\n`);
  const parts = join(topic, "src", "voice.tsx");
  const fresh = join(here, "voice", "voice.tsx");
  if (!existsSync(parts)) copyFileSync(fresh, parts);
  else if (readFileSync(parts, "utf8") !== readFileSync(fresh, "utf8"))
    console.log(`src/voice.tsx は ${fresh} と違う（直したものなら、そのままでよい。古い写しなら写し直す）`);
  const n = Object.values(out).flat();
  console.log(`${n.length} 行（新しく ${made}）、${n.reduce((s, l) => s + l.sec, 0).toFixed(1)} 秒 → src/voice.json`);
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
  eq(readLines({ A: ["あ", { text: "steps.mjs", yomi: "ステップス" }, { text: "い", who: "四国めたん" }] }), [["A", [{ text: "あ", yomi: "あ", who: "ずんだもん" }, { text: "steps.mjs", yomi: "ステップス", who: "ずんだもん" }, { text: "い", yomi: "い", who: "四国めたん" }]]], "readLines");
  for (const bad of [[], {}, { A: [] }, { A: "あ" }, { A: [""] }, { A: [{ yomi: "あ" }] }, { A: [{ text: "あ", yomi: " " }] }, { A: [null] }, { A: [{ text: "あ", who: "春日部つむぎ" }] }, { A: [{ text: "あ", who: "toString" }] }])
    throws(() => readLines(bad), `readLines ${JSON.stringify(bad)}`);
  eq(keyOf("0.26.2", 3, "あ") === keyOf("0.26.2", 3, "あ"), true, "keyOf same");
  eq([WAV.test(`${keyOf("0.26.2", 3, "あ")}.wav`), WAV.test("0123456789abcdef.wav.part"), WAV.test("pop.wav"), WAV.test("0123456789abcdef.wav.bak")], [true, true, false, false], "WAV: only the names made here");
  eq(new Set([keyOf("0.26.2", 3, "あ"), keyOf("0.26.3", 3, "あ"), keyOf("0.26.2", 1, "あ"), keyOf("0.26.2", 3, "い")]).size, 4, "keyOf differs");
  console.log("voice self-test ok");
}

if (process.argv[2] === "--self-test") selfTest();
else if (process.argv[2]) await main(resolve(process.argv[2]));
else throw new Error("usage: node voice.mjs <topic>  |  node voice.mjs --self-test");
