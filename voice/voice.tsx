// Voice parts (only in topics with a voice): the lines of src/lines.json, spoken by VOICEVOX. voice.mjs makes the
// sound and voice.json, and copies this file into the topic once; change the topic's copy freely.
//
// The viewer cuts steps where the picture stands still. So bars move beside a line while it is spoken, and the
// picture stands still only once the voice ends: each step plays one line to its end.
import { Audio } from "@remotion/media";
import type React from "react";
import { interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { clamp, DIM, GREEN } from "./parts";
import written from "./lines.json";
import timings from "./voice.json";

type Written = { readonly text: string; readonly yomi?: string; readonly who?: string };
type Line = Written & { readonly wav: string; readonly sec: number };
const all: Readonly<Record<string, readonly Line[]>> = timings;

// Who speaks (voice.mjs's VOICES): the name beside a line in a dialogue, and its color.
const FIRST = "ずんだもん";
const VOICES: Readonly<Record<string, { readonly name: string; readonly color: string }>> = {
  ずんだもん: { name: "ずんだもん", color: GREEN },
  四国めたん: { name: "めたん", color: "#f472b6" },
};
const who = (l: Written) => l.who ?? FIRST;
const speakers = [...new Set(Object.values(all).flatMap((l) => l.map(who)))];

// voice.json is made from lines.json: one edited since would show and say the old lines, and answers would be about them.
const said = (l: Readonly<Record<string, readonly (string | Written)[]>>) =>
  JSON.stringify(Object.entries(l).map(([scene, lines]) => [scene, lines.map((x) => (typeof x === "string" ? [x, x, FIRST] : [x.text, x.yomi ?? x.text, who(x)]))]));
if (said(written) !== said(all)) throw new Error("lines.json が voice.json と違う：node <ev>/voice.mjs <フォルダー> を流し直す");

export const LEAD = 0.7; // the first line starts after the 0.5 s fade into the scene
export const GAP = 0.9; // the picture stands still this long after each line (the viewer needs 0.6 s)
const SHORTEST = 0.6; // the bars move at least this long: a moment's movement between two stills is no step

const linesOf = (scene: string) => {
  const l = all[scene];
  if (!l?.length) throw new Error(`voice.json に ${scene} がない：lines.json に書いて voice.mjs を流し直す`);
  return l;
};
const length = (l: Line) => Math.max(l.sec, SHORTEST);

// When line i of a scene starts, in seconds from the scene's start. Time other things in the scene by it.
export const lineAt = (scene: string, i: number) => LEAD + linesOf(scene).slice(0, i).reduce((s, l) => s + length(l) + GAP, 0);

// The scene's length for SCENES: its lines, then a still stretch before the fade to the next scene.
export const voiced = (scene: string) => {
  const l = linesOf(scene);
  return lineAt(scene, l.length - 1) + length(l[l.length - 1]) + GAP + 0.5;
};

// One line: shown dim when the voice starts, lit at an even pace over the voice's length (not to the sound: a reading
// may be longer than the text). The bars beside it move while it is spoken: lighting small characters (. 、 spaces)
// changes too few pixels, and the viewer would cut a step there.
// In a dialogue, the speaker's name comes first, in their color.
const Said: React.FC<{ readonly at: number; readonly frames: number; readonly text: string; readonly who: string; readonly size: number }> = ({ at, frames, text, who, size }) => {
  const { name, color } = VOICES[who] ?? VOICES[FIRST];
  const frame = useCurrentFrame();
  const chars = [...text];
  const lit = (Math.max(0, frame - at) / frames) * chars.length;
  const on = frame >= at && frame < at + frames;
  // In at once, though faint: a fade from nothing moves too few pixels at first, and the step would start after the voice.
  return (
    <div style={{ opacity: frame < at ? 0 : interpolate(frame, [at, at + 6], [0.4, 1], clamp) }}>
      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", fontSize: size, lineHeight: 1.45 }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", height: size * 1.45, flexShrink: 0 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                width: 12,
                height: on ? 8 + 36 * Math.abs(Math.sin(frame * 0.45 + i * 1.3)) : 8,
                borderRadius: 6,
                background: on ? color : "rgba(255,255,255,0.3)",
              }}
            />
          ))}
        </div>
        {speakers.length > 1 ? <div style={{ color, fontWeight: 700, flexShrink: 0, width: size * 5 }}>{name}</div> : null}
        <div>
          {chars.map((c, k) => (
            <span key={k} style={{ color: `rgba(255,255,255,${0.35 + 0.65 * Math.min(1, Math.max(0, lit - k))})` }}>
              {c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

// The scene's lines and their voices, one after another, the last `keep` of those begun on screen: a line below the
// frame would move nothing, and its step would run into the one before. Lines to come take no room. Put it where the
// captions go.
export const Spoken: React.FC<{ readonly scene: string; readonly size?: number; readonly keep?: number }> = ({ scene, size = 40, keep = 4 }) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const lines = linesOf(scene).map((l, i) => ({ ...l, at: Math.round(lineAt(scene, i) * fps), frames: Math.max(1, Math.round(length(l) * fps)) }));
  const now = lines.filter((l) => l.at <= frame).length;
  return (
    <>
      {lines.map((l, i) => (
        <Sequence key={i} from={l.at} durationInFrames={Math.round(l.sec * fps) + 1} layout="none">
          <Audio src={staticFile(l.wav)} />
        </Sequence>
      ))}
      {lines.map((l, i) => (i < now - keep || i >= now ? null : <Said key={i} at={l.at} frames={l.frames} text={l.text} who={who(l)} size={size} />))}
      <Credit />
    </>
  );
};

// The terms ask for this credit wherever the voice is used, for each who speaks.
export const Credit: React.FC = () => (
  <div style={{ position: "absolute", right: 110, bottom: 40, fontSize: 22, color: DIM }}>{speakers.map((n) => `VOICEVOX:${n}`).join("、")}</div>
);
