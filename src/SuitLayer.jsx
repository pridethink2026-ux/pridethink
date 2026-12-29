import React, { useEffect, useRef, useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between } from "./useAmbientMotion";
import { DEPTH_LAYER_STYLE, useDepthLayers } from "./deviceTilt";
import { useAmbientPaused } from "./ambientPause";
import {
  CLOTH,
  DEW_PRIDE,
  DEW_SILVER,
  GATE,
  GATE_BOX,
  GLEAM,
  H,
  JEWEL,
  ROSE,
  SATIN,
  W,
} from "./suitArt";

/*
  SuitLayer (punto 146)
  ---------------------
  Fondo de Classic (clave "elegante", bgFx: "suit" en themes.js), "Gala de
  medianoche": un smoking negro con adornos góticos. La monta App.js
  (ThemeBackgroundFx), en un archivo aparte que se baja solo con Classic
  puesto. Los dibujos están en suitArt.js.

  De atrás hacia adelante: satén de las solapas, el brillo que se desliza
  por él, el paño (con el hueco de las solapas), humo de atrás, la reja,
  el humo de adelante, y el broche y la rosa. Encima de todo, un velo
  oscuro: suave en el Muro, que tiene tarjetas, y fuerte (`calm`)
  donde el texto va directo sobre el fondo.

  - `animated`: el interruptor "Efectos de fondo". Apagado, o con "reducir
    movimiento", queda el traje quieto y sin humo (los otros temas no
    dibujan nada; este sí, porque el traje es el fondo del tema).
  - En pausa con la app oculta y con una conversación o un Momento abierto
    (ambientPause.js).
  - Humo: 4 formas dibujadas de antemano (src/assets/humo), cada una en 5
    momentos que se van relevando mientras el hilo sube, gira y se
    deshace. Siempre hay 2 o 3 hilos a la vista. Las imágenes se bajan
    solo con Classic puesto y los efectos encendidos, después de la primera
    pantalla; van en /static/, así que quedan guardadas en el teléfono.
  - Solo transform y opacity; nada de blur en vivo ni backdrop-filter.
*/

// Parallax (deviceTilt.js): píxeles que se corre cada capa.
const DEPTHS = [4, 2, 3, 12, 7];
const [SUIT, SMOKE_BACK, GATE_DEPTH, SMOKE_FRONT, ORNAMENTS] = [0, 1, 2, 3, 4];

const VEIL = { wall: 0.2, calm: 0.76 };

// En pantallas anchas el traje no se estira: ocupa el centro y los lados
// se funden con el paño.
const STAGE_WIDTH = "min(100%, 125vh)";
// Medida de los adornos: 1 px en un teléfono, más en una pantalla alta.
const U = "max(1px, 0.134vh)";
const u = (px) => `calc(${px} * ${U})`;
const pct = (part, total) => `${((part / total) * 100).toFixed(2)}%`;

// Un poco más grande que la pantalla, para que el parallax no muestre el
// borde.
const fullLayer = {
  position: "absolute",
  inset: "-14px",
  backgroundSize: "100% 100%",
  backgroundRepeat: "no-repeat",
};

// ---- Humo ----
const smokeFiles = require.context("./assets/humo", false, /\.webp$/);
const SMOKE = [1, 2, 3, 4].map((shape) => [..."abcde"].map((step) => smokeFiles(`./humo-${shape}${step}.webp`)));
const SMOKE_DELAY_MS = 1200;
const SMOKE_RETRY_MS = 20000;
// Las imágenes ya listas; se guardan acá para que al volver a Classic
// salgan al instante.
let smokeImages = null;

async function loadSmoke() {
  const images = await Promise.all(
    SMOKE.flat().map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    })
  );
  smokeImages = images;
}

function useSmokeReady(wanted) {
  const [ready, setReady] = useState(() => smokeImages !== null);
  useEffect(() => {
    if (!wanted || ready) return undefined;
    let cancelled = false;
    let timer;
    const attempt = () => {
      loadSmoke().then(
        () => !cancelled && setReady(true),
        // Sin internet: el traje se ve igual y se vuelve a probar.
        () => {
          if (!cancelled) timer = setTimeout(attempt, SMOKE_RETRY_MS);
        }
      );
    };
    timer = setTimeout(attempt, SMOKE_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wanted, ready]);
  return ready;
}

// Un hilo nuevo. `memory` recuerda los dos últimos dibujos, el lado y la
// capa, para que no se repitan. `ends`: segundos que les quedan a los otros
// hilos; la duración se elige para que nunca terminen dos juntos.
let wispId = 0;
function makeWisp(memory, from, ends) {
  let duration = 20;
  let best = -1;
  for (let i = 0; i < 14; i += 1) {
    const candidate = between(17, 25);
    const gap = Math.min(9, ...ends.map((e) => Math.abs(candidate - from - e)));
    if (gap > best) {
      best = gap;
      duration = candidate;
    }
  }
  const options = [0, 1, 2, 3].filter((k) => !memory.last.includes(k));
  const shape = options[Math.floor(Math.random() * options.length)];
  memory.last = [...memory.last, shape].slice(-2);
  memory.left = !memory.left;
  memory.front = !memory.front;
  // El de atrás sube por el centro, detrás de la reja; los de adelante, por
  // los costados.
  const center = !memory.front || Math.random() < 0.1;
  const x = center ? between(142, 232) : memory.left ? between(16, 62) : between(326, 372);
  const side = memory.left ? 1 : -1;
  const lean = (center ? 0 : side) * between(-1, 5);
  wispId += 1;
  return {
    id: wispId,
    shape,
    from,
    duration,
    front: memory.front,
    left: pct(x, W),
    max: between(0.85, 1),
    turn0: lean - 3,
    turn1: lean + between(2, 7) * side,
    drift: between(-16, 16),
    scaleX: between(0.55, 0.86) * (Math.random() < 0.5 ? -1 : 1),
    scaleY: between(0.84, 1.02),
  };
}

function useWisps() {
  const memory = useRef({ last: [], left: false, front: false });
  const nodes = useRef(new Map());
  const [wisps, setWisps] = useState(() => {
    // Los primeros tres empiezan a distintas alturas.
    const list = [];
    [13, 7, 1.5].forEach((from) => {
      list.push(
        makeWisp(
          memory.current,
          from,
          list.map((v) => v.duration - v.from)
        )
      );
    });
    return list;
  });
  const respawn = (id) => {
    const ends = wisps
      .filter((v) => v.id !== id)
      .map((v) => {
        // currentTime no cuenta lo adelantado con animation-delay (from).
        const animation = nodes.current.get(v.id)?.getAnimations?.()[0];
        return v.duration - v.from - (animation?.currentTime || 0) / 1000;
      });
    const next = makeWisp(memory.current, 0, ends);
    setWisps((list) => list.map((v) => (v.id === id ? next : v)));
  };
  const setNode = (id) => (el) => {
    if (el) nodes.current.set(id, el);
    else nodes.current.delete(id);
  };
  return [wisps, respawn, setNode];
}

function Wisp({ v, playState, onDone, nodeRef }) {
  return (
    <div
      ref={nodeRef}
      onAnimationEnd={(e) => e.target === e.currentTarget && onDone()}
      style={{
        position: "absolute",
        bottom: 0,
        left: v.left,
        width: u(260),
        height: u(760),
        marginLeft: u(-130),
        transformOrigin: "50% 100%",
        opacity: 0,
        "--pt-wisp-max": v.max.toFixed(2),
        "--pt-wisp-turn0": `${v.turn0.toFixed(1)}deg`,
        "--pt-wisp-turn1": `${v.turn1.toFixed(1)}deg`,
        "--pt-wisp-drift": `${v.drift.toFixed(0)}px`,
        willChange: "transform, opacity",
        animation: `pt-wisp-rise ${v.duration.toFixed(1)}s linear ${-v.from}s both`,
        animationPlayState: playState,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformOrigin: "50% 100%",
          transform: `scale(${v.scaleX.toFixed(2)}, ${v.scaleY.toFixed(2)})`,
        }}
      >
        {SMOKE[v.shape].map((src, i) => (
          <span
            key={src}
            style={{
              position: "absolute",
              inset: 0,
              backgroundImage: `url(${src})`,
              backgroundSize: "100% 100%",
              opacity: 0,
              willChange: "transform, opacity",
              animation: `pt-wisp-puff ${(v.duration / 3).toFixed(2)}s linear ${((i * v.duration) / 6 - v.from).toFixed(
                2
              )}s both`,
              animationPlayState: playState,
            }}
          />
        ))}
      </div>
    </div>
  );
}

// El humo en dos capas; lo de `children` (la reja) va entre las dos.
function Smoke({ layers, playState, children }) {
  const [wisps, respawn, setNode] = useWisps();
  const draw = (front) =>
    wisps
      .filter((v) => v.front === front)
      .map((v) => (
        <Wisp key={v.id} v={v} playState={playState} nodeRef={setNode(v.id)} onDone={() => respawn(v.id)} />
      ));
  return (
    <>
      <div ref={layers[SMOKE_BACK]} style={DEPTH_LAYER_STYLE}>
        {draw(false)}
      </div>
      {children}
      <div ref={layers[SMOKE_FRONT]} style={DEPTH_LAYER_STYLE}>
        {draw(true)}
      </div>
    </>
  );
}

// ---- Piezas del traje ----
// El brillo de una solapa; la otra es la misma, en espejo y a otro ritmo.
function LapelGleam({ mirrored, duration, delay, playState }) {
  return (
    <div style={{ position: "absolute", inset: "0 -14px", transform: mirrored ? "scaleX(-1)" : undefined }}>
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "50%",
          height: u(440),
          backgroundImage: GLEAM,
          backgroundSize: "100% 100%",
          willChange: "transform",
          animation: `pt-lapel-gleam ${duration}s cubic-bezier(0.4, 0.1, 0.6, 0.9) ${delay}s infinite`,
          animationPlayState: playState,
        }}
      />
    </div>
  );
}

// Un adorno centrado en un punto del lienzo del traje, sin deformarse.
const ornament = (image, x, y, width, height) => ({
  position: "absolute",
  left: pct(x, W),
  top: pct(y, H),
  width: u(width),
  height: u(height),
  marginLeft: u(-width / 2),
  marginTop: u(-height / 2),
  backgroundImage: image,
  backgroundSize: "100% 100%",
});
const DEW_SECONDS = 18;
const dewStyle = (image) => ({
  position: "absolute",
  inset: 0,
  backgroundImage: image,
  backgroundSize: "100% 100%",
});

function Gate({ layerRef }) {
  return (
    <div ref={layerRef} style={DEPTH_LAYER_STYLE}>
      <div
        style={{
          position: "absolute",
          left: pct(GATE_BOX.x, W),
          top: pct(GATE_BOX.y, H),
          width: pct(GATE_BOX.w, W),
          height: pct(GATE_BOX.h, H),
          backgroundImage: GATE,
          backgroundSize: "100% 100%",
        }}
      />
    </div>
  );
}

const sideFade = (side) => ({
  position: "absolute",
  top: 0,
  bottom: 0,
  // Desde el borde de la pantalla hasta un poco adentro del traje; en un
  // teléfono no llega a verse (ancho 0).
  [side]: 0,
  width: "calc(max(0px, 100vw - 125vh) / 2 * 1.5)",
  background: `linear-gradient(${side === "left" ? "90deg" : "270deg"}, var(--bg) 60%, transparent)`,
});

export default function SuitLayer({ animated, calm }) {
  const { reduced, paused: hidden } = useAmbientMotion();
  const covered = useAmbientPaused();
  const paused = hidden || covered;
  const moving = animated && !reduced;
  const layers = useDepthLayers(DEPTHS, moving && !paused);
  const smokeReady = useSmokeReady(moving && !paused);
  const playState = paused ? "paused" : "running";
  const gate = <Gate layerRef={layers[GATE_DEPTH]} />;

  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: "50%",
          width: STAGE_WIDTH,
          transform: "translateX(-50%)",
        }}
      >
        <div ref={layers[SUIT]} style={DEPTH_LAYER_STYLE}>
          <div style={{ ...fullLayer, backgroundImage: SATIN }} />
          {moving && (
            <>
              <LapelGleam duration={13} delay={-4} playState={playState} />
              <LapelGleam mirrored duration={17} delay={-9} playState={playState} />
            </>
          )}
          <div style={{ ...fullLayer, backgroundImage: CLOTH }} />
        </div>
        {moving && smokeReady ? (
          <Smoke layers={layers} playState={playState}>
            {gate}
          </Smoke>
        ) : (
          gate
        )}
        <div ref={layers[ORNAMENTS]} style={DEPTH_LAYER_STYLE}>
          <div style={ornament(JEWEL, 296, 288, 150, 84)} />
          <div style={ornament(ROSE, 334, 232, 78, 101)}>
            <div style={{ position: "absolute", left: "60%", top: "43%", width: "18%", height: "17%" }}>
              <span style={dewStyle(DEW_SILVER)} />
              {moving &&
                DEW_PRIDE.map((image, i) => (
                  <span
                    key={image}
                    style={{
                      ...dewStyle(image),
                      opacity: 0,
                      willChange: "opacity",
                      animation: `pt-dew-hue ${DEW_SECONDS}s linear ${i * 3 - 17}s infinite`,
                      animationPlayState: playState,
                    }}
                  />
                ))}
            </div>
          </div>
        </div>
      </div>
      <div style={sideFade("left")} />
      <div style={sideFade("right")} />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "var(--bg)",
          opacity: calm ? VEIL.calm : VEIL.wall,
          transition: "opacity 0.3s ease",
        }}
      />
    </div>
  );
}
