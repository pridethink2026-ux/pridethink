import { initializeApp } from "firebase/app";
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
} from "firebase/firestore";
import { startAppCheck } from "./appCheck";

const firebaseConfig = {
  apiKey: "AIzaSyCDondNdyUJqqERZkxa0XkNsr132Vs0j4Q",
  authDomain: "pridethink-prototipo.firebaseapp.com",
  projectId: "pridethink-prototipo",
  storageBucket: "pridethink-prototipo.firebasestorage.app",
  messagingSenderId: "796269545095",
  appId: "1:796269545095:web:660430210bb2701e391a22",
};

// Exportada para firebaseStorage.js.
export const app = initializeApp(firebaseConfig);

// Antes de auth y db, para que sus peticiones lleven el token.
startAppCheck(app);

// initializeAuth en vez de getAuth: misma persistencia que getAuth (la
// sesión guardada sigue valiendo), pero sin popupRedirectResolver, que al
// cargar la página baja el iframe /__/auth/iframe de firebaseapp.com. Solo
// hace falta para iniciar sesión con ventana emergente o redirección
// (Google, etc.); la app usa solo correo y contraseña. Si algún día se
// agrega, pasar browserPopupRedirectResolver a la llamada que lo use.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});

// Punto 114 (paso 4): caché local de Firestore guardada en el teléfono
// (IndexedDB). Al abrir la app, el Chat, el Muro y el resto muestran al
// instante lo último que se vio y después se ponen al día con el servidor
// (antes la caché era solo en memoria y todo se volvía a pedir al reabrir).
// persistentMultipleTabManager: varias pestañas comparten la misma caché.
// Si el navegador no deja usar IndexedDB (algunos modos privados), Firebase
// sigue solo con la caché en memoria, como antes.
// OJO: un snapshot puede llegar primero de la caché (metadata.fromCache),
// con datos viejos o incompletos. Lo que decide algo con el primer valor
// ("no existe", "no hay más páginas") tiene que esperar al servidor, como
// ya hacen Root.jsx, ThemeContext.jsx, feedPosts.js y Chat.jsx.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

// Al cerrar sesión se borra la caché del teléfono (mensajes, posts y
// perfiles de esa cuenta), para que quien use el teléfono después no los
// encuentre ahí. Firestore queda apagado: después hay que recargar la
// página. Si falla (por ejemplo, otra pestaña de la app abierta), la caché
// queda como estaba, pero no impide cerrar la sesión.
export async function clearLocalData() {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (err) {
    console.error("firebase: no se pudo borrar la caché local", err.code || err);
  }
}
