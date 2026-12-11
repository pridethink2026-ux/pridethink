import { useCallback, useEffect, useRef, useState } from "react";

/*
  useAmbientMotion (punto 112)
  ----------------------------
  Lo que necesita cualquier efecto de fondo animado (StarsLayer.jsx,
  PetalsLayer.jsx; la misma idea que SnowLayer.jsx, que no se tocó):
  - `reduced`: "reducir movimiento" del sistema, escuchado en vivo. Con él
    puesto, la capa no se monta.
  - `paused`: la app está fuera de la vista (visibilitychange). Las
    animaciones se pausan (animation-play-state) para no gastar batería.
*/

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export default function useAmbientMotion() {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const [paused, setPaused] = useState(() => typeof document !== "undefined" && document.hidden);

  useEffect(() => {
    const onVisibility = () => setPaused(document.hidden);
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

  return { reduced, paused };
}

// Capa fija detrás del contenido, sin toques (la misma que SnowLayer.jsx).
export const ambientLayerStyle = {
  position: "fixed",
  inset: 0,
  zIndex: -1,
  overflow: "hidden",
  pointerEvents: "none",
  contain: "strict",
};

export const between = (min, max) => min + Math.random() * (max - min);

export const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Dibujo SVG (viewBox 0 0 24 24) para usar como máscara (mask-image) sobre
// un color del tema.
export const shapeMask = (path) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
};

// Estrellita / destello de 4 puntas.
export const STAR4_MASK = shapeMask("M12 0C12.8 7 17 11.2 24 12 17 12.8 12.8 17 12 24 11.2 17 7 12.8 0 12 7 11.2 11.2 7 12 0Z");

/*
  Sorpresa de vez en cuando (ronda 2 del punto 112; la misma idea que el
  unicornio de PetalsLayer.jsx): con `active`, espera entre `min` y `max`
  segundos al azar y arma una con `make()`. Mientras está en pantalla no
  se arma otra; al terminar, `clear()` la quita y empieza otra espera. Con
  la app oculta el reloj se detiene (al volver, otra espera al azar).
  `make` tiene que ser una función fija (de afuera del componente).
*/
export function useSurprise(make, min, max, active) {
  const [item, setItem] = useState(null);
  useEffect(() => {
    if (!active || item) return undefined;
    const timer = setTimeout(() => setItem(make()), between(min, max) * 1000);
    return () => clearTimeout(timer);
  }, [make, min, max, active, item]);
  const clear = useCallback(() => setItem(null), []);
  return [item, clear];
}

/*
  Piezas que se renuevan: `count` piezas armadas con `make(first)`; cuando
  una termina su recorrido (animación de una sola vez), `respawn(i)` la
  cambia por otra nueva, con otro camino al azar. Así no repiten siempre el
  mismo camino. Con `first` (al montar) la pieza puede empezar a mitad de
  camino (animation-delay negativo). `make` tiene que ser una función fija.
*/
let respawnId = 0;
export function useRespawn(make, count) {
  const build = useCallback(
    (first) => {
      respawnId += 1;
      return { ...make(first), key: respawnId };
    },
    [make]
  );
  const [items, setItems] = useState(() => Array.from({ length: count }, () => build(true)));
  const respawn = useCallback((i) => setItems((list) => list.map((it, k) => (k === i ? build(false) : it))), [build]);
  return [items, respawn];
}

// Para el onAnimationEnd del contenedor de una sorpresa: llama a `onDone`
// cuando terminaron `total` animaciones (las que no son infinitas).
export function useEndCounter(total, onDone) {
  const left = useRef(total);
  return () => {
    left.current -= 1;
    if (left.current === 0) onDone();
  };
}
