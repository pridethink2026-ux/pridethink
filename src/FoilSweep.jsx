import React, { useEffect, useState } from "react";

/*
  FoilSweep (punto 108)
  ---------------------
  Destello suave que cruza la pantalla de vez en cuando, como la luz sobre
  una lámina dorada pulida. Lo monta App.js solo con un tema especial con
  sweep: true (themes.js; hoy el dorado de Navidad).

  - Una franja diagonal de luz, casi transparente (--foil-sweep), que pasa
    de izquierda a derecha en ~1 s y vuelve a pasar cada 9 s
    (@keyframes pt-foil-sweep en index.css). Va por encima de tarjetas,
    botones y barras (z-index 46: arriba de la barra fija, 45, y abajo de
    los modales, 50), con pointer-events: none: no tapa ningún toque.
  - Liviana: un solo elemento que solo anima transform (GPU). Sin
    mix-blend-mode, que en el celular obligaría a recomponer toda la
    pantalla.
  - Es apenas un brillo blanco translúcido: el texto se sigue leyendo
    mientras pasa.
  - No se muestra con "reducir movimiento" del sistema (escuchado en vivo)
    y se pausa con la app fuera de la vista.
*/

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

const styles = {
  layer: (paused) => ({
    position: "fixed",
    top: 0,
    left: 0,
    width: "45vw",
    height: "100vh",
    zIndex: 46,
    pointerEvents: "none",
    background: "var(--foil-sweep)",
    willChange: "transform",
    animation: "pt-foil-sweep 9s ease-in-out 2s infinite",
    animationPlayState: paused ? "paused" : "running",
  }),
};

export default function FoilSweep() {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);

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
  return <div style={styles.layer(hidden)} aria-hidden="true" />;
}
