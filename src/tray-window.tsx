import { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { MiniPlayer } from "./MiniPlayer";
import { applyThemeTokens, onMiniState, sendMiniAction, type MiniState } from "./lib/mini-bridge";
import { positionAt } from "./lib/lyrics/clock";
import "./styles.css";
import "./mini-player.css";

/**
 * The tray window: the same player surface, in a window with no frame that comes and goes with
 * the icon. It holds no state of its own beyond what it was last told, and it runs the position
 * forward from the anchor it was given rather than waiting to be told again - the same clock the
 * deck and the lyrics use, so the three cannot drift apart.
 */
function TrayWindow() {
  const [state, setState] = useState<MiniState | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const [, tick] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    void onMiniState((next) => {
      applyThemeTokens(next.theme);
      setState(next);
    })
      .then((unlisten) => { stop = unlisten; })
      .catch(() => undefined);
    return () => stop?.();
  }, []);

  // Twice a second is enough for a counter that shows whole seconds, and it stops while the
  // window is hidden because the interval is cheap but pointless when nothing can see it.
  useEffect(() => {
    if (!state?.playing) return;
    timer.current = window.setInterval(() => tick((value) => value + 1), 500);
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
      timer.current = null;
    };
  }, [state?.playing]);

  const position = state
    ? state.anchor
      ? positionAt(state.anchor, Date.now(), state.durationMs)
      : state.positionMs
    : 0;

  return (
    <MiniPlayer
      track={state?.track ?? null}
      playing={state?.playing ?? false}
      pausable={state?.pausable ?? false}
      position={draft ?? position}
      duration={state?.durationMs ?? 0}
      shuffle={state?.shuffle ?? false}
      repeat={state?.repeat ?? "off"}
      ready={state?.ready ?? false}
      draft={draft}
      setDraft={setDraft}
      onSeek={(positionMs) => void sendMiniAction({ kind: "seek", positionMs })}
      onToggle={() => void sendMiniAction({ kind: "toggle" })}
      onPrevious={() => void sendMiniAction({ kind: "previous" })}
      onNext={() => void sendMiniAction({ kind: "next" })}
      onShuffle={(value) => void sendMiniAction({ kind: "shuffle", value })}
      onRepeat={(value) => void sendMiniAction({ kind: "repeat", value })}
    />
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<TrayWindow />);
