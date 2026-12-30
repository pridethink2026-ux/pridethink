import { useCallback, useEffect, useRef, useState } from "react";
import { db } from "./firebase";
import { fetchProductPage } from "./productPages";

/*
  useProductPages — punto 151, Tienda parte 1G
  --------------------------------------------
  La lista por páginas de productos de tienda publicados (productPages.js).
  Devuelve { items, status, loadMore, retry }:
    status "loading" (pidiendo una página), "ready" (hay más por pedir),
    "end" (ya no hay más), "error" (falló; retry() vuelve a pedir la
    misma página).
  `words`: palabras a buscar (parseSearchQuery de productPages.js); con
  búsqueda una página puede traer menos de 24 (o ninguno) y aun así haber
  más: el final de la lista sigue pidiendo solo.
  Al cambiar el filtro (categoría, tienda o búsqueda) empieza de cero; si llega tarde
  la respuesta de un filtro anterior, se ignora. Nunca agrega dos veces el
  mismo producto.
  `enabled` en false: no pide nada (interruptor apagado).
*/

export function useProductPages({ shopId = null, category = null, words = null, hiddenShopIds = null, enabled = true } = {}) {
  // Las palabras y las tiendas ocultas (1F-1) como texto, para no empezar
  // de cero en cada render. Ocultar o mostrar una tienda empieza de cero.
  const wordsKey = (words || []).join(" ");
  const hiddenKey = [...(hiddenShopIds || [])].sort().join(" ");
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState(enabled ? "loading" : "end");
  const cursorRef = useRef(null);
  const busyRef = useRef(false);
  const tokenRef = useRef(0);

  const load = useCallback(
    async (token) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setStatus("loading");
      try {
        const page = await fetchProductPage(db, {
          shopId,
          category,
          words: wordsKey ? wordsKey.split(" ") : [],
          hiddenShopIds: hiddenKey ? hiddenKey.split(" ") : [],
          cursor: cursorRef.current,
        });
        if (token !== tokenRef.current) return; // cambió el filtro mientras tanto
        cursorRef.current = page.cursor;
        setItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...page.items.filter((p) => !seen.has(p.id))];
        });
        setStatus(page.hasMore ? "ready" : "end");
      } catch (err) {
        if (token !== tokenRef.current) return;
        console.error("tienda: no se pudo cargar la lista", err.code || err.message);
        setStatus("error");
      } finally {
        if (token === tokenRef.current) busyRef.current = false;
      }
    },
    [shopId, category, wordsKey, hiddenKey]
  );

  useEffect(() => {
    tokenRef.current += 1;
    const token = tokenRef.current;
    cursorRef.current = null;
    busyRef.current = false;
    setItems([]);
    if (!enabled) {
      setStatus("end");
      return;
    }
    load(token);
  }, [enabled, load]);

  const loadMore = useCallback(() => {
    if (!enabled || status !== "ready") return;
    load(tokenRef.current);
  }, [enabled, status, load]);

  const retry = useCallback(() => {
    if (!enabled || status !== "error") return;
    load(tokenRef.current);
  }, [enabled, status, load]);

  return { items, status, loadMore, retry };
}
