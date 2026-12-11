import React, { useEffect, useState } from "react";
import { DEPTH_LAYER_STYLE, useDepthLayers } from "./deviceTilt";

/*
  SnowLayer (punto 108)
  ---------------------
  Copos de nieve que caen suavemente en el fondo de los temas especiales
  con snow: true (themes.js, SPECIAL_THEMES; hoy el de Navidad). La monta
  App.js solo con ese tema puesto y el interruptor "Nieve" del menú de
  temas encendido (useTheme().snowEnabled).

  - Forma: copos de 6 brazos dibujados en SVG. Los grandes (14 a 24 px)
    llevan dos pares de ramitas en cada brazo; los chicos (7 a 11 px), un
    solo par y trazo más grueso, para que no se vuelvan una mancha. El SVG
    se usa como máscara (mask-image) sobre un fondo del tema, así los
    colores salen del tema sin escribirlos en el dibujo:
      - el copo: --snow-1 o --snow-2 al azar, más o menos mitad y mitad (en
        Navidad, dos platas metálicas brillantes, que son degradados);
      - el borde: el mismo dibujo con trazo más grueso por detrás, en
        --snow-edge (blanco en Navidad; transparente por defecto);
      - la sombra: --snow-shadow (filter) alrededor de los dos, sin
        corrimiento, así no cambia al girar.
  - Destellos: uno de cada tres copos lleva un destello (una estrellita de
    4 puntas, --snow-glint) que se enciende un instante de vez en cuando,
    cada uno a su ritmo (@keyframes pt-snow-glint: solo opacity y
    transform).
  - Movimiento: cada copo cae con @keyframes pt-snow-fall (vaivén lateral)
    y, por dentro, gira despacio con pt-snow-spin (index.css), cada uno a
    su ritmo y hacia su lado. Solo transform y opacity, que el navegador
    delega a la GPU; sin JavaScript por cuadro. 24 copos.
  - Detrás del contenido: capa fija con z-index -1, igual que el fondo del
    tema (body::before en index.css) pero después en el orden, así queda
    entre el fondo y las pantallas. Las tarjetas la tapan, como debe ser.
  - No estorba: pointer-events: none y aria-hidden.
  - Parallax (punto 113, deviceTilt.js): con "Movimiento con el teléfono",
    los copos chicos se corren ~3 px y los grandes ~20 px al inclinarlo.
  - Se pausa con la app fuera de la vista (visibilitychange) y no se
    muestra con "reducir movimiento" del sistema (escuchado en vivo): ni
    nieve ni destellos.
*/

const COUNT = 24;

// Parallax (punto 113): copos chicos lejos (casi quietos) y grandes cerca.
const DEPTHS = [3, 20];
const FAR = 0;
const NEAR = 1;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

// Brazo de un copo, hacia arriba desde el centro (viewBox -12 -12 24 24).
const ARM_DETAILED = "M0 0V-10.6M0-4.4L-2.9-7.3M0-4.4L2.9-7.3M0-7.7L-2-9.7M0-7.7L2-9.7";
const ARM_SIMPLE = "M0 0V-10.4M0-6L-2.8-8.8M0-6L2.8-8.8";

const flakeMask = (arm, strokeWidth) => {
  const arms = [0, 60, 120, 180, 240, 300].map((a) => `<path d="${arm}" transform="rotate(${a})"/>`).join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 24 24">` +
    `<g fill="none" stroke="#fff" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${arms}</g>` +
    `</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
};
// El copo y su borde (el mismo dibujo con trazo más grueso, por detrás).
const MASK_DETAILED = flakeMask(ARM_DETAILED, 1.5);
const MASK_DETAILED_EDGE = flakeMask(ARM_DETAILED, 2.5);
const MASK_SIMPLE = flakeMask(ARM_SIMPLE, 2.3);
const MASK_SIMPLE_EDGE = flakeMask(ARM_SIMPLE, 3.4);

// Estrellita de 4 puntas del destello: dos rayos finos cruzados y un
// centro redondo, todo con degradados (sin imágenes).
const GLINT =
  "radial-gradient(circle, var(--snow-glint) 0 12%, transparent 38%), " +
  "linear-gradient(90deg, transparent 44%, var(--snow-glint) 50%, transparent 56%) center / 100% 30% no-repeat, " +
  "linear-gradient(0deg, transparent 44%, var(--snow-glint) 50%, transparent 56%) center / 30% 100% no-repeat";

const between = (min, max) => min + Math.random() * (max - min);

// Uno de cada tres es grande. Retraso negativo: al aparecer, los copos ya
// están repartidos por toda la pantalla, no empiezan todos arriba.
function makeFlakes() {
  return Array.from({ length: COUNT }, (_, i) => {
    const big = i % 3 === 0;
    const duration = between(11, 22);
    const spin = between(8, 18);
    const glint = between(4, 9);
    return {
      id: i,
      big,
      left: between(0, 100),
      size: big ? between(14, 24) : between(7, 11),
      mask: big ? MASK_DETAILED : MASK_SIMPLE,
      edgeMask: big ? MASK_DETAILED_EDGE : MASK_SIMPLE_EDGE,
      opacity: big ? between(0.85, 1) : between(0.75, 0.95),
      duration,
      delay: -between(0, duration),
      drift: between(8, 26) * (i % 2 ? 1 : -1),
      spin,
      spinDelay: -between(0, spin),
      reverse: i % 2 === 0,
      // Dos colores mezclados al azar, más o menos mitad y mitad.
      color: Math.random() < 0.5 ? "var(--snow-1)" : "var(--snow-2)",
      // Uno de cada tres destella de vez en cuando, cada uno a su ritmo.
      glint: i % 3 === 1 ? { duration: glint, delay: -between(0, glint) } : null,
    };
  });
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

const fill = {
  position: "absolute",
  inset: 0,
  display: "block",
};

const styles = {
  layer: {
    position: "fixed",
    inset: 0,
    zIndex: -1,
    overflow: "hidden",
    pointerEvents: "none",
    contain: "strict",
  },
  // Caída (por fuera)…
  flake: (f, paused) => ({
    position: "absolute",
    top: 0,
    left: `${f.left}%`,
    width: `${f.size}px`,
    height: `${f.size}px`,
    opacity: f.opacity,
    willChange: "transform",
    "--pt-snow-drift": `${f.drift}px`,
    animation: `pt-snow-fall ${f.duration.toFixed(1)}s linear ${f.delay.toFixed(1)}s infinite`,
    animationPlayState: paused ? "paused" : "running",
  }),
  // …giro y sombra (en el medio: la sombra va alrededor del dibujo, sin
  // corrimiento, así no cambia al girar; en el mismo elemento que la
  // máscara la recortaría)…
  spin: (f, paused) => ({
    ...fill,
    filter: "var(--snow-shadow)",
    willChange: "transform",
    animation: `pt-snow-spin ${f.spin.toFixed(1)}s linear ${f.spinDelay.toFixed(1)}s infinite${f.reverse ? " reverse" : ""}`,
    animationPlayState: paused ? "paused" : "running",
  }),
  // …el borde claro (el dibujo más grueso) y encima el copo: la máscara
  // sobre el color o el degradado del tema.
  edge: (f) => ({
    ...fill,
    background: "var(--snow-edge)",
    WebkitMask: f.edgeMask,
    mask: f.edgeMask,
  }),
  shape: (f) => ({
    ...fill,
    background: f.color,
    WebkitMask: f.mask,
    mask: f.mask,
  }),
  // Destello: no gira (va en el copo que cae, no en el que gira), un poco
  // más grande que el copo y centrado.
  glint: (f, paused) => ({
    position: "absolute",
    left: "-40%",
    top: "-40%",
    width: "180%",
    height: "180%",
    background: GLINT,
    opacity: 0,
    willChange: "transform, opacity",
    animation: `pt-snow-glint ${f.glint.duration.toFixed(1)}s ease-in-out ${f.glint.delay.toFixed(1)}s infinite`,
    animationPlayState: paused ? "paused" : "running",
  }),
};

export default function SnowLayer() {
  const [flakes] = useState(makeFlakes);
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const layers = useDepthLayers(DEPTHS, !hidden && !reduced);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const onChange = () => setReduced(query.matches);
    // Safari viejo solo tiene addListener.
    if (query.addEventListener) query.addEventListener("change", onChange);
    else query.addListener(onChange);
    return () => {
      if (query.removeEventListener) query.removeEventListener("change", onChange);
      else query.removeListener(onChange);
    };
  }, []);

  if (reduced) return null;
  return (
    <div style={styles.layer} aria-hidden="true">
      {DEPTHS.map((_, layer) => (
        <div key={layer} ref={layers[layer]} style={DEPTH_LAYER_STYLE}>
          {flakes
            .filter((f) => (f.big ? NEAR : FAR) === layer)
            .map((f) => (
              <span key={f.id} style={styles.flake(f, hidden)}>
                <span style={styles.spin(f, hidden)}>
                  <span style={styles.edge(f)} />
                  <span style={styles.shape(f)} />
                </span>
                {f.glint && <span style={styles.glint(f, hidden)} />}
              </span>
            ))}
        </div>
      ))}
    </div>
  );
}
