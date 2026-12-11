import React, { useState } from "react";
import useAmbientMotion, {
  ambientLayerStyle,
  between,
  pick,
  useEndCounter,
  useRespawn,
  useSurprise,
} from "./useAmbientMotion";
import { DEPTH_LAYER_STYLE, useDepthLayers } from "./deviceTilt";

/*
  EmbersLayer (punto 112, ronda 2)
  --------------------------------
  Fondo animado de Sunset (clave "atardecer", bgFx: "embers" en
  themes.js). La monta App.js (ThemeBackgroundFx).

  Ajuste del 2026-12-10 (Rorby: más intensidad y una fogata que no se ve):
  - Resplandor de fogata abajo: dos capas de luz cálida naranja y rojiza
    (--fire-1, --fire-2) que titilan suave a ritmos distintos
    (pt-fire-flicker), como el reflejo de un fuego fuera de la pantalla.
    Solo luz, sin llamas.
  - 14 luciérnagas: una luz nítida con un resplandor grande alrededor, en
    dorado, naranja o rosa (--ember-1 a --ember-3), que se encienden y se
    apagan lento (pt-firefly, 5-10 s) mientras suben y derivan de lado a
    lado (pt-ember-rise, 26-44 s). Y 5 motas grandes y desenfocadas, más
    tenues, para dar profundidad.
  - 12 chispitas de fogata: chicas, brillantes y rápidas (2-4 s), que
    suben desde abajo zigzagueando y se apagan al subir (pt-spark-rise).
    Cada una, al apagarse, sale otra vez de otro lugar (useRespawn).
  - Sorpresa cada 15-30 s (useSurprise): una ráfaga de viento arrastra 6 a
    8 motas juntas de un lado al otro (pt-ember-gust).

  Parallax (punto 113): con "Movimiento con el teléfono", 3 capas (DEPTHS):
  el resplandor ~3 px, las motas tenues ~10 y luciérnagas y chispas ~20.

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const FIREFLIES = 14;
const SOFT = 5;
const SPARKS = 12;
const COLORS = ["var(--ember-1)", "var(--ember-2)", "var(--ember-3)"];

// Parallax (punto 113, deviceTilt.js): píxeles que se corre cada capa al
// inclinar el teléfono. El resplandor de la fogata al fondo (casi quieto),
// las motas tenues y la ráfaga en el medio, y las luciérnagas y las
// chispas cerca. La capa del resplandor sobresale 4 px por los lados y
// por abajo, así al correrse no asoma el borde.
const DEPTHS = [3, 10, 20];
const FIRE = 0;
const MID = 1;
const NEAR = 2;
const FIRE_LAYER_STYLE = { ...DEPTH_LAYER_STYLE, inset: "0 -4px -4px -4px" };

const coreLook = (color) => `radial-gradient(circle, #fffbe6 0 14%, ${color} 34%, transparent 70%)`;
const haloLook = (color) => `radial-gradient(circle, ${color} 0%, transparent 68%)`;

function makeMotes() {
  return Array.from({ length: FIREFLIES + SOFT }, (_, i) => {
    const soft = i >= FIREFLIES;
    const duration = between(26, 44);
    const pulse = soft ? between(4, 8) : between(5, 10);
    const color = pick(COLORS);
    const core = between(9, 15);
    return {
      id: i,
      soft,
      left: between(0, 100),
      color,
      core,
      halo: soft ? between(14, 28) : core * between(3.2, 4.2),
      max: soft ? between(0.3, 0.5) : between(0.85, 1),
      duration,
      delay: -between(0, duration),
      drift: between(15, 45) * (Math.random() < 0.5 ? 1 : -1),
      pulse,
      pulseDelay: -between(0, pulse),
    };
  });
}

// Una chispita: sale de un punto al azar de abajo y sube rápido.
function makeSpark(first) {
  const duration = between(2, 4);
  return {
    left: between(5, 95),
    size: between(2, 4) * 2.4,
    color: pick(["#fff1c2", "var(--ember-1)", "var(--ember-2)"]),
    duration,
    delay: first ? -between(0, duration) : between(0, 2.5),
    rise: between(25, 55),
    drift: between(-35, 35),
    amp: between(3, 8),
    zig: between(0.3, 0.6),
  };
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
        look: coreLook(color),
        max: between(0.8, 1),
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

// Resplandor de la fogata: dos capas que titilan a ritmos distintos.
const FIRE_GLOWS = [
  {
    height: "42vh",
    background: "radial-gradient(120% 100% at 50% 100%, var(--fire-1), transparent 70%)",
    duration: 3.7,
  },
  {
    height: "28vh",
    background:
      "radial-gradient(70% 100% at 35% 100%, var(--fire-2), transparent 70%), radial-gradient(60% 90% at 72% 100%, var(--fire-1), transparent 70%)",
    duration: 2.3,
  },
];

export default function EmbersLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [motes] = useState(makeMotes);
  const [sparks, respawnSpark] = useRespawn(makeSpark, SPARKS);
  const [gust, clearGust] = useSurprise(makeGust, 15, 30, !reduced && !paused);
  const layers = useDepthLayers(DEPTHS, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  const glow = (f, i) => (
    <div
      key={`f${i}`}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: f.height,
        background: f.background,
        transformOrigin: "50% 100%",
        willChange: "transform, opacity",
        animation: `pt-fire-flicker ${f.duration}s ease-in-out ${-i * 0.9}s infinite alternate`,
        animationPlayState: playState,
      }}
    />
  );
  const mote = (m) => (
    <span
      key={m.id}
      style={{
        position: "absolute",
        left: `${m.left.toFixed(1)}%`,
        top: "100%",
        width: `${m.halo.toFixed(1)}px`,
        height: `${m.halo.toFixed(1)}px`,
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
          "--pt-star-max": m.max.toFixed(2),
          willChange: "transform, opacity",
          animation: `pt-firefly ${m.pulse.toFixed(1)}s ease-in-out ${m.pulseDelay.toFixed(1)}s infinite`,
          animationPlayState: playState,
        }}
      >
        {/* Resplandor grande alrededor... */}
        <span
          style={{
            position: "absolute",
            inset: 0,
            background: haloLook(m.color),
            opacity: m.soft ? 1 : 0.55,
          }}
        />
        {/* ...y la luz nítida en el centro. */}
        {!m.soft && (
          <span
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: `${m.core.toFixed(1)}px`,
              height: `${m.core.toFixed(1)}px`,
              marginLeft: `${(-m.core / 2).toFixed(1)}px`,
              marginTop: `${(-m.core / 2).toFixed(1)}px`,
              background: coreLook(m.color),
            }}
          />
        )}
      </span>
    </span>
  );
  const spark = (s, i) => (
    <span
      key={s.key}
      onAnimationEnd={(e) => e.animationName === "pt-spark-rise" && respawnSpark(i)}
      style={{
        position: "absolute",
        left: `${s.left.toFixed(1)}%`,
        top: "100%",
        width: `${s.size.toFixed(1)}px`,
        height: `${s.size.toFixed(1)}px`,
        opacity: 0,
        "--pt-drift": `${s.drift.toFixed(0)}px`,
        "--pt-rise": `${(-s.rise).toFixed(0)}vh`,
        willChange: "transform, opacity",
        animation: `pt-spark-rise ${s.duration.toFixed(2)}s ease-out ${s.delay.toFixed(2)}s both`,
        animationPlayState: playState,
      }}
    >
      <span
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(circle, #ffffff 0 18%, ${s.color} 38%, transparent 70%)`,
          "--pt-wobble": `${s.amp.toFixed(0)}px`,
          willChange: "transform",
          animation: `pt-bubble-wobble ${s.zig.toFixed(2)}s ease-in-out infinite alternate`,
          animationPlayState: playState,
        }}
      />
    </span>
  );
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      <div ref={layers[FIRE]} style={FIRE_LAYER_STYLE}>
        {FIRE_GLOWS.map(glow)}
      </div>
      <div ref={layers[MID]} style={DEPTH_LAYER_STYLE}>
        {motes.filter((m) => m.soft).map(mote)}
        {gust && <Gust key={gust.id} g={gust} playState={playState} onDone={clearGust} />}
      </div>
      <div ref={layers[NEAR]} style={DEPTH_LAYER_STYLE}>
        {motes.filter((m) => !m.soft).map(mote)}
        {sparks.map(spark)}
      </div>
    </div>
  );
}
