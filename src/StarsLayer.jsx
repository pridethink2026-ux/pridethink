import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";

/*
  StarsLayer (punto 112)
  ----------------------
  Fondo animado de Violet Night (clave "noche", bgFx: "stars" en
  themes.js). La monta App.js (ThemeBackgroundFx) con ese tema puesto y el
  interruptor "Efectos de fondo" del menú de temas encendido.

  - 26 estrellitas quietas de tres tamaños (2-3 px, 3,5-4,5 px y 5-6 px),
    cada una con su brillo máximo (--pt-star-max, de 0,7 a 1) y un pequeño
    resplandor alrededor (box-shadow). Titilan de un brillo bajo a uno
    fuerte, cada una a su ritmo (@keyframes pt-star-twinkle en index.css).
    Colores del tema: --stars-1 y --stars-2 (blanco y lila en Violet
    Night).
  - Las 5 más grandes llevan encima un destello de 4 puntas (dos rayos
    finos cruzados) que se enciende y gira un poco de vez en cuando, cada
    uno a su ritmo (@keyframes pt-star-rays).
  - Una estrella fugaz (--shooting-star) con cabeza brillante y una cola
    larga que se desvanece: cruza en diagonal en ~1,5 s cada 16 s
    (@keyframes pt-shooting-star: el trazo vive el primer 9,5 % del ciclo).
    Al terminar cada ciclo (animationiteration) salta a otro lugar al azar:
    un solo cambio de estado cada 16 s, nada por cuadro.
  - Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
    toques, en pausa con la app oculta y sin montar con "reducir
    movimiento". Solo transform y opacity.
*/

const COUNT = 26;
const SPARKLES = 5;
const SHOOT_SECONDS = 16;

// Rayos del destello de 4 puntas: dos líneas finas cruzadas que se afinan
// hacia las puntas, y un centro redondo.
const RAYS =
  "radial-gradient(circle, var(--shooting-star) 0 10%, transparent 30%), " +
  "linear-gradient(90deg, transparent 0%, var(--shooting-star) 50%, transparent 100%) center / 100% 8% no-repeat, " +
  "linear-gradient(0deg, transparent 0%, var(--shooting-star) 50%, transparent 100%) center / 8% 100% no-repeat";

function makeStars() {
  return Array.from({ length: COUNT }, (_, i) => {
    // Las primeras SPARKLES son las grandes con destello.
    const sparkle = i < SPARKLES;
    const medium = !sparkle && i % 3 === 0;
    const size = sparkle ? between(5, 6) : medium ? between(3.5, 4.5) : between(2, 3);
    const duration = between(2.2, 5.5);
    const rays = between(6, 11);
    return {
      id: i,
      left: between(2, 98),
      top: between(2, 96),
      size,
      max: sparkle ? 1 : medium ? between(0.85, 1) : between(0.7, 0.95),
      color: i % 3 === 1 ? "var(--stars-2)" : "var(--stars-1)",
      duration,
      delay: -between(0, duration),
      rays: sparkle ? { size: between(16, 22), duration: rays, delay: -between(0, rays) } : null,
    };
  });
}

// Lugar de salida de la fugaz: arriba y hacia la derecha, para que cruce
// la parte alta de la pantalla bajando hacia la izquierda.
const makeShot = () => ({ left: between(45, 98), top: between(2, 35), angle: between(145, 158) });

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
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              background: s.color,
              boxShadow: `0 0 ${(s.size * 1.6).toFixed(1)}px ${(s.size * 0.35).toFixed(1)}px ${s.color}`,
              "--pt-star-max": s.max.toFixed(2),
              willChange: "transform, opacity",
              animation: `pt-star-twinkle ${s.duration.toFixed(1)}s ease-in-out ${s.delay.toFixed(1)}s infinite`,
              animationPlayState: playState,
            }}
          />
          {s.rays && (
            <span
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: `${s.rays.size.toFixed(0)}px`,
                height: `${s.rays.size.toFixed(0)}px`,
                marginLeft: `${(-s.rays.size / 2).toFixed(1)}px`,
                marginTop: `${(-s.rays.size / 2).toFixed(1)}px`,
                background: RAYS,
                opacity: 0,
                willChange: "transform, opacity",
                animation: `pt-star-rays ${s.rays.duration.toFixed(1)}s ease-in-out ${s.rays.delay.toFixed(1)}s infinite`,
                animationPlayState: playState,
              }}
            />
          )}
        </span>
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
            top: "-6px",
            left: 0,
            width: "176px",
            height: "12px",
            // Cabeza blanca brillante con un halo, adelante (a la derecha), y
            // cola de 3 px que se desvanece hacia atrás (lila → transparente).
            background:
              "radial-gradient(circle at calc(100% - 6px) 50%, #ffffff 0 1.8px, var(--shooting-star) 2.5px, transparent 6px), " +
              "linear-gradient(90deg, transparent 0%, var(--stars-2) 60%, var(--shooting-star) 96%, transparent 100%) center / 100% 3px no-repeat",
            opacity: 0,
            transformOrigin: "100% 50%",
            willChange: "transform, opacity",
            animation: `pt-shooting-star ${SHOOT_SECONDS}s linear 3s infinite`,
            animationPlayState: playState,
          }}
        />
      </span>
    </div>
  );
}
