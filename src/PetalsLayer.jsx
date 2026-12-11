import React, { useEffect, useRef, useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";
import { DEPTH_LAYER_STYLE, useDepthLayers } from "./deviceTilt";

/*
  PetalsLayer (punto 112)
  -----------------------
  Fondo animado de Pinky (bgFx: "petals" en themes.js). La monta App.js
  (ThemeBackgroundFx) con ese tema puesto y el interruptor "Efectos de
  fondo" del menú de temas encendido.

  Sin corazones (2026-12-10, Rorby: se repetirían con el futuro tema de San
  Valentín). Tres cosas:

  - 22 piezas que caen despacio (17 a 30 s) con el mismo pt-snow-fall de
    la nieve (vaivén lateral --pt-snow-drift), cada una inclinada distinto:
    - 12 pétalos ovalados o en gota, sin muesca (con la muesca del cerezo
      se veían como corazones): 4 formas (PETALS), 8 a 17 px, 4 tonos de
      rosa (--petal-1 a --petal-4). Unos se balancean (pt-petal-sway, con
      su propio ángulo --pt-petal-amp) y otros dan vueltas dándose la vuelta
      como una hoja (pt-petal-tumble), en los dos sentidos.
    - 7 estrellitas pastel de 4 o 5 puntas que giran despacio
      (pt-snow-spin) y 3 destellos de rayos finos que se encienden y se
      apagan mientras caen (pt-sparkle).
  - 8 brillitos quietos: estrellitas de 4 puntas y puntitos en rosa, lila y
    celeste pastel (--sparkle-1 a --sparkle-3) que destellan suave, cada
    uno a su ritmo (pt-sparkle).
  - Cada 12 a 20 s (al azar) cruza galopando una silueta de unicornio
    (UnicornShape, dibujo propio, 64-80 px, --unicorn, con halo blanco, lila
    y rosa) en 3-4 s, a una altura y en un sentido al azar (pt-unicorn-run,
    con el galope pt-unicorn-gallop), y deja una estela de 36 motas de
    polvo pastel que brillan y se desvanecen en 3-4 s (pt-unicorn-dust).
    Cada mota de la estela está fija en su lugar y se enciende justo cuando
    pasa el unicornio (su animation-delay sale de su posición); así no hay
    JavaScript por cuadro. Al apagarse la última mota se desmonta todo.

  Parallax (punto 113): con "Movimiento con el teléfono", brillitos ~3 px,
  lo que cae chico ~10, pétalos grandes ~20 y el unicornio ~16 (DEPTHS).

  Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
  toques, en pausa con la app oculta (también el reloj del unicornio) y sin
  montar con "reducir movimiento". Solo transform y opacity. Dibujos en
  SVG usados como máscara (mask-image) sobre el color, como los copos.
*/

const PETAL_COUNT = 12;
const STAR_COUNT = 7;
const GLINT_COUNT = 3;
const SPARKLE_COUNT = 8;
const DUST_COUNT = 36;

// Parallax (punto 113, deviceTilt.js): píxeles que se corre cada capa al
// inclinar el teléfono. Los brillitos quietos lejos, los pétalos chicos,
// estrellitas y destellos que caen en el medio, los pétalos grandes cerca
// y el unicornio en su propia capa (dibujada encima de todo, como antes).
const DEPTHS = [3, 10, 20, 16];
const FAR = 0;
const MID = 1;
const NEAR = 2;
const UNICORN = 3;
const fallerDepth = (p) => (p.kind === "petal" && p.size >= 12 ? NEAR : MID);

const shapeMask = (path) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
};

// Pétalos sin muesca (2026-12-10, Rorby: con la muesca del cerezo se veían
// como corazones): óvalos y gotas alargadas, nada que parezca corazón.
const PETALS = [
  // Óvalo alargado.
  shapeMask("M12 2C15.3 2 17.2 6.5 17.2 12 17.2 17.5 15.3 22 12 22 8.7 22 6.8 17.5 6.8 12 6.8 6.5 8.7 2 12 2Z"),
  // Gota con la punta abajo.
  shapeMask("M12 2C15.5 2 18 5.5 18 10 18 15 14.5 19.5 12 23 9.5 19.5 6 15 6 10 6 5.5 8.5 2 12 2Z"),
  // Gota angosta y larga.
  shapeMask("M12 1C14.5 1 16 5 16 10 16 15.5 13.5 20 12 23 10.5 20 8 15.5 8 10 8 5 9.5 1 12 1Z"),
  // Gota un poco curvada, como llevada por el viento.
  shapeMask("M11 1C15 2 17.5 7 17 12.5 16.5 17.5 14 21 12 23 9.5 20 6.5 15.5 7 10 7.4 5 8.5 1.5 11 1Z"),
];
const PETAL_TONES = ["var(--petal-1)", "var(--petal-2)", "var(--petal-3)", "var(--petal-4)"];

// Estrellitas de 4 y de 5 puntas, y destello (4 rayos finos y largos).
const STAR4 = shapeMask("M12 0C12.8 7 17 11.2 24 12 17 12.8 12.8 17 12 24 11.2 17 7 12.8 0 12 7 11.2 11.2 7 12 0Z");
const STAR5 = shapeMask("M12 1.5L14.7 8.8 22.5 9.1 16.4 13.9 18.5 21.4 12 17.1 5.5 21.4 7.6 13.9 1.5 9.1 9.3 8.8Z");
const GLINT = shapeMask("M12 0C12.4 8 13 11.4 24 12 13 12.6 12.4 16 12 24 11.6 16 11 12.6 0 12 11 11.4 11.6 8 12 0Z");
const SPARKLE_TONES = ["var(--sparkle-1)", "var(--sparkle-2)", "var(--sparkle-3)"];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Lo que cae: pétalos, estrellitas (4 o 5 puntas) y destellos.
function makeFaller(i, kind) {
  const duration = between(17, 30);
  const base = {
    id: i,
    kind,
    left: between(0, 100),
    tilt: between(-60, 60),
    duration,
    delay: -between(0, duration),
    drift: between(10, 42) * (Math.random() < 0.5 ? 1 : -1),
    amp: between(15, 40),
  };
  if (kind === "star") {
    const spin = between(6, 12);
    return {
      ...base,
      size: between(7, 13),
      mask: Math.random() < 0.5 ? STAR5 : STAR4,
      color: pick(SPARKLE_TONES),
      opacity: between(0.65, 0.95),
      // Giro lento (el mismo de los copos), en los dos sentidos.
      motion: `pt-snow-spin ${spin.toFixed(1)}s linear ${(-between(0, spin)).toFixed(1)}s infinite ${Math.random() < 0.5 ? "normal" : "reverse"}`,
    };
  }
  if (kind === "glint") {
    const blink = between(2.5, 4.5);
    return {
      ...base,
      size: between(12, 18),
      mask: GLINT,
      color: pick([...SPARKLE_TONES, "#ffffff"]),
      opacity: 1,
      // Se enciende y se apaga mientras cae.
      max: between(0.75, 1),
      motion: `pt-sparkle ${blink.toFixed(1)}s ease-in-out ${(-between(0, blink)).toFixed(1)}s infinite`,
    };
  }
  const tumble = Math.random() < 0.4;
  const spin = tumble ? between(4, 9) : between(2.6, 5.5);
  return {
    ...base,
    size: between(8, 17),
    mask: PETALS[i % PETALS.length],
    color: pick(PETAL_TONES),
    opacity: between(0.45, 0.8),
    motion: tumble
      ? `pt-petal-tumble ${spin.toFixed(1)}s linear ${(-between(0, spin)).toFixed(1)}s infinite ${Math.random() < 0.5 ? "normal" : "reverse"}`
      : `pt-petal-sway ${spin.toFixed(1)}s ease-in-out ${(-between(0, spin)).toFixed(1)}s infinite alternate`,
  };
}

function makePetals() {
  const kinds = [
    ...Array(PETAL_COUNT).fill("petal"),
    ...Array(STAR_COUNT).fill("star"),
    ...Array(GLINT_COUNT).fill("glint"),
  ];
  return kinds.map((kind, i) => makeFaller(i, kind));
}

function makeSparkles() {
  return Array.from({ length: SPARKLE_COUNT }, (_, i) => {
    const star = i % 3 !== 2;
    const duration = between(3.5, 8);
    return {
      id: i,
      star,
      left: between(4, 96),
      top: between(4, 94),
      size: star ? between(6, 12) : between(3, 5),
      color: SPARKLE_TONES[i % SPARKLE_TONES.length],
      max: between(0.6, 0.95),
      duration,
      delay: -between(0, duration),
    };
  });
}

// Una pasada del unicornio: altura, sentido, velocidad y tamaño al azar.
// Cada mota de la estela se enciende cuando el unicornio pasa por su lugar.
function makeRun() {
  const duration = between(3, 4);
  const width = between(64, 80);
  const screen = typeof window !== "undefined" ? window.innerWidth : 400;
  // pt-unicorn-run lleva el borde izquierdo del dibujo de -width a 100vw.
  const travel = screen + width;
  const dust = Array.from({ length: DUST_COUNT }, (_, i) => {
    const x = ((i + between(0.1, 0.9)) / DUST_COUNT) * screen;
    // La cola está en el borde izquierdo del dibujo: la mota se enciende
    // cuando la cola pasa por su lugar.
    const reached = Math.min(1, (x + width * 1.05) / travel);
    return {
      id: i,
      x,
      y: between(-18, 10),
      size: between(4, 10),
      star: i % 3 === 0,
      color: i % 5 === 4 ? "#ffffff" : SPARKLE_TONES[i % SPARKLE_TONES.length],
      delay: reached * duration,
      // La estela dura varios segundos detrás del unicornio.
      fade: between(2.8, 4.2),
      fall: between(8, 26),
    };
  });
  return {
    id: Date.now(),
    top: between(18, 72),
    flip: Math.random() < 0.5,
    duration,
    width,
    dust,
  };
}

// Silueta de unicornio galopando, mirando a la derecha (dibujo propio):
// cuerpo, cuello, cabeza, cuerno, oreja, crin, cola y patas estiradas.
function UnicornShape({ width }) {
  return (
    <svg
      viewBox="0 0 64 46"
      width={width}
      height={(width * 46) / 64}
      // Un halo lila suave, para que el blanco se lea sobre el rosa claro.
      style={{ display: "block", overflow: "visible", filter: "drop-shadow(0 0 3px #ffffff) drop-shadow(0 0 7px var(--sparkle-2)) drop-shadow(0 0 14px var(--sparkle-1))",
      }}
    >
      <g fill="var(--unicorn)" stroke="var(--unicorn)" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="28" cy="25" rx="14.5" ry="7.5" stroke="none" />
        <path d="M37 21 L44 9 L50 11 L42 28 Z" strokeWidth="1" />
        <ellipse cx="51" cy="13" rx="7" ry="3.8" transform="rotate(28 51 13)" stroke="none" />
        <path d="M47.5 8.5 L49.5 9.5 L55 0.5 Z" strokeWidth="0.8" />
        <path d="M45 8.5 L45.8 4 L48 8.6 Z" strokeWidth="0.6" />
        <path d="M45 8 C39 9 36 15 36.5 22 C39 18 40.5 13.5 46 10.5 Z" stroke="none" />
        <path d="M15 21 C8 16 5 24 0.5 21 C3 28 9 28.5 14.5 25.5 Z" stroke="none" />
        <g fill="none" strokeWidth="3">
          <path d="M38 28 L46 33 L50 31" />
          <path d="M35 30 L39 37 L36 42" />
          <path d="M19 29 L11 34 L5 33" />
          <path d="M21 30 L17 38 L19 43" />
        </g>
      </g>
    </svg>
  );
}

function UnicornRun({ run, playState, onDone }) {
  const pending = useRef(DUST_COUNT + 1);
  const onEnd = () => {
    pending.current -= 1;
    if (pending.current <= 0) onDone();
  };
  return (
    <div
      onAnimationEnd={onEnd}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: `${run.top}%`,
        height: 0,
        // De derecha a izquierda: el mismo recorrido, espejado.
        transform: run.flip ? "scaleX(-1)" : undefined,
      }}
    >
      {run.dust.map((d) => (
        <span
          key={d.id}
          style={{
            position: "absolute",
            left: `${d.x.toFixed(0)}px`,
            top: `${d.y.toFixed(0)}px`,
            width: `${d.size.toFixed(1)}px`,
            height: `${d.size.toFixed(1)}px`,
            background: d.star ? d.color : `radial-gradient(circle, ${d.color} 0 35%, transparent 72%)`,
            WebkitMask: d.star ? STAR4 : undefined,
            mask: d.star ? STAR4 : undefined,
            opacity: 0,
            "--pt-dust-fall": `${d.fall.toFixed(0)}px`,
            willChange: "transform, opacity",
            animation: `pt-unicorn-dust ${d.fade.toFixed(1)}s ease-out ${d.delay.toFixed(2)}s both`,
            animationPlayState: playState,
          }}
        />
      ))}
      <span
        style={{
          position: "absolute",
          left: 0,
          top: `${(-run.width * 0.5).toFixed(0)}px`,
          "--pt-unicorn-w": `${run.width.toFixed(0)}px`,
          willChange: "transform",
          animation: `pt-unicorn-run ${run.duration.toFixed(1)}s linear both`,
          animationPlayState: playState,
        }}
      >
        <span
          style={{
            display: "block",
            opacity: 0.95,
            willChange: "transform",
            animation: "pt-unicorn-gallop 0.3s ease-in-out infinite alternate",
            animationPlayState: playState,
          }}
        >
          <UnicornShape width={run.width} />
        </span>
      </span>
    </div>
  );
}

export default function PetalsLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [petals] = useState(makePetals);
  const [sparkles] = useState(makeSparkles);
  const [run, setRun] = useState(null);
  const layers = useDepthLayers(DEPTHS, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  // Reloj del unicornio: corre solo con la app a la vista y sin otra pasada
  // en curso; al volver a la vista empieza otra espera al azar.
  useEffect(() => {
    if (reduced || paused || run) return undefined;
    const timer = setTimeout(() => setRun(makeRun()), between(12, 20) * 1000);
    return () => clearTimeout(timer);
  }, [reduced, paused, run]);

  if (reduced) return null;
  const sparkle = (s) => (
    <span
      key={`s${s.id}`}
      style={{
        position: "absolute",
        left: `${s.left}%`,
        top: `${s.top}%`,
        width: `${s.size.toFixed(1)}px`,
        height: `${s.size.toFixed(1)}px`,
        background: s.star ? s.color : `radial-gradient(circle, ${s.color} 0 40%, transparent 72%)`,
        WebkitMask: s.star ? STAR4 : undefined,
        mask: s.star ? STAR4 : undefined,
        opacity: 0,
        "--pt-star-max": s.max.toFixed(2),
        willChange: "transform, opacity",
        animation: `pt-sparkle ${s.duration.toFixed(1)}s ease-in-out ${s.delay.toFixed(1)}s infinite`,
        animationPlayState: playState,
      }}
    />
  );
  const faller = (p) => (
    <span
      key={p.id}
      style={{
        position: "absolute",
        top: 0,
        left: `${p.left}%`,
        width: `${p.size.toFixed(1)}px`,
        height: `${p.size.toFixed(1)}px`,
        opacity: p.opacity,
        willChange: "transform",
        "--pt-snow-drift": `${p.drift.toFixed(0)}px`,
        animation: `pt-snow-fall ${p.duration.toFixed(1)}s linear ${p.delay.toFixed(1)}s infinite`,
        animationPlayState: playState,
      }}
    >
      <span style={{ position: "absolute", inset: 0, transform: `rotate(${p.tilt.toFixed(0)}deg)` }}>
        <span
          style={{
            position: "absolute",
            inset: 0,
            display: "block",
            background: p.color,
            WebkitMask: p.mask,
            mask: p.mask,
            "--pt-petal-amp": `${p.amp.toFixed(0)}deg`,
            "--pt-star-max": p.max ? p.max.toFixed(2) : undefined,
            willChange: "transform",
            animation: p.motion,
            animationPlayState: playState,
          }}
        />
      </span>
    </span>
  );
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      <div ref={layers[FAR]} style={DEPTH_LAYER_STYLE}>
        {sparkles.map(sparkle)}
      </div>
      <div ref={layers[MID]} style={DEPTH_LAYER_STYLE}>
        {petals.filter((p) => fallerDepth(p) === MID).map(faller)}
      </div>
      <div ref={layers[NEAR]} style={DEPTH_LAYER_STYLE}>
        {petals.filter((p) => fallerDepth(p) === NEAR).map(faller)}
      </div>
      <div ref={layers[UNICORN]} style={DEPTH_LAYER_STYLE}>
        {run && <UnicornRun key={run.id} run={run} playState={playState} onDone={() => setRun(null)} />}
      </div>
    </div>
  );
}
