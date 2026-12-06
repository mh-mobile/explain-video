// Parts for explainer videos: scenes joined by series(), and what goes on them. Copied into each topic; change the copy freely.
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import type React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

export const font = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Hiragino Sans", sans-serif';
export const mono = '"SF Mono", Menlo, monospace';
export const background: React.CSSProperties = {
  background:
    "radial-gradient(circle at 15% 15%, #0f766e 0%, transparent 50%), radial-gradient(circle at 85% 90%, #4338ca 0%, transparent 50%), #0b1020",
  color: "white",
  fontFamily: font,
};
export const GREEN = "#4ade80";
export const RED = "#f87171";
export const YELLOW = "#facc15";
export const CYAN = "#67e8f9";
export const DIM = "rgba(255,255,255,0.65)";
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const Appear: React.FC<{ readonly at: number; readonly children: React.ReactNode }> = ({ at, children }) => {
  const frame = useCurrentFrame();
  return (
    <div
      style={{
        opacity: interpolate(frame, [at, at + 10], [0, 1], clamp),
        transform: `translateY(${interpolate(frame, [at, at + 10], [12, 0], clamp)}px)`,
      }}
    >
      {children}
    </div>
  );
};

export const Caption: React.FC<{
  readonly at: number;
  readonly children: React.ReactNode;
  readonly color?: string;
  readonly size?: number;
}> = ({ at, children, color, size = 40 }) => (
  <Appear at={at}>
    <div style={{ fontSize: size, lineHeight: 1.45, color: color ?? "white" }}>{children}</div>
  </Appear>
);

// Each scene says which chapter it belongs to, top right.
export const Scene: React.FC<{ readonly title: string; readonly chapter: string; readonly children: React.ReactNode }> = ({
  title,
  chapter,
  children,
}) => (
  <AbsoluteFill style={{ ...background, padding: "64px 110px", gap: 34 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
      <div style={{ fontSize: 56, fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: 26, color: DIM }}>{chapter}</div>
    </div>
    {children}
  </AbsoluteFill>
);

export const Code: React.FC<{
  readonly lines: readonly (readonly [string, string?])[];
  readonly at?: number;
  readonly step?: number;
  readonly size?: number;
  readonly width?: number | string;
  readonly label?: string;
}> = ({ lines, at = 0, step = 10, size = 32, width = "100%", label = "例" }) => (
  <div
    style={{
      position: "relative",
      fontFamily: mono,
      fontSize: size,
      lineHeight: 1.55,
      background: "rgba(0,0,0,0.55)",
      borderRadius: 16,
      padding: "20px 28px",
      width,
      boxSizing: "border-box",
    }}
  >
    <div style={{ position: "absolute", top: 10, right: 16, fontSize: 20, fontFamily: font, color: DIM }}>{label}</div>
    {lines.map(([text, color], i) => (
      <Appear key={`${i}${text}`} at={at + i * step}>
        <div style={{ color: color ?? "white", whiteSpace: "pre-wrap" }}>{text}</div>
      </Appear>
    ))}
  </div>
);

export const Box: React.FC<{
  readonly children: React.ReactNode;
  readonly color?: string;
  readonly width?: number;
  readonly size?: number;
}> = ({ children, color = "rgba(255,255,255,0.25)", width, size = 30 }) => (
  <div
    style={{
      width,
      borderRadius: 18,
      background: "rgba(255,255,255,0.08)",
      border: `2px solid ${color}`,
      padding: "16px 24px",
      fontSize: size,
      lineHeight: 1.4,
      boxSizing: "border-box",
    }}
  >
    {children}
  </div>
);

// Rows of a table, one appearing after another.
export const Rows: React.FC<{
  readonly rows: readonly (readonly React.ReactNode[])[];
  readonly widths: readonly number[];
  readonly at?: number;
  readonly step?: number;
  readonly size?: number;
}> = ({ rows, widths, at = 6, step = 8, size = 33 }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
    {rows.map((cells, i) => (
      <Appear key={i} at={at + i * step}>
        <div
          style={{
            display: "flex",
            gap: 24,
            fontSize: size,
            lineHeight: 1.4,
            padding: "10px 0",
            borderBottom: "1px solid rgba(255,255,255,0.15)",
          }}
        >
          {cells.map((c, j) => (
            <div key={j} style={{ width: widths[j], flexShrink: 0 }}>
              {c}
            </div>
          ))}
        </div>
      </Appear>
    ))}
  </div>
);

export const M: React.FC<{ readonly children: React.ReactNode; readonly color?: string }> = ({ children, color = CYAN }) => (
  <span style={{ fontFamily: mono, color }}>{children}</span>
);

export const Source: React.FC<{ readonly at: number; readonly children: React.ReactNode }> = ({ at, children }) => (
  <div style={{ position: "absolute", left: 110, bottom: 40, fontSize: 22, color: DIM }}>
    <Appear at={at}>出典：{children}</Appear>
  </div>
);

const FADE = 0.5;

// Where each scene sits in the video, in frames ([from, to), a fade overlaps the next scene's start).
export type SceneSpan = { readonly name: string; readonly from: number; readonly to: number };

// Scenes joined by short fades: the component and its length in frames.
export const series = (scenes: readonly (readonly [string, number, React.FC])[]) => {
  const Series: React.FC<{ readonly scenes?: readonly SceneSpan[] }> = () => {
    const { fps } = useVideoConfig();
    const t = linearTiming({ durationInFrames: Math.round(FADE * fps) });
    return (
      <TransitionSeries>
        {scenes.flatMap(([name, s, C], i) => [
          ...(i > 0 ? [<TransitionSeries.Transition key={`t${name}`} presentation={fade()} timing={t} />] : []),
          <TransitionSeries.Sequence key={name} name={name} durationInFrames={Math.round(s * fps)}>
            <C />
          </TransitionSeries.Sequence>,
        ])}
      </TransitionSeries>
    );
  };
  const frames = (fps: number) =>
    scenes.reduce((n, [, s]) => n + Math.round(s * fps), 0) - (scenes.length - 1) * Math.round(FADE * fps);
  // Same arithmetic as TransitionSeries: each scene starts one fade before the previous one ends.
  const spans = (fps: number): SceneSpan[] => {
    let from = 0;
    return scenes.map(([name, s]) => {
      const span = { name, from, to: from + Math.round(s * fps) };
      from = span.to - Math.round(FADE * fps);
      return span;
    });
  };
  return [Series, frames, spans] as const;
};
