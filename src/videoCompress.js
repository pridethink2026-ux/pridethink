/*
  videoCompress.js — punto 101 (videos en el Muro), parte 2.

  Prepara en el teléfono el video de un post ANTES de subirlo: lo pasa a
  MP4 H.264 de 720p como máximo, a unos 2 Mbps, con el índice al principio
  del archivo ("fast start", para que empiece a sonar sin bajarlo entero),
  y saca una miniatura JPEG. Así un video de 90 s pesa ~15-24 MB en lugar
  de 100-450 MB, y uno HEVC de iPhone (.mov) se puede ver en Android y PC.

  Usa la librería Mediabunny (WebCodecs, el chip de video del teléfono).
  Se carga con import() solo cuando alguien elige un video, para no sumar
  peso a la app de todos los demás.

  Si el teléfono no puede comprimir, falla con un código y NO se sube el
  original (decisión del punto 101): quien llama muestra el aviso.

  AUDIO: si viene en AAC o MP3 (lo normal en la cámara de iPhone y
  Android) se COPIA tal cual, sin recodificar. Ojo: Mediabunny recodifica
  siempre que se le pasa `quality` o `codec` para el audio, aunque ya sea
  AAC, y hay iPhones que no pueden codificar AAC: con eso el audio se
  perdía (prueba del 2026-11-16). Solo si el audio viene en otro formato se
  pasa a AAC; si el teléfono no puede, falla con "audioFailed": un video
  que tenía sonido nunca se publica sin él.

  RECORTE (punto 102): se puede pedir solo un tramo del video
  ({ start, end } en segundos del original). Se recorta en el mismo paso
  de la compresión (opción `trim` de Mediabunny): el video ya se
  recodifica, así que el corte es exacto; el audio copiado puede empezar
  unas milésimas antes (lo que mide un paquete de AAC). El máximo depende
  del destino (`maxSeconds`: 90 s el Muro, 77 s Momentos) y se mide sobre
  el TRAMO, no sobre el video entero: un video largo se puede publicar si
  se elige una parte que entre. Sin tramo, se usa el video entero.

  FILTRO (punto 105, parte 3): con la opción `look` (photoFilters.js) cada
  cuadro pasa por el filtro en la MISMA compresión (`video.process` de
  Mediabunny, que llega con el cuadro ya reducido a 720p y derecho): se
  dibuja en un canvas 2D (sample.draw, funciona en todos los navegadores),
  se filtra con WebGL y se devuelve el canvas WebGL compartido, que
  Mediabunny copia en el acto (new VideoFrame). Sin look, o con un look
  neutro, no hay `process` y la compresión queda idéntica a la de antes.
  Si el teléfono no tiene WebGL, el video sale sin filtro (no falla). Si
  WebGL falla a la mitad, ese cuadro sale sin filtro (se cuenta en
  stats.filterFailures). La miniatura sale del video ya comprimido, así
  que lleva el filtro.

  Uso:
    const job = compressVideo(file, (progress) => ..., {  // progress 0..1
      start, end,            // opcional: el tramo elegido
      maxSeconds,            // opcional: MAX_VIDEO_SECONDS por defecto
      look,                  // opcional: el filtro (punto 105)
    });
    const result = await job.promise;
    job.pause(); job.resume();  // al salir y volver a la app (videoJob.js)
    job.cancel();  // por ejemplo si la persona quita el video a la mitad

  result: { blob, posterBlob, duration, width, height, stats } (duration:
  la del tramo publicado; stats = { seconds, filtered, filterFailures }:
  cuánto tardó la compresión SIN contar las pausas, para medir con
  ?debug=1 cuánto suma el filtro)
  Errores (error.code): "notVideo" | "tooLong" | "unsupported" |
  "audioFailed" | "failed" | "canceled". En "tooLong", error.duration trae
  los segundos del tramo pedido y error.max el máximo.
*/

import { isLookSupported, isNeutralLook, normalizeLook, renderLook } from "./photoFilters";

export const MAX_VIDEO_SECONDS = 90; // Muro (punto 101)
export const MAX_MOMENT_VIDEO_SECONDS = 77; // Momentos (punto 102)
// Un tramo más corto que esto no tiene sentido (y el editor no lo deja).
export const MIN_TRIM_SECONDS = 1;
const DURATION_MARGIN = 0.5; // un video "de 90 s" a veces mide 90,3 s
const MAX_LONG_SIDE = 1280; // 720p: 1280x720 horizontal, 720x1280 vertical
const VIDEO_BITRATE = 2000000;
const AUDIO_BITRATE = 128000;
const POSTER_LONG_SIDE = 720;
const POSTER_QUALITY = 0.8;
// Códecs de audio que se copian sin recodificar: MP4 los admite y se
// reproducen en todos los navegadores.
const COPYABLE_AUDIO = ["aac", "mp3"];
// Margen para alinear el audio copiado con el inicio (ver `copy` abajo).
const AUDIO_SHIFT_TOLERANCE = 0.5;

function videoError(code, extra) {
  const err = new Error(code);
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

// H.264 exige medidas pares.
function even(n) {
  return Math.max(2, Math.round(n / 2) * 2);
}

function fitInside(width, height, maxLongSide) {
  const scale = Math.min(1, maxLongSide / Math.max(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

async function canvasToJpeg(canvas) {
  if (typeof canvas.convertToBlob === "function") {
    return canvas.convertToBlob({ type: "image/jpeg", quality: POSTER_QUALITY });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("noblob"))),
      "image/jpeg",
      POSTER_QUALITY
    );
  });
}

// Miniatura: un cuadro cerca del principio del video YA comprimido (así
// la rotación ya viene aplicada y coincide con lo que se va a ver).
async function makePoster(mb, blob, duration) {
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(blob) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("notrack");
    const size = fitInside(track.displayWidth, track.displayHeight, POSTER_LONG_SIDE);
    const sink = new mb.CanvasSink(track, { width: size.width, height: size.height, fit: "fill" });
    const at = Math.min(0.5, duration / 2);
    const wrapped = (await sink.getCanvas(at)) || (await sink.getCanvas(0));
    if (!wrapped) throw new Error("noframe");
    return await canvasToJpeg(wrapped.canvas);
  } finally {
    input.dispose();
  }
}

// ---------------------------------------------------------------------
// Para el editor de recorte (punto 102, parte 2: VideoTrimmer.jsx)
// ---------------------------------------------------------------------

const THUMB_LONG_SIDE = 160; // miniaturas de la barra
const FRAME_LONG_SIDE = 720; // cuadro grande (si la vista previa no funciona)

/*
  Abre el video elegido para el editor de recorte, SIN comprimir nada:
    const video = await openVideoForTrim(file);
    video.duration, video.width, video.height
    await video.thumbnails(count, (i, url) => ...)  // cuadros repartidos
    const url = await video.frameAt(seconds)       // un cuadro grande
    video.dispose()
  Las miniaturas y los cuadros son URLs de objeto (blob:): quien las pide
  las libera con URL.revokeObjectURL. Salen del archivo con Mediabunny, no
  del <video>: así funcionan aunque el navegador no sepa reproducir el
  archivo (por ejemplo, un .mov HEVC del iPhone en algunos Android).
  Errores (error.code): "unsupported" | "notVideo", igual que compressVideo.
*/
export async function openVideoForTrim(file) {
  if (typeof window.VideoEncoder !== "function" || typeof window.VideoDecoder !== "function") {
    throw videoError("unsupported");
  }
  const mb = await import("mediabunny");
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    input.dispose();
  };
  try {
    let track;
    try {
      track = await input.getPrimaryVideoTrack();
    } catch (e) {
      throw videoError("notVideo");
    }
    if (!track) throw videoError("notVideo");
    if (!(await track.canDecode())) throw videoError("unsupported");
    let duration = await input.getDurationFromMetadata().catch(() => null);
    if (!duration) duration = await input.computeDuration();
    if (!duration || !isFinite(duration)) throw videoError("notVideo");

    const thumbSize = fitInside(track.displayWidth, track.displayHeight, THUMB_LONG_SIDE);
    const frameSize = fitInside(track.displayWidth, track.displayHeight, FRAME_LONG_SIDE);
    const thumbSink = new mb.CanvasSink(track, { ...thumbSize, fit: "fill" });
    const frameSink = new mb.CanvasSink(track, { ...frameSize, fit: "fill" });
    const toUrl = async (wrapped) => (wrapped ? URL.createObjectURL(await canvasToJpeg(wrapped.canvas)) : null);

    return {
      duration,
      width: track.displayWidth,
      height: track.displayHeight,
      // Un cuadro en el medio de cada tramo: más representativo que el
      // primero (que suele ser negro).
      thumbnails: async (count, onThumb) => {
        const step = duration / count;
        const times = Array.from({ length: count }, (_, i) => Math.min(duration - 0.05, step * (i + 0.5)));
        let i = 0;
        for await (const wrapped of thumbSink.canvasesAtTimestamps(times)) {
          if (disposed) return;
          const url = await toUrl(wrapped).catch(() => null);
          if (disposed) {
            if (url) URL.revokeObjectURL(url);
            return;
          }
          onThumb(i, url);
          i += 1;
        }
      },
      frameAt: async (seconds) => {
        if (disposed) return null;
        const at = Math.min(Math.max(0, seconds), Math.max(0, duration - 0.05));
        const wrapped = await frameSink.getCanvas(at);
        return disposed ? null : toUrl(wrapped);
      },
      dispose,
    };
  } catch (err) {
    dispose();
    if (err && err.code) throw err;
    throw videoError("notVideo");
  }
}

// Elige la pista de audio: la primera que se pueda copiar (algunos iPhone
// graban más de una, por ejemplo audio espacial además del estéreo); si
// ninguna, la principal (habrá que recodificarla).
async function pickAudioTrack(input) {
  const tracks = await input.getAudioTracks().catch(() => []);
  if (tracks.length === 0) return null;
  for (const track of tracks) {
    const codec = await track.getCodec().catch(() => null);
    if (COPYABLE_AUDIO.includes(codec)) return { track, copy: true };
  }
  const primary = (await input.getPrimaryAudioTrack().catch(() => null)) || tracks[0];
  return { track: primary, copy: false };
}

// Para ?debug=1 (VideoPicker y MomentVideoStatus): cuánto tardó la
// compresión y si llevaba filtro. Solo diagnóstico, sin traducir.
export function videoStatsText(result) {
  const s = result && result.stats;
  if (!s) return null;
  let text = `debug: compresión ${s.seconds} s de ${Math.round(result.duration)} s de video`;
  text += s.filtered ? " · con filtro" : " · sin filtro";
  if (s.filterFailures) text += ` · ${s.filterFailures} cuadros sin filtro`;
  return text;
}

// El filtro de cada cuadro (punto 105, ver el docstring). `counter`
// junta los cuadros que no se pudieron filtrar.
function makeLookProcess(look, counter) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  return (sample) => {
    if (!ctx) {
      counter.failures += 1;
      return sample;
    }
    const w = sample.displayWidth;
    const h = sample.displayHeight;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    sample.draw(ctx, 0, 0, w, h);
    const filtered = renderLook(canvas, look);
    if (!filtered) {
      counter.failures += 1;
      return sample;
    }
    return filtered;
  };
}

// El tramo pedido, ajustado al video real: { start, end, length, trimmed }.
// "trimmed" es false si es el video entero (entonces no se pasa `trim`).
// Exportada para el editor de recorte (parte 2), que usa el mismo cálculo.
export function resolveTrim(duration, start, end) {
  const total = Math.max(0, duration || 0);
  let s = Number.isFinite(start) ? Math.min(Math.max(0, start), total) : 0;
  let e = Number.isFinite(end) ? Math.min(Math.max(0, end), total) : total;
  if (e - s < MIN_TRIM_SECONDS) {
    // Tramo vacío o al revés: se toma lo mínimo desde el inicio pedido.
    e = Math.min(total, s + MIN_TRIM_SECONDS);
    s = Math.max(0, e - MIN_TRIM_SECONDS);
  }
  const trimmed = s > 0.05 || e < total - 0.05;
  return { start: s, end: e, length: e - s, trimmed };
}

// Punto 133: el mismo video SIN su pista de audio (para un momento al que
// se le quitó el sonido original). El video se copia tal cual, sin
// recodificar, así que tarda menos de un segundo. Lo usa videoJob.js antes
// de subir. Falla con "failed" si no se pudo.
export async function removeAudio(blob) {
  const mb = await import("mediabunny");
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(blob) });
  try {
    const output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
      target: new mb.BufferTarget(),
    });
    const conversion = await mb.Conversion.init({
      input,
      output,
      showWarnings: false,
      audio: { discard: true },
    });
    if (!conversion.isValid) throw videoError("failed");
    await conversion.execute();
    const buffer = output.target.buffer;
    if (!buffer) throw videoError("failed");
    return new Blob([buffer], { type: "video/mp4" });
  } catch (err) {
    if (err && err.code) throw err;
    // eslint-disable-next-line no-console
    console.warn("removeAudio:", err);
    throw videoError("failed");
  } finally {
    input.dispose();
  }
}

export function compressVideo(file, onProgress, options = {}) {
  const maxSeconds = options.maxSeconds || MAX_VIDEO_SECONDS;
  let conversion = null;
  let canceled = false;
  // Pausa (videoJob.js la pide al salir de la app): se pasa a execute()
  // como pauseSignal; para seguir, se vuelve a llamar a execute().
  let paused = false;
  let pauseController = null;
  let wakeUp = null;
  const waitForResume = () =>
    new Promise((resolve) => {
      wakeUp = () => {
        wakeUp = null;
        resolve();
      };
      if (!paused || canceled) wakeUp();
    });

  const run = async () => {
    // Sin WebCodecs no hay nada que hacer (ni siquiera vale la pena bajar
    // la librería).
    if (typeof window.VideoEncoder !== "function" || typeof window.VideoDecoder !== "function") {
      throw videoError("unsupported");
    }

    const mb = await import("mediabunny");
    if (canceled) throw videoError("canceled");

    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    try {
      let videoTrack;
      try {
        videoTrack = await input.getPrimaryVideoTrack();
      } catch (e) {
        throw videoError("notVideo");
      }
      if (!videoTrack) throw videoError("notVideo");
      if (!(await videoTrack.canDecode())) throw videoError("unsupported");

      let duration = await input.getDurationFromMetadata().catch(() => null);
      if (!duration) duration = await input.computeDuration();
      // Se mide el tramo elegido, no el video entero (punto 102).
      const trim = resolveTrim(duration, options.start, options.end);
      if (trim.length > maxSeconds + DURATION_MARGIN) {
        throw videoError("tooLong", { duration: trim.length, max: maxSeconds });
      }

      const size = fitInside(videoTrack.displayWidth, videoTrack.displayHeight, MAX_LONG_SIDE);
      const videoQuality = new mb.Quality({ bitrate: VIDEO_BITRATE });
      const canEncode = await mb.canEncodeVideo("avc", {
        width: size.width,
        height: size.height,
        quality: videoQuality,
      });
      if (!canEncode) throw videoError("unsupported");

      const audio = await pickAudioTrack(input);

      // Filtro (punto 105): solo si cambia algo y el teléfono puede.
      const wantsLook = options.look && !isNeutralLook(options.look);
      const look = wantsLook && isLookSupported() ? normalizeLook(options.look) : null;
      if (wantsLook && !look) {
        // eslint-disable-next-line no-console
        console.warn("compressVideo: sin WebGL, el video sale sin filtro");
      }
      const filterCounter = { failures: 0 };

      const output = new mb.Output({
        format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
        target: new mb.BufferTarget(),
      });

      conversion = await mb.Conversion.init({
        input,
        output,
        showWarnings: false,
        // Solo el tramo elegido (punto 102); sin recorte, el video entero.
        ...(trim.trimmed ? { trim: { start: trim.start, end: trim.end } } : {}),
        // Permite correr el audio copiado hasta medio segundo para que
        // empiece junto con el video (el AAC de la cámara suele traer un
        // pequeño desfase al principio). Sin esto Mediabunny intentaría
        // recodificarlo.
        copy: { shiftTolerance: AUDIO_SHIFT_TOLERANCE },
        // Solo el video principal; cualquier otro se descarta.
        video: (track) =>
          track !== videoTrack
            ? { discard: true }
            : {
                codec: "avc",
                width: size.width,
                height: size.height,
                fit: "fill",
                quality: videoQuality,
                forceTranscode: true,
                // La rotación del iPhone se aplica a los cuadros, no se deja
                // como dato aparte: así se ve derecho en cualquier reproductor.
                allowTransformationMetadata: false,
                // El filtro, cuadro por cuadro, a la misma medida.
                ...(look
                  ? {
                      process: makeLookProcess(look, filterCounter),
                      processedWidth: size.width,
                      processedHeight: size.height,
                    }
                  : {}),
              },
        // Solo la pista elegida. Si se puede copiar, SIN codec ni quality
        // (cualquiera de los dos obliga a recodificar, ver arriba).
        audio: (track) => {
          if (!audio || track !== audio.track) return { discard: true };
          if (audio.copy) return {};
          return { codec: "aac", quality: new mb.Quality({ bitrate: AUDIO_BITRATE }) };
        },
      });
      if (canceled) throw videoError("canceled");
      if (!conversion.isValid) throw videoError("unsupported");
      if (!conversion.utilizedTracks.includes(videoTrack)) throw videoError("unsupported");
      // Un video que tenía sonido nunca se publica sin él.
      if (audio && !conversion.utilizedTracks.includes(audio.track)) {
        throw videoError("audioFailed");
      }

      if (onProgress) {
        conversion.onProgress = (p) => onProgress(Math.min(1, Math.max(0, p)));
      }
      // Corre hasta terminar; si se pausa, espera a resume() y sigue desde
      // donde iba.
      let activeMs = 0; // sin contar las pausas (stats)
      for (;;) {
        pauseController = new AbortController();
        if (paused) pauseController.abort();
        const startedAt = performance.now();
        try {
          await conversion.execute({ pauseSignal: pauseController.signal });
        } finally {
          activeMs += performance.now() - startedAt;
        }
        if (conversion.state === "done") break;
        if (canceled) throw videoError("canceled");
        await waitForResume();
      }

      const buffer = output.target.buffer;
      if (!buffer) throw videoError("failed");
      const blob = new Blob([buffer], { type: "video/mp4" });

      const posterBlob = await makePoster(mb, blob, trim.length);

      return {
        blob,
        posterBlob,
        duration: trim.length,
        width: size.width,
        height: size.height,
        stats: {
          seconds: Math.round(activeMs / 100) / 10,
          filtered: !!look,
          filterFailures: filterCounter.failures,
        },
      };
    } finally {
      input.dispose();
    }
  };

  const promise = run().catch((err) => {
    if (canceled || (err && err.name === "ConversionCanceledError")) throw videoError("canceled");
    if (err && err.code) throw err;
    // Cualquier otro error (memoria, códec que falla a la mitad...).
    // eslint-disable-next-line no-console
    console.warn("compressVideo:", err);
    throw videoError("failed");
  });

  return {
    promise,
    pause: () => {
      paused = true;
      if (pauseController) pauseController.abort();
    },
    resume: () => {
      paused = false;
      if (wakeUp) wakeUp();
    },
    cancel: () => {
      canceled = true;
      if (conversion) conversion.cancel().catch(() => {});
      if (wakeUp) wakeUp();
    },
  };
}
