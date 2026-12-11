import React, { useState } from "react";
import useAmbientMotion, {
  ambientLayerStyle,
  between,
  pick,
  STAR4_MASK,
  useEndCounter,
  useSurprise,
} from "./useAmbientMotion";

/*
  OceanLayer (punto 112, ronda 2)
  -------------------------------
  Fondo animado de Ocean (clave "oceano", bgFx: "ocean" en themes.js). La
  monta App.js (ThemeBackgroundFx).

  - 4 franjas de ondas de agua en la parte de abajo (WAVES): un dibujo de
    onda repetido (máscara SVG) sobre un color del tema que se desvanece
    hacia abajo (--wave-1 a --wave-3). Cada franja se mece de lado a lado y
    sube y baja un poco (pt-wave-sway) a su ritmo y con su largo de onda.
  - 12 burbujitas de 3 a 10 px, algunas en grupitos de 2-3 que salen casi
    juntas, que suben (pt-bubble-rise, el mismo de Rainbow) en zigzag
    (pt-bubble-wobble rápido). Color --ocean-bubble.
  - Sorpresa cada 10-25 s (useSurprise): un destello de sol sobre el agua,
    una franja de luz alargada (pt-glint-streak) y 3 a 5 chispas blancas y
    turquesas que se encienden una tras otra en fila (pt-glint-flash).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const waveMask = (len) => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" preserveAspectRatio="none">' +
    '<path fill="#fff" d="M0 12Q25 0 50 12T100 12V40H0Z"/></svg>';
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / ${len}px 100% repeat-x`;
};

// De atrás (más arriba, más tenue) hacia adelante.
const WAVES = [
  { bottom: 120, height: 60, len: 340, color: "var(--wave-3)", duration: 19, bob: 4 },
  { bottom: 78, height: 70, len: 280, color: "var(--wave-2)", duration: 15, bob: 5 },
  { bottom: 36, height: 80, len: 230, color: "var(--wave-1)", duration: 12, bob: 6 },
  { bottom: -6, height: 90, len: 300, color: "var(--wave-1)", duration: 10, bob: 7 },
];

const BUBBLE_LOOK =
  "radial-gradient(circle at 35% 30%, rgba(255, 255, 255, 0.85) 0 12%, rgba(255, 255, 255, 0) 30%), " +
  "radial-gradient(circle closest-side, rgba(255, 255, 255, 0) 55%, var(--ocean-bubble) 88%, rgba(255, 255, 255, 0) 100%)";

function makeBubblets() {
  const list = [];
  while (list.length < 12) {
    const group = Math.min(12 - list.length, Math.random() < 0.4 ? Math.ceil(between(1.01, 3)) : 1);
    const left = between(3, 95);
    const duration = between(12, 22);
    const start = -between(0, duration);
    const zig = between(1.4, 2.4);
    for (let k = 0; k < group; k += 1) {
      const size = between(3, 10);
      list.push({
        id: list.length,
        left: left + between(-1.5, 1.5),
        size,
        opacity: between(0.5, 0.85),
        duration,
        delay: start + k * between(0.5, 0.9),
        drift: between(-20, 20),
        amp: between(3, 7),
        zig,
        zigDelay: -between(0, zig),
      });
    }
  }
  return list;
}

// El destello: altura, lugar, largo y cantidad de chispas al azar.
function makeGlint() {
  const count = Math.round(between(3, 5));
  const gap = between(18, 34);
  const slope = between(-6, 6);
  const step = between(0.16, 0.24);
  return {
    id: Date.now(),
    left: between(8, 55),
    top: between(32, 82),
    step,
    slope,
    width: count * gap + 60,
    sparks: Array.from({ length: count }, (_, i) => ({
      id: i,
      x: 30 + i * gap + between(-4, 4),
      y: i * slope + between(-3, 3),
      size: between(10, 18),
      color: pick(["#ffffff", "#ffffff", "var(--accent)", "var(--accent2)"]),
    })),
  };
}

function SunGlint({ g, playState, onDone }) {
  const onEnd = useEndCounter(g.sparks.length + 1, onDone);
  const total = g.sparks.length * g.step + 1;
  return (
    <div
      onAnimationEnd={onEnd}
      style={{ position: "absolute", left: `${g.left.toFixed(1)}%`, top: `${g.top.toFixed(1)}%`, width: 0, height: 0 }}
    >
      <span
        style={{
          position: "absolute",
          left: 0,
          // A la altura del medio de la fila de chispas.
          top: `${(-7 + ((g.sparks.length - 1) * g.slope) / 2).toFixed(0)}px`,
          width: `${g.width.toFixed(0)}px`,
          height: "14px",
          background: "radial-gradient(closest-side, var(--glint-light), rgba(255, 255, 255, 0))",
          opacity: 0,
          willChange: "transform, opacity",
          animation: `pt-glint-streak ${total.toFixed(2)}s ease-in-out both`,
          animationPlayState: playState,
        }}
      />
      {g.sparks.map((s, i) => (
        <span
          key={s.id}
          style={{
            position: "absolute",
            left: `${(s.x - s.size / 2).toFixed(1)}px`,
            top: `${(s.y - s.size / 2).toFixed(1)}px`,
            width: `${s.size.toFixed(1)}px`,
            height: `${s.size.toFixed(1)}px`,
            background: s.color,
            WebkitMask: STAR4_MASK,
            mask: STAR4_MASK,
            opacity: 0,
            willChange: "transform, opacity",
            animation: `pt-glint-flash 0.9s ease-in-out ${(i * g.step).toFixed(2)}s both`,
            animationPlayState: playState,
          }}
        />
      ))}
    </div>
  );
}

export default function OceanLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [bubblets] = useState(makeBubblets);
  const [waveDelays] = useState(() => WAVES.map((w) => -between(0, w.duration)));
  const [glint, clearGlint] = useSurprise(makeGlint, 10, 25, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {WAVES.map((w, i) => {
        const mask = waveMask(w.len);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              bottom: `${w.bottom}px`,
              left: `${-w.len}px`,
              width: `calc(100% + ${2 * w.len}px)`,
              height: `${w.height}px`,
              background: `linear-gradient(180deg, ${w.color}, transparent 90%)`,
              WebkitMask: mask,
              mask,
              "--pt-wave-shift": `${(i % 2 ? w.len : -w.len) / 2}px`,
              "--pt-wave-bob": `${w.bob}px`,
              willChange: "transform",
              animation: `pt-wave-sway ${w.duration}s ease-in-out ${waveDelays[i].toFixed(1)}s infinite alternate`,
              animationPlayState: playState,
            }}
          />
        );
      })}
      {bubblets.map((b) => (
        <span
          key={b.id}
          style={{
            position: "absolute",
            left: `${b.left.toFixed(1)}%`,
            top: "100%",
            width: `${b.size.toFixed(1)}px`,
            height: `${b.size.toFixed(1)}px`,
            opacity: b.opacity,
            "--pt-drift": `${b.drift.toFixed(0)}px`,
            "--pt-rise": `calc(-100vh - ${(b.size + 20).toFixed(0)}px)`,
            willChange: "transform",
            animation: `pt-bubble-rise ${b.duration.toFixed(1)}s linear ${b.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              background: BUBBLE_LOOK,
              "--pt-wobble": `${b.amp.toFixed(0)}px`,
              willChange: "transform",
              animation: `pt-bubble-wobble ${b.zig.toFixed(1)}s ease-in-out ${b.zigDelay.toFixed(1)}s infinite alternate`,
              animationPlayState: playState,
            }}
          />
        </span>
      ))}
      {glint && <SunGlint key={glint.id} g={glint} playState={playState} onDone={clearGlint} />}
    </div>
  );
}
