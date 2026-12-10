import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";

/*
  StarsLayer (punto 112)
  ----------------------
  Fondo animado de Violet Night (clave "noche", bgFx: "stars" en
  themes.js). La monta App.js (ThemeBackgroundFx) con ese tema puesto y el
  interruptor "Efectos de fondo" del menú de temas encendido.

  - 22 estrellitas quietas que titilan, cada una a su ritmo (opacidad y
    tamaño, @keyframes pt-star-twinkle en index.css). Colores del tema:
    --stars-1 y --stars-2 (blanco y lila en Violet Night).
  - Una estrella fugaz (--shooting-star) que cruza en diagonal en menos de
    1 s cada 16 s (@keyframes pt-shooting-star: el trazo vive el primer
    5 % del ciclo). Al terminar cada ciclo (animationiteration) salta a otro
    lugar al azar: un solo cambio de estado cada 16 s, nada por cuadro.
  - Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
    toques, en pausa con la app oculta y sin montar con "reducir
    movimiento". Solo transform y opacity.
*/

const COUNT = 22;
const SHOOT_SECONDS = 16;

function makeStars() {
  return Array.from({ length: COUNT }, (_, i) => {
    const duration = between(2.5, 6);
    const big = i % 4 === 0;
    return {
      id: i,
      left: between(2, 98),
      top: between(2, 96),
      size: big ? between(3, 4) : between(1.6, 2.6),
      color: i % 3 === 0 ? "var(--stars-2)" : "var(--stars-1)",
      duration,
      delay: -between(0, duration),
    };
  });
}

// Lugar de salida de la fugaz: arriba y hacia la derecha, para que cruce
// la parte alta de la pantalla bajando hacia la izquierda.
const makeShot = () => ({ left: between(35, 95), top: between(3, 40), angle: between(145, 160) });

export default function StarsLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [stars] = useState(makeStars);
  const [shot, setShot] = useState(makeShot);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {stars.map((s) => (
        <span
          key={s.id}
          style={{
            position: "absolute",
            left: `${s.left}%`,
            top: `${s.top}%`,
            width: `${s.size}px`,
            height: `${s.size}px`,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${s.color} 0 45%, transparent 75%)`,
            boxShadow: `0 0 ${(s.size * 1.5).toFixed(1)}px ${s.color}`,
            willChange: "transform, opacity",
            animation: `pt-star-twinkle ${s.duration.toFixed(1)}s ease-in-out ${s.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        />
      ))}
      <span
        style={{
          position: "absolute",
          left: `${shot.left}%`,
          top: `${shot.top}%`,
          width: 0,
          height: 0,
          transform: `rotate(${shot.angle.toFixed(0)}deg)`,
        }}
      >
        <span
          onAnimationIteration={() => setShot(makeShot())}
          style={{
            position: "absolute",
            top: "-1px",
            left: 0,
            width: "90px",
            height: "2px",
            borderRadius: "2px",
            background: "linear-gradient(90deg, transparent, var(--shooting-star))",
            boxShadow: "0 0 6px var(--shooting-star)",
            opacity: 0,
            transformOrigin: "100% 50%",
            willChange: "transform, opacity",
            animation: `pt-shooting-star ${SHOOT_SECONDS}s ease-out 4s infinite`,
            animationPlayState: playState,
          }}
        />
      </span>
    </div>
  );
}
