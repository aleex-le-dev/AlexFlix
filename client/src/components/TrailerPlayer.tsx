import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';

interface Props {
  videoKey: string;
  title: string;
  /** Dans la fiche (ordinateur) : la croix de la fiche ferme déjà la bande-annonce. */
  hideClose?: boolean;
  onClose: () => void;
}

/** États du lecteur YouTube (API IFrame) : -1 non démarré, 0 fini, 1 lecture, 2 pause, 3 chargement, 5 prêt. */
type YtState = -1 | 0 | 1 | 2 | 3 | 5;

/**
 * Bande-annonce « maison » : la vidéo YouTube démarre seule, sans aucun élément YouTube visible
 * (titre, logo, suggestions, barre). Pilotée par l'API postMessage ; nos propres boutons :
 * lecture / pause (toucher n'importe où), son, fermer.
 *  - masquée sous un fond noir tant qu'elle ne tourne pas vraiment (écran de démarrage YouTube) ;
 *  - agrandie de 18 % pour couper les bandeaux ;
 *  - en pause, notre voile recouvre l'écran « Plus de vidéos » de YouTube.
 */
export function TrailerPlayer({ videoKey, title, hideClose = false, onClose }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<YtState>(-1);
  const [visible, setVisible] = useState(false);
  const [muted, setMuted] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  /** Coupé par le repli « autoplay bloqué » : on rend le son dès que la vidéo tourne. */
  const autoMuted = useRef(false);
  const mutedRef = useRef(false);
  const startedRef = useRef(false);
  /** Son refusé par le navigateur (iPhone…) : seul un toucher DANS la vidéo YouTube l'autorise. */
  const [needTap, setNeedTap] = useState(false);
  const needTapRef = useRef(false);
  needTapRef.current = needTap;

  const command = useCallback((func: string, args: unknown[] = []) => {
    frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  }, []);
  const unmuteAndPlay = useCallback(() => {
    command('unMute');
    command('setVolume', [100]);
    command('playVideo');
  }, [command]);

  // Toucher dans la vidéo (l'iframe prend le focus) : le son devient autorisé.
  useEffect(() => {
    if (!needTap) return;
    const onBlur = (): void => {
      if (document.activeElement === frameRef.current) window.setTimeout(unmuteAndPlay, 50);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [needTap, unmuteAndPlay]);

  useEffect(() => {
    let revealTimer = 0;
    const onMessage = (event: MessageEvent): void => {
      if (typeof event.data !== 'string' || !/youtube(-nocookie)?\.com$/.test(new URL(event.origin).hostname)) return;
      let data: { event?: string; info?: { playerState?: YtState; muted?: boolean } };
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      const next = data.info?.playerState;
      if (typeof data.info?.muted === 'boolean') {
        mutedRef.current = data.info.muted;
        setMuted(data.info.muted);
        if (!data.info.muted) setNeedTap(false);
      }
      if (next === undefined) return;
      setState(next);
      if (next === 1) {
        // Toujours : YouTube mémorise volume / muet dans le navigateur (anciennes bandes-annonces muettes) → son à fond.
        if (!startedRef.current || autoMuted.current) {
          startedRef.current = true;
          autoMuted.current = false;
          frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
          frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
          window.setTimeout(() => {
            if (mutedRef.current) setNeedTap(true);
          }, 1200);
        }
        // Le bandeau titre de YouTube s'efface ~2 s après le démarrage : on révèle ensuite.
        window.clearTimeout(revealTimer);
        revealTimer = window.setTimeout(() => setVisible(true), 1800);
      }
      if (next === 0) closeRef.current();
      // Le toucher dans la vidéo l'a mise en pause : on relance avec le son.
      if (next === 2 && needTapRef.current) unmuteAndPlay();
    };
    window.addEventListener('message', onMessage);

    // Abonnement aux événements du lecteur, puis repli en muet seulement si le navigateur bloque vraiment le démarrage
    // (vidéo jamais lancée, pas simplement en chargement) ; le son est rétabli dès qu'elle tourne.
    const listen = window.setInterval(() => {
      frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: videoKey, channel: 'widget' }), '*');
    }, 400);
    const fallback = window.setTimeout(() => {
      setState((current) => {
        if (current === -1 || current === 5) {
          autoMuted.current = true;
          command('mute');
          command('playVideo');
        }
        return current;
      });
    }, 4000);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(listen);
      window.clearTimeout(fallback);
      window.clearTimeout(revealTimer);
    };
  }, [videoKey, command]);

  const playing = state === 1;
  const togglePlay = (): void => command(playing ? 'pauseVideo' : 'playVideo');
  const toggleMute = (): void => {
    if (muted) {
      unmuteAndPlay();
      window.setTimeout(() => {
        if (mutedRef.current) setNeedTap(true);
      }, 800);
    } else command('mute');
    setMuted(!muted);
  };

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      <iframe
        ref={frameRef}
        title={`Bande-annonce ${title}`}
        src={`https://www.youtube-nocookie.com/embed/${videoKey}?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
        allow="autoplay; encrypted-media"
        tabIndex={-1}
        className={`${needTap ? 'pointer-events-auto' : 'pointer-events-none'} absolute left-1/2 top-1/2 aspect-video w-full -translate-x-1/2 -translate-y-1/2 scale-[1.18] border-0 transition-opacity duration-700 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Calque de contrôle : intercepte tous les touchers (rien de YouTube n'est cliquable). */}
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Mettre en pause' : 'Lecture'}
        className={`absolute inset-0 grid place-items-center transition-colors duration-300 ${needTap ? 'pointer-events-none' : ''} ${
          !visible || !playing ? 'bg-black/70' : 'bg-transparent'
        }`}
      >
        {!visible && state !== 2 ? (
          <LoaderCircle className="h-12 w-12 animate-spin text-white/80" />
        ) : (
          !playing && (
            <span className="grid h-16 w-16 place-items-center rounded-full bg-white/90 text-black shadow-2xl">
              <Play className="ml-1 h-8 w-8 fill-current" />
            </span>
          )
        )}
      </button>

      {needTap && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-black/75 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/20">
            <VolumeX className="h-4 w-4" /> Touchez la vidéo pour activer le son
          </span>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-linear-to-t from-black/80 to-transparent p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause' : 'Lecture'}
          className="grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/20"
        >
          {playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current" />}
        </button>
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? 'Activer le son' : 'Couper le son'}
          className="grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/20"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
        <span className="ml-1 truncate text-sm font-semibold text-white drop-shadow">{title}</span>
      </div>

      {!hideClose && (
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer la bande-annonce"
        className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] grid h-10 w-10 place-items-center rounded-full bg-black/70 text-white ring-1 ring-white/20"
      >
        <X className="h-5 w-5" />
      </button>
      )}
    </div>
  );
}
