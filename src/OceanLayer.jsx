import React, { useState } from "react";
import useAmbientMotion, {
  ambientLayerStyle,
  between,
  pick,
  STAR4_MASK,
  useEndCounter,
  useSurprise,
} from "./useAmbientMotion";
import { DEPTH_LAYER_STYLE, useDepthLayers } from "./deviceTilt";

/*
  OceanLayer (punto 112, ronda 2)
  -------------------------------
  Fondo animado de Ocean (clave "oceano", bgFx: "ocean" en themes.js). La
  monta App.js (ThemeBackgroundFx).

  - 5 capas de olas en la parte de abajo (WAVES; 2026-12-10, Rorby: antes
    casi no se movían): un dibujo de onda repetido (máscara SVG) sobre un
    color del tema que se desvanece hacia abajo (--wave-1 a --wave-3). Cada
    capa corre de lado sin parar (pt-wave-scroll, un largo de onda por
    vuelta) a su velocidad y las vecinas en sentidos contrarios, así se
    cruzan, y sube y baja 12-18 px (pt-wave-bob). La cresta lleva un brillo
    suave que late (--wave-crest).
  - Sorpresa cada 12-25 s: desde un punto al azar de abajo, una ráfaga de
    22 a 30 burbujas de distintos tamaños que suben rápido en zigzag
    (pt-burst-rise), como aire soltado bajo el agua.
  - 12 burbujitas de 3 a 10 px, algunas en grupitos de 2-3 que salen casi
    juntas, que suben (pt-bubble-rise, el mismo de Rainbow) en zigzag
    (pt-bubble-wobble rápido). Color --ocean-bubble.
  - Otra sorpresa, cada 10-25 s (useSurprise): un destello de sol sobre el agua,
    una franja de luz alargada (pt-glint-streak) y 3 a 5 chispas blancas y
    turquesas que se encienden una tras otra en fila (pt-glint-flash).

  Parallax (punto 113): con "Movimiento con el teléfono", olas y burbujas
  en capas a ~3 / 10 / 20 px (DEPTHS), para sentir profundidad bajo el agua.

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

// Onda repetida: el cuerpo del agua (relleno) o solo la cresta (una línea
// sobre el borde de arriba, para el brillo).
const waveMask = (len, crest) => {
  const wave = "M0 12Q25 0 50 12T100 12";
  const path = crest
    ? `<path fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" d="${wave}"/>`
    : `<path fill="#fff" d="${wave}V40H0Z"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" preserveAspectRatio="none">${path}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / ${len}px 100% repeat-x`;
};

// De atrás (más arriba, más tenue) hacia adelante. Cada capa corre hacia
// un lado (dir) a su velocidad (scroll, s por largo de onda) y sube y baja
// (bob px, cada bobTime s); las vecinas van en sentidos contrarios, así se
// cruzan.
const WAVES = [
  { bottom: 160, height: 60, len: 360, color: "var(--wave-3)", dir: -1, scroll: 20, bob: 14, bobTime: 6.2 },
  { bottom: 118, height: 70, len: 300, color: "var(--wave-2)", dir: 1, scroll: 14, bob: 12, bobTime: 5 },
  { bottom: 76, height: 80, len: 250, color: "var(--wave-2)", dir: -1, scroll: 10, bob: 16, bobTime: 4.2 },
  { bottom: 34, height: 90, len: 320, color: "var(--wave-1)", dir: 1, scroll: 12, bob: 18, bobTime: 5.6 },
  { bottom: -12, height: 100, len: 270, color: "var(--wave-1)", dir: -1, scroll: 8, bob: 14, bobTime: 3.8 },
];

// Parallax (punto 113, deviceTilt.js): píxeles que se corre cada capa al
// inclinar el teléfono. Las 2 olas de atrás lejos, la del medio y las
// burbujitas chicas en el medio, las 2 de adelante, las burbujitas
// grandes y la ráfaga cerca; el destello de sol, lejos pero dibujado
// encima del agua. Las olas se desvanecen hacia abajo, así que al
// correrse no asoma ningún borde.
const DEPTHS = [3, 10, 20, 3];
const FAR = 0;
const MID = 1;
const NEAR = 2;
const GLINT = 3;
const waveDepth = (i) => (i < 2 ? FAR : i === 2 ? MID : NEAR);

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

// La ráfaga de burbujas: desde un punto al azar de abajo, muchas burbujas
// de distintos tamaños que suben rápido en zigzag, como cuando alguien
// suelta mucho aire bajo el agua.
function makeBurst() {
  const count = Math.round(between(22, 30));
  return {
    id: Date.now(),
    left: between(10, 85),
    bubbles: Array.from({ length: count }, (_, i) => {
      const size = 3 + 12 * Math.random() ** 1.6;
      return {
        id: i,
        x: between(-14, 14),
        size,
        // Las grandes suben un poco más rápido.
        duration: between(2.4, 4.2) - size * 0.05,
        delay: between(0, 1.4),
        rise: between(45, 85),
        drift: between(-40, 40),
        amp: between(3, 9),
        zig: between(0.35, 0.7),
      };
    }),
  };
}

function Burst({ b, playState, onDone }) {
  const onEnd = useEndCounter(b.bubbles.length, onDone);
  return (
    <div
      onAnimationEnd={(e) => e.animationName === "pt-burst-rise" && onEnd()}
      style={{ position: "absolute", left: `${b.left.toFixed(1)}%`, top: "100%", width: 0, height: 0 }}
    >
      {b.bubbles.map((u) => (
        <span
          key={u.id}
          style={{
            position: "absolute",
            left: `${u.x.toFixed(0)}px`,
            top: "6px",
            width: `${u.size.toFixed(1)}px`,
            height: `${u.size.toFixed(1)}px`,
            opacity: 0,
            "--pt-drift": `${u.drift.toFixed(0)}px`,
            "--pt-rise": `${(-u.rise).toFixed(0)}vh`,
            willChange: "transform, opacity",
            animation: `pt-burst-rise ${u.duration.toFixed(2)}s cubic-bezier(0.3, 0.5, 0.6, 1) ${u.delay.toFixed(2)}s both`,
            animationPlayState: playState,
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              background: BUBBLE_LOOK,
              "--pt-wobble": `${u.amp.toFixed(0)}px`,
              willChange: "transform",
              animation: `pt-bubble-wobble ${u.zig.toFixed(2)}s ease-in-out infinite alternate`,
              animationPlayState: playState,
            }}
          />
        </span>
      ))}
    </div>
  );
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
  const [waveDelays] = useState(() => WAVES.map((w) => [-between(0, w.scroll), -between(0, w.bobTime)]));
  const [glint, clearGlint] = useSurprise(makeGlint, 10, 25, !reduced && !paused);
  const [burst, clearBurst] = useSurprise(makeBurst, 12, 25, !reduced && !paused);
  const layers = useDepthLayers(DEPTHS, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  const wave = (w, i) => {
    const body = waveMask(w.len, false);
    const crest = waveMask(w.len, true);
    return (
      // Sube y baja...
      <div
        key={i}
        style={{
          position: "absolute",
          bottom: `${w.bottom}px`,
          left: 0,
          right: 0,
          height: `${w.height}px`,
          "--pt-wave-bob": `${-w.bob}px`,
          willChange: "transform",
          animation: `pt-wave-bob ${w.bobTime}s ease-in-out ${waveDelays[i][1].toFixed(1)}s infinite alternate`,
          animationPlayState: playState,
        }}
      >
        {/* ...y corre de lado: un largo de onda por vuelta, sin saltos. */}
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${-w.len}px`,
            width: `calc(100% + ${2 * w.len}px)`,
            "--pt-wave-len": `${w.dir * w.len}px`,
            willChange: "transform",
            animation: `pt-wave-scroll ${w.scroll}s linear ${waveDelays[i][0].toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(180deg, ${w.color}, transparent 90%)`,
              WebkitMask: body,
              mask: body,
            }}
          />
          {/* Brillo suave de la cresta, que late. */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "var(--wave-crest)",
              WebkitMask: crest,
              mask: crest,
              "--pt-star-max": (0.5 + i * 0.1).toFixed(2),
              willChange: "opacity",
              animation: `pt-star-twinkle ${(w.bobTime * 1.3).toFixed(1)}s ease-in-out ${waveDelays[i][1].toFixed(1)}s infinite`,
              animationPlayState: playState,
            }}
          />
        </div>
      </div>
    );
  };
  const bubblet = (b) => (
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
  );
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      <div ref={layers[FAR]} style={DEPTH_LAYER_STYLE}>
        {WAVES.map((w, i) => (waveDepth(i) === FAR ? wave(w, i) : null))}
      </div>
      <div ref={layers[MID]} style={DEPTH_LAYER_STYLE}>
        {WAVES.map((w, i) => (waveDepth(i) === MID ? wave(w, i) : null))}
        {bubblets.map((b) => (b.size < 6 ? bubblet(b) : null))}
      </div>
      <div ref={layers[NEAR]} style={DEPTH_LAYER_STYLE}>
        {WAVES.map((w, i) => (waveDepth(i) === NEAR ? wave(w, i) : null))}
        {bubblets.map((b) => (b.size < 6 ? null : bubblet(b)))}
        {burst && <Burst key={burst.id} b={burst} playState={playState} onDone={clearBurst} />}
      </div>
      {/* El destello de sol: lejos (se mueve poco) pero encima del agua,
          como siempre. */}
      <div ref={layers[GLINT]} style={DEPTH_LAYER_STYLE}>
        {glint && <SunGlint key={glint.id} g={glint} playState={playState} onDone={clearGlint} />}
      </div>
    </div>
  );
}
