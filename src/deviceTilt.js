import { createRef, useEffect, useRef, useSyncExternalStore } from "react";

/*
  deviceTilt.js — punto 112 (parallax de Violet Night) y punto 113 (en
  todos los temas con efectos de fondo: themeHasParallax en themes.js).

  "Movimiento con el teléfono": las capas de los efectos de fondo se corren
  un poco al inclinar el teléfono (deviceorientation). Este módulo guarda
  si está encendido (una sola preferencia para todos los temas), pide el
  permiso de Safari y hace el movimiento.

  - Solo en teléfonos y tabletas (puntero "coarse" y DeviceOrientationEvent);
    en la PC la opción no aparece y las estrellas quedan quietas.
  - Android: no pide permiso; encendido por defecto.
  - iPhone/iPad: Safari exige DeviceOrientationEvent.requestPermission()
    dentro de un toque (enableTilt, desde el menú o el aviso TiltPrompt.jsx).
    Apagado por defecto. Si ya estaba encendido, al abrir la app se vuelve
    a pedir sin toque: si Safari todavía lo recuerda dice "granted" sin
    preguntar; si no, queda apagado en pantalla (lo guardado sigue "on" para
    probar de nuevo la próxima vez) y se vuelve a tocar.
  - Guardado en el teléfono: "pridethink-tilt" (on/off) y
    "pridethink-tilt-asked" (el aviso ya salió una vez).
*/

const TILT_KEY = "pridethink-tilt";
const ASKED_KEY = "pridethink-tilt-asked";

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // sin caché local: vale hasta recargar
  }
}

export function tiltSupported() {
  return (
    typeof window !== "undefined" &&
    "DeviceOrientationEvent" in window &&
    !!window.matchMedia &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

export function tiltNeedsPermission() {
  return tiltSupported() && typeof window.DeviceOrientationEvent.requestPermission === "function";
}

// ---- Estado compartido (menú, aviso y estrellas) ----
let snapshot = { enabled: false, denied: false };
const subscribers = new Set();
function setState(next) {
  snapshot = { ...snapshot, ...next };
  subscribers.forEach((fn) => fn());
}

function initialEnabled() {
  if (!tiltSupported()) return false;
  const saved = read(TILT_KEY);
  if (tiltNeedsPermission()) return false; // se confirma abajo con Safari
  return saved !== "off"; // Android: encendido si nunca se tocó
}
snapshot = { enabled: initialEnabled(), denied: false };

// iPhone con la opción guardada encendida: se pregunta a Safari sin toque.
// Si lo recuerda, responde "granted" sin mostrar nada; si no, falla y queda
// apagado hasta que se toque.
if (tiltNeedsPermission() && read(TILT_KEY) === "on") {
  window.DeviceOrientationEvent.requestPermission()
    .then((r) => {
      if (r === "granted") setState({ enabled: true });
    })
    .catch(() => {});
}

function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export function useTiltPref() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

// Llamar DIRECTO desde un toque (Safari no acepta el pedido de otro modo).
export function enableTilt() {
  markTiltAsked();
  if (!tiltNeedsPermission()) {
    write(TILT_KEY, "on");
    setState({ enabled: true, denied: false });
    return;
  }
  window.DeviceOrientationEvent.requestPermission()
    .then((r) => {
      if (r === "granted") {
        write(TILT_KEY, "on");
        setState({ enabled: true, denied: false });
      } else {
        setState({ enabled: false, denied: true });
      }
    })
    .catch(() => setState({ enabled: false, denied: true }));
}

export function disableTilt() {
  markTiltAsked();
  write(TILT_KEY, "off");
  setState({ enabled: false, denied: false });
}

export function tiltAsked() {
  return read(ASKED_KEY) === "1";
}
export function markTiltAsked() {
  write(ASKED_KEY, "1");
}

// ---- El movimiento ----
// Cuántos grados de inclinación dan el corrimiento máximo de cada capa, y
// qué tan rápido siguen las capas al teléfono (por cuadro: rápido, ~0,1 s)
// y vuelve el centro a la posición en que se sostiene (por lectura del
// sensor: despacio, ~4 s). Segunda versión (punto 112): antes 18° / 0,08 /
// 0,006 se sentía lento.
const FULL_TILT_DEG = 12;
const FOLLOW = 0.22;
const RECENTER = 0.004;
const clamp = (v) => Math.max(-1, Math.min(1, v));

// `layers`: refs de las capas; `depths`: píxeles máximos de cada una (las
// cercanas más). El sensor solo anota el ángulo; un ciclo por cuadro corre
// las capas con transform, sin pasar por React, y se detiene solo cuando
// ya no hay nada que mover.
export function useTiltParallax(layers, depths, active) {
  useEffect(() => {
    if (!active) return undefined;
    let base = null;
    const target = { x: 0, y: 0 };
    const cur = { x: 0, y: 0 };
    let raf = 0;

    const paint = () => {
      layers.forEach((ref, i) => {
        const el = ref.current;
        if (!el) return;
        const d = depths[i];
        el.style.transform = `translate3d(${(cur.x * d).toFixed(2)}px, ${(cur.y * d).toFixed(2)}px, 0)`;
      });
    };
    const step = () => {
      cur.x += (target.x - cur.x) * FOLLOW;
      cur.y += (target.y - cur.y) * FOLLOW;
      paint();
      if (Math.abs(target.x - cur.x) > 0.002 || Math.abs(target.y - cur.y) > 0.002) {
        raf = requestAnimationFrame(step);
      } else {
        raf = 0;
      }
    };
    const onOrientation = (e) => {
      if (e.beta == null || e.gamma == null) return;
      if (!base) base = { b: e.beta, g: e.gamma };
      // El centro sigue despacio a cómo se sostiene el teléfono: si se deja
      // inclinado, las capas vuelven solas al medio.
      base.b += (e.beta - base.b) * RECENTER;
      base.g += (e.gamma - base.g) * RECENTER;
      // Sentido contrario a la inclinación, como mirar por una ventana.
      target.x = -clamp((e.gamma - base.g) / FULL_TILT_DEG);
      target.y = -clamp((e.beta - base.b) / FULL_TILT_DEG);
      if (!raf) raf = requestAnimationFrame(step);
    };

    window.addEventListener("deviceorientation", onOrientation);
    return () => {
      window.removeEventListener("deviceorientation", onOrientation);
      if (raf) cancelAnimationFrame(raf);
      cur.x = 0;
      cur.y = 0;
      paint();
    };
    // `layers` y `depths` son fijos (refs y una constante).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

/*
  Capas de profundidad para cualquier efecto de fondo (punto 113): una ref
  por profundidad de `depths` (constante, de afuera del componente), que se
  corren con useTiltParallax si "Movimiento con el teléfono" está
  encendido y `active` (la app a la vista). Cada capa es un div de
  DEPTH_LAYER_STYLE (del tamaño de la pantalla, así las piezas se ubican
  igual que antes) y va en el orden de `depths`: la primera, atrás.
*/
export const DEPTH_LAYER_STYLE = { position: "absolute", inset: 0, willChange: "transform" };

export function useDepthLayers(depths, active) {
  const { enabled } = useTiltPref();
  const refs = useRef(null);
  if (!refs.current) refs.current = depths.map(() => createRef());
  useTiltParallax(refs.current, depths, enabled && active);
  return refs.current;
}
