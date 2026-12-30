import React from "react";
import Avatar, { AVATAR_SIZES } from "./Avatar";
import { useAllUsers } from "./Mentions";
import { readIdentity } from "./identityStyles";
import { symbolImage, reactionImage, avatarDetail, DETAIL_BOX } from "./identityArt";

/*
  IdentityArt (punto 150): los dibujos de identityArt.js puestos en pantalla.
  - IdentitySymbol: el símbolo de like de una identidad. `muted`: apagado
    (todavía no reaccionaste).
  - ReactionArt: una reacción. "like" es el símbolo de quien reaccionó.
  - IdentityAvatar: la foto de perfil (Avatar.jsx, mismas props) con el
    detalle de la identidad asomando. Publicaciones, comentarios y la lista
    de reacciones; en el resto de la app la foto sigue sola.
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

const symbolOf = (identity) => {
  const { figure, flag } = readIdentity(identity);
  return symbolImage(figure, flag);
};

const artOf = (type, identity) => reactionImage(type) || symbolOf(identity);

export function IdentitySymbol({ identity, size = 30, muted = false }) {
  const look = muted ? { filter: "grayscale(1)", opacity: 0.72 } : null;
  return <span style={{ ...artStyle(symbolOf(identity), `${size}px`), ...look }} aria-hidden="true" />;
}

export function ReactionArt({ type, identity, size = 30 }) {
  return <span style={artStyle(artOf(type, identity), `${size}px`)} aria-hidden="true" />;
}

const layerStyle = (image) => ({
  ...artStyle(image, DETAIL_BOX.size),
  position: "absolute",
  left: DETAIL_BOX.left,
  top: DETAIL_BOX.top,
});

export function IdentityAvatar({ shadow, ...avatarProps }) {
  const { figure, flag } = readIdentity(avatarProps.identity);
  const { back, front, pin } = avatarDetail(figure, flag);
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
  return (
    <span style={{ display: "block", ...wrapStyle }}>
      {back && <span style={layerStyle(back)} aria-hidden="true" />}
      {shadow && !avatarProps.momentRing && (
        <span style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: shadow }} aria-hidden="true" />
      )}
      <Avatar {...avatarProps} />
      {front && <span style={layerStyle(front)} aria-hidden="true" />}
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
      const identity = type === "like" ? allUsers.find((u) => u.uid === uid)?.identity : "";
      const image = artOf(type, identity);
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
