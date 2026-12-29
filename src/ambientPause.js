import { useEffect, useSyncExternalStore } from "react";

/*
  ambientPause (punto 146)
  ------------------------
  Aviso de "ahora hay algo que tapa toda la pantalla": una conversación
  abierta en el celular (Chat.jsx) o un Momento (MomentViewer.jsx). El
  fondo de Classic (SuitLayer.jsx) lo escucha y se queda en pausa mientras
  tanto, para no gastar batería detrás de lo que se está viendo.

  usePauseAmbient(active): quien tapa la pantalla. Puede haber varios a la
  vez; el fondo sigue cuando ya no queda ninguno.
  useAmbientPaused(): quien se pausa.
*/

const holders = new Set();
const subscribers = new Set();
const emit = () => subscribers.forEach((fn) => fn());

export function usePauseAmbient(active) {
  useEffect(() => {
    if (!active) return undefined;
    const holder = {};
    holders.add(holder);
    emit();
    return () => {
      holders.delete(holder);
      emit();
    };
  }, [active]);
}

function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}
const getSnapshot = () => holders.size > 0;

export function useAmbientPaused() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
