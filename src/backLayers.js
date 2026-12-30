import { useEffect, useRef } from "react";

/*
  backLayers (punto 150, fase 2): el botón o gesto de "atrás" del teléfono
  cierra lo que está abierto encima en vez de salir de la app.

  useBackLayer(active, onBack): mientras active es true hay una "capa"
  abierta. Cada capa suma un paso al historial del navegador (misma
  dirección, no cambia la página); "atrás" cierra la de más arriba con su
  onBack. Si la capa se cierra de otra forma (la X, Escape), ese paso se
  quita solo. El número de capas va en history.state.ptLayer.

  Hoy lo usa solo la pantalla completa de las publicaciones
  (PostFullscreen.jsx).
*/

const layers = []; // de abajo hacia arriba
let depth = 0; // pasos nuestros que hay ahora en el historial
let goingBack = false; // un history.go() nuestro todavía no terminó
let started = false;

const stateDepth = () => (window.history.state && window.history.state.ptLayer) || 0;

// Deja el historial con tantos pasos como capas abiertas.
function sync() {
  if (goingBack) return;
  try {
    if (layers.length > depth) {
      // Al volver, el navegador no mueve el scroll por su cuenta.
      window.history.scrollRestoration = "manual";
      while (depth < layers.length) {
        window.history.pushState({ ...window.history.state, ptLayer: depth + 1 }, "");
        depth += 1;
      }
    } else if (layers.length < depth) {
      goingBack = true;
      window.history.go(layers.length - depth);
    }
  } catch (e) {
    /* Safari limita los pasos por minuto: "atrás" sale de la app, lo demás sigue igual */
  }
}

function handlePopState() {
  const ours = goingBack;
  goingBack = false;
  depth = stateDepth();
  if (!ours) {
    while (layers.length > depth) layers.pop().current();
  }
  sync();
  if (depth === 0) {
    setTimeout(() => {
      if (depth === 0) window.history.scrollRestoration = "auto";
    }, 100);
  }
}

export function useBackLayer(active, onBack) {
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  });

  useEffect(() => {
    if (!active) return undefined;
    if (!started) {
      started = true;
      depth = stateDepth(); // la página se recargó con una capa abierta
      window.addEventListener("popstate", handlePopState);
    }
    const layer = { current: () => onBackRef.current() };
    layers.push(layer);
    sync();
    return () => {
      const i = layers.indexOf(layer);
      if (i !== -1) layers.splice(i, 1);
      // Después, por si se cierran varias a la vez.
      setTimeout(sync, 0);
    };
  }, [active]);
}
