import React, { useState } from "react";
import useAmbientMotion, {
  ambientLayerStyle,
  between,
  pick,
  STAR4_MASK,
  useEndCounter,
  useSurprise,
} from "./useAmbientMotion";
import { angelGemImage } from "./themes";

/*
  FeathersLayer (punto 112, ronda 2)
  ----------------------------------
  Fondo animado de Angel (clave "angel", bgFx: "feathers" en themes.js).
  La monta App.js (ThemeBackgroundFx).

  Ajuste del 2026-12-10 (Rorby: caían muy lento, casi no se veían, y los
  cristales del fondo eran demasiados y tapaban textos):
  - 12 plumas de 3 formas (FEATHERS) y 24-46 px que caen (pt-snow-fall, el
    de la nieve, 15-24 s). Se mecen amplio como un péndulo colgando de
    arriba (pt-feather-swing, 25-50°) y además unas se dan vuelta como una
    hoja (pt-feather-flip) y otras giran enteras (pt-snow-spin). Colores
    como las alas del logo de Angel (FEATHER_FILLS): blancas (--feather),
    rosa, lila, celeste, dorado Pride y arcoíris suave (degradado con
    --feather-rb-1 a --feather-rb-6). Contorno gris perla (--feather-edge)
    para que se vean sobre el fondo claro.
  - 7 gemas chicas (7-11 px; las de Angel, angelGemImage en themes.js, que
    antes eran un mosaico fijo en todo el fondo) tenues, que destellan de
    vez en cuando (pt-gem-glint).
  - Sorpresa cada 15-30 s (useSurprise): baja una plumita dorada más grande
    (--feather-gold, 52-64 px; pt-feather-drop, 11-15 s) meciéndose y
    dejando chispitas que se encienden al pasar ella y se desvanecen
    (pt-unicorn-dust, el de la estela del unicornio de Pinky).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const COUNT = 12;
const GEMS = 7;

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

// Degradado arcoíris suave de algunas plumas (de la punta a la base).
const RAINBOW_STOPS = [1, 2, 3, 4, 5, 6].map((n) => `var(--feather-rb-${n})`);

// fill "rainbow" usa el degradado (con un id propio de cada pluma).
function Feather({ shape, height, fill, edge, gradientId }) {
  const rainbow = fill === "rainbow";
  return (
    <svg viewBox="0 0 24 48" width={height / 2} height={height} style={{ display: "block", overflow: "visible" }}>
      {rainbow && (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            {RAINBOW_STOPS.map((c, k) => (
              <stop key={k} offset={(k / (RAINBOW_STOPS.length - 1)).toFixed(2)} style={{ stopColor: c }} />
            ))}
          </linearGradient>
        </defs>
      )}
      <path d={shape.vane} fill={rainbow ? `url(#${gradientId})` : fill} stroke={edge} strokeWidth="0.9" />
      <path d={shape.lines} fill="none" stroke={edge} strokeWidth="0.8" strokeLinecap="round" />
    </svg>
  );
}

// Colores de las plumas, como las alas del logo de Angel: más blancas, y
// rosa, lila, celeste, dorado y arcoíris suave.
const FEATHER_FILLS = [
  "var(--feather)",
  "var(--feather)",
  "var(--feather)",
  "var(--feather-pink)",
  "var(--feather-lilac)",
  "var(--feather-sky)",
  "var(--feather-pride-gold)",
  "rainbow",
];

function makeFeathers() {
  return Array.from({ length: COUNT }, (_, i) => {
    const duration = between(15, 24);
    const swing = between(2.6, 4.5);
    const turn = between(4, 9);
    const r = Math.random();
    // Unas se dan vuelta (como hoja), otras giran enteras y otras solo se
    // mecen.
    const roll = r < 0.35 ? "flip" : r < 0.65 ? "spin" : null;
    return {
      id: i,
      left: between(2, 96),
      height: between(24, 46),
      shape: FEATHERS[i % FEATHERS.length],
      fill: i < FEATHER_FILLS.length ? FEATHER_FILLS[i] : pick(FEATHER_FILLS),
      opacity: between(0.85, 1),
      tilt: between(-30, 30),
      duration,
      delay: -between(0, duration),
      drift: between(25, 60) * (Math.random() < 0.5 ? 1 : -1),
      amp: between(25, 50),
      swingX: between(14, 32),
      swing,
      swingDelay: -between(0, swing),
      roll: roll && { kind: roll, duration: turn, delay: -between(0, turn), reverse: Math.random() < 0.5 },
    };
  });
}

// Gemas (las de Angel, angelGemImage en themes.js): pocas, chicas y
// tenues, que destellan de vez en cuando.
const GEM_KINDS = ["L", "R", "LI", "RI"];
function makeGems() {
  return Array.from({ length: GEMS }, (_, i) => {
    const kind = GEM_KINDS[i % GEM_KINDS.length];
    const width = between(7, 11);
    const duration = between(5, 11);
    return {
      id: i,
      image: `${angelGemImage(kind)} center / contain no-repeat`,
      left: between(4, 94),
      top: between(6, 90),
      width,
      height: width * (kind[0] === "L" ? 40 / 30 : 34 / 36),
      max: between(0.75, 1),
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

// Cómo da vueltas una pluma (si le toca): se da vuelta como una hoja o gira
// entera, a su ritmo.
function rollAnimation(roll) {
  if (!roll) return undefined;
  const timing = `${roll.duration.toFixed(1)}s`;
  const delay = `${roll.delay.toFixed(1)}s`;
  return roll.kind === "spin"
    ? `pt-snow-spin ${timing} linear ${delay} infinite ${roll.reverse ? "reverse" : "normal"}`
    : `pt-feather-flip ${timing} ease-in-out ${delay} infinite alternate`;
}

// Mecerse como péndulo y, si toca, dar vueltas.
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
          transformOrigin: "50% 50%",
          willChange: f.roll ? "transform" : undefined,
          animation: rollAnimation(f.roll),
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
        <Swinging f={{ amp: 30, swingX: 20, swing: 3.4, swingDelay: 0, roll: null }} playState={playState}>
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
  const [gems] = useState(makeGems);
  const [golden, clearGolden] = useSurprise(makeGolden, 15, 30, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {gems.map((c) => (
        <span
          key={`c${c.id}`}
          style={{
            position: "absolute",
            left: `${c.left.toFixed(1)}%`,
            top: `${c.top.toFixed(1)}%`,
            width: `${c.width.toFixed(1)}px`,
            height: `${c.height.toFixed(1)}px`,
            background: c.image,
            "--pt-star-max": c.max.toFixed(2),
            willChange: "transform, opacity",
            animation: `pt-gem-glint ${c.duration.toFixed(1)}s ease-in-out ${c.delay.toFixed(1)}s infinite`,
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
              <Feather
                shape={f.shape}
                height={f.height}
                fill={f.fill}
                edge="var(--feather-edge)"
                gradientId={`pt-feather-rb-${f.id}`}
              />
            </Swinging>
          </span>
        </span>
      ))}
      {golden && <GoldenFeather key={golden.id} g={golden} playState={playState} onDone={clearGolden} />}
    </div>
  );
}
