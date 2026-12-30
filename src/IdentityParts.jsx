import React from "react";
import Avatar, { AVATAR_SIZES } from "./Avatar";
import { useAllUsers } from "./Mentions";
import { readSymbol } from "./identityStyles";
import { symbolImage, reactionImage, avatarDetail, DETAIL_BOX, DETAIL_ORIGIN } from "./identityArt";

/*
  IdentityArt (punto 150): los dibujos de identityArt.js puestos en pantalla.
  - IdentitySymbol: el símbolo de like de una identidad. `muted`: apagado
    (todavía no reaccionaste).
  - ReactionArt: una reacción. "like" es el símbolo de quien reaccionó.
  - IdentityAvatar: la foto de perfil (Avatar.jsx, mismas props) con el
    detalle de la identidad asomando. Publicaciones, comentarios, la lista
    de reacciones y, con `behind` (todo detrás de la foto, sin tapar el aro
    de Momentos), la tira de Momentos y la foto grande del perfil. En el
    resto de la app la foto sigue sola.
  - `symbol` (fase 4): el `symbol` del perfil de esa persona, si escogió uno
    en "Mi símbolo"; vacío o raro, sale de `identity`.
  - ReactionStack: hasta `max` dibujos distintos de quienes reaccionaron.
  Van como fondo de un <span> y no como <img>: así dejar el dedo presionado
  no abre el menú de imagen del teléfono.
*/

const artStyle = (image, size) => ({
  display: "block",
  flexShrink: 0,
  width: size,
  height: size,
  backgroundImage: image,
  backgroundSize: "contain",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
  pointerEvents: "none",
});

const symbolOf = (identity, symbol) => {
  const { figure, flag } = readSymbol(identity, symbol);
  return symbolImage(figure, flag);
};

const artOf = (type, identity, symbol) => reactionImage(type) || symbolOf(identity, symbol);

export function IdentitySymbol({ identity, symbol, size = 30, muted = false }) {
  const look = muted ? { filter: "grayscale(1)", opacity: 0.72 } : null;
  return <span style={{ ...artStyle(symbolOf(identity, symbol), `${size}px`), ...look }} aria-hidden="true" />;
}

export function ReactionArt({ type, identity, symbol, size = 30 }) {
  return <span style={artStyle(artOf(type, identity, symbol), `${size}px`)} aria-hidden="true" />;
}

const layerStyle = (image, fit) => ({
  ...artStyle(image, DETAIL_BOX.size),
  position: "absolute",
  left: DETAIL_BOX.left,
  top: DETAIL_BOX.top,
  ...(fit ? { transform: fit, transformOrigin: DETAIL_ORIGIN } : null),
});

export function IdentityAvatar({ shadow, symbol, behind = false, ...avatarProps }) {
  const { figure, flag } = readSymbol(avatarProps.identity, symbol);
  const { back, front, pin, fit } = avatarDetail(figure, flag, behind);
  const { box } = AVATAR_SIZES[avatarProps.size] || AVATAR_SIZES.md;
  // 1em = el tamaño de la foto. isolation: el detalle de atrás no se mete
  // debajo de lo que haya detrás de la foto.
  const wrapStyle = {
    position: "relative",
    isolation: "isolate",
    flexShrink: 0,
    width: `${box}px`,
    height: `${box}px`,
    fontSize: `${box}px`,
    lineHeight: 1,
  };
  const onTop = (
    <>
      {front && <span style={layerStyle(front, fit)} aria-hidden="true" />}
      {pin && (
        <span
          style={{
            ...artStyle(pin.image, pin.size),
            position: "absolute",
            left: pin.left,
            top: pin.top,
            transform: `rotate(${pin.turn}deg)`,
          }}
          aria-hidden="true"
        />
      )}
    </>
  );
  return (
    <span style={{ display: "block", ...wrapStyle }}>
      {back && <span style={layerStyle(back, fit)} aria-hidden="true" />}
      {behind && onTop}
      {shadow && !avatarProps.momentRing && (
        <span style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: shadow }} aria-hidden="true" />
      )}
      <Avatar {...avatarProps} />
      {!behind && onTop}
    </span>
  );
}

// Con miles de reacciones no hace falta mirarlas todas: con las primeras
// alcanza para encontrar tres dibujos distintos.
const STACK_SCAN = 12;

export function ReactionStack({ reactions, max = 3, size = 26 }) {
  const allUsers = useAllUsers();
  const images = [];
  Object.entries(reactions || {})
    .slice(0, STACK_SCAN)
    .forEach(([uid, type]) => {
      if (images.length >= max) return;
      const person = type === "like" ? allUsers.find((u) => u.uid === uid) : null;
      const image = artOf(type, person?.identity, person?.symbol);
      if (!images.includes(image)) images.push(image);
    });
  return (
    <span style={{ display: "flex", paddingLeft: "7px" }} aria-hidden="true">
      {images.map((image) => (
        <span
          key={image}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            marginLeft: "-7px",
            borderRadius: "50%",
            background: "var(--surface-alt)",
            boxShadow: "0 0 0 2px var(--surface)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span style={artStyle(image, `${Math.round(size * 0.77)}px`)} />
        </span>
      ))}
    </span>
  );
}
