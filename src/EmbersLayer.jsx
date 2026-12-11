import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between, pick, useEndCounter, useSurprise } from "./useAmbientMotion";

/*
  EmbersLayer (punto 112, ronda 2)
  --------------------------------
  Fondo animado de Sunset (clave "atardecer", bgFx: "embers" en
  themes.js). La monta App.js (ThemeBackgroundFx).

  - 20 motas de luz cálida (dorado, naranja y rosa: --ember-1 a --ember-3)
    que flotan subiendo y derivando de lado a lado (pt-ember-rise, 24-42 s),
    como polvo en un atardecer. Para que se sienta profundidad, 13 son
    chicas y nítidas (2,5-5 px) y 7 grandes y desenfocadas (10-26 px, más
    tenues). Cada una late a su ritmo (pt-star-twinkle, hasta su
    --pt-star-max).
  - Sorpresa cada 15-30 s (useSurprise): una ráfaga de viento arrastra 6 a
    8 motas juntas de un lado al otro, a una altura y en un sentido al azar,
    y se desvanecen (pt-ember-gust).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const SHARP = 13;
const SOFT = 7;
const COLORS = ["var(--ember-1)", "var(--ember-2)", "var(--ember-3)"];

const sharpLook = (color) => `radial-gradient(circle, #fff6e0 0 12%, ${color} 30%, transparent 70%)`;
const softLook = (color) => `radial-gradient(circle, ${color} 0%, transparent 70%)`;

function makeMotes() {
  return Array.from({ length: SHARP + SOFT }, (_, i) => {
    const soft = i >= SHARP;
    // Las nítidas se dibujan más grandes que su punto (el degradado se
    // apaga hacia el borde).
    const size = soft ? between(10, 26) : between(2.5, 5) * 2.6;
    const duration = between(24, 42);
    const pulse = between(3, 7);
    const color = pick(COLORS);
    return {
      id: i,
      left: between(0, 100),
      size,
      look: soft ? softLook(color) : sharpLook(color),
      max: soft ? between(0.25, 0.45) : between(0.6, 0.95),
      duration,
      delay: -between(0, duration),
      drift: between(15, 45) * (Math.random() < 0.5 ? 1 : -1),
      pulse,
      pulseDelay: -between(0, pulse),
    };
  });
}

// La ráfaga: altura, sentido y motas al azar. Se arma de izquierda a
// derecha; de derecha a izquierda se espeja entera.
function makeGust() {
  const count = Math.round(between(6, 8));
  return {
    id: Date.now(),
    top: between(22, 75),
    flip: Math.random() < 0.5,
    motes: Array.from({ length: count }, (_, i) => {
      const color = pick(COLORS);
      return {
        id: i,
        left: between(-8, 22),
        y: between(-50, 50),
        size: between(3, 6.5) * 2.6,
        look: sharpLook(color),
        max: between(0.7, 1),
        gx: between(55, 90),
        gy: between(-14, 4),
        duration: between(2.2, 3.4),
        delay: between(0, 0.6),
      };
    }),
  };
}

function Gust({ g, playState, onDone }) {
  const onEnd = useEndCounter(g.motes.length, onDone);
  return (
    <div
      onAnimationEnd={onEnd}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: `${g.top.toFixed(1)}%`,
        height: 0,
        transform: g.flip ? "scaleX(-1)" : undefined,
      }}
    >
      {g.motes.map((m) => (
        <span
          key={m.id}
          style={{
            position: "absolute",
            left: `${m.left.toFixed(1)}%`,
            top: `${m.y.toFixed(0)}px`,
            width: `${m.size.toFixed(1)}px`,
            height: `${m.size.toFixed(1)}px`,
            background: m.look,
            opacity: 0,
            "--pt-star-max": m.max.toFixed(2),
            "--pt-gust-x": `${m.gx.toFixed(0)}vw`,
            "--pt-gust-y": `${m.gy.toFixed(0)}vh`,
            willChange: "transform, opacity",
            animation: `pt-ember-gust ${m.duration.toFixed(1)}s ease-in-out ${m.delay.toFixed(2)}s both`,
            animationPlayState: playState,
          }}
        />
      ))}
    </div>
  );
}

export default function EmbersLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [motes] = useState(makeMotes);
  const [gust, clearGust] = useSurprise(makeGust, 15, 30, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {motes.map((m) => (
        <span
          key={m.id}
          style={{
            position: "absolute",
            left: `${m.left.toFixed(1)}%`,
            top: "100%",
            width: `${m.size.toFixed(1)}px`,
            height: `${m.size.toFixed(1)}px`,
            "--pt-drift": `${m.drift.toFixed(0)}px`,
            willChange: "transform",
            animation: `pt-ember-rise ${m.duration.toFixed(1)}s linear ${m.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              background: m.look,
              "--pt-star-max": m.max.toFixed(2),
              willChange: "transform, opacity",
              animation: `pt-star-twinkle ${m.pulse.toFixed(1)}s ease-in-out ${m.pulseDelay.toFixed(1)}s infinite`,
              animationPlayState: playState,
            }}
          />
        </span>
      ))}
      {gust && <Gust key={gust.id} g={gust} playState={playState} onDone={clearGust} />}
    </div>
  );
}
