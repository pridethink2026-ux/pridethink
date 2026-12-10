import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";

/*
  PetalsLayer (punto 112)
  -----------------------
  Fondo animado de Pinky (bgFx: "petals" en themes.js). La monta App.js
  (ThemeBackgroundFx) con ese tema puesto y el interruptor "Efectos de
  fondo" del menú de temas encendido.

  - 14 piezas que caen despacio (18 a 30 s cada una): dos de cada tres son
    pétalos y una es un corazoncito. Semitransparentes, para que se vean
    sobre el rosa claro sin distraer.
  - Colores del tema: --petal-1 y --petal-2 los pétalos, --petal-heart los
    corazones. El dibujo es un SVG usado como máscara (mask-image) sobre el
    color, igual que los copos de SnowLayer.jsx.
  - Caída con el mismo @keyframes de la nieve (pt-snow-fall, con su vaivén
    lateral --pt-snow-drift) y, por dentro, un balanceo suave
    (pt-petal-sway, index.css). Solo transform y opacity.
  - Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
    toques, en pausa con la app oculta y sin montar con "reducir
    movimiento".
*/

const COUNT = 14;

const shapeMask = (path) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
};
// Pétalo: gota ancha con la punta abajo y una muesca arriba.
const PETAL = shapeMask("M12 23C5.5 17 3.5 11.5 5 6.5 6.3 2.3 9.6 1.2 12 4.3 14.4 1.2 17.7 2.3 19 6.5 20.5 11.5 18.5 17 12 23Z");
const HEART = shapeMask("M12 21.3C5.4 15.7 2 12.3 2 8.3 2 5.2 4.4 3 7.3 3c1.9 0 3.6 1 4.7 2.5C13.1 4 14.8 3 16.7 3 19.6 3 22 5.2 22 8.3c0 4-3.4 7.4-10 13z");

function makePieces() {
  return Array.from({ length: COUNT }, (_, i) => {
    const heart = i % 3 === 2;
    const duration = between(18, 30);
    const sway = between(3, 5.5);
    return {
      id: i,
      left: between(0, 100),
      size: heart ? between(8, 12) : between(10, 16),
      mask: heart ? HEART : PETAL,
      color: heart ? "var(--petal-heart)" : i % 2 ? "var(--petal-1)" : "var(--petal-2)",
      opacity: heart ? between(0.5, 0.7) : between(0.45, 0.75),
      duration,
      delay: -between(0, duration),
      drift: between(14, 34) * (i % 2 ? 1 : -1),
      sway,
      swayDelay: -between(0, sway),
    };
  });
}

export default function PetalsLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [pieces] = useState(makePieces);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          style={{
            position: "absolute",
            top: 0,
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            opacity: p.opacity,
            willChange: "transform",
            "--pt-snow-drift": `${p.drift}px`,
            animation: `pt-snow-fall ${p.duration.toFixed(1)}s linear ${p.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              display: "block",
              background: p.color,
              WebkitMask: p.mask,
              mask: p.mask,
              willChange: "transform",
              animation: `pt-petal-sway ${p.sway.toFixed(1)}s ease-in-out ${p.swayDelay.toFixed(1)}s infinite alternate`,
              animationPlayState: playState,
            }}
          />
        </span>
      ))}
    </div>
  );
}
