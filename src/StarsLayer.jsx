import React, { useRef, useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";
import { useTiltParallax, useTiltPref } from "./deviceTilt";

/*
  StarsLayer (punto 112)
  ----------------------
  Fondo animado de Violet Night (clave "noche", bgFx: "stars" en
  themes.js). La monta App.js (ThemeBackgroundFx) con ese tema puesto y el
  interruptor "Efectos de fondo" del menú de temas encendido.

  Cuatro capas de profundidad (parallax, punto 112; segunda versión: en la
  primera todas se movían casi igual y no se sentía profundidad):
  - Lejanas: la nebulosa violeta (--nebula, quieta: punto fijo de
    referencia) y 16 estrellitas chicas (1-1,8 px), tenues y desenfocadas
    (degradado suave, sin centro nítido).
  - Medias: 9 estrellas (2,5-3,5 px) y la estrella fugaz.
  - Cercanas: 5 estrellas grandes (5,5-7 px), brillantes y nítidas, con un
    destello de 4 puntas que se enciende girando de vez en cuando
    (@keyframes pt-star-rays).
  - Muy cercanas, delante de todo: 4 destellos grandes (50-110 px), suaves
    y desenfocados, como polvo de estrellas cerca del ojo, que laten
    despacio. Es la capa que más da la sensación de 3D.
  Cada estrella titila de un brillo bajo a su máximo (--pt-star-max) a su
  ritmo (@keyframes pt-star-twinkle). Colores: --stars-1 y --stars-2.

  Movimiento con el teléfono (deviceTilt.js): al inclinarlo, las capas se
  corren en sentido contrario, ~2,5 / 15 / 38 / 60 px (DEPTHS), y vuelven
  al centro despacio. Sin permiso, en la PC o con la app oculta, quedan
  quietas. Cada capa sobresale de la pantalla lo que se corre más 8 px,
  así no asoma el borde. Sin filter: blur (caro con animaciones encima):
  el desenfoque es un degradado suave.

  La fugaz (--shooting-star): cabeza blanca con halo y cola larga que se
  desvanece; cruza en ~1,5 s cada 16 s (@keyframes pt-shooting-star). Al
  terminar cada ciclo (animationiteration) salta a otro lugar al azar.

  Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
  toques, en pausa con la app oculta y sin montar con "reducir
  movimiento". Solo transform y opacity.
*/

const SHOOT_SECONDS = 16;
// Píxeles máximos que se corre cada capa: lejanas, medias, cercanas, muy
// cercanas.
const DEPTHS = [2.5, 15, 38, 60];
const FAR = 0;
const MID = 1;

// Rayos del destello de 4 puntas: dos líneas finas cruzadas que se afinan
// hacia las puntas, y un centro redondo.
const RAYS =
  "radial-gradient(circle, var(--shooting-star) 0 10%, transparent 30%), " +
  "linear-gradient(90deg, transparent 0%, var(--shooting-star) 50%, transparent 100%) center / 100% 8% no-repeat, " +
  "linear-gradient(0deg, transparent 0%, var(--shooting-star) 50%, transparent 100%) center / 8% 100% no-repeat";

// look: "soft" (desenfocada: degradado sin centro), "sharp" (centro nítido
// y resplandor) o "dust" (disco grande y difuso).
const LAYER_SPECS = [
  { count: 16, size: [1, 1.8], max: [0.3, 0.55], duration: [3.5, 7], look: "soft" },
  { count: 9, size: [2.5, 3.5], max: [0.7, 0.9], duration: [2.5, 5], look: "sharp" },
  { count: 5, size: [5.5, 7], max: [1, 1], duration: [2.2, 4.5], look: "sharp", rays: true },
  { count: 4, size: [50, 110], max: [0.22, 0.38], duration: [7, 12], look: "dust" },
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
        look: spec.look,
        left: between(4, 96),
        top: between(4, 94),
        size: between(...spec.size),
        max: between(...spec.max),
        color: id % 3 === 1 ? "var(--stars-2)" : "var(--stars-1)",
        duration,
        delay: -between(0, duration),
        rays: spec.rays ? { size: between(20, 28), duration: rays, delay: -between(0, rays) } : null,
      };
    })
  );
}

// Lugar de salida de la fugaz: arriba y hacia la derecha, para que cruce
// la parte alta de la pantalla bajando hacia la izquierda.
const makeShot = () => ({ left: between(45, 95), top: between(5, 35), angle: between(145, 158) });

const layerStyle = (depth) => ({
  position: "absolute",
  inset: `-${Math.ceil(depth) + 8}px`,
  willChange: "transform",
});

function starLook(s) {
  if (s.look === "soft") {
    return { background: `radial-gradient(circle, ${s.color} 0%, transparent 70%)` };
  }
  if (s.look === "dust") {
    return { background: `radial-gradient(circle, ${s.color} 0%, transparent 68%)` };
  }
  return {
    background: s.color,
    boxShadow: `0 0 ${(s.size * 1.6).toFixed(1)}px ${(s.size * 0.35).toFixed(1)}px ${s.color}`,
  };
}

function Star({ s, playState }) {
  // Las desenfocadas se dibujan más grandes que su tamaño (el degradado
  // se apaga hacia el borde), así se ven difusas y no más chicas.
  const box = s.look === "soft" ? s.size * 2.6 : s.size;
  return (
    <span
      style={{
        position: "absolute",
        left: `${s.left}%`,
        top: `${s.top}%`,
        width: `${box.toFixed(1)}px`,
        height: `${box.toFixed(1)}px`,
        marginLeft: `${(-box / 2).toFixed(1)}px`,
        marginTop: `${(-box / 2).toFixed(1)}px`,
      }}
    >
      <span
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          ...starLook(s),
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

function ShootingStar({ shot, onCycle, playState }) {
  return (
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
        onAnimationIteration={onCycle}
        style={{
          position: "absolute",
          top: "-6px",
          left: 0,
          width: "176px",
          height: "12px",
          // Cabeza blanca brillante con un halo, adelante (a la derecha), y
          // cola de 3 px que se desvanece hacia atrás.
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
  const dustRef = useRef(null);
  const refs = [farRef, midRef, nearRef, dustRef];
  useTiltParallax(refs, DEPTHS, tiltOn && !paused && !reduced);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {layers.map((stars, i) => (
        <div key={i} ref={refs[i]} style={layerStyle(DEPTHS[i])}>
          {i === FAR && <div style={{ position: "absolute", inset: 0, background: "var(--nebula)" }} />}
          {stars.map((s) => (
            <Star key={s.id} s={s} playState={playState} />
          ))}
          {i === MID && <ShootingStar shot={shot} onCycle={() => setShot(makeShot())} playState={playState} />}
        </div>
      ))}
    </div>
  );
}
