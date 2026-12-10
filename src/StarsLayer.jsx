import React, { useRef, useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";
import { useTiltParallax, useTiltPref } from "./deviceTilt";

/*
  StarsLayer (punto 112)
  ----------------------
  Fondo animado de Violet Night (clave "noche", bgFx: "stars" en
  themes.js). La monta App.js (ThemeBackgroundFx) con ese tema puesto y el
  interruptor "Efectos de fondo" del menú de temas encendido.

  Tres capas de profundidad (experimento del parallax, punto 112):
  - Lejanas: 14 estrellitas chicas (1,5-2,5 px) y tenues.
  - Medias: 9 medianas (2,8-4 px) y la estrella fugaz.
  - Cercanas: 5 grandes (5-6 px) y brillantes, con un destello de 4 puntas
    (dos rayos finos cruzados) que se enciende girando de vez en cuando
    (@keyframes pt-star-rays).
  Cada estrella tiene su brillo máximo (--pt-star-max) y un resplandor
  (box-shadow), y titila de un brillo bajo a ese máximo a su ritmo
  (@keyframes pt-star-twinkle). Colores: --stars-1 y --stars-2.

  Movimiento con el teléfono (deviceTilt.js): con la opción encendida, al
  inclinarlo las capas se corren en sentido contrario, las lejanas ~3 px,
  las medias ~7 y las cercanas ~12, y vuelven al centro despacio. Sin
  permiso, en la PC o con la app oculta, quedan quietas. Cada capa es 16 px
  más grande que la pantalla por lado, así al correrse no asoma el borde.

  La fugaz (--shooting-star): cabeza blanca con halo y cola larga que se
  desvanece; cruza en ~1,5 s cada 16 s (@keyframes pt-shooting-star). Al
  terminar cada ciclo (animationiteration) salta a otro lugar al azar.

  Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
  toques, en pausa con la app oculta y sin montar con "reducir
  movimiento". Solo transform y opacity.
*/

const SHOOT_SECONDS = 16;
// Píxeles máximos que se corre cada capa: lejanas, medias, cercanas.
const DEPTHS = [3, 7, 12];
const BLEED = 16;

// Rayos del destello de 4 puntas: dos líneas finas cruzadas que se afinan
// hacia las puntas, y un centro redondo.
const RAYS =
  "radial-gradient(circle, var(--shooting-star) 0 10%, transparent 30%), " +
  "linear-gradient(90deg, transparent 0%, var(--shooting-star) 50%, transparent 100%) center / 100% 8% no-repeat, " +
  "linear-gradient(0deg, transparent 0%, var(--shooting-star) 50%, transparent 100%) center / 8% 100% no-repeat";

const LAYER_SPECS = [
  { count: 14, size: [1.5, 2.5], max: [0.45, 0.7], duration: [3, 6], rays: false },
  { count: 9, size: [2.8, 4], max: [0.75, 0.95], duration: [2.5, 5], rays: false },
  { count: 5, size: [5, 6], max: [1, 1], duration: [2.2, 4.5], rays: true },
];

function makeLayers() {
  let id = 0;
  return LAYER_SPECS.map((spec) =>
    Array.from({ length: spec.count }, () => {
      const duration = between(...spec.duration);
      const rays = between(6, 11);
      id += 1;
      return {
        id,
        left: between(2, 98),
        top: between(2, 96),
        size: between(...spec.size),
        max: between(...spec.max),
        color: id % 3 === 1 ? "var(--stars-2)" : "var(--stars-1)",
        duration,
        delay: -between(0, duration),
        rays: spec.rays ? { size: between(16, 22), duration: rays, delay: -between(0, rays) } : null,
      };
    })
  );
}

// Lugar de salida de la fugaz: arriba y hacia la derecha, para que cruce
// la parte alta de la pantalla bajando hacia la izquierda.
const makeShot = () => ({ left: between(45, 98), top: between(2, 35), angle: between(145, 158) });

const layerStyle = {
  position: "absolute",
  inset: `-${BLEED}px`,
  willChange: "transform",
};

function Star({ s, playState }) {
  return (
    <span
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
  );
}

export default function StarsLayer() {
  const { reduced, paused } = useAmbientMotion();
  const { enabled: tiltOn } = useTiltPref();
  const [layers] = useState(makeLayers);
  const [shot, setShot] = useState(makeShot);
  const farRef = useRef(null);
  const midRef = useRef(null);
  const nearRef = useRef(null);
  const refs = [farRef, midRef, nearRef];
  useTiltParallax(refs, DEPTHS, tiltOn && !paused && !reduced);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {layers.map((stars, i) => (
        <div key={i} ref={refs[i]} style={layerStyle}>
          {stars.map((s) => (
            <Star key={s.id} s={s} playState={playState} />
          ))}
          {/* La fugaz, en la capa media. */}
          {i === 1 && (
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
                  // Cabeza blanca brillante con un halo, adelante (a la
                  // derecha), y cola de 3 px que se desvanece hacia atrás.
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
          )}
        </div>
      ))}
    </div>
  );
}
