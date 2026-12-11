import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between, useEndCounter, useSurprise } from "./useAmbientMotion";

/*
  GleamLayer (punto 112, ronda 2)
  -------------------------------
  Fondo animado de Classic (clave "elegante", bgFx: "gleam" en themes.js),
  el más sobrio de todos. La monta App.js (ThemeBackgroundFx).

  - 5 puntitos de luz blanca muy tenues (--gleam, brillo máximo 0,12-0,28)
    que respiran despacio (pt-star-twinkle, 7-12 s), casi invisibles.
  - Sorpresa cada 20-40 s (useSurprise): un brillo diagonal muy sutil
    cruza el fondo, como un reflejo en el vidrio de un piano
    (pt-gleam-pass). Cambian cada vez el ángulo (12-35°, hacia un lado o
    el otro), el sentido, el ancho, la velocidad (2,6-4,2 s) y la fuerza
    (--pt-gleam-max, 0,05-0,1). Sin colores.

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const COUNT = 5;

function makeDots() {
  return Array.from({ length: COUNT }, (_, i) => {
    const duration = between(7, 12);
    const size = between(2, 4) * 2.6;
    return {
      id: i,
      left: between(6, 94),
      top: between(6, 92),
      size,
      max: between(0.12, 0.28),
      duration,
      delay: -between(0, duration),
    };
  });
}

function makePass() {
  const width = between(120, 240);
  const screen = Math.max(window.innerWidth, window.innerHeight);
  return {
    id: Date.now(),
    angle: between(12, 35) * (Math.random() < 0.5 ? 1 : -1),
    flip: Math.random() < 0.5,
    width,
    // La franja cruza toda la capa girada (el doble de la pantalla).
    to: 2 * screen + width,
    duration: between(2.6, 4.2),
    max: between(0.05, 0.1),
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
          background: "linear-gradient(90deg, transparent, var(--gleam) 50%, transparent)",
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

export default function GleamLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [dots] = useState(makeDots);
  const [pass, clearPass] = useSurprise(makePass, 20, 40, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {dots.map((d) => (
        <span
          key={d.id}
          style={{
            position: "absolute",
            left: `${d.left.toFixed(1)}%`,
            top: `${d.top.toFixed(1)}%`,
            width: `${d.size.toFixed(1)}px`,
            height: `${d.size.toFixed(1)}px`,
            background: "radial-gradient(circle, var(--gleam) 0 15%, transparent 70%)",
            "--pt-star-max": d.max.toFixed(2),
            willChange: "transform, opacity",
            animation: `pt-star-twinkle ${d.duration.toFixed(1)}s ease-in-out ${d.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        />
      ))}
      {pass && <Pass key={pass.id} p={pass} playState={playState} onDone={clearPass} />}
    </div>
  );
}
