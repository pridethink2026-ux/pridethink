import { useEffect, useState } from "react";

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
