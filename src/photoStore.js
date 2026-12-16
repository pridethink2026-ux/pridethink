import { useEffect, useState } from "react";
import { fetchImageCopy, shrinkImage } from "./imageCopy";

/*
  photoStore.js (punto 116, 2026-12-13)
  -------------------------------------
  Fotos guardadas EN EL TELÉFONO (IndexedDB) para que salgan al instante,
  sin internet, la próxima vez que se ven. Una "caja" por uso, cada una con
  su propia base y sus límites (createPhotoStore):
    - chatImages.js: fotos del chat (base "pt-chat-images", 40 MB, 720 px).
    - wallImages.js: fotos del Muro y de la Tienda ("pt-wall-images",
      150 MB, sin achicar).
    - momentMedia.js (punto 121): fotos de los Momentos
      ("pt-moment-images") y sus canciones ("pt-moment-music"), que se
      precargan antes de abrirlos con ensure(); peek() y pending() dicen
      al instante si ya están.
  Las fotos de perfil van aparte (avatarImages.js), porque se leen todas
  enteras al abrir la app.

  Reglas comunes (pedido de Rorby):
  - Solo las de la cuenta con la sesión iniciada: clave
    "{tu uid}|{grupo}|{id}" (grupo: la conversación, el post o el producto;
    id: el mensaje o la dirección de la foto). Se guarda solo una foto que
    ya se vio (al terminar de cargarla de internet).
  - Se borran solas las que llevan maxUnseenMs sin verse (cada vez que se
    ve una se anota la fecha, como mucho una vez al día; se revisa al abrir
    la app).
  - Límite de espacio (maxBytes): al pasarlo se borran primero las vistas
    hace más tiempo.
  - clear(): borra la base entera (al cerrar sesión, AuthProfile.jsx).
  - deleteGroup / keepOnly: borran las de un grupo (todas, o las que ya no
    están entre sus fotos actuales).

  Dos almacenes: "meta" (clave → { key, url, size, seenAt }), que se lee
  entero al abrir la app (preload, Root.jsx) para saber al instante qué foto
  está guardada, y "blobs" (clave → imagen), que se lee de a una al mostrarla.
  La copia se baja con fetchImageCopy (imageCopy.js: CORS del bucket, sin la
  caché del navegador). Si IndexedDB no está o falla, todo sigue como antes
  (de internet).
*/

const DAY_MS = 24 * 60 * 60 * 1000;

// Una foto en pantalla (chat, Muro, Tienda). Si está guardada en el
// teléfono sale de ahí, sin internet: mientras se lee (milisegundos)
// "reading" es true y se muestra el lugar reservado con el brillo de carga,
// sin empezar a bajarla. Si no está (o no se pudo leer), "src" es la
// dirección de internet de siempre y "onLoaded" (para cuando termina de
// cargar) la guarda para la próxima vez.
export function useSavedPhoto(store, acc, group, id, url) {
  const [local, setLocal] = useState(() => ({
    url,
    state: store.has(acc, group, id, url) ? "reading" : "none",
    src: null,
  }));
  // Otra foto en el mismo lugar: se decide de nuevo.
  if (local.url !== url) {
    setLocal({ url, state: store.has(acc, group, id, url) ? "reading" : "none", src: null });
  }

  useEffect(() => {
    if (local.state !== "reading") return undefined;
    let cancelled = false;
    store.load(acc, group, id).then((src) => {
      if (!cancelled) setLocal((prev) => (prev.url === url ? { url, state: src ? "ready" : "none", src } : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [local.state, store, acc, group, id, url]);

  const fromPhone = local.state === "ready";
  return {
    reading: local.state === "reading",
    src: fromPhone ? local.src : url,
    onLoaded: fromPhone ? undefined : () => store.save(acc, group, id, url),
  };
}

export function createPhotoStore({ dbName, maxBytes, maxUnseenMs = 30 * DAY_MS, side = null, quality = 0.85, openMax = 150, label }) {
  let dbPromise = null;
  let account = null;
  let index = new Map(); // clave → { key, url, size, seenAt }
  let preloadPromise = null;
  const open = new Map(); // clave → URL de objeto (ya abiertas en esta sesión)
  const saving = new Set();
  const ensuring = new Map(); // clave → promesa de ensure() en curso
  let queue = Promise.resolve();

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("sin IndexedDB"));
        return;
      }
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("meta");
        req.result.createObjectStore("blobs");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
    return dbPromise;
  }

  // work(meta, blobs) dentro de una transacción; devuelve el .result de lo
  // que work devuelva (un pedido) al terminar.
  function run(mode, work) {
    return openDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(["meta", "blobs"], mode);
          const req = work(tx.objectStore("meta"), tx.objectStore("blobs"));
          tx.oncomplete = () => resolve(req && "result" in req ? req.result : undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    );
  }

  const keyOf = (acc, group, id) => `${acc}|${group}|${id}`;
  const range = (prefix) => IDBKeyRange.bound(prefix, `${prefix}￿`);

  function forgetKeys(keys) {
    keys.forEach((key) => {
      index.delete(key);
      const src = open.get(key);
      if (src) {
        URL.revokeObjectURL(src);
        open.delete(key);
      }
    });
  }

  function deleteKeys(keys) {
    if (keys.length === 0) return Promise.resolve();
    forgetKeys(keys);
    return run("readwrite", (meta, blobs) =>
      keys.forEach((key) => {
        meta.delete(key);
        blobs.delete(key);
      })
    ).catch(() => {});
  }

  function enforceLimit() {
    let total = 0;
    index.forEach((m) => (total += m.size || 0));
    if (total <= maxBytes) return Promise.resolve();
    const oldest = [...index.entries()].sort((a, b) => a[1].seenAt - b[1].seenAt);
    const remove = [];
    for (const [key, m] of oldest) {
      if (total <= maxBytes) break;
      total -= m.size || 0;
      remove.push(key);
    }
    return deleteKeys(remove);
  }

  function touch(key) {
    const m = index.get(key);
    if (!m || Date.now() - m.seenAt < DAY_MS) return;
    m.seenAt = Date.now();
    run("readwrite", (meta) => meta.put(m, key)).catch(() => {});
  }

  function remember(key, src) {
    open.set(key, src);
    // No se revoca la que sale: puede seguir en pantalla.
    if (open.size > openMax) open.delete(open.keys().next().value);
  }

  const api = {
    // Al abrir la app (Root.jsx): qué fotos hay guardadas de esta cuenta,
    // y borra las vencidas. Nunca falla.
    preload(acc) {
      if (!acc) return Promise.resolve();
      if (account === acc && preloadPromise) return preloadPromise;
      account = acc;
      index = new Map();
      preloadPromise = run("readonly", (meta) => meta.getAll(range(`${acc}|`)))
        .then((values) => {
          if (account !== acc) return null;
          const now = Date.now();
          const expired = [];
          (values || []).forEach((m) => {
            if (!m || !m.key) return;
            if (now - (m.seenAt || 0) > maxUnseenMs) expired.push(m.key);
            else index.set(m.key, m);
          });
          return deleteKeys(expired).then(enforceLimit);
        })
        .catch((err) => console.warn(`${label}: no se pudieron leer las guardadas`, err && err.name));
      return preloadPromise;
    },

    // ¿Está guardada esta foto (y es la misma dirección)? Al instante.
    has(acc, group, id, url) {
      if (!acc || acc !== account) return false;
      const m = index.get(keyOf(acc, group, id));
      return !!m && m.url === url;
    },

    // La imagen guardada (URL de objeto) o null si no se pudo leer.
    async load(acc, group, id) {
      const key = keyOf(acc, group, id);
      if (open.has(key)) {
        touch(key);
        return open.get(key);
      }
      try {
        const blob = await run("readonly", (meta, blobs) => blobs.get(key));
        if (!blob || account !== acc) return null;
        const src = URL.createObjectURL(blob);
        remember(key, src);
        touch(key);
        return src;
      } catch {
        return null;
      }
    },

    // --- Punto 121 (Momentos al instante, momentMedia.js) ---

    // La URL de objeto si ya se abrió en esta sesión (y es la misma
    // dirección): al instante, sin esperar. Si no, null.
    peek(acc, group, id, url) {
      if (!api.has(acc, group, id, url)) return null;
      return open.get(keyOf(acc, group, id)) || null;
    },

    // ¿Se está bajando ahora con ensure()?
    pending(acc, group, id) {
      return ensuring.has(keyOf(acc, group, id));
    },

    // La guardada, o la baja de internet, la guarda y la devuelve (URL de
    // objeto). Sirve para precargar antes de mostrar. null si falla la
    // descarga; si falla solo IndexedDB, la devuelve igual (sin guardar).
    // Un solo pedido por clave a la vez.
    ensure(acc, group, id, url) {
      if (!acc || !group || !id || !url) return Promise.resolve(null);
      const key = keyOf(acc, group, id);
      if (ensuring.has(key)) return ensuring.get(key);
      const promise = (async () => {
        await api.preload(acc);
        if (account !== acc) return null;
        if (api.has(acc, group, id, url)) {
          const src = await api.load(acc, group, id);
          if (src) return src;
        }
        const copy = await fetchImageCopy(url);
        const blob = side ? await shrinkImage(copy, side, quality) : copy;
        if (account !== acc) return null;
        const m = { key, url, size: blob.size, seenAt: Date.now() };
        try {
          await run("readwrite", (meta, blobs) => {
            meta.put(m, key);
            blobs.put(blob, key);
          });
          if (account === acc) {
            index.set(key, m);
            enforceLimit();
          }
        } catch (err) {
          console.warn(`${label}: no se pudo guardar`, err && err.name);
        }
        const src = URL.createObjectURL(blob);
        remember(key, src);
        return src;
      })()
        .catch((err) => {
          console.warn(`${label}: no se pudo bajar`, err && (err.name || err.message));
          return null;
        })
        .finally(() => ensuring.delete(key));
      ensuring.set(key, promise);
      return promise;
    },

    // Guarda una foto que se acaba de ver (en segundo plano, de a una). La
    // que está en pantalla no cambia.
    save(acc, group, id, url) {
      if (!acc || acc !== account || !group || !id || !url) return;
      const key = keyOf(acc, group, id);
      const known = index.get(key);
      if ((known && known.url === url) || saving.has(key)) return;
      saving.add(key);
      queue = queue
        .then(async () => {
          const copy = await fetchImageCopy(url);
          const blob = side ? await shrinkImage(copy, side, quality) : copy;
          if (account !== acc) return;
          const m = { key, url, size: blob.size, seenAt: Date.now() };
          await run("readwrite", (meta, blobs) => {
            meta.put(m, key);
            blobs.put(blob, key);
          });
          if (account !== acc) return;
          index.set(key, m);
          await enforceLimit();
        })
        .catch((err) => console.warn(`${label}: no se pudo guardar`, err && (err.name || err.message)))
        .finally(() => saving.delete(key));
    },

    // Borra todas las de un grupo (por ejemplo, una conversación eliminada).
    deleteGroup(acc, group) {
      if (!acc || !group) return Promise.resolve();
      const prefix = `${acc}|${group}|`;
      forgetKeys([...index.keys()].filter((key) => key.startsWith(prefix)));
      return run("readwrite", (meta, blobs) => {
        meta.delete(range(prefix));
        blobs.delete(range(prefix));
      }).catch(() => {});
    },

    // Borra las de un grupo que ya no están entre sus fotos actuales
    // ("ids"): una foto que el autor cambió o quitó.
    keepOnly(acc, group, ids) {
      if (!acc || acc !== account || !group) return;
      const prefix = `${acc}|${group}|`;
      const keep = new Set((ids || []).map((id) => keyOf(acc, group, id)));
      const stale = [...index.keys()].filter((key) => key.startsWith(prefix) && !keep.has(key));
      if (stale.length > 0) deleteKeys(stale);
    },

    // Al cerrar sesión: borra la base entera (de todas las cuentas). Con
    // tope de tiempo, para no trabar la salida.
    async clear() {
      account = null;
      index = new Map();
      preloadPromise = null;
      open.forEach((src) => URL.revokeObjectURL(src));
      open.clear();
      const pending = dbPromise;
      dbPromise = null;
      try {
        const db = pending ? await pending.catch(() => null) : null;
        if (db) db.close();
      } catch {
        // ya estaba cerrada
      }
      if (typeof indexedDB === "undefined") return;
      await Promise.race([
        new Promise((resolve) => {
          const req = indexedDB.deleteDatabase(dbName);
          req.onsuccess = req.onerror = req.onblocked = () => resolve();
        }),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    },
  };
  return api;
}
