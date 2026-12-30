import React, { useEffect, useMemo, useRef, useState } from "react";
import { buttonStyle, useViewport } from "./ImageEditor";
import { useLanguage } from "./LanguageContext";
import { MOMENT_DURATION_MS } from "./moments";
import { MUSIC_STYLES, localized, maxStartSec, tracksOfStyle, useMusicLibrary } from "./musicLibrary";
import { isSoundMuted } from "./sound";

/*
  MomentMusicStep
  ---------------
  Tercer paso al publicar un Momento (punto 79, commit B), después de
  MomentTextEditor: música de fondo opcional y el botón "Publicar". Se
  carga en su propio archivo (lazy, MomentsStrip.jsx), y la biblioteca
  (musicLibrary.js: Musopen + catálogo CC BY) recién al tocar "Agregar
  música".

  Tres vistas en el mismo overlay:
  - "main": la foto, la pista elegida (o "🎵 Agregar música"), Cancelar y
    Publicar.
  - "list": botones de estilo arriba (punto 119: "Todas" o uno solo) y las
    pistas agrupadas por estilo; ▶ escucha la canción y tocar la fila la
    elige.
  - "trim": el tramo de MOMENT_DURATION_MS (17 s) dentro de la canción:
    barra de 0 a maxStartSec(pista) (43 en las de Musopen, que duran 60)
    en segundos enteros; al soltarla suena ese tramo. "Usar este tramo"
    vuelve a "main".

  Una sola pista suena a la vez (un solo <audio>, preload none). Respeta
  "Silenciar sonidos" del perfil: con los sonidos silenciados no suena y
  lo avisa (se puede elegir igual). Al publicar, cancelar o cerrar, se
  detiene.

  La música NUNCA se mezcla en la foto: onPublish recibe { trackId,
  startSec } (o null) y el momento guarda solo eso.

  Props: `blob` (la foto ya con el texto), `initialMusic` ({ track,
  startSec } ya elegida, desde "Usar esta canción" del visor; opcional),
  `publishing`, `onPublish(music)`, `onCancel()`. Fondo negro fijo como
  los otros pasos (ImageEditor, MomentTextEditor); botones y tarjetas con
  las variables del tema.

  Modo video (punto 133): con `video` = { segmentSec } (la duración del
  video recortado, en segundos enteros hacia arriba) y `blob` = un cuadro
  del video:
  - el tramo dura segmentSec y solo se ofrecen pistas que duren al menos
    eso (firestore.rules, musicaDeVideoValida), salvo los sonidos de
    naturaleza, que se repiten hasta cubrir el video (punto 142);
  - "Sonido original: Sí / No" y, con música y sonido original, el volumen
    de la música (alta, media o baja: un archivo por volumen, en iPhone no
    se puede cambiar por código; las de Musopen tienen uno solo);
  - la casilla obligatoria "Este video lo grabé yo o tengo permiso para
    usarlo" (sin marcarla no se publica);
  - onPublish(music, { originalMuted, rightsConfirmed }), con music.level.
  - `initialMusic` (desde "Usar esta canción", punto 144) también vale en
    modo video: el tramo se ajusta al largo del video.
  Sin `video` todo queda igual que antes.
*/

const SEGMENT_SEC = MOMENT_DURATION_MS / 1000;
const LEVELS = ["alta", "media", "baja"];
const CONTROLS_HEIGHT = 260; // alto aproximado de los controles en "main", en px

const formatTime = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.92)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "safe center",
    gap: "12px",
    padding: "16px",
    zIndex: 60,
    boxSizing: "border-box",
    overflowY: "auto",
  },
  image: (w, h) => ({ width: `${w}px`, height: `${h}px`, objectFit: "contain", display: "block", flexShrink: 0 }),
  panel: { width: "100%", maxWidth: "520px", display: "flex", flexDirection: "column", gap: "10px" },
  row: { display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "center", alignItems: "center" },
  heading: { margin: 0, color: "#fff", fontFamily: "var(--font-display)", fontSize: "17px", fontWeight: 700, textAlign: "center" },
  hint: { margin: 0, color: "rgba(255,255,255,0.7)", fontFamily: "var(--font-body)", fontSize: "12px", textAlign: "center" },
  sendLimitNotice: { margin: 0, color: "#fff", fontFamily: "var(--font-body)", fontSize: "13px", fontWeight: 600, textAlign: "center" },
  notice: {
    margin: 0,
    padding: "8px 12px",
    borderRadius: "10px",
    background: "var(--accent2-soft)",
    border: "1px solid var(--accent2-soft-border)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "12px",
    textAlign: "center",
  },
  chosen: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "10px 14px",
    borderRadius: "14px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
  },
  chosenText: { flex: 1, minWidth: 0 },
  trackTitle: { margin: 0, fontSize: "14px", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  trackMeta: { margin: "2px 0 0", fontSize: "12px", color: "var(--text-muted)" },
  list: {
    width: "100%",
    maxWidth: "520px",
    maxHeight: "60vh",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  moodTitle: {
    margin: "10px 0 2px",
    color: "rgba(255,255,255,0.75)",
    fontFamily: "var(--font-display)",
    fontSize: "12px",
    fontWeight: 700,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
  },
  trackRow: (hover) => ({
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 12px",
    borderRadius: "14px",
    background: hover ? "var(--surface-alt)" : "var(--surface)",
    border: "1px solid var(--border)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    cursor: "pointer",
    textAlign: "left",
    width: "100%",
    boxSizing: "border-box",
  }),
  playBtn: (playing, hover) => ({
    flexShrink: 0,
    width: "36px",
    height: "36px",
    borderRadius: "50%",
    border: "1px solid var(--border)",
    background: playing ? "var(--gradient-primary)" : hover ? "var(--accent-soft)" : "var(--surface-alt)",
    color: playing ? "var(--on-primary)" : "var(--text)",
    fontSize: "13px",
    cursor: "pointer",
  }),
  chips: { display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center", width: "100%", maxWidth: "520px" },
  chip: (active, hover) => ({
    padding: "6px 12px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: active ? "var(--gradient-primary)" : hover ? "var(--surface-alt)" : "var(--surface)",
    color: active ? "var(--on-primary)" : "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  slider: { width: "100%", accentColor: "var(--accent)" },
  rangeLabel: { margin: 0, color: "#fff", fontFamily: "var(--font-body)", fontSize: "14px", textAlign: "center" },
  link: { background: "none", border: "none", padding: 0, color: "var(--accent)", fontWeight: 600, cursor: "pointer" },
  // Modo video (punto 133).
  optionLabel: { margin: 0, color: "#fff", fontFamily: "var(--font-body)", fontSize: "13px", fontWeight: 600 },
  rights: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    color: "#fff",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    lineHeight: 1.4,
    cursor: "pointer",
    textAlign: "left",
  },
  checkbox: { width: "18px", height: "18px", margin: "1px 0 0", flexShrink: 0, accentColor: "var(--accent)" },
};

function TrackRow({ track, language, playing, onPlay, onPick, t }) {
  const [hover, setHover] = useState(null);
  const title = localized(track.title, language);
  return (
    <div
      role="button"
      tabIndex={0}
      style={styles.trackRow(hover === "row")}
      onClick={() => onPick(track)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick(track);
        }
      }}
      onMouseEnter={() => setHover("row")}
      onMouseLeave={() => setHover(null)}
      aria-label={t("momentMusic.pick", { title })}
    >
      <button
        type="button"
        style={styles.playBtn(playing, hover === "play")}
        onClick={(e) => {
          e.stopPropagation();
          onPlay(track);
        }}
        onMouseEnter={() => setHover("play")}
        onMouseLeave={() => setHover("row")}
        aria-label={playing ? t("musicCredits.stop") : t("musicCredits.listen", { title })}
        aria-pressed={playing}
      >
        {playing ? "■" : "▶"}
      </button>
      <div style={{ minWidth: 0 }}>
        <p style={styles.trackTitle}>{title}</p>
        <p style={styles.trackMeta}>
          {localized(track.author, language)}
          {track.mood ? ` · ${t(`music.mood.${track.mood}`)}` : ""}
          {track.kind ? ` · ${t(`music.kind.${track.kind}`)}` : ""}
        </p>
      </div>
    </div>
  );
}

export default function MomentMusicStep({
  blob,
  initialMusic = null,
  publishing = false,
  onPublish,
  onCancel,
  video = null,
  // Punto 107, parte 5A (opcional): aviso del límite de envío, encima de
  // los botones; la foto y la canción elegida siguen aquí.
  notice = null,
}) {
  const { t, language } = useLanguage();
  const viewport = useViewport();
  // Duración del tramo: 17 s en una foto, la del video en modo video.
  const segmentSec = video ? video.segmentSec : SEGMENT_SEC;
  const [originalSound, setOriginalSound] = useState(true); // solo video
  const [level, setLevel] = useState("media"); // solo video, con sonido original
  const [rightsConfirmed, setRightsConfirmed] = useState(false); // solo video
  // En video, solo pistas en las que entra el tramo entero, salvo los
  // sonidos de naturaleza (track.loop, punto 142): se repiten hasta cubrir
  // el video (firestore.rules lo permite solo para ese estilo).
  const fits = (track) => !video || track.loop || Math.floor(track.duration) >= segmentSec;
  const [view, setView] = useState("main"); // "main" | "list" | "trim"
  const [wantLibrary, setWantLibrary] = useState(false);
  // { track, startSec } elegida. La de "Usar esta canción" (punto 144) se
  // ajusta al tramo: con video, si el tramo se pasa del final se corre hacia
  // atrás, y si la canción no alcanza para el video se empieza sin música
  // (las reglas la rechazarían).
  const [music, setMusic] = useState(() =>
    initialMusic && fits(initialMusic.track)
      ? {
          track: initialMusic.track,
          startSec: Math.min(Math.max(0, initialMusic.startSec || 0), maxStartSec(initialMusic.track, segmentSec)),
        }
      : null
  );
  const [draft, setDraft] = useState(null); // { track, startSec } en "trim"
  const [playing, setPlaying] = useState(null); // "track:{id}" | "segment"
  const [styleFilter, setStyleFilter] = useState(null); // null = todas
  const [mutedNotice, setMutedNotice] = useState(false);
  const [hovered, setHovered] = useState(null);
  const audioRef = useRef(null);
  const endAtRef = useRef(null); // segundo en que se corta la vista previa

  // Sin cuadro (un video del que no se pudo sacar uno): sin imagen arriba.
  const imageUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(
    () => () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    },
    [imageUrl]
  );

  const hoverProps = (key) => ({
    onMouseEnter: () => setHovered(key),
    onMouseLeave: () => setHovered(null),
  });

  // Punto 142: la vista previa de un tramo con repetición se corta por
  // tiempo (con loop, currentTime vuelve a empezar y nunca llega al final).
  const loopStopRef = useRef(null);
  const clearLoopStop = () => {
    if (loopStopRef.current) clearTimeout(loopStopRef.current);
    loopStopRef.current = null;
  };

  const stop = () => {
    if (audioRef.current) audioRef.current.pause();
    endAtRef.current = null;
    clearLoopStop();
    setPlaying(null);
  };

  // Al cerrar el paso (publicar o cancelar), que no siga sonando.
  useEffect(
    () => () => {
      if (audioRef.current) audioRef.current.pause();
      clearLoopStop();
    },
    []
  );

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key !== "Escape" || publishing) return;
      if (view === "main") onCancel();
      else {
        stop();
        setView(view === "trim" ? "list" : "main");
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  });

  const getAudio = () => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "none";
      audio.addEventListener("timeupdate", () => {
        if (endAtRef.current != null && audio.currentTime >= endAtRef.current) {
          audio.pause();
          endAtRef.current = null;
          setPlaying(null);
        }
      });
      audio.addEventListener("ended", () => {
        endAtRef.current = null;
        setPlaying(null);
      });
      audioRef.current = audio;
    }
    return audioRef.current;
  };

  // Hay que llamarla dentro del toque (iOS solo deja reproducir así). El
  // salto a `from` se aplica cuando el audio ya sabe su duración.
  const play = (track, from, seconds, key) => {
    stop();
    if (isSoundMuted()) {
      setMutedNotice(true);
      return;
    }
    setMutedNotice(false);
    const audio = getAudio();
    const url = new URL(track.file, window.location.origin).href;
    if (audio.src !== url) audio.src = url;
    if (audio.readyState >= 1) audio.currentTime = from;
    else audio.addEventListener("loadedmetadata", () => (audio.currentTime = from), { once: true });
    // Punto 142: un sonido de naturaleza más corto que el tramo se repite
    // (como en el visor y en el video descargado) y se corta a los `seconds`.
    const repeat = !!(seconds && track.loop && from + seconds > track.duration);
    audio.loop = repeat;
    endAtRef.current = seconds && !repeat ? from + seconds : null;
    if (repeat) {
      loopStopRef.current = setTimeout(() => {
        audio.pause();
        loopStopRef.current = null;
        setPlaying(null);
      }, seconds * 1000);
    }
    setPlaying(key);
    audio.play().catch((err) => {
      console.error("No se pudo reproducir la vista previa:", err);
      endAtRef.current = null;
      clearLoopStop();
      setPlaying(null);
    });
  };

  const toggleTrack = (track) => {
    const key = `track:${track.id}`;
    if (playing === key) stop();
    else play(track, 0, null, key);
  };

  const openList = () => {
    setWantLibrary(true);
    setView("list");
  };

  const pickTrack = (track) => {
    const kept = music && music.track.id === track.id ? music.startSec : 0;
    const startSec = Math.min(kept, maxStartSec(track, segmentSec));
    setDraft({ track, startSec });
    stop();
    setView("trim");
  };

  const playSegment = () => {
    if (draft) play(draft.track, draft.startSec, segmentSec, "segment");
  };

  // La ficha se pide recién al abrir la lista o cambiar la pista.
  const { library, error, retry } = useMusicLibrary(wantLibrary);

  // En video hay más controles (sonido original, volumen, casilla).
  const maxImageH = Math.max(160, viewport.h - CONTROLS_HEIGHT - (video ? 150 : 0) - 32);
  const maxImageW = Math.min(viewport.w - 32, 520);

  if (view === "list") {
    return (
      <div style={styles.overlay} role="dialog" aria-modal="true" aria-label={t("momentMusic.pickTitle")}>
        <p style={styles.heading}>{t("momentMusic.pickTitle")}</p>
        {mutedNotice && <p style={styles.notice}>{t("momentMusic.mutedNotice")}</p>}
        {error && (
          <p style={styles.hint}>
            {t("musicCredits.loadError")}{" "}
            <button type="button" style={styles.link} onClick={retry}>
              {t("musicCredits.retry")}
            </button>
          </p>
        )}
        {!library && !error && <p style={styles.hint}>{t("common.loading")}</p>}
        {library && (
          <div style={styles.chips} role="group" aria-label={t("momentMusic.styleFilter")}>
            {[null, ...MUSIC_STYLES.filter((s) => tracksOfStyle(library, s).filter(fits).length > 0)].map((style) => {
              const key = `chip:${style || "all"}`;
              return (
                <button
                  key={key}
                  type="button"
                  style={styles.chip(styleFilter === style, hovered === key)}
                  aria-pressed={styleFilter === style}
                  onClick={() => setStyleFilter(style)}
                  {...hoverProps(key)}
                >
                  {style ? t(`music.style.${style}`) : t("momentMusic.allStyles")}
                </button>
              );
            })}
          </div>
        )}
        {library && (
          <div style={styles.list}>
            {MUSIC_STYLES.filter((s) => !styleFilter || s === styleFilter).map((style) => {
              const tracks = tracksOfStyle(library, style).filter(fits);
              if (tracks.length === 0) return null;
              return (
                <React.Fragment key={style}>
                  <p style={styles.moodTitle}>{t(`music.style.${style}`)}</p>
                  {tracks.map((track) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      language={language}
                      playing={playing === `track:${track.id}`}
                      onPlay={toggleTrack}
                      onPick={pickTrack}
                      t={t}
                    />
                  ))}
                </React.Fragment>
              );
            })}
          </div>
        )}
        <div style={styles.row}>
          <button
            type="button"
            style={buttonStyle({ hovered: hovered === "back" })}
            onClick={() => {
              stop();
              setView("main");
            }}
            {...hoverProps("back")}
          >
            {t("momentMusic.back")}
          </button>
        </div>
      </div>
    );
  }

  if (view === "trim" && draft) {
    const title = localized(draft.track.title, language);
    return (
      <div style={styles.overlay} role="dialog" aria-modal="true" aria-label={t("momentMusic.trimTitle")}>
        <div style={styles.panel}>
          <p style={styles.heading}>
            {video ? t("momentMusic.trimTitleVideo", { n: segmentSec }) : t("momentMusic.trimTitle")}
          </p>
          <div style={styles.chosen}>
            <div style={styles.chosenText}>
              <p style={styles.trackTitle}>{title}</p>
              <p style={styles.trackMeta}>{localized(draft.track.author, language)}</p>
            </div>
          </div>
          <p style={styles.rangeLabel}>
            {t("momentMusic.range", {
              from: formatTime(draft.startSec),
              to: formatTime(draft.startSec + segmentSec),
            })}
          </p>
          <input
            type="range"
            style={styles.slider}
            min={0}
            max={maxStartSec(draft.track, segmentSec)}
            step={1}
            value={draft.startSec}
            aria-label={t("momentMusic.startLabel")}
            aria-valuetext={t("momentMusic.range", {
              from: formatTime(draft.startSec),
              to: formatTime(draft.startSec + segmentSec),
            })}
            onChange={(e) => {
              if (playing) stop();
              setDraft({ ...draft, startSec: Number(e.target.value) });
            }}
            onPointerUp={playSegment}
            onKeyUp={(e) => {
              if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") playSegment();
            }}
          />
          <p style={styles.hint}>{t("momentMusic.trimHint")}</p>
          {mutedNotice && <p style={styles.notice}>{t("momentMusic.mutedNotice")}</p>}
          <div style={styles.row}>
            <button
              type="button"
              style={buttonStyle({ hovered: hovered === "listen", active: playing === "segment" })}
              onClick={() => (playing === "segment" ? stop() : playSegment())}
              {...hoverProps("listen")}
            >
              {playing === "segment" ? t("musicCredits.stop") : t("momentMusic.listen")}
            </button>
          </div>
          <div style={styles.row}>
            <button
              type="button"
              style={buttonStyle({ hovered: hovered === "other" })}
              onClick={() => {
                stop();
                setView("list");
              }}
              {...hoverProps("other")}
            >
              {t("momentMusic.otherTrack")}
            </button>
            <button
              type="button"
              style={buttonStyle({ hovered: hovered === "use", primary: true })}
              onClick={() => {
                stop();
                setMusic(draft);
                setView("main");
              }}
              {...hoverProps("use")}
            >
              {t("momentMusic.useSegment")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.overlay} role="dialog" aria-modal="true" aria-label={t("momentMusic.title")}>
      {imageUrl && <img src={imageUrl} alt="" style={styles.image(maxImageW, maxImageH)} />}
      <div style={styles.panel}>
        {music ? (
          <div style={styles.chosen}>
            <span aria-hidden="true">♪</span>
            <div style={styles.chosenText}>
              <p style={styles.trackTitle}>
                {localized(music.track.title, language)} · {localized(music.track.author, language)}
              </p>
              <p style={styles.trackMeta}>
                {t("momentMusic.range", {
                  from: formatTime(music.startSec),
                  to: formatTime(music.startSec + segmentSec),
                })}
              </p>
            </div>
          </div>
        ) : (
          <p style={styles.hint}>{t("momentMusic.optionalHint")}</p>
        )}
        <div style={styles.row}>
          {music ? (
            <>
              <button
                type="button"
                style={buttonStyle({ hovered: hovered === "change", disabled: publishing })}
                disabled={publishing}
                onClick={() => {
                  setDraft(music);
                  setWantLibrary(true);
                  setView("trim");
                }}
                {...hoverProps("change")}
              >
                {t("momentMusic.change")}
              </button>
              <button
                type="button"
                style={buttonStyle({ hovered: hovered === "remove", disabled: publishing })}
                disabled={publishing}
                onClick={() => setMusic(null)}
                {...hoverProps("remove")}
              >
                {t("momentMusic.remove")}
              </button>
            </>
          ) : (
            <button
              type="button"
              style={buttonStyle({ hovered: hovered === "add", disabled: publishing })}
              disabled={publishing}
              onClick={openList}
              {...hoverProps("add")}
            >
              {t("momentMusic.add")}
            </button>
          )}
        </div>
        {video && (
          <>
            <div style={styles.row} role="group" aria-label={t("momentMusic.originalSound")}>
              <p style={styles.optionLabel}>{t("momentMusic.originalSound")}</p>
              {[true, false].map((on) => {
                const key = `orig:${on}`;
                return (
                  <button
                    key={key}
                    type="button"
                    style={styles.chip(originalSound === on, hovered === key)}
                    aria-pressed={originalSound === on}
                    disabled={publishing}
                    onClick={() => setOriginalSound(on)}
                    {...hoverProps(key)}
                  >
                    {on ? t("momentMusic.yes") : t("momentMusic.no")}
                  </button>
                );
              })}
            </div>
            {music && originalSound && music.track.files && (
              <div style={styles.row} role="group" aria-label={t("momentMusic.musicVolume")}>
                <p style={styles.optionLabel}>{t("momentMusic.musicVolume")}</p>
                {LEVELS.map((lv) => {
                  const key = `level:${lv}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      style={styles.chip(level === lv, hovered === key)}
                      aria-pressed={level === lv}
                      disabled={publishing}
                      onClick={() => setLevel(lv)}
                      {...hoverProps(key)}
                    >
                      {t(`momentMusic.level.${lv}`)}
                    </button>
                  );
                })}
              </div>
            )}
            <label style={styles.rights}>
              <input
                type="checkbox"
                style={styles.checkbox}
                checked={rightsConfirmed}
                disabled={publishing}
                onChange={(e) => setRightsConfirmed(e.target.checked)}
              />
              <span>{t("momentMusic.rightsConfirm")}</span>
            </label>
          </>
        )}
        {notice && (
          <p style={styles.sendLimitNotice} role="alert">
            {notice}
          </p>
        )}
        <div style={styles.row}>
          <button
            type="button"
            style={buttonStyle({ hovered: hovered === "cancel", disabled: publishing })}
            disabled={publishing}
            onClick={onCancel}
            {...hoverProps("cancel")}
          >
            {t("editor.cancel")}
          </button>
          <button
            type="button"
            style={buttonStyle({
              hovered: hovered === "publish",
              primary: true,
              disabled: publishing || (video && !rightsConfirmed),
            })}
            disabled={publishing || (video && !rightsConfirmed)}
            onClick={() => {
              stop();
              if (!video) {
                onPublish(music ? { trackId: music.track.id, startSec: music.startSec } : null);
                return;
              }
              // Video (punto 133): sin sonido original la música va a volumen
              // alto; con sonido original, el volumen elegido (si la pista
              // tiene varios archivos).
              const chosenLevel = !originalSound ? "alta" : music && music.track.files ? level : null;
              onPublish(
                music
                  ? {
                      trackId: music.track.id,
                      startSec: music.startSec,
                      ...(chosenLevel ? { level: chosenLevel } : {}),
                    }
                  : null,
                { originalMuted: !originalSound, rightsConfirmed }
              );
            }}
            {...hoverProps("publish")}
          >
            {publishing ? t("moments.publishing") : t("momentText.publish")}
          </button>
        </div>
      </div>
    </div>
  );
}

