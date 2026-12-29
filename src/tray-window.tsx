import { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { MiniPlayer } from "./MiniPlayer";
import {
  applyThemeTokens,
  onMiniOpen,
  onMiniState,
  requestMiniState,
  sendMiniAction,
  type MiniState,
} from "./lib/mini-bridge";
import { positionAt } from "./lib/lyrics/clock";
import { holdChannel } from "./lib/shell-actions";
import { applyTheme, readTheme, resolveTheme, systemPrefersDark } from "./lib/theme";
import "./styles.css";
import "./mini-player.css";

// The popup shares this origin with the main window, so it reads the same stored choice and lights
// itself before the first paint. The tokens arrive from the main window a moment later and settle
// the exact colours; this is what keeps the frame from being white for that moment.
applyTheme(resolveTheme(readTheme(), systemPrefersDark()));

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

  const stateRef = useRef<MiniState | null>(null);

  const applyState = (next: MiniState) => {
    applyThemeTokens(next.theme);
    stateRef.current = next;
    setState(next);
  };
  const applyStateRef = useRef(applyState);
  applyStateRef.current = applyState;

  // Opened once and held: `listen` is asynchronous, so a channel that is opened again before its
  // predecessor resolves leaves the predecessor registered. The handler is read at delivery time.
  useEffect(() => {
    const channel = holdChannel(onMiniState, () => applyStateRef.current);
    return () => channel.close();
  }, []);

  // Ask for the state rather than waiting for the next change.
  //
  // The window is created at launch and hidden, and the page that shows it is loaded long before
  // anybody opens it. Every broadcast the main window made in that time went nowhere: Tauri
  // events are not replayed. So the popup asked for its first frame from an empty snapshot and
  // said "Nothing on the tape" while the deck behind it was playing.
  //
  // It asks when it mounts, again whenever it is shown or focused, and twice more shortly after
  // mounting in case the main window was still starting up. A state that has arrived stops the
  // retries: there is no polling here, only the open.
  useEffect(() => {
    const ask = () => { void requestMiniState(); };
    const timers = [0, 400, 1_500].map((delay) => window.setTimeout(ask, delay));
    const onVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    // The shell says when the window has actually been shown, because a window shown by the OS
    // fires neither visibilitychange nor focus in here: this page was never hidden.
    const opened = holdChannel<void>(onMiniOpen, () => ask);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", ask);
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      opened.close();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", ask);
    };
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
