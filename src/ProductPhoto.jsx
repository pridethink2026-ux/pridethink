import React, { useEffect } from "react";
import { auth } from "./firebase";
import { useSavedPhoto } from "./photoStore";
import { productGroup, wallPhotoStore } from "./wallImages";

/*
  ProductPhoto (punto 116, 2026-12-13)
  ------------------------------------
  La foto de un producto de la Tienda (StoreScreen.jsx, ProductDetailScreen.jsx,
  MyStoreScreen.jsx). Si ya se vio en este teléfono sale de ahí al instante
  (wallImages.js, useSavedPhoto en photoStore.js); si no, baja de internet
  y al terminar de cargar se guarda. Mientras se lee del teléfono
  (milisegundos) se ve el lugar con el brillo de carga.
  "allImages" son todas las fotos actuales del producto: las copias de
  fotos que el vendedor cambió o quitó se borran del teléfono.
*/
export default function ProductPhoto({ productId, src, allImages, alt, style, onClick }) {
  const acc = auth.currentUser ? auth.currentUser.uid : null;
  const photo = useSavedPhoto(wallPhotoStore, acc, productGroup(productId), src, src);

  const imagesKey = (allImages || [src]).join("\n");
  useEffect(() => {
    wallPhotoStore.keepOnly(acc, productGroup(productId), imagesKey.split("\n"));
  }, [acc, productId, imagesKey]);

  if (photo.reading) {
    return <div className="pt-skeleton" style={style} onClick={onClick} />;
  }
  return <img src={photo.src} alt={alt} style={style} onClick={onClick} onLoad={photo.onLoaded} />;
}
