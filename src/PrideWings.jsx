import React, { useRef } from "react";
import { between, pick, STAR4_MASK, useEndCounter, useSurprise } from "./useAmbientMotion";
import { useTiltParallax, useTiltPref } from "./deviceTilt";

/*
  PrideWings (punto 112, ajuste de Angel del 2026-12-10)
  -----------------------------------------------------
  Un par de alas Pride que pasa volando por el fondo de Angel. Solo las
  alas: sin cuerpo, sin halo, nada de ángel. La monta FeathersLayer.jsx
  dentro de su capa (detrás del contenido, sin toques, sin montar con
  "reducir movimiento" ni con "Efectos de fondo" apagado).

  - Dibujo propio (WING): cada ala tiene una fila de plumas largas en la
    punta (primarias), una de plumas medianas que cuelgan (secundarias) y
    una de plumas cortas sobre la base (coberteras), con el borde de
    adelante perla y blanco. Todas pintadas con un solo degradado radial
    desde la base del ala: rojo en la base → violeta en la punta
    (--wing-1 a --wing-6 en themes.js), filo perla (--wing-edge) y halo
    blanco (--wing-glow) para leerse sobre el fondo claro.
  - Aleteo (pt-wings-flap): cada ala gira desde su base, en espejo; baja
    rápido (40 % del ciclo) y sube despacio, y abajo se achata un poco. El
    par sube un poquito en cada bajada (pt-wings-bob).
  - Recorrido: cruza de un borde al otro (pt-wings-cross), en un sentido al
    azar, en curva (pt-wings-arc: sube o baja hasta la mitad y termina a
    otra altura), inclinándose hacia donde va. Cerca: 90-115 px, casi
    opaco, 6-8 s. Lejos: 38-50 px, 45-60 % de opacidad, 10-13 s y aleteo
    más suave.
  - Cada 15-20 s al azar (useSurprise: nunca dos pares a la vez; el reloj
    se detiene con la app oculta).
  - Suelta 2 o 3 plumitas de un color Pride (pt-wings-plume, meciéndose con
    pt-feather-swing) y 4 o 5 destellos (pt-unicorn-dust) que se encienden
    justo cuando el par pasa por su lugar.
  - Parallax: con "Movimiento con el teléfono" encendido (deviceTilt.js) se
    corren al inclinar el teléfono: las cercanas más que las lejanas.
  Solo transform y opacity.
*/

// ---- El dibujo de un ala (la derecha; la izquierda es su espejo) ----
// Base del ala en (0, 0), el ala se abre hacia la derecha. viewBox:
const VB = { x: -8, y: -26, w: 138, h: 58 };

// Borde de adelante del ala: de la base a la punta.
const EDGE = { c: [34, -24], end: [84, -12] };
const edgeAt = (t) => {
  const u = 1 - t;
  return [2 * u * t * EDGE.c[0] + t * t * EDGE.end[0], 2 * u * t * EDGE.c[1] + t * t * EDGE.end[1]];
};
const lerp = (a, b, k) => a + (b - a) * k;

// Una pluma con punta redondeada que nace en (ox, oy) y apunta con el
// ángulo `deg` (0 = derecha, positivo = hacia abajo); los puntos se rotan
// aquí y no con transform, para que el degradado quede fijo en el ala.
function featherPath(ox, oy, deg, len, half) {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const p = (x, y) => `${(ox + x * cos - y * sin).toFixed(2)} ${(oy + x * sin + y * cos).toFixed(2)}`;
  return `M${p(0, 0)}C${p(len * 0.25, -half)} ${p(len * 0.7, -half)} ${p(len, 0)}C${p(len * 0.7, half)} ${p(len * 0.25, half)} ${p(0, 0)}Z`;
}
function shaftPath(ox, oy, deg, len) {
  const a = (deg * Math.PI) / 180;
  const p = (k) => `${(ox + len * k * Math.cos(a)).toFixed(2)} ${(oy + len * k * Math.sin(a)).toFixed(2)}`;
  return `M${p(0.12)}L${p(0.86)}`;
}

// Fila de plumas a lo largo del borde: `n` plumas entre t0 y t1, con el
// ángulo y el largo yendo de a0/l0 a a1/l1. Se dibujan de la punta hacia
// la base, así las de adentro quedan encima.
function row(n, t0, t1, a0, a1, l0, l1, half, shaft) {
  return Array.from({ length: n }, (_, i) => {
    const k = n === 1 ? 0 : i / (n - 1);
    const [ox, oy] = edgeAt(lerp(t0, t1, k));
    const deg = lerp(a0, a1, k);
    const len = lerp(l0, l1, k);
    return { vane: featherPath(ox, oy, deg, len, half), shaft: shaft ? shaftPath(ox, oy, deg, len) : null };
  }).reverse();
}

const WING = {
  primaries: row(6, 0.55, 1, 72, -4, 34, 42, 5.2, true),
  secondaries: row(6, 0.06, 0.48, 98, 80, 28, 34, 4.6, true),
  coverts: row(8, 0.04, 0.82, 100, 50, 13, 17, 3.6, false),
  edge: `M0 0Q${EDGE.c.join(" ")} ${EDGE.end.join(" ")}`,
};

// Del rojo en la base al violeta en la punta (radio = largo del ala).
const WING_STOPS = [0.08, 0.27, 0.44, 0.61, 0.79, 0.97];

function WingShape({ width, gid }) {
  const fill = `url(#${gid})`;
  return (
    <svg
      viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}
      width={width}
      height={(width * VB.h) / VB.w}
      style={{ display: "block", overflow: "visible", filter: "drop-shadow(0 0 3px var(--wing-glow))" }}
    >
      <defs>
        <radialGradient id={gid} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="122">
          {WING_STOPS.map((offset, k) => (
            <stop key={k} offset={offset} style={{ stopColor: `var(--wing-${k + 1})` }} />
          ))}
        </radialGradient>
      </defs>
      <g stroke="var(--wing-edge)" strokeLinejoin="round" strokeLinecap="round">
        {[...WING.primaries, ...WING.secondaries].map((f, i) => (
          <g key={i}>
            <path d={f.vane} fill={fill} strokeWidth="0.8" />
            <path d={f.shaft} fill="none" strokeWidth="0.6" />
          </g>
        ))}
        {WING.coverts.map((f, i) => (
          <path key={`c${i}`} d={f.vane} fill={fill} strokeWidth="0.7" />
        ))}
        {/* Borde de adelante: trazo perla ancho y encima el blanco. */}
        <path d={WING.edge} fill="none" strokeWidth="4" />
        <path d={WING.edge} fill="none" stroke="#ffffff" strokeWidth="2.6" />
      </g>
    </svg>
  );
}

// Plumita que sueltan (la primera forma de las que caen en FeathersLayer).
const PLUME_VANE = "M12 2C18 8 19 20 16 32 15 37 13.5 40 12 42 10.5 40 9 37 8 32 5 20 6 8 12 2Z";
const PLUME_LINES = "M12 5V47M12 14L16 10.5M12 20L17 16.5M12 26L8 22.5M12 31L7.5 27";
const WING_COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--wing-${n})`);

// ---- Una pasada ----
const smooth = (u) => u * u * (3 - 2 * u);
const sign = (v) => (v < 0 ? -1 : 1);

function makeWings() {
  const near = Math.random() < 0.5;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const size = near ? between(48, 62) : between(20, 27); // ancho de un ala
  const pairW = 2 * size * ((VB.w + VB.x) / VB.w) + 3;
  const margin = pairW / 2 + 20;
  const duration = near ? between(6, 8) : between(10, 13);

  // Altura de partida, de la mitad del camino y de llegada (en px).
  const y0 = between(0.12, 0.68) * H;
  let arc = between(40, 110) * (near ? 1 : 0.6) * (Math.random() < 0.5 ? -1 : 1);
  if (y0 + arc < 0.06 * H || y0 + arc > 0.8 * H) arc = -arc;
  let rise = between(-90, 90);
  rise = Math.max(0.08 * H - y0, Math.min(0.78 * H - y0, rise));

  // Dónde está el par a una fracción `p` del camino (el arco va en dos
  // tramos ease-in-out: se aproxima con smoothstep).
  const xAt = (p) => -margin + p * (W + 2 * margin);
  const yAt = (p) => (p <= 0.5 ? arc * smooth(p / 0.5) : arc + (rise - arc) * smooth((p - 0.5) / 0.5));

  const spots = [0.25, 0.5, 0.75];
  if (Math.random() < 0.5) spots.splice(Math.floor(Math.random() * 3), 1);
  const plumes = spots.map((p, i) => {
    const r0 = between(-40, 40);
    return {
      id: i,
      x: xAt(p) + between(-0.3, 0.3) * size,
      y: yAt(p) + size * 0.2,
      height: (near ? between(16, 20) : between(10, 13)),
      color: pick(WING_COLORS),
      delay: p * duration + between(0, 0.2),
      duration: between(3.8, 5),
      fall: between(120, 200) * (near ? 1 : 0.6),
      dx: between(-25, 25),
      r0,
      r1: r0 + between(-60, 60),
    };
  });

  const sparkCount = Math.random() < 0.5 ? 4 : 5;
  const sparks = Array.from({ length: sparkCount }, (_, i) => {
    const p = ((i + between(0.2, 0.8)) / sparkCount) * 0.76 + 0.12;
    return {
      id: i,
      x: xAt(p) + between(-0.4, 0.4) * size,
      y: yAt(p) + between(-0.2, 0.4) * size,
      size: near ? between(6, 10) : between(4, 6),
      star: i % 4 !== 3,
      color: i === 0 ? "#ffffff" : pick(WING_COLORS),
      delay: p * duration + 0.1,
      fade: between(1.6, 2.4),
      fall: between(8, 20),
    };
  });

  return {
    id: Date.now(),
    near,
    flip: Math.random() < 0.5,
    opacity: near ? between(0.9, 1) : between(0.45, 0.6),
    size,
    margin,
    duration,
    y0,
    arc,
    rise,
    tilt0: sign(arc) * between(4, 8),
    tilt1: sign(rise - arc) * between(4, 8),
    flap: near ? between(0.5, 0.7) : between(0.65, 0.85),
    flapUp: near ? -36 : -28,
    flapDown: near ? 22 : 16,
    bob: near ? between(3, 5) : between(1.5, 2.5),
    plumes,
    sparks,
  };
}

function WingsFlight({ w, playState, onDone }) {
  const onEnd = useEndCounter(2 + w.plumes.length + w.sparks.length, onDone);
  // Base del ala dentro de su dibujo (px), y medio hueco entre las dos.
  const rx = (w.size * -VB.x) / VB.w;
  const ry = (w.size * -VB.y) / VB.w;
  const gap = 1.5;
  const run = (name, timing) => ({ animation: `${name} ${timing}`, animationPlayState: playState });
  return (
    <div
      onAnimationEnd={onEnd}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: `${w.y0.toFixed(0)}px`,
        height: 0,
        opacity: w.opacity,
        // De derecha a izquierda: el mismo recorrido, espejado.
        transform: w.flip ? "scaleX(-1)" : undefined,
      }}
    >
      {w.sparks.map((s) => (
        <span
          key={`s${s.id}`}
          style={{
            position: "absolute",
            left: `${(s.x - s.size / 2).toFixed(0)}px`,
            top: `${(s.y - s.size / 2).toFixed(0)}px`,
            width: `${s.size.toFixed(1)}px`,
            height: `${s.size.toFixed(1)}px`,
            background: s.star ? s.color : `radial-gradient(circle, ${s.color} 0 35%, transparent 72%)`,
            WebkitMask: s.star ? STAR4_MASK : undefined,
            mask: s.star ? STAR4_MASK : undefined,
            opacity: 0,
            "--pt-dust-fall": `${s.fall.toFixed(0)}px`,
            willChange: "transform, opacity",
            ...run("pt-unicorn-dust", `${s.fade.toFixed(1)}s ease-out ${s.delay.toFixed(2)}s both`),
          }}
        />
      ))}
      {w.plumes.map((p) => (
        <span
          key={`p${p.id}`}
          style={{
            position: "absolute",
            left: `${(p.x - p.height / 4).toFixed(0)}px`,
            top: `${p.y.toFixed(0)}px`,
            opacity: 0,
            "--pt-plume-dx": `${p.dx.toFixed(0)}px`,
            "--pt-plume-fall": `${p.fall.toFixed(0)}px`,
            "--pt-plume-r0": `${p.r0.toFixed(0)}deg`,
            "--pt-plume-r1": `${p.r1.toFixed(0)}deg`,
            willChange: "transform, opacity",
            ...run("pt-wings-plume", `${p.duration.toFixed(1)}s ease-out ${p.delay.toFixed(2)}s both`),
          }}
        >
          <span
            style={{
              display: "block",
              transformOrigin: "50% 0%",
              "--pt-swing-amp": "28deg",
              "--pt-swing-x": "8px",
              willChange: "transform",
              ...run("pt-feather-swing", "1.4s ease-in-out infinite alternate"),
            }}
          >
            <svg viewBox="0 0 24 48" width={p.height / 2} height={p.height} style={{ display: "block", overflow: "visible" }}>
              <path d={PLUME_VANE} fill={p.color} stroke="var(--wing-edge)" strokeWidth="1" />
              <path d={PLUME_LINES} fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="0.9" strokeLinecap="round" />
            </svg>
          </span>
        </span>
      ))}
      {/* El par: cruza (x), en curva (y + inclinación), sube con cada
          aletazo y cada ala aletea desde su base. */}
      <span
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          "--pt-wings-m": `${w.margin.toFixed(0)}px`,
          willChange: "transform",
          ...run("pt-wings-cross", `${w.duration.toFixed(1)}s linear both`),
        }}
      >
        <span
          style={{
            display: "block",
            "--pt-wings-arc": `${w.arc.toFixed(0)}px`,
            "--pt-wings-rise": `${w.rise.toFixed(0)}px`,
            "--pt-wings-tilt0": `${w.tilt0.toFixed(1)}deg`,
            "--pt-wings-tilt1": `${w.tilt1.toFixed(1)}deg`,
            willChange: "transform",
            ...run("pt-wings-arc", `${w.duration.toFixed(1)}s ease-in-out both`),
          }}
        >
          <span
            style={{
              display: "block",
              "--pt-wings-bob": `${w.bob.toFixed(1)}px`,
              willChange: "transform",
              ...run("pt-wings-bob", `${w.flap.toFixed(2)}s infinite`),
            }}
          >
            {[1, -1].map((side) => (
              <span
                key={side}
                style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transform: side < 0 ? "scaleX(-1)" : undefined }}
              >
                <span
                  style={{
                    position: "absolute",
                    left: `${(gap - rx).toFixed(1)}px`,
                    top: `${(-ry).toFixed(1)}px`,
                    transformOrigin: `${rx.toFixed(1)}px ${ry.toFixed(1)}px`,
                    "--pt-flap-up": `${w.flapUp}deg`,
                    "--pt-flap-down": `${w.flapDown}deg`,
                    willChange: "transform",
                    ...run("pt-wings-flap", `${w.flap.toFixed(2)}s infinite`),
                  }}
                >
                  <WingShape width={w.size} gid={`pt-wing-${w.id}-${side > 0 ? "r" : "l"}`} />
                </span>
              </span>
            ))}
          </span>
        </span>
      </span>
    </div>
  );
}

// Corrimiento máximo con el teléfono inclinado: las cercanas y las lejanas.
const DEPTHS = [16, 6];
const layerStyle = { position: "absolute", inset: 0, willChange: "transform" };

export default function PrideWings({ paused, playState }) {
  const [wings, clearWings] = useSurprise(makeWings, 15, 20, !paused);
  const tilt = useTiltPref();
  const nearRef = useRef(null);
  const farRef = useRef(null);
  const layers = useRef([nearRef, farRef]).current;
  useTiltParallax(layers, DEPTHS, tilt.enabled && !paused);

  const flight = wings && <WingsFlight key={wings.id} w={wings} playState={playState} onDone={clearWings} />;
  return (
    <>
      <div ref={farRef} style={layerStyle}>
        {wings && !wings.near && flight}
      </div>
      <div ref={nearRef} style={layerStyle}>
        {wings && wings.near && flight}
      </div>
    </>
  );
}
