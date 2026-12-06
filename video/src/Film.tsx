// SignalOut: demo film (16:9, 1920×1080). Kinetic motion graphics + the real phone app,
// recorded offline on an X Layer fork, + the real mainnet transactions.
import React, { useEffect, useState } from "react";
import {
  AbsoluteFill, Audio, Easing, Img, Sequence, continueRender, delayRender, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig,
} from "remotion";
import { CAPTIONS } from "./captions";

export const FPS = 30;
export const OFF = 0.6; // voice-over starts here
export const TOTAL = Math.round(132 * FPS);
const f = (sec: number) => Math.round(sec * FPS); // film seconds → frames
const v = (sec: number) => Math.round((sec + OFF) * FPS); // voice-over seconds → film frames

const C = {
  night: "#07090a", night2: "#0c100e", card: "#111613", card2: "#161c18", line: "#1f2723", line2: "#2a342e",
  text: "#e9ece8", body: "#b9c2bc", muted: "#7d8781", sig: "#2fe08a", sigGlow: "rgba(47,224,138,.28)",
  alarm: "#ff6a2b", alarmSoft: "rgba(255,106,43,.14)",
};
const DISPLAY = "SG, sans-serif", SANS = "Inter, sans-serif", MONO = "JBM, monospace";

// ------------------------------------------------------------------ fonts
const FONT_CSS = `
@font-face{font-family:SG;src:url(${staticFile("fonts/space-grotesk.woff2")}) format("woff2");font-weight:300 700}
@font-face{font-family:Inter;src:url(${staticFile("fonts/inter.woff2")}) format("woff2");font-weight:100 900}
@font-face{font-family:JBM;src:url(${staticFile("fonts/jbm-400.woff2")}) format("woff2");font-weight:400}
@font-face{font-family:JBM;src:url(${staticFile("fonts/jbm-500.woff2")}) format("woff2");font-weight:500}`;
const useFonts = () => {
  const [h] = useState(() => delayRender("fonts"));
  useEffect(() => {
    Promise.all(["600 40px SG", "400 20px Inter", "600 20px Inter", "400 20px JBM", "500 20px JBM"].map((x) => document.fonts.load(x)))
      .then(() => continueRender(h)).catch(() => continueRender(h));
  }, [h]);
};

// ------------------------------------------------------------------ helpers
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.bezier(0.22, 1, 0.36, 1);
const useSpring = (at: number, cfg = { damping: 14, mass: 0.6 }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  return spring({ frame: frame - at, fps, config: cfg });
};
const fadeWindow = (frame: number, a: number, b: number, inF = 8, outF = 8) =>
  interpolate(frame, [a, a + inF, b - outF, b], [0, 1, 1, 0], clamp);

const Bg: React.FC<{ tint?: "sig" | "alarm" }> = ({ tint = "sig" }) => {
  const frame = useCurrentFrame();
  const g = tint === "sig" ? "rgba(47,224,138,.10)" : "rgba(255,106,43,.14)";
  const x = 50 + Math.sin(frame / 90) * 12, y = 30 + Math.cos(frame / 110) * 8;
  return (
    <AbsoluteFill style={{ background: C.night }}>
      <AbsoluteFill style={{ background: `radial-gradient(1100px 700px at ${x}% ${y}%, ${g}, transparent 65%)` }} />
      <AbsoluteFill style={{
        backgroundImage: `linear-gradient(${C.line} 1px, transparent 1px), linear-gradient(90deg, ${C.line} 1px, transparent 1px)`,
        backgroundSize: "80px 80px", opacity: 0.25, transform: `translateY(${(frame * 0.3) % 80}px)`,
        maskImage: "radial-gradient(900px 600px at 50% 50%, black, transparent 80%)",
      }} />
    </AbsoluteFill>
  );
};

// Kinetic word: springs in, optional exit.
const Pop: React.FC<{
  at: number; out?: number; children: React.ReactNode; size?: number; color?: string; x?: number; y?: number;
  weight?: number; font?: string; from?: "up" | "down" | "scale" | "left"; style?: React.CSSProperties;
}> = ({ at, out, children, size = 96, color = C.text, x = 960, y = 540, weight = 600, font = DISPLAY, from = "up", style }) => {
  const frame = useCurrentFrame(); const s = useSpring(at);
  if (frame < at) return null;
  const o = out ? interpolate(frame, [out - 8, out], [1, 0], clamp) : 1;
  const ty = from === "up" ? (1 - s) * 60 : from === "down" ? (s - 1) * 60 : 0;
  const tx = from === "left" ? (1 - s) * -80 : 0;
  const sc = from === "scale" ? 0.6 + 0.4 * s : 1;
  return (
    <div style={{
      position: "absolute", left: x, top: y, transform: `translate(-50%,-50%) translate(${tx}px,${ty}px) scale(${sc})`,
      opacity: Math.min(1, s * 1.4) * o, font: `${weight} ${size}px/1.05 ${font}`, color, letterSpacing: "-0.035em",
      whiteSpace: "nowrap", textAlign: "center", ...style,
    }}>{children}</div>
  );
};

const MID: React.CSSProperties = { whiteSpace: "normal", width: 380, lineHeight: 1.1 };
const Label: React.FC<{ at: number; out?: number; x: number; y: number; children: React.ReactNode; color?: string; size?: number }> =
  ({ at, out, x, y, children, color = C.muted, size = 22 }) => (
    <Pop at={at} out={out} x={x} y={y} size={size} color={color} font={MONO} weight={500} style={{ letterSpacing: "0.12em", textTransform: "uppercase" }}>{children}</Pop>
  );

// ------------------------------------------------------------------ phone + cursor
type Shot = { at: number; src: string };
const PH_W = 390, PH_H = 844;
const Phone: React.FC<{ x: number; y: number; w: number; shots: Shot[]; tilt?: number; glow?: string; enter?: number; zoom?: { at: number; to: number; cx: number; cy: number; until?: number } }> =
  ({ x, y, w, shots, tilt = 0, glow = C.sigGlow, enter = 0, zoom }) => {
    const frame = useCurrentFrame(); const s = useSpring(enter, { damping: 16, mass: 0.7 });
    const h = (w * PH_H) / PH_W, pad = w * 0.035, R = w * 0.13;
    let cur = 0; shots.forEach((sh, i) => { if (frame >= sh.at) cur = i; });
    const z = zoom ? interpolate(frame, [zoom.at, zoom.at + 14, (zoom.until ?? 1e9) - 14, zoom.until ?? 1e9], [1, zoom.to, zoom.to, 1], { ...clamp, easing: ease }) : 1;
    return (
      <div style={{
        position: "absolute", left: x - w / 2 - pad, top: y - h / 2 - pad, width: w + pad * 2, height: h + pad * 2,
        borderRadius: R + pad, background: "linear-gradient(160deg,#2a302c,#0d100e 40%,#1b201d)",
        boxShadow: `0 0 0 1.5px rgba(255,255,255,.08), 0 60px 120px -30px rgba(0,0,0,.9), 0 0 160px -30px ${glow}`,
        transform: `translateY(${(1 - s) * 120}px) rotate(${tilt}deg)`, opacity: Math.min(1, s * 1.5),
      }}>
        <div style={{ position: "absolute", left: pad, top: pad, width: w, height: h, borderRadius: R, overflow: "hidden", background: C.night }}>
          <div style={{ position: "absolute", inset: 0, transform: `scale(${z})`, transformOrigin: zoom ? `${(zoom.cx / PH_W) * 100}% ${(zoom.cy / PH_H) * 100}%` : "50% 50%" }}>
            {shots.map((sh, i) => {
              const next = shots[i + 1];
              const o = i === cur ? interpolate(frame, [sh.at, sh.at + 4], [i === 0 ? 1 : 0, 1], { ...clamp, easing: ease })
                : i === cur - 1 && next && frame < next.at + 4 ? 1 : 0;
              return o > 0 ? <Img key={i} src={staticFile("shots/" + sh.src + ".png")} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: o }} /> : null;
            })}
          </div>
        </div>
      </div>
    );
  };
// screen point (CSS px of the 390×844 app) → film px, for a phone at (x, y) of width w
const pt = (x: number, y: number, w: number, ax: number, ay: number) => {
  const h = (w * PH_H) / PH_W;
  return { x: x - w / 2 + (ax / PH_W) * w, y: y - h / 2 + (ay / PH_H) * h };
};

type Key = { at: number; x: number; y: number; click?: boolean };
const Cursor: React.FC<{ keys: Key[]; show?: [number, number] }> = ({ keys, show }) => {
  const frame = useCurrentFrame();
  if (show && (frame < show[0] || frame > show[1])) return null;
  let x = keys[0].x, y = keys[0].y;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (frame >= a.at && frame <= b.at) {
      const p = interpolate(frame, [a.at, b.at], [0, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.2, 1) });
      x = a.x + (b.x - a.x) * p; y = a.y + (b.y - a.y) * p - Math.sin(p * Math.PI) * 30;
    } else if (frame > b.at) { x = b.x; y = b.y; }
  }
  const last = keys[keys.length - 1];
  const op = (show ? fadeWindow(frame, show[0], show[1], 6, 6) : 1)
    * interpolate(frame, [keys[0].at, keys[0].at + 6], [keys[0].at > 0 ? 0 : 1, 1], clamp)
    * interpolate(frame, [last.at + 4, last.at + 14], [1, 0], clamp);
  const press = keys.filter((k) => k.click);
  const hit = press.find((k) => frame - k.at >= 0 && frame - k.at < 18);
  const near = hit ? frame - hit.at : undefined;
  const down = press.some((k) => frame >= k.at - 2 && frame < k.at + 3);
  return (
    <>
      {hit && near !== undefined && (
        <div style={{
          position: "absolute", left: hit.x, top: hit.y, width: 90, height: 90, marginLeft: -45, marginTop: -45, borderRadius: "50%",
          border: `3px solid ${C.sig}`, opacity: 1 - near / 18, transform: `scale(${0.3 + near / 14})`,
        }} />
      )}
      <svg width="44" height="54" viewBox="0 0 22 27" style={{ position: "absolute", left: x - 4, top: y - 3, opacity: op, transform: `scale(${down ? 0.85 : 1})`, transformOrigin: "4px 3px", filter: "drop-shadow(0 6px 10px rgba(0,0,0,.6))" }}>
        <path d="M2 2 L2 21 L7 16.5 L10.5 24.5 L13.8 23 L10.4 15.2 L17 15 Z" fill="#fff" stroke="#000" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </>
  );
};

// ------------------------------------------------------------------ pieces
const SignalBars: React.FC<{ x: number; y: number; at: number; dieAt: number; scale?: number }> = ({ x, y, at, dieAt, scale = 1 }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: `translate(-50%,-50%) scale(${scale})`, display: "flex", gap: 14, alignItems: "flex-end" }}>
      {[0, 1, 2, 3].map((i) => {
        const off = frame > dieAt + (3 - i) * 5;
        const inS = interpolate(frame, [at + i * 3, at + i * 3 + 10], [0, 1], clamp);
        return <div key={i} style={{ width: 34, height: 40 + i * 34, borderRadius: 8, background: off ? C.line2 : C.sig, opacity: inS, transform: `scaleY(${inS})`, transformOrigin: "bottom", boxShadow: off ? "none" : `0 0 30px ${C.sigGlow}` }} />;
      })}
    </div>
  );
};

const NoSignalPill: React.FC<{ at: number; x: number; y: number; size?: number }> = ({ at, x, y, size = 30 }) => {
  const frame = useCurrentFrame(); const s = useSpring(at);
  if (frame < at) return null;
  const blink = 0.35 + 0.65 * Math.abs(Math.cos((frame - at) / 9));
  return (
    <div style={{
      position: "absolute", left: x, top: y, transform: `translate(-50%,-50%) scale(${0.7 + 0.3 * s})`, opacity: s,
      display: "flex", alignItems: "center", gap: size * 0.45, padding: `${size * 0.45}px ${size * 0.8}px`, borderRadius: 999,
      background: C.alarmSoft, border: "2px solid rgba(255,106,43,.45)", color: C.alarm, font: `500 ${size}px/1 ${MONO}`, letterSpacing: "0.14em",
    }}><i style={{ width: size * 0.35, height: size * 0.35, borderRadius: "50%", background: C.alarm, opacity: blink }} />NO SIGNAL</div>
  );
};

// 430 NAND + 20 LATCH grid that lights up gate by gate
const rand = (i: number) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };
const Gates: React.FC<{ at: number; x: number; y: number; cell?: number; flicker?: boolean; gap?: number; pad?: number }> = ({ at, x, y, cell = 22, flicker = true, gap = 4, pad = 22 }) => {
  const frame = useCurrentFrame();
  const cols = 30, rows = 15;
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: "translate(-50%,-50%)", display: "grid", gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gap, padding: pad, borderRadius: Math.max(8, pad + 4), background: C.card, border: `1.5px solid ${C.line2}`, boxShadow: `0 0 140px -40px ${C.sigGlow}` }}>
      {Array.from({ length: cols * rows }).map((_, i) => {
        const latch = i < 20;
        const t0 = at + Math.floor(rand(i) * 40);
        const on = frame >= t0;
        const lit = on && (!flicker || rand(i + Math.floor((frame - at) / 6) * 7) > 0.45);
        return <div key={i} style={{
          width: cell, height: cell, borderRadius: Math.max(1, cell / 5),
          background: lit ? (latch ? C.alarm : C.sig) : "#18201b",
          boxShadow: latch && cell > 6 ? `inset 0 0 0 2px ${C.alarm}` : "none", opacity: on ? 1 : 0.25,
        }} />;
      })}
    </div>
  );
};

const Card: React.FC<{ at: number; x: number; y: number; w: number; children: React.ReactNode; out?: number; color?: string }> = ({ at, x, y, w, children, out, color = C.line2 }) => {
  const frame = useCurrentFrame(); const s = useSpring(at);
  if (frame < at) return null;
  const o = out ? interpolate(frame, [out - 8, out], [1, 0], clamp) : 1;
  return <div style={{ position: "absolute", left: x, top: y, width: w, transform: `translate(-50%,-50%) translateY(${(1 - s) * 40}px)`, opacity: s * o, background: `linear-gradient(180deg,${C.card2},${C.card})`, border: `1.5px solid ${color}`, borderRadius: 26, padding: "28px 34px", color: C.text, font: `500 28px/1.35 ${SANS}` }}>{children}</div>;
};

const Shake: React.FC<{ at: number; children: React.ReactNode; amp?: number }> = ({ at, children, amp = 14 }) => {
  const frame = useCurrentFrame(); const d = frame - at;
  const dx = d >= 0 && d < 14 ? Math.sin(d * 2.6) * amp * (1 - d / 14) : 0;
  return <AbsoluteFill style={{ transform: `translateX(${dx}px)` }}>{children}</AbsoluteFill>;
};

const Flash: React.FC<{ at: number; color: string; dur?: number }> = ({ at, color, dur = 10 }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [at, at + 2, at + dur], [0, 0.5, 0], clamp);
  return o > 0 ? <AbsoluteFill style={{ background: color, opacity: o }} /> : null;
};

// ------------------------------------------------------------------ scenes
const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const door = useSpring(v(0));
  return (
    <AbsoluteFill>
      <Bg />
      {/* courier at a door: parcel icon */}
      <div style={{ position: "absolute", left: 960, top: 380, transform: `translate(-50%,-50%) scale(${0.8 + 0.2 * door})`, opacity: interpolate(frame, [0, 10, v(3.4), v(3.64)], [0, 1, 1, 0], clamp) }}>
        <svg width="260" height="260" viewBox="0 0 64 64" fill="none" stroke={C.text} strokeWidth="2.2" strokeLinejoin="round">
          <rect x="10" y="6" width="30" height="52" rx="2" stroke={C.line2} />
          <circle cx="35" cy="33" r="1.6" fill={C.muted} stroke="none" />
          <path d="M34 36 l12 -6 l12 6 v14 l-12 6 l-12 -6 z" stroke={C.sig} />
          <path d="M34 36 l12 6 l12 -6 M46 42 v14" stroke={C.sig} />
        </svg>
      </div>
      <Pop at={v(0)} out={v(3.6)} y={680} size={60} color={C.body} font={SANS} weight={500}>The parcel is delivered.</Pop>
      <SignalBars x={960} y={430} at={v(3.5)} dieAt={v(3.9)} scale={1.4} />
      <NoSignalPill at={v(4.3)} x={960} y={640} size={34} />
      <Pop at={v(5.42)} x={475} y={830} size={92} color={C.text}>No card.</Pop>
      <Pop at={v(6.36)} x={880} y={830} size={92} color={C.text}>No app.</Pop>
      <Pop at={v(7.22)} x={1365} y={830} size={92} color={C.alarm}>No payment.</Pop>
    </AbsoluteFill>
  );
};

const Problem: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s; // local
  const split = interpolate(frame, [L(13.9), L(14.9)], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      <Bg tint={frame > L(13.9) ? "alarm" : "sig"} />
      <Label at={L(8.7)} x={960} y={150}>Offline payment apps today</Label>
      <Pop at={L(9.6)} x={960} y={250} size={70}>The courier must <span style={{ color: C.alarm }}>trust</span> the phone.</Pop>
      {[0, 1].map((i) => {
        const dx = (i === 0 ? -1 : 1) * split * 330;
        return (
          <div key={i} style={{ position: "absolute", left: 960 + dx, top: 640, transform: "translate(-50%,-50%)", opacity: i === 0 ? 1 : split }}>
            <div style={{ width: 300, height: 420, borderRadius: 48, border: `3px solid ${i === 1 ? C.alarm : C.line2}`, background: C.card, display: "grid", placeItems: "center" }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ font: `500 22px/1 ${MONO}`, color: C.muted, letterSpacing: ".12em" }}>BALANCE</div>
                <div style={{ font: `600 110px/1.1 ${DISPLAY}`, color: i === 1 ? C.alarm : C.text, letterSpacing: "-.04em" }}>$1</div>
                <div style={{ font: `500 24px/1 ${SANS}`, color: C.body, marginTop: 10 }}>{i === 0 ? "spent once" : "spent again"}</div>
              </div>
            </div>
          </div>
        );
      })}
      {split > 0.5 && <Pop at={L(14.9)} x={960} y={640} size={84} color={C.alarm} from="scale">×2</Pop>}
    </AbsoluteFill>
  );
};

const Idea: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const phaseB = frame >= L(27.1);
  const phaseC = frame >= L(35.0);
  const phaseD = frame >= L(38.4);
  const chipOut = interpolate(frame, [L(26.8), L(27.3)], [1, 0], clamp);
  const phoneIn = useSpring(L(27.4)), chainIn = useSpring(L(31.4));
  return (
    <AbsoluteFill>
      <Bg />
      {!phaseB && (
        <AbsoluteFill style={{ opacity: chipOut }}>
          <Pop at={0} x={960} y={130} size={64}>The rule moves <span style={{ color: C.sig }}>into a chip.</span></Pop>
          <Gates at={L(17.6)} x={960} y={530} cell={26} />
          <Label at={L(21.2)} x={960} y={825} color={C.sig}>Our own TapeOut processor · X Layer · chip #1</Label>
          <Pop at={L(24.9)} x={960} y={895} size={54}>430 NAND + 20 latches = <span style={{ color: C.sig }}>450 gates</span></Pop>
        </AbsoluteFill>
      )}
      {phaseB && !phaseC && (
        <AbsoluteFill>
          <Pop at={L(27.1)} x={960} y={130} size={60}>Here's the key.</Pop>
          {/* phone, offline */}
          <div style={{ position: "absolute", left: 520, top: 560, transform: "translate(-50%,-50%)", opacity: phoneIn }}>
            <div style={{ width: 300, height: 600, borderRadius: 54, padding: 12, background: "linear-gradient(160deg,#2a302c,#0d100e 40%,#1b201d)", boxShadow: `0 0 140px -30px ${C.sigGlow}` }}>
              <div style={{ width: "100%", height: "100%", borderRadius: 44, background: C.night, display: "grid", placeItems: "center", position: "relative" }}>
                <Gates at={L(27.7)} x={138} y={288} cell={5} gap={2} pad={10} />
              </div>
            </div>
          </div>
          <NoSignalPill at={L(28.6)} x={520} y={890} size={24} />
          {/* chain */}
          <div style={{ position: "absolute", left: 1400, top: 560, transform: "translate(-50%,-50%)", opacity: chainIn }}>
            <div style={{ display: "flex", gap: 16 }}>
              {[0, 1, 2].map((i) => (
                <div key={i} style={{ width: 150, height: 150, borderRadius: 24, border: `2px solid ${i === 1 ? C.sig : C.line2}`, background: C.card, display: "grid", placeItems: "center", boxShadow: i === 1 ? `0 0 80px -10px ${C.sigGlow}` : "none" }}>
                  {i === 1 ? <Gates at={L(31.8)} x={73} y={73} cell={2} gap={1} pad={6} /> : <div style={{ font: `500 20px ${MONO}`, color: C.muted }}>block</div>}
                </div>
              ))}
            </div>
          </div>
          <Label at={L(31.6)} x={1400} y={890} color={C.sig}>X Layer · processor.step</Label>
          {/* identical bytes link */}
          {frame > L(32.4) && (
            <div style={{ position: "absolute", left: 700, top: 556, width: interpolate(frame, [L(32.4), L(33.4)], [0, 450], { ...clamp, easing: ease }), height: 4, background: `repeating-linear-gradient(90deg, ${C.sig} 0 18px, transparent 18px 30px)`, backgroundPositionX: -frame * 2 }} />
          )}
          <Pop at={L(33.2)} x={925} y={500} size={34} font={MONO} weight={500} color={C.sig}>same bytes</Pop>
        </AbsoluteFill>
      )}
      {phaseC && !phaseD && (
        <AbsoluteFill>
          <Pop at={L(35.1)} x={960} y={420} size={140}>One rule.</Pop>
          <Pop at={L(36.0)} x={960} y={580} size={140} color={C.sig}>Two places.</Pop>
          <Pop at={L(37.16)} x={960} y={760} size={70} font={MONO} weight={500} color={C.body}>bit for bit</Pop>
        </AbsoluteFill>
      )}
      {phaseD && (
        <AbsoluteFill>
          <Pop at={L(38.5)} x={960} y={440} size={96} color={C.body}>TapeOut removed the server.</Pop>
          <Pop at={L(40.36)} x={960} y={600} size={110}>SignalOut removes <span style={{ color: C.sig }}>the network.</span></Pop>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

const Load: React.FC<{ s: number }> = ({ s }) => {
  const L = (t: number) => v(t) - s;
  const W = 400, X = 640, Y = 540;
  const btn = pt(X, Y, W, 195, 441);
  return (
    <AbsoluteFill>
      <Bg />
      <Phone x={X} y={Y} w={W} enter={0} shots={[{ at: 0, src: "p-intro" }, { at: L(44.6), src: "p-loaded" }]} />
      <Cursor keys={[{ at: 0, x: btn.x + 260, y: btn.y + 200 }, { at: L(43.6), x: btn.x, y: btn.y }, { at: L(44.2), x: btn.x, y: btn.y, click: true }, { at: L(46), x: btn.x + 120, y: btn.y + 160 }]} />
      <Label at={L(42.6)} x={1330} y={300} color={C.sig}>Online · load once</Label>
      <Pop at={L(44.8)} x={1330} y={420} size={110}>$1.00</Pop>
      <Pop at={L(45.4)} x={1330} y={520} size={40} color={C.body} font={SANS} weight={500}>to spend offline</Pop>
      <Pop at={L(46.6)} x={1330} y={630} size={74} color={C.alarm}>+ $2.00 bond</Pop>
      <Pop at={L(47.8)} x={1330} y={730} size={34} color={C.muted} font={MONO} weight={500}>USD₮0 · locked on X Layer</Pop>
    </AbsoluteFill>
  );
};

// Two phones: payer (left), courier (right)
const PX = 560, KX = 1360, PY = 600, PW = 340;
const P = (ax: number, ay: number) => pt(PX, PY, PW, ax, ay);
const K = (ax: number, ay: number) => pt(KX, PY, PW, ax, ay);

const Pay: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const qrT = interpolate(frame, [L(57.6), L(59.0)], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      <Bg />
      <Phone x={PX} y={PY} w={PW} shots={[{ at: 0, src: "p-loaded" }, { at: L(49.6), src: "p-offline" }, { at: L(56.1), src: "p-flash-030" }, { at: L(57.2), src: "p-after-030" }]} />
      <Phone x={KX} y={PY} w={PW} enter={4} shots={[{ at: 0, src: "k-synced" }, { at: L(49.7), src: "k-offline" }, { at: L(52.4), src: "k-req-030" }, { at: L(59.9), src: "k-flash-030" }, { at: L(62.9), src: "k-after-030" }]} />
      <Flash at={L(49.4)} color={C.alarm} />
      <NoSignalPill at={L(49.5)} x={960} y={80} size={28} />
      <Label at={L(49.9)} x={960} y={140} color={C.alarm}>✈ both phones offline · no server</Label>
      {/* request → payer, slip → courier */}
      {frame > L(57.6) && frame < L(59.4) && (
        <div style={{ position: "absolute", left: interpolate(qrT, [0, 1], [PX + 40, KX - 40]), top: 600 - Math.sin(qrT * Math.PI) * 140, width: 90, height: 90, marginLeft: -45, marginTop: -45, borderRadius: 16, background: "#fff", display: "grid", placeItems: "center", font: `700 54px ${MONO}`, color: "#000", boxShadow: `0 0 60px ${C.sigGlow}`, transform: `rotate(${qrT * 360}deg)` }}>▦</div>
      )}
      <Cursor show={[L(51.2), L(65.3)]} keys={[
        { at: L(51.2), x: 1700, y: 900 }, { at: L(51.8), ...K(137, 196) }, { at: L(52.0), ...K(137, 196), click: true },
        { at: L(52.2), ...K(316, 196), click: true },
        { at: L(53.5), ...P(195, 367) }, { at: L(54.1), ...P(195, 367), click: true },
        { at: L(58.6), ...K(195, 636) }, { at: L(59.3), ...K(195, 636), click: true },
        { at: L(60.2), ...K(250, 720) },
      ]} />
      <Pop at={L(56.3)} out={L(62.6)} x={960} y={560} size={56} color={C.sig} style={MID}>Chip says yes</Pop>
      <Pop at={L(62.9)} x={960} y={560} size={52} color={C.sig} style={MID}>Accepted.</Pop>
      <Pop at={L(63.7)} x={960} y={660} size={28} color={C.body} font={MONO} weight={500} style={MID}>no network<br />no server</Pop>
    </AbsoluteFill>
  );
};

const Refuse: React.FC<{ s: number }> = ({ s }) => {
  const L = (t: number) => v(t) - s;
  return (
    <AbsoluteFill>
      <Bg tint="alarm" />
      <Shake at={L(67.0)}>
        <Phone x={PX} y={PY} w={PW} shots={[{ at: 0, src: "p-after-030" }, { at: L(67.0), src: "p-flash-045" }, { at: L(69.4), src: "p-after-045" }]} />
      </Shake>
      <Phone x={KX} y={PY} w={PW} shots={[{ at: 0, src: "k-after-030" }, { at: L(65.6), src: "k-req-045" }]} />
      <Cursor keys={[{ at: 0, ...K(137, 196) }, { at: L(65.6), ...K(316, 196), click: true }, { at: L(66.3), ...P(195, 367) }, { at: L(66.8), ...P(195, 367), click: true }, { at: L(67.6), ...P(260, 470) }]} />
      <Pop at={L(65.6)} x={960} y={110} size={64}>$0.45?</Pop>
      <Pop at={L(67.0)} x={960} y={540} size={56} color={C.alarm} style={MID}>Chip says no</Pop>
      <Pop at={L(68.5)} x={960} y={660} size={26} color={C.body} font={MONO} weight={500} style={MID}>the limit lives in the chip, not in the app</Pop>
    </AbsoluteFill>
  );
};

const Cheat: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const rw = pt(PX, PY, PW, 104, 758);
  return (
    <AbsoluteFill>
      <Bg tint="alarm" />
      <Phone x={PX} y={PY} w={PW} glow="rgba(255,106,43,.3)" shots={[{ at: 0, src: "p-after-030b" }, { at: L(72.6), src: "p-hack" }, { at: L(74.2), src: "p-rewound" }, { at: L(77.0), src: "p-flash-fraud" }, { at: L(78.1), src: "p-after-fraud" }]} />
      <Phone x={KX} y={PY} w={PW} enter={L(75.6)} glow="rgba(255,106,43,.3)" shots={[{ at: 0, src: "b-req-fraud" }, { at: L(78.6), src: "b-flash-fraud" }, { at: L(79.6), src: "b-after-fraud" }]} />
      <Pop at={L(71.6)} x={960} y={100} size={72} color={C.alarm}>Now, let's cheat.</Pop>
      <Cursor keys={[{ at: L(72.4), ...P(300, 600) }, { at: L(73.3), ...rw }, { at: L(73.8), ...rw, click: true }, { at: L(76.2), ...P(195, 367) }, { at: L(76.7), ...P(195, 367), click: true }, { at: L(78.0), ...K(195, 636) }, { at: L(78.4), ...K(195, 636), click: true }, { at: L(79.2), ...K(250, 720) }]} />
      {frame > L(73.85) && frame < L(76.4) && (() => {
        const inS = spring({ frame: frame - L(73.85), fps: FPS, config: { damping: 14, mass: 0.6 } });
        const roll = interpolate(frame, [L(74.15), L(75.0)], [0, 3], { ...clamp, easing: Easing.inOut(Easing.cubic) });
        const jit = frame < L(75.0) && frame > L(74.15) ? Math.sin(frame * 2.3) * 3 : 0;
        const done = frame >= L(75.0);
        const DIG = 170;
        return (
          <div style={{ position: "absolute", left: 960, top: 545, transform: `translate(-50%,-50%) scale(${0.85 + 0.15 * inS}) translateX(${jit}px)`, opacity: Math.min(1, inS * 1.6) * fadeWindow(frame, L(73.85), L(76.4), 1, 8),
            width: 330, padding: "26px 0 24px", borderRadius: 30, textAlign: "center",
            background: "linear-gradient(180deg, rgba(255,106,43,.16), rgba(255,106,43,.04))", border: `2px solid ${C.alarm}`,
            boxShadow: `0 0 0 6px rgba(255,106,43,.08), 0 0 120px -10px rgba(255,106,43,.55)` }}>
            <div style={{ font: `500 19px ${MONO}`, color: C.alarm, letterSpacing: ".2em" }}>PAYMENT COUNTER</div>
            <div style={{ height: DIG, overflow: "hidden", margin: "6px auto 0", position: "relative",
              WebkitMaskImage: "linear-gradient(180deg, transparent, #000 22%, #000 78%, transparent)" }}>
              <div style={{ transform: `translateY(${-roll * DIG}px)` }}>
                {[3, 2, 1, 0].map((d) => (
                  <div key={d} style={{ height: DIG, font: `600 ${DIG}px/${DIG}px ${DISPLAY}`, color: C.text, letterSpacing: "-.04em", textShadow: `0 0 40px rgba(255,106,43,.7)` }}>{d}</div>
                ))}
              </div>
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 12, marginTop: 4, padding: "10px 20px", borderRadius: 99,
              background: done ? C.alarm : "rgba(255,106,43,.15)", color: done ? "#1a0a03" : C.alarm, font: `700 22px ${MONO}`, letterSpacing: ".14em",
              transform: `scale(${done ? 1 + 0.12 * Math.max(0, 1 - (frame - L(75.0)) / 6) : 1})` }}>
              <svg width="30" height="20" viewBox="0 0 30 20"><path d="M14 2 L2 10 L14 18 Z M28 2 L16 10 L28 18 Z" fill="currentColor" /></svg>
              {done ? "REWOUND" : "HACKING"}
            </div>
            <div style={{ font: `500 22px ${MONO}`, color: C.body, marginTop: 16, opacity: done ? 1 : 0.35 }}>
              balance <span style={{ color: C.muted, textDecoration: "line-through" }}>$0.00</span> → <span style={{ color: C.text }}>$1.00</span>
            </div>
          </div>
        );
      })()}
      <Label at={L(75.8)} x={KX} y={190} color={C.alarm}>second courier</Label>
      <Pop at={L(78.98)} x={960} y={560} size={46} color={C.body} style={MID}>Offline, nobody can tell.</Pop>
    </AbsoluteFill>
  );
};

const Caught: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const stamp = useSpring(L(89.9), { damping: 9, mass: 0.5 });
  const showReplay = frame >= L(83.4) && frame < L(89.9);
  return (
    <AbsoluteFill>
      <Bg tint={frame > L(89.9) ? "alarm" : "sig"} />
      <Label at={L(81.2)} x={960} y={110} color={C.sig}>● back online · collect</Label>
      <AbsoluteFill style={{ opacity: showReplay ? interpolate(frame, [L(83.4), L(84.0), L(89.4), L(89.9)], [1, 0.2, 0.2, 1], clamp) : 1 }}>
      <Phone x={PX - 120} y={PY} w={330} shots={[{ at: 0, src: "k-online" }, { at: L(82.6), src: "k-collected" }]} />
      <Phone x={KX + 120} y={PY} w={330} shots={[{ at: 0, src: "b-after-fraud" }, { at: L(89.9), src: "b-collected" }]} glow={frame > L(89.9) ? "rgba(255,106,43,.4)" : C.sigGlow} />
      </AbsoluteFill>
      <Cursor show={[L(81.3), L(83.3)]} keys={[{ at: L(81.3), x: 300, y: 1000 }, { at: L(82.0), ...pt(PX - 120, PY, 330, 195, 531) }, { at: L(82.4), ...pt(PX - 120, PY, 330, 195, 531), click: true }, { at: L(83.3), x: 600, y: 1000 }]} />
      {showReplay && (
        <AbsoluteFill style={{ opacity: fadeWindow(frame, L(83.4), L(89.9), 8, 6) }}>
          <Gates at={L(83.6)} x={960} y={430} cell={9} gap={3} pad={14} />
          <Label at={L(84.2)} x={960} y={250} color={C.sig}>X Layer replays the chip · processor.step</Label>
          {["slip #0 · $0.30 → courier A", "slip #0 · $0.40 → courier B"].map((t, i) => {
            const sp = interpolate(frame, [L(86.0) + i * 6, L(87.4) + i * 6], [0, 1], { ...clamp, easing: ease });
            return (
              <div key={i} style={{ position: "absolute", left: 960 + (i ? 1 : -1) * (1 - sp) * 700, top: 690 + i * 78, opacity: sp, transform: "translate(-50%,-50%)", padding: "18px 26px", borderRadius: 18, border: `2px solid ${frame > L(88.2) ? C.alarm : C.line2}`, background: C.card, font: `500 26px ${MONO}`, color: C.text, whiteSpace: "nowrap" }}>{t}</div>
            );
          })}
          <Pop at={L(88.2)} x={960} y={880} size={40} color={C.alarm} font={SANS} weight={600}>can't both be true</Pop>
        </AbsoluteFill>
      )}
      <Flash at={L(89.9)} color={C.alarm} dur={14} />
      {frame >= L(89.9) && (
        <div style={{ position: "absolute", left: 960, top: 420, transform: `translate(-50%,-50%) rotate(-8deg) scale(${2.2 - 1.2 * stamp})`, opacity: Math.min(1, stamp * 2), padding: "22px 46px", border: `8px solid ${C.alarm}`, borderRadius: 22, color: C.alarm, font: `700 110px/1 ${DISPLAY}`, letterSpacing: "-.02em", background: "rgba(20,8,3,.85)", boxShadow: "0 0 120px rgba(255,106,43,.45)" }}>FRAUD CAUGHT</div>
      )}
      <Pop at={L(90.5)} x={960} y={600} size={44} color={C.text} font={SANS} weight={600}>Cheater blacklisted</Pop>
      <Pop at={L(91.9)} x={960} y={680} size={44} color={C.alarm} font={SANS} weight={600}>Courier B paid from the bond</Pop>
      <Pop at={L(94.2)} x={960} y={790} size={58} color={C.sig}>Every courier gets paid.</Pop>
    </AbsoluteFill>
  );
};

const Mainnet: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const sc = interpolate(frame, [0, L(100.6)], [1.0, 1.12], clamp);
  const s1 = useSpring(0, { damping: 18, mass: 0.8 });
  return (
    <AbsoluteFill>
      <Bg />
      <div style={{ position: "absolute", left: 960, top: 600, width: 1500, height: 844, transform: `translate(-50%,-50%) scale(${(0.9 + 0.1 * s1) * sc}) perspective(2000px) rotateX(${(1 - s1) * 10}deg)`, transformOrigin: "30% 30%", borderRadius: 20, overflow: "hidden", boxShadow: "0 60px 120px -30px rgba(0,0,0,.9)", opacity: Math.min(1, s1 * 3) }}>
        <Img src={staticFile("shots/oklink-fraud.png")} style={{ width: "100%" }} />
        {[[418, 394, 130, 30, L(96.6)], [418, 538, 420, 32, L(97.6)], [418, 852, 560, 32, L(98.4)]].map(([x, y, w, h, at], i) => (
          <div key={i} style={{ position: "absolute", left: x * 0.9375, top: y * 0.9375, width: w * 0.9375, height: h * 0.9375, border: `4px solid ${C.sig}`, borderRadius: 10, boxShadow: `0 0 30px ${C.sigGlow}`, opacity: interpolate(frame, [at, at + 6], [0, 1], clamp) }} />
        ))}
      </div>
      {/* highlight: Success + transfer from SignalOut */}
      <Pop at={L(95.8)} x={960} y={95} size={64}>Not a mock-up.</Pop>
      <Card at={L(98.1)} x={1480} y={770} w={680} color={C.alarm}>
        <div style={{ font: `500 20px ${MONO}`, color: C.alarm, letterSpacing: ".12em" }}>X LAYER MAINNET · FRAUDPROVEN</div>
        <div style={{ font: `500 22px/1.4 ${MONO}`, color: C.body, marginTop: 10 }}>tx 0x466ad705…1f0fb3<br />$0.40 paid from the bond</div>
      </Card>
    </AbsoluteFill>
  );
};

const Proof: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const n = Math.round(interpolate(frame, [L(104.0), L(107.4)], [0, 68719476736], { ...clamp, easing: Easing.out(Easing.cubic) }));
  const siteOut = interpolate(frame, [L(103.1), L(103.5)], [1, 0], clamp);
  const s1 = useSpring(0, { damping: 18 });
  // site-ask(-before).png: 1600×900 css; button box (200,412,135,40), result line (200,466,443,19)
  const SW = 1500, scale = SW / 1600, ox = 960 - SW / 2, oy = 560 - (900 * scale) / 2;
  const btn = { x: ox + 267 * scale, y: oy + 432 * scale };
  return (
    <AbsoluteFill>
      <Bg />
      {siteOut > 0 && (
        <AbsoluteFill style={{ opacity: siteOut }}>
          <div style={{ position: "absolute", left: ox, top: oy, width: SW, borderRadius: 20, overflow: "hidden", boxShadow: "0 60px 120px -30px rgba(0,0,0,.9)", transform: `scale(${0.94 + 0.06 * s1})`, opacity: Math.min(1, s1 * 3) }}>
            <Img src={staticFile(frame >= L(101.4) ? "shots/site-ask.png" : "shots/site-ask-before.png")} style={{ width: "100%" }} />
          </div>
          <Cursor keys={[{ at: 0, x: 1300, y: 900 }, { at: L(100.9), ...btn }, { at: L(101.3), ...btn, click: true }, { at: L(102.4), x: btn.x + 240, y: btn.y + 110 }]} />
          {frame > L(101.6) && <div style={{ position: "absolute", left: ox + 192 * scale, top: oy + 460 * scale, width: 460 * scale, height: 31 * scale, border: `3px solid ${C.sig}`, borderRadius: 8, boxShadow: `0 0 30px ${C.sigGlow}` }} />}
          <Pop at={L(100.3)} x={960} y={85} size={56}>Ask X Layer. <span style={{ color: C.sig }}>Live, for free.</span></Pop>
        </AbsoluteFill>
      )}
      {frame >= L(103.55) && (
        <AbsoluteFill>
          <Label at={L(103.6)} x={960} y={330} color={C.sig}>Every possible input, checked</Label>
          <div style={{ position: "absolute", left: 960, top: 520, transform: "translate(-50%,-50%)", font: `600 150px/1 ${DISPLAY}`, color: C.text, letterSpacing: "-.04em", fontVariantNumeric: "tabular-nums" }}>{n.toLocaleString("en-US")}</div>
          <Pop at={L(106.3)} x={960} y={700} size={56} color={C.sig}>All 68 billion. All match.</Pop>
          <Label at={L(106.8)} x={960} y={790}>2³⁶ inputs · exhaustive proof</Label>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

const Tiers: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const tiers = [{ v: "$1", at: L(108.5), h: 90, note: "demo tier" }, { v: "$20", at: L(114.4), h: 210 }, { v: "$100+", at: L(115.2), h: 340 }];
  return (
    <AbsoluteFill>
      <Bg />
      <div style={{ position: "absolute", left: 960, top: 860, transform: "translate(-50%,-100%)", display: "flex", gap: 60, alignItems: "flex-end" }}>
        {tiers.map((t, i) => {
          const sp = spring({ frame: frame - t.at, fps: FPS, config: { damping: 13, mass: 0.6 } });
          return (
            <div key={i} style={{ width: 280, textAlign: "center", opacity: frame >= t.at ? 1 : interpolate(frame, [L(109.2), L(109.8)], [0, 0.35], clamp), position: "relative" }}>
              <div style={{ font: `600 84px/1 ${DISPLAY}`, color: i ? C.sig : C.text, letterSpacing: "-.04em", marginBottom: 20 }}>{frame >= t.at ? t.v : "?"}</div>
              {frame < t.at && <div style={{ height: t.h, borderRadius: 24, border: `2px dashed ${C.line2}` }} />}
              <div style={{ height: t.h * sp, display: frame >= t.at ? "block" : "none", borderRadius: 24, background: i ? `linear-gradient(180deg, ${C.sig}, rgba(47,224,138,.15))` : C.card2, border: `2px solid ${i ? C.sig : C.line2}`, boxShadow: i ? `0 0 80px -20px ${C.sigGlow}` : "none" }} />
              <div style={{ font: `500 22px ${MONO}`, color: C.muted, letterSpacing: ".12em", marginTop: 16, textTransform: "uppercase" }}>{t.note ?? "tier chip"}</div>
            </div>
          );
        })}
      </div>
      <Pop at={L(110.8)} x={960} y={120} size={60}>Wallets and delivery apps <span style={{ color: C.sig }}>embed SignalOut</span></Pop>
      <Pop at={L(112.4)} x={960} y={195} size={36} color={C.body} font={SANS} weight={500}>and choose a bigger chip</Pop>
    </AbsoluteFill>
  );
};

const Uses: React.FC<{ s: number }> = ({ s }) => {
  const L = (t: number) => v(t) - s;
  const items: [string, number, string][] = [["Couriers", 116.9, "M8 30 h26 v-14 h-26 z M34 20 h8 l5 6 v4 h-13 z M14 34 a3 3 0 1 0 0.1 0 M40 34 a3 3 0 1 0 0.1 0"], ["Market stalls", 117.7, "M8 18 h36 l-3 -8 h-30 z M10 18 v20 h32 v-20 M20 38 v-10 h12 v10"], ["Ferries", 118.6, "M6 30 h40 l-6 8 h-28 z M14 30 v-10 h20 v10 M24 20 v-8"], ["Disaster zones", 119.6, "M26 8 l20 34 h-40 z M26 20 v10 M26 34 v2"]];
  return (
    <AbsoluteFill>
      <Bg />
      <div style={{ position: "absolute", left: 960, top: 470, transform: "translate(-50%,-50%)", display: "flex", gap: 40 }}>
        {items.map(([name, at, d], i) => (
          <Card2 key={i} at={L(at)} name={name} d={d} />
        ))}
      </div>
      <Pop at={L(120.9)} x={960} y={800} size={84}>Anywhere the <span style={{ color: C.alarm }}>signal drops.</span></Pop>
    </AbsoluteFill>
  );
};
const Card2: React.FC<{ at: number; name: string; d: string }> = ({ at, name, d }) => {
  const frame = useCurrentFrame(); const s = useSpring(at);
  return (
    <div style={{ width: 330, height: 330, borderRadius: 32, background: `linear-gradient(180deg,${C.card2},${C.card})`, border: `1.5px solid ${C.line2}`, display: "grid", placeItems: "center", opacity: frame >= at ? s : 0, transform: `translateY(${(1 - s) * 60}px)` }}>
      <div style={{ textAlign: "center" }}>
        <svg width="130" height="130" viewBox="0 0 52 46" fill="none" stroke={C.sig} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"><path d={d} /></svg>
        <div style={{ font: `600 34px ${DISPLAY}`, color: C.text, marginTop: 14, letterSpacing: "-.02em" }}>{name}</div>
      </div>
    </div>
  );
};

const End: React.FC<{ s: number }> = ({ s }) => {
  const frame = useCurrentFrame();
  const L = (t: number) => v(t) - s;
  const lg = useSpring(L(123.1), { damping: 12, mass: 0.6 });
  return (
    <AbsoluteFill>
      <Bg />
      <div style={{ position: "absolute", left: 960, top: 400, transform: `translate(-50%,-50%) scale(${0.7 + 0.3 * lg})`, opacity: lg, display: "flex", alignItems: "center", gap: 30 }}>
        <Img src={staticFile("icon.svg")} style={{ width: 120, height: 120 }} />
        <div style={{ font: `600 140px/1 ${DISPLAY}`, color: C.text, letterSpacing: "-.045em" }}>SignalOut</div>
      </div>
      <Pop at={L(124.1)} x={960} y={570} size={56} color={C.body} font={SANS} weight={500}>Payments that work when the <span style={{ color: C.sig }}>signal is out.</span></Pop>
      <Pop at={L(127.0)} x={960} y={760} size={40} font={MONO} weight={500} color={C.sig}>signalout.vercel.app</Pop>
      <Pop at={L(127.4)} x={960} y={820} size={30} font={MONO} weight={400} color={C.muted}>github.com/pruvnetwork/signalout</Pop>
      <Label at={L(128.0)} x={960} y={900}>Built on TapeOut · X Layer mainnet · USD₮0</Label>
      <AbsoluteFill style={{ background: "#000", opacity: interpolate(frame, [TOTAL - s - 20, TOTAL - s], [0, 1], clamp) }} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------ captions
const Captions: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS - OFF;
  const c = CAPTIONS.find((x) => t >= x.from - 0.05 && t <= x.to + 0.25);
  if (!c) return null;
  const o = interpolate(t, [c.from - 0.05, c.from + 0.1, c.to + 0.1, c.to + 0.25], [0, 1, 1, 0], clamp);
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 34, display: "flex", justifyContent: "center", opacity: o }}>
      <div style={{ maxWidth: 1300, padding: "10px 22px", borderRadius: 14, background: "rgba(7,9,10,.78)", color: "#fff", font: `500 34px/1.3 ${SANS}`, textAlign: "center", letterSpacing: "-.005em" }}>{c.text}</div>
    </div>
  );
};

const FadeIn: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, 6], [0, 1], clamp), sc = interpolate(frame, [0, 10], [1.02, 1], { ...clamp, easing: ease });
  return <AbsoluteFill style={{ opacity: o, transform: `scale(${sc})` }}>{children}</AbsoluteFill>;
};

// 0..1: how much the voice is speaking around time t (smooth ramps, for ducking the music)
const duck = (t: number) => {
  let d = 0;
  for (const c of CAPTIONS) d = Math.max(d, interpolate(t, [c.from - 0.35, c.from - 0.05, c.to + 0.2, c.to + 0.6], [0, 1, 1, 0], clamp));
  return d;
};

// ------------------------------------------------------------------ film
const SCENES: [number, number, React.FC<{ s: number }>][] = [
  [0, v(8.6), () => <Hook />],
  [v(8.6), v(17.1), Problem],
  [v(17.1), v(42.2), Idea],
  [v(42.2), v(49.2), Load],
  [v(49.2), v(65.4), Pay],
  [v(65.4), v(71.4), Refuse],
  [v(71.4), v(81.0), Cheat],
  [v(81.0), v(95.6), Caught],
  [v(95.6), v(100.1), Mainnet],
  [v(100.1), v(108.5), Proof],
  [v(108.5), v(116.85), Tiers],
  [v(116.85), v(122.9), Uses],
  [v(122.9), TOTAL, End],
];

const SFX: [string, number, number?][] = [
  ["signal-lost.wav", v(3.7), 0.7], ["tick.wav", v(5.42)], ["tick.wav", v(6.36)], ["no.wav", v(7.22), 0.5],
  ["whoosh.wav", v(8.5), 0.6], ["no.wav", v(14.6), 0.4], ["whoosh.wav", v(17.0), 0.6], ["tick.wav", v(24.9)],
  ["whoosh.wav", v(27.0), 0.5], ["tick.wav", v(35.1)], ["tick.wav", v(36.0)], ["whoosh.wav", v(38.3), 0.5],
  ["click.wav", v(44.2)], ["coin.wav", v(44.8), 0.6], ["signal-lost.wav", v(49.3), 0.8],
  ["click.wav", v(52.2)], ["click.wav", v(54.1)], ["yes.wav", v(56.1), 0.8], ["whoosh.wav", v(57.6), 0.5], ["click.wav", v(59.3)], ["yes.wav", v(59.9), 0.8],
  ["click.wav", v(65.6)], ["click.wav", v(66.8)], ["no.wav", v(67.0), 0.9],
  ["click.wav", v(73.8)], ["riser.wav", v(73.9), 0.5], ["click.wav", v(76.7)], ["yes.wav", v(77.0), 0.6], ["click.wav", v(78.4)], ["yes.wav", v(78.6), 0.6],
  ["click.wav", v(82.4)], ["coin.wav", v(82.7), 0.6], ["riser.wav", v(87.9), 0.6], ["stamp.wav", v(89.9), 1.0], ["coin.wav", v(94.2), 0.5],
  ["whoosh.wav", v(95.5), 0.6], ["whoosh.wav", v(100.0), 0.5], ["click.wav", v(101.3)], ["yes.wav", v(101.6), 0.5], ["whoosh.wav", v(103.4), 0.5],
  ["tick.wav", v(108.7)], ["tick.wav", v(114.4)], ["tick.wav", v(115.2)], ["whoosh.wav", v(116.6), 0.5], ["hit.wav", v(123.1), 0.8],
];

export const SignalOutFilm: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: C.night, fontFamily: SANS }}>
      <style>{FONT_CSS}</style>
      {SCENES.map(([a, b, S], i) => (
        <Sequence key={i} from={a} durationInFrames={b - a}>
          <FadeIn><S s={a} /></FadeIn>
        </Sequence>
      ))}
      <Captions />
      <Sequence from={v(0)}><Audio src={staticFile("vo.mp3")} volume={1} /></Sequence>
      <Audio src={staticFile("sfx/music.wav")} volume={(fr) => 0.62 - 0.3 * duck(fr / FPS - OFF)} />
      {SFX.map(([n, at, vol], i) => <Sequence key={i} from={at}><Audio src={staticFile("sfx/" + n)} volume={vol ?? 0.5} /></Sequence>)}
    </AbsoluteFill>
  );
};
