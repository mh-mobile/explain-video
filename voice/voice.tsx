// Voice parts (only in topics with a voice): the lines of src/lines.json, spoken by VOICEVOX. voice.mjs makes the
// sound and voice.json, and copies this file into the topic once; change the topic's copy freely.
//
// The viewer cuts steps where the picture stands still. So bars move beside a line while it is spoken, and the
// picture stands still only once the voice ends: each step plays one line to its end.
import { Audio } from "@remotion/media";
import type React from "react";
import { Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Appear, DIM, GREEN } from "./parts";
import timings from "./voice.json";

type Line = { readonly text: string; readonly wav: string; readonly sec: number };
const all: Readonly<Record<string, readonly Line[]>> = timings;

export const LEAD = 0.7; // the first line starts after the 0.5 s fade into the scene
export const GAP = 0.9; // the picture stands still this long after each line (the viewer needs 0.6 s)

const linesOf = (scene: string) => {
  const l = all[scene];
  if (!l?.length) throw new Error(`voice.json に ${scene} がない：lines.json に書いて voice.mjs を流し直す`);
  return l;
};

// When line i of a scene starts, in seconds from the scene's start. Time other things in the scene by it.
export const lineAt = (scene: string, i: number) => LEAD + linesOf(scene).slice(0, i).reduce((s, l) => s + l.sec + GAP, 0);

// The scene's length for SCENES: its lines, then a still stretch before the fade to the next scene.
export const voiced = (scene: string) => {
  const l = linesOf(scene);
  return lineAt(scene, l.length - 1) + l[l.length - 1].sec + GAP + 0.5;
};

// One line: shown dim when the voice starts, lit up to the character being spoken. The bars beside it move while
// it is spoken: lighting small characters (. 、 spaces) changes too few pixels, and the viewer would cut a step there.
const Said: React.FC<{ readonly at: number; readonly frames: number; readonly text: string; readonly size: number }> = ({ at, frames, text, size }) => {
  const frame = useCurrentFrame();
  const chars = [...text];
  const lit = (Math.max(0, frame - at) / frames) * chars.length;
  const on = frame >= at && frame < at + frames;
  return (
    <Appear at={at}>
      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", fontSize: size, lineHeight: 1.45 }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", height: size * 1.45, flexShrink: 0 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                width: 12,
                height: on ? 8 + 36 * Math.abs(Math.sin(frame * 0.45 + i * 1.3)) : 8,
                borderRadius: 6,
                background: on ? GREEN : "rgba(255,255,255,0.3)",
              }}
            />
          ))}
        </div>
        <div>
          {chars.map((c, k) => (
            <span key={k} style={{ color: `rgba(255,255,255,${0.35 + 0.65 * Math.min(1, Math.max(0, lit - k))})` }}>
              {c}
            </span>
          ))}
        </div>
      </div>
    </Appear>
  );
};

// The scene's lines and their voices, one after another. Put it where the captions go.
export const Spoken: React.FC<{ readonly scene: string; readonly size?: number }> = ({ scene, size = 40 }) => {
  const { fps } = useVideoConfig();
  return (
    <>
      {linesOf(scene).map((l, i) => {
        const at = Math.round(lineAt(scene, i) * fps);
        const frames = Math.max(1, Math.round(l.sec * fps));
        return (
          <div key={i}>
            <Sequence from={at} durationInFrames={frames + 1} layout="none">
              <Audio src={staticFile(l.wav)} />
            </Sequence>
            <Said at={at} frames={frames} text={l.text} size={size} />
          </div>
        );
      })}
      <Credit />
    </>
  );
};

// The terms ask for this credit wherever the voice is used.
export const Credit: React.FC = () => (
  <div style={{ position: "absolute", right: 110, bottom: 40, fontSize: 22, color: DIM }}>VOICEVOX:ずんだもん</div>
);
