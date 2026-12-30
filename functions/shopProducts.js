/*
  shopProducts.js — punto 151, Tienda parte 1C (lado servidor)
  ------------------------------------------------------------
  Al borrar un producto DE TIENDA (products/{productId} con "shopId"),
  desde la app o la consola, se borran sus fotos:
  shopImages/{shopId}/{productId}/. La app ya las borra al borrar
  (src/shopProducts.js, deleteShopProduct); esto cubre una app que se
  cerró justo después, o un borrado desde la consola. Los productos de
  antes (productImages/{uid}/...) no se tocan.

  ESCRITA, SIN PUBLICAR (2026-12-30): se publica junto con el deploy de
  funciones pendiente, coordinando Rorby y Ernesto (ver CONTEXTO.md).
*/

const { getStorage } = require("firebase-admin/storage");
const { onDocumentDeleted } = require("firebase-functions/v2/firestore");
const logger = require("firebase-functions/logger");

const SHOP_IMAGES_ROOT = "shopImages/";
const ID = /^[A-Za-z0-9]{20}$/;

exports.cleanupDeletedShopProductImages = onDocumentDeleted("products/{productId}", async (event) => {
  const product = event.data && event.data.data();
  const shopId = product && product.shopId;
  const productId = event.params.productId;
  // Solo productos de tienda, y con ids como los de Firestore (así el
  // prefijo nunca puede salirse de la carpeta de ese producto).
  if (typeof shopId !== "string" || !ID.test(shopId) || !ID.test(productId)) return;
  try {
    await getStorage()
      .bucket()
      .deleteFiles({ prefix: `${SHOP_IMAGES_ROOT}${shopId}/${productId}/`, force: true });
    logger.info("limpieza: fotos del producto de tienda borradas", { shopId, productId });
  } catch (err) {
    logger.warn("limpieza: no se pudo borrar", { what: "fotos de tienda", productId, err: String(err) });
  }
});
