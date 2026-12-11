import React, { useEffect, useRef, useState } from "react";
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

  La fugaz (--shooting-star): cabeza blanca con halo y cola que se
  desvanece (@keyframes pt-shooting-star, una vez por fugaz). Impredecible
  (2026-12-10, Rorby: antes salía siempre del mismo lugar y en el mismo
  sentido): cada una sale de un punto al azar de un borde y cruza hacia un
  punto al azar del medio (makeShot), con su largo de cola (110-230 px),
  velocidad (0,9-1,9 s), recorrido y brillo. Un reloj de JavaScript las
  lanza cada 8-30 s al azar y a veces (~12 %) lanza dos casi juntas; cada
  una se desmonta al terminar.

  Lo mismo que la nieve (useAmbientMotion.js): detrás del contenido, sin
  toques, en pausa con la app oculta y sin montar con "reducir
  movimiento". Solo transform y opacity.
*/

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

// Una fugaz: sale de un punto al azar de un borde (arriba, izquierda o
// derecha; arriba más seguido) y cruza hacia un punto al azar del medio de
// la pantalla, así cambian el lugar, el sentido y el ángulo cada vez.
// También cambian el largo de la cola, la velocidad, el recorrido y el
// brillo. `delay` sirve para la segunda de un par.
let shotId = 0;
function makeShot(from) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  let x;
  let y;
  if (from) {
    // Segunda de un par: sale cerca de la primera, casi en paralelo.
    x = from.x + between(-70, 70);
    y = from.y + between(-50, 50);
  } else {
    const edge = Math.random();
    if (edge < 0.5) {
      x = between(0, w);
      y = between(-10, h * 0.08);
    } else if (edge < 0.75) {
      x = between(-10, w * 0.06);
      y = between(0, h * 0.6);
    } else {
      x = between(w * 0.94, w + 10);
      y = between(0, h * 0.6);
    }
  }
  const tx = between(w * 0.15, w * 0.85);
  const ty = between(h * 0.3, h * 0.85);
  let angle = (Math.atan2(ty - y, tx - x) * 180) / Math.PI;
  if (from) angle = from.angle + between(-7, 7);
  const tail = between(110, 230);
  shotId += 1;
  return {
    id: shotId,
    x,
    y,
    angle,
    tail,
    dist: between(0.35, 0.6) * Math.hypot(w, h) + tail * 0.5,
    duration: between(0.9, 1.9),
    max: between(0.6, 1),
    head: between(1.4, 2.4),
    delay: from ? between(0.15, 0.6) : 0,
  };
}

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

function ShootingStar({ shot, offset, onDone, playState }) {
  const head = shot.head;
  return (
    <span
      style={{
        position: "absolute",
        left: `${(shot.x + offset).toFixed(0)}px`,
        top: `${(shot.y + offset).toFixed(0)}px`,
        width: 0,
        height: 0,
        transform: `rotate(${shot.angle.toFixed(1)}deg)`,
      }}
    >
      <span
        onAnimationEnd={onDone}
        style={{
          position: "absolute",
          top: "-6px",
          // La cabeza (a la derecha) arranca en el punto de salida.
          left: `${(-shot.tail).toFixed(0)}px`,
          width: `${shot.tail.toFixed(0)}px`,
          height: "12px",
          // Cabeza blanca brillante con un halo, adelante (a la derecha), y
          // cola que se desvanece hacia atrás.
          background:
            `radial-gradient(circle at calc(100% - 6px) 50%, #ffffff 0 ${head.toFixed(1)}px, var(--shooting-star) ${(head + 0.7).toFixed(1)}px, transparent ${(head * 3).toFixed(1)}px), ` +
            `linear-gradient(90deg, transparent 0%, var(--stars-2) 60%, var(--shooting-star) 96%, transparent 100%) center / 100% ${(head * 1.4).toFixed(1)}px no-repeat`,
          opacity: 0,
          "--pt-shot-max": shot.max.toFixed(2),
          "--pt-shot-dist": `${shot.dist.toFixed(0)}px`,
          transformOrigin: "100% 50%",
          willChange: "transform, opacity",
          animation: `pt-shooting-star ${shot.duration.toFixed(2)}s cubic-bezier(0.3, 0.2, 0.6, 1) ${shot.delay.toFixed(2)}s both`,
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
  const [shots, setShots] = useState([]);
  const farRef = useRef(null);
  const midRef = useRef(null);
  const nearRef = useRef(null);
  const dustRef = useRef(null);
  const refs = [farRef, midRef, nearRef, dustRef];
  useTiltParallax(refs, DEPTHS, tiltOn && !paused && !reduced);
  const playState = paused ? "paused" : "running";

  // Reloj de las fugaces: solo con la app a la vista. La primera sale a los
  // 3-8 s; después, cada 8-30 s al azar, y una vez de cada ~8 salen dos casi
  // juntas. Al volver a la vista empieza otra espera.
  useEffect(() => {
    if (reduced || paused) return undefined;
    let timer = setTimeout(function fire() {
      const first = makeShot();
      const pair = Math.random() < 0.12 ? [first, makeShot(first)] : [first];
      setShots((list) => [...list, ...pair]);
      timer = setTimeout(fire, between(8, 30) * 1000);
    }, between(3, 8) * 1000);
    return () => clearTimeout(timer);
  }, [reduced, paused]);
  const removeShot = (id) => setShots((list) => list.filter((s) => s.id !== id));
  const midOffset = Math.ceil(DEPTHS[MID]) + 8;

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {layers.map((stars, i) => (
        <div key={i} ref={refs[i]} style={layerStyle(DEPTHS[i])}>
          {i === FAR && <div style={{ position: "absolute", inset: 0, background: "var(--nebula)" }} />}
          {stars.map((s) => (
            <Star key={s.id} s={s} playState={playState} />
          ))}
          {i === MID &&
            shots.map((shot) => (
              <ShootingStar
                key={shot.id}
                shot={shot}
                offset={midOffset}
                onDone={() => removeShot(shot.id)}
                playState={playState}
              />
            ))}
        </div>
      ))}
    </div>
  );
}
