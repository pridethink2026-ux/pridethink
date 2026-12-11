import React, { useEffect, useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between, pick, useEndCounter, useSurprise } from "./useAmbientMotion";
import { DEPTH_LAYER_STYLE, useDepthLayers } from "./deviceTilt";

/*
  GleamLayer (punto 112, ronda 2)
  -------------------------------
  Fondo animado de Classic (clave "elegante", bgFx: "gleam" en themes.js):
  para quien ama el negro, lo elegante y lo gótico. La monta App.js
  (ThemeBackgroundFx). Nada de murciélagos, calaveras ni telarañas (eso
  queda para un tema de Halloween).

  Segundo ajuste del 2026-12-10 (Rorby: el humo no se veía y los puntitos
  plateados se repetían con otros temas; se quitaron la bruma y la ceniza):
  - Volutas de humo gris claro (--smoke), como el humo de quien fuma,
    pocas y solo de paso. Cada 6-12 s al azar entra una desde la izquierda,
    la derecha o abajo, avanza (pt-smoke-travel), se enrosca y se estira
    (pt-smoke-stretch, y cada hebra se mueve a su ritmo con
    pt-smoke-curl) y se desvanece antes de llegar al otro lado. A veces
    entran dos juntas; nunca hay más de dos. Semitransparentes (entre 0,2 y
    0,5, sumando la opacidad de cada hebra). Dibujadas con código: cada voluta son 3 hebras (SVG, curvas
    al azar con un rulo) de distinto grosor, desenfocadas con un filtro SVG
    y con las puntas desvanecidas (degradado).
  - Un rayo de luz suave en diagonal desde una esquina de arriba (al azar,
    izquierda o derecha; --smoke-beam), que respira despacio
    (pt-beam-breathe). Dentro del rayo se dibuja una copia de cada voluta
    en un gris casi blanco (--smoke-lit): el rayo la recorta, así que la
    voluta se ilumina justo cuando pasa por él. La copia está dentro del
    rayo girado y con el giro contrario, así coincide con la de afuera.
  - Sorpresa cada 8-15 s (useSurprise): el reflejo de satén negro que ya
    tenía (pt-gleam-pass, --gleam y --gleam-soft).

  Parallax (punto 113): con "Movimiento con el teléfono", el rayo ~3 px y
  las volutas en dos capas, ~10 y ~18 px (DEPTHS).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también los relojes)
  y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const MAX_WISPS = 2;
const VIEW_W = 320;
const VIEW_H = 140;
// Hebras de cada voluta: grosor, opacidad, filtro y cuánto se separan.
const STRANDS = [
  { width: 18, opacity: 0.4, filter: "pt-smoke-softer", spread: 10 },
  { width: 9, opacity: 0.6, filter: "pt-smoke-soft", spread: 6 },
  { width: 3.5, opacity: 0.85, filter: "pt-smoke-soft", spread: 3 },
];

const r1 = (n) => n.toFixed(1);

// Una hebra: curvas suaves de izquierda a derecha con un rulo en un tramo
// al azar (base compartida por las 3 hebras de la voluta, con variaciones).
function strandPath(base, spread) {
  const j = () => between(-spread, spread);
  let d = `M0 ${r1(base[0][1] + j())}`;
  for (let i = 1; i < base.length; i += 1) {
    const [ax, ay] = base[i - 1];
    const [bx, by, curl] = base[i];
    if (curl) {
      // Rulo: sube (o baja) dando la vuelta y sigue.
      const s = curl;
      d +=
        ` C${r1(ax + 55 + j())} ${r1(ay - 50 * s + j())} ${r1(ax - 15 + j())} ${r1(ay - 45 * s + j())} ${r1(ax + 22)} ${r1(ay - 8 * s)}` +
        ` C${r1(ax + 45 + j())} ${r1(ay + 18 * s)} ${r1(bx - 30)} ${r1(by + 10 * s + j())} ${r1(bx)} ${r1(by + j())}`;
    } else {
      d += ` C${r1(ax + 28 + j())} ${r1(ay + between(-22, 22))} ${r1(bx - 28 + j())} ${r1(by + between(-22, 22))} ${r1(bx)} ${r1(by + j())}`;
    }
  }
  return d;
}

let wispId = 0;
function makeWisp() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const size = between(240, 360);
  const curlAt = 1 + Math.floor(Math.random() * 3);
  const base = [0, 80, 160, 240, 320].map((x, i) => [
    x,
    VIEW_H / 2 + between(-22, 22),
    i === curlAt ? (Math.random() < 0.5 ? 1 : -1) : 0,
  ]);
  const side = pick(["left", "left", "right", "right", "bottom"]);
  let x;
  let y;
  let angle;
  let dist;
  if (side === "left") {
    x = -size * 0.35;
    y = between(0.15, 0.85) * h;
    angle = between(-18, 12);
    dist = between(0.5, 0.7) * w + size * 0.2;
  } else if (side === "right") {
    x = w + size * 0.35;
    y = between(0.15, 0.85) * h;
    angle = 180 + between(-12, 18);
    dist = between(0.5, 0.7) * w + size * 0.2;
  } else {
    x = between(0.15, 0.85) * w;
    y = h + size * 0.3;
    angle = -90 + between(-25, 25);
    dist = between(0.45, 0.65) * h;
  }
  const duration = between(10, 15);
  wispId += 1;
  return {
    id: wispId,
    x,
    y,
    angle,
    size,
    dist,
    drift: between(-40, 40),
    duration,
    // Tope de la voluta entera; cada hebra lleva además su propia opacidad
    // (0,4-0,85), así que se ve entre 0,2 y 0,5: se nota sin tapar textos.
    max: between(0.45, 0.6),
    turn0: between(-10, 4),
    turn1: between(-4, 12),
    strands: STRANDS.map((s, k) => ({
      ...s,
      id: k,
      d: strandPath(base, s.spread),
      curl: between(3, 5.5),
      curlDelay: -between(0, 3),
    })),
  };
}

// Volutas: cada 6-12 s entra una (a veces dos juntas), nunca más de dos.
function useWisps(active) {
  const [wisps, setWisps] = useState([]);
  useEffect(() => {
    if (!active) return undefined;
    let timer;
    const next = (first) => {
      timer = setTimeout(
        () => {
          setWisps((list) => {
            if (list.length >= MAX_WISPS) return list;
            const add = list.length === 0 && Math.random() < 0.25 ? [makeWisp(), makeWisp()] : [makeWisp()];
            return [...list, ...add];
          });
          next(false);
        },
        (first ? between(2, 5) : between(6, 12)) * 1000
      );
    };
    next(true);
    return () => clearTimeout(timer);
  }, [active]);
  const remove = (id) => setWisps((list) => list.filter((v) => v.id !== id));
  return [wisps, remove];
}

// Una voluta. `lit`: la copia iluminada que va dentro del rayo.
function Wisp({ v, lit, playState, onDone }) {
  const onEnd = useEndCounter(1, onDone || (() => {}));
  const height = (v.size * VIEW_H) / VIEW_W;
  const timing = `${v.duration.toFixed(1)}s`;
  return (
    <div
      style={{
        position: "absolute",
        left: `${v.x.toFixed(0)}px`,
        top: `${v.y.toFixed(0)}px`,
        width: 0,
        height: 0,
        transform: `rotate(${v.angle.toFixed(1)}deg)`,
      }}
    >
      <div
        onAnimationEnd={(e) => e.animationName === "pt-smoke-travel" && onEnd()}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          opacity: 0,
          "--pt-smoke-max": (lit ? Math.min(1, v.max * 1.8) : v.max).toFixed(2),
          "--pt-smoke-dist": `${v.dist.toFixed(0)}px`,
          "--pt-smoke-drift": `${v.drift.toFixed(0)}px`,
          willChange: "transform, opacity",
          animation: `pt-smoke-travel ${timing} cubic-bezier(0.25, 0.4, 0.5, 1) both`,
          animationPlayState: playState,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            transformOrigin: "0 0",
            "--pt-smoke-turn0": `${v.turn0.toFixed(1)}deg`,
            "--pt-smoke-turn1": `${v.turn1.toFixed(1)}deg`,
            willChange: "transform",
            animation: `pt-smoke-stretch ${timing} ease-in-out both`,
            animationPlayState: playState,
          }}
        >
          {v.strands.map((s) => (
            <svg
              key={s.id}
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              width={v.size}
              height={height}
              style={{
                position: "absolute",
                left: 0,
                top: `${(-height / 2).toFixed(0)}px`,
                overflow: "visible",
                transformOrigin: "0 50%",
                willChange: "transform",
                animation: `pt-smoke-curl ${s.curl.toFixed(1)}s ease-in-out ${s.curlDelay.toFixed(1)}s infinite alternate`,
                animationPlayState: playState,
              }}
            >
              <path
                d={s.d}
                fill="none"
                stroke={lit ? "url(#pt-smoke-fade-lit)" : "url(#pt-smoke-fade)"}
                strokeWidth={s.width}
                strokeLinecap="round"
                opacity={s.opacity}
                filter={`url(#${s.filter})`}
              />
            </svg>
          ))}
        </div>
      </div>
    </div>
  );
}

// Filtros y degradados compartidos por todas las hebras.
function SmokeDefs() {
  const fade = (id, color) => (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" style={{ stopColor: color, stopOpacity: 0 }} />
      <stop offset="0.18" style={{ stopColor: color, stopOpacity: 1 }} />
      <stop offset="0.7" style={{ stopColor: color, stopOpacity: 0.8 }} />
      <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
    </linearGradient>
  );
  return (
    <svg width="0" height="0" style={{ position: "absolute" }}>
      <defs>
        <filter id="pt-smoke-soft" x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <filter id="pt-smoke-softer" x="-20%" y="-80%" width="140%" height="260%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        {fade("pt-smoke-fade", "var(--smoke)")}
        {fade("pt-smoke-fade-lit", "var(--smoke-lit)")}
      </defs>
    </svg>
  );
}

// El rayo: sale de una esquina de arriba (un poco afuera) y baja en
// diagonal hacia el centro.
function makeBeam() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const right = Math.random() < 0.5;
  const width = Math.max(170, w * between(0.42, 0.55));
  return {
    px: right ? w + 30 : -30,
    py: -40,
    width,
    length: Math.hypot(w, h) * 1.3,
    angle: (right ? 1 : -1) * between(28, 40),
    w,
    h,
  };
}

function makePass() {
  const width = between(180, 320);
  const screen = Math.max(window.innerWidth, window.innerHeight);
  return {
    id: Date.now(),
    angle: between(12, 40) * (Math.random() < 0.5 ? 1 : -1),
    flip: Math.random() < 0.5,
    width,
    // La franja cruza toda la capa girada (el doble de la pantalla).
    to: 2 * screen + width,
    duration: between(3, 4.8),
    max: between(0.12, 0.2),
  };
}

function Pass({ p, playState, onDone }) {
  const onEnd = useEndCounter(1, onDone);
  const screen = Math.max(window.innerWidth, window.innerHeight);
  return (
    <div
      onAnimationEnd={onEnd}
      style={{
        position: "absolute",
        left: "50%",
        top: "50%",
        width: `${2 * screen}px`,
        height: `${2 * screen}px`,
        marginLeft: `${-screen}px`,
        marginTop: `${-screen}px`,
        transform: `rotate(${p.angle.toFixed(1)}deg)${p.flip ? " scaleX(-1)" : ""}`,
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: `${-p.width.toFixed(0)}px`,
          width: `${p.width.toFixed(0)}px`,
          // Satén: luz ancha y suave con un centro más claro.
          background:
            "linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0) 10%, var(--gleam-soft) 35%, var(--gleam) 50%, var(--gleam-soft) 65%, rgba(255, 255, 255, 0) 90%, transparent 100%)",
          opacity: 0,
          "--pt-gleam-max": p.max.toFixed(3),
          "--pt-gleam-to": `${p.to.toFixed(0)}px`,
          willChange: "transform, opacity",
          animation: `pt-gleam-pass ${p.duration.toFixed(1)}s ease-in-out both`,
          animationPlayState: playState,
        }}
      />
    </div>
  );
}

// Parallax (punto 113, deviceTilt.js): píxeles que se corre cada capa al
// inclinar el teléfono. El rayo y el reflejo de satén al fondo, muy sutil
// (BEAM); las volutas en dos capas según su número (SMOKE_A y SMOKE_B).
// Las copias iluminadas van dentro del rayo, que ya se corre lo de BEAM:
// cada una se corre además la diferencia (LIT_A y LIT_B), así coincide
// siempre con su voluta.
const BEAM_DEPTH = 3;
const SMOKE_DEPTHS = [10, 18];
const DEPTHS = [BEAM_DEPTH, ...SMOKE_DEPTHS, ...SMOKE_DEPTHS.map((d) => d - BEAM_DEPTH)];
const BEAM = 0;
const SMOKE_A = 1;
const SMOKE_B = 2;
const LIT_OF = { [SMOKE_A]: 3, [SMOKE_B]: 4 };
const wispDepth = (v) => (v.id % 2 ? SMOKE_A : SMOKE_B);

const BEAM_MASK ="linear-gradient(90deg, transparent 0%, #000 32%, #000 68%, transparent 100%)";

export default function GleamLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [beam] = useState(makeBeam);
  const [wisps, removeWisp] = useWisps(!reduced && !paused);
  const [pass, clearPass] = useSurprise(makePass, 8, 15, !reduced && !paused);
  const layers = useDepthLayers(DEPTHS, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      <SmokeDefs />
      {[SMOKE_A, SMOKE_B].map((layer) => (
        <div key={layer} ref={layers[layer]} style={DEPTH_LAYER_STYLE}>
          {wisps
            .filter((v) => wispDepth(v) === layer)
            .map((v) => (
              <Wisp key={v.id} v={v} playState={playState} onDone={() => removeWisp(v.id)} />
            ))}
        </div>
      ))}
      <div ref={layers[BEAM]} style={DEPTH_LAYER_STYLE}>
        {/* El rayo, con su pivote en la esquina. */}
        <div
          style={{
            position: "absolute",
            left: `${(beam.px - beam.width / 2).toFixed(0)}px`,
            top: `${beam.py}px`,
            width: `${beam.width.toFixed(0)}px`,
            height: `${beam.length.toFixed(0)}px`,
            transformOrigin: "50% 0",
            transform: `rotate(${beam.angle.toFixed(1)}deg)`,
            overflow: "hidden",
            WebkitMask: BEAM_MASK,
            mask: BEAM_MASK,
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, var(--smoke-beam) 0%, var(--smoke-beam) 25%, transparent 92%)",
              willChange: "opacity",
              animation: "pt-beam-breathe 9s ease-in-out infinite alternate",
              animationPlayState: playState,
            }}
          />
          {/* La pantalla otra vez (giro contrario sobre el mismo pivote), con
              las volutas iluminadas: el rayo las recorta. */}
          <div
            style={{
              position: "absolute",
              left: `${(-(beam.px - beam.width / 2)).toFixed(0)}px`,
              top: `${-beam.py}px`,
              width: `${beam.w}px`,
              height: `${beam.h}px`,
              transformOrigin: `${beam.px}px ${beam.py}px`,
              transform: `rotate(${(-beam.angle).toFixed(1)}deg)`,
            }}
          >
            {/* Cada copia se corre lo que le falta a su capa de volutas
                sobre lo que ya se corre el rayo (aquí dentro, el giro ya
                está deshecho: es la pantalla), así sigue calzando. */}
            {[SMOKE_A, SMOKE_B].map((layer) => (
              <div key={layer} ref={layers[LIT_OF[layer]]} style={DEPTH_LAYER_STYLE}>
                {wisps
                  .filter((v) => wispDepth(v) === layer)
                  .map((v) => (
                    <Wisp key={v.id} v={v} lit playState={playState} />
                  ))}
              </div>
            ))}
          </div>
        </div>
        {pass && <Pass key={pass.id} p={pass} playState={playState} onDone={clearPass} />}
      </div>
    </div>
  );
}
