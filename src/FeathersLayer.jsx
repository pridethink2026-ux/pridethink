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
  FeathersLayer (punto 112, ronda 2)
  ----------------------------------
  Fondo animado de Angel (clave "angel", bgFx: "feathers" en themes.js).
  La monta App.js (ThemeBackgroundFx).

  - 10 plumitas blancas de 3 formas (FEATHERS) y 22-44 px que caen muy
    lento (pt-snow-fall, el de la nieve, 26-42 s). Cada una se mece como
    un péndulo colgando de arriba (pt-feather-swing, con su ángulo y su
    vaivén) y la mitad, además, se da vuelta despacio (pt-feather-flip).
    Angel tiene fondo claro: el blanco (--feather) lleva un contorno gris
    perla (--feather-edge) para que se vea.
  - 6 destellos de cristal quietos (estrellitas de 4 puntas en celeste,
    dorado y lila: --crystal-1 a --crystal-3) que se encienden al azar
    (pt-sparkle).
  - Sorpresa cada 15-30 s (useSurprise): baja una plumita dorada más grande
    (--feather-gold, 52-64 px; pt-feather-drop, 11-15 s) meciéndose y
    dejando chispitas que se encienden al pasar ella y se desvanecen
    (pt-unicorn-dust, el de la estela del unicornio de Pinky).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const COUNT = 10;
const CRYSTALS = 6;
const CRYSTAL_TONES = ["var(--crystal-1)", "var(--crystal-2)", "var(--crystal-3)"];

// Plumas en un viewBox de 24 x 48, con la punta arriba: contorno (vane) y
// cañón con algunas barbas (lines).
const FEATHERS = [
  {
    vane: "M12 2C18 8 19 20 16 32 15 37 13.5 40 12 42 10.5 40 9 37 8 32 5 20 6 8 12 2Z",
    lines: "M12 5V47M12 14L16 10.5M12 20L17 16.5M12 26L8 22.5M12 31L7.5 27",
  },
  {
    vane: "M12 2C20 9 19 22 15 33 13.5 37 12.5 40 12 42 9 38 6.5 30 7 21 7.5 12 9 6 12 2Z",
    lines: "M12 5C12.5 20 12.3 34 12 47M12.4 15L16.5 12M12.4 23L17 19.5M12.2 29L8.5 25.5",
  },
  {
    vane: "M12 9C18 13 19 22 15.5 30 14.2 33 13 35 12 36 11 35 9.8 33 8.5 30 5 22 6 13 12 9Z",
    lines: "M12 11V45M12 18L15.5 15.5M12 24L8.5 21M12 29L15 26.5",
  },
];

function Feather({ shape, height, fill, edge }) {
  return (
    <svg viewBox="0 0 24 48" width={height / 2} height={height} style={{ display: "block", overflow: "visible" }}>
      <path d={shape.vane} fill={fill} stroke={edge} strokeWidth="0.9" />
      <path d={shape.lines} fill="none" stroke={edge} strokeWidth="0.8" strokeLinecap="round" />
    </svg>
  );
}

function makeFeathers() {
  return Array.from({ length: COUNT }, (_, i) => {
    const duration = between(26, 42);
    const swing = between(3, 5.5);
    const flip = between(6, 11);
    return {
      id: i,
      left: between(2, 96),
      height: between(22, 44),
      shape: FEATHERS[i % FEATHERS.length],
      opacity: between(0.75, 0.95),
      tilt: between(-30, 30),
      duration,
      delay: -between(0, duration),
      drift: between(15, 40) * (Math.random() < 0.5 ? 1 : -1),
      amp: between(12, 28),
      swingX: between(6, 16),
      swing,
      swingDelay: -between(0, swing),
      flip: Math.random() < 0.5 ? { duration: flip, delay: -between(0, flip) } : null,
    };
  });
}

function makeCrystals() {
  return Array.from({ length: CRYSTALS }, (_, i) => {
    const duration = between(4, 9);
    return {
      id: i,
      left: between(5, 95),
      top: between(5, 92),
      size: between(8, 14),
      color: CRYSTAL_TONES[i % CRYSTAL_TONES.length],
      max: between(0.7, 1),
      duration,
      delay: -between(0, duration),
    };
  });
}

// La pluma dorada: lugar, tamaño, velocidad y vaivén al azar; las chispitas
// quedan fijas sobre su camino y se encienden cuando ella pasa.
function makeGolden() {
  const height = between(52, 64);
  const duration = between(11, 15);
  const drift = between(20, 60) * (Math.random() < 0.5 ? 1 : -1);
  const screen = window.innerHeight;
  const travel = screen + 140;
  const count = 12;
  return {
    id: Date.now(),
    left: between(10, 82),
    height,
    duration,
    drift,
    shape: FEATHERS[Math.floor(Math.random() * 2)],
    motes: Array.from({ length: count }, (_, i) => {
      const y = ((i + between(0.1, 0.9)) / count) * screen;
      const reached = (y + 70) / travel;
      return {
        id: i,
        x: drift * reached + between(-16, 16) + height / 4,
        y,
        size: between(4, 8),
        star: i % 3 === 0,
        color: pick(["var(--feather-gold-edge)", "#ffffff", "var(--crystal-2)", "var(--crystal-1)"]),
        delay: reached * duration + 0.3,
        fade: between(2.2, 3.2),
        fall: between(6, 14),
      };
    }),
  };
}

// Mecerse como péndulo y, si toca, darse vuelta.
function Swinging({ f, playState, children }) {
  return (
    <span
      style={{
        display: "block",
        transformOrigin: "50% 0%",
        "--pt-swing-amp": `${f.amp.toFixed(0)}deg`,
        "--pt-swing-x": `${f.swingX.toFixed(0)}px`,
        willChange: "transform",
        animation: `pt-feather-swing ${f.swing.toFixed(1)}s ease-in-out ${f.swingDelay.toFixed(1)}s infinite alternate`,
        animationPlayState: playState,
      }}
    >
      <span
        style={{
          display: "block",
          willChange: f.flip ? "transform" : undefined,
          animation: f.flip
            ? `pt-feather-flip ${f.flip.duration.toFixed(1)}s ease-in-out ${f.flip.delay.toFixed(1)}s infinite alternate`
            : undefined,
          animationPlayState: playState,
        }}
      >
        {children}
      </span>
    </span>
  );
}

function GoldenFeather({ g, playState, onDone }) {
  const onEnd = useEndCounter(g.motes.length + 1, onDone);
  return (
    <div
      onAnimationEnd={onEnd}
      style={{ position: "absolute", left: `${g.left.toFixed(1)}%`, top: 0, width: 0, height: 0 }}
    >
      {g.motes.map((m) => (
        <span
          key={m.id}
          style={{
            position: "absolute",
            left: `${m.x.toFixed(0)}px`,
            top: `${m.y.toFixed(0)}px`,
            width: `${m.size.toFixed(1)}px`,
            height: `${m.size.toFixed(1)}px`,
            background: m.star ? m.color : `radial-gradient(circle, ${m.color} 0 35%, transparent 72%)`,
            WebkitMask: m.star ? STAR4_MASK : undefined,
            mask: m.star ? STAR4_MASK : undefined,
            opacity: 0,
            "--pt-dust-fall": `${m.fall.toFixed(0)}px`,
            willChange: "transform, opacity",
            animation: `pt-unicorn-dust ${m.fade.toFixed(1)}s ease-out ${m.delay.toFixed(2)}s both`,
            animationPlayState: playState,
          }}
        />
      ))}
      <span
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          "--pt-drift": `${g.drift.toFixed(0)}px`,
          willChange: "transform",
          animation: `pt-feather-drop ${g.duration.toFixed(1)}s linear both`,
          animationPlayState: playState,
        }}
      >
        <Swinging f={{ amp: 22, swingX: 14, swing: 3.6, swingDelay: 0, flip: null }} playState={playState}>
          <span style={{ display: "block", filter: "drop-shadow(0 0 5px var(--feather-gold-glow))" }}>
            <Feather
              shape={g.shape}
              height={g.height}
              fill="var(--feather-gold)"
              edge="var(--feather-gold-edge)"
            />
          </span>
        </Swinging>
      </span>
    </div>
  );
}

export default function FeathersLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [feathers] = useState(makeFeathers);
  const [crystals] = useState(makeCrystals);
  const [golden, clearGolden] = useSurprise(makeGolden, 15, 30, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {crystals.map((c) => (
        <span
          key={`c${c.id}`}
          style={{
            position: "absolute",
            left: `${c.left.toFixed(1)}%`,
            top: `${c.top.toFixed(1)}%`,
            width: `${c.size.toFixed(1)}px`,
            height: `${c.size.toFixed(1)}px`,
            background: c.color,
            WebkitMask: STAR4_MASK,
            mask: STAR4_MASK,
            opacity: 0,
            "--pt-star-max": c.max.toFixed(2),
            willChange: "transform, opacity",
            animation: `pt-sparkle ${c.duration.toFixed(1)}s ease-in-out ${c.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        />
      ))}
      {feathers.map((f) => (
        <span
          key={f.id}
          style={{
            position: "absolute",
            top: 0,
            left: `${f.left.toFixed(1)}%`,
            opacity: f.opacity,
            "--pt-snow-drift": `${f.drift.toFixed(0)}px`,
            willChange: "transform",
            animation: `pt-snow-fall ${f.duration.toFixed(1)}s linear ${f.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        >
          <span style={{ display: "block", transform: `rotate(${f.tilt.toFixed(0)}deg)` }}>
            <Swinging f={f} playState={playState}>
              <Feather shape={f.shape} height={f.height} fill="var(--feather)" edge="var(--feather-edge)" />
            </Swinging>
          </span>
        </span>
      ))}
      {golden && <GoldenFeather key={golden.id} g={golden} playState={playState} onDone={clearGolden} />}
    </div>
  );
}
