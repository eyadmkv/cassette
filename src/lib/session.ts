/**
 * Owns the Spotify session: the Client ID, the OAuth round trip, the token
 * source, the API client, the catalog and the playback provider.
 *
 * Everything the interface needs from Spotify goes through here, so there is one
 * place that knows how a session starts, ends and recovers.
 */
import {
  AuthError,
  buildAuthorizeUrl,
  challengeFor,
  clearClientId,
  clientIdPattern,
  createTokenSource,
  getClientId as readClientId,
  parseCallback,

  randomString,
  redirectUri,
  REDIRECT_PORT,
  setClientId as persistClientId,
  type TokenSource,
} from "./spotify/auth";
import { createApi } from "./spotify/api";
import { createCatalog, type Catalog } from "./spotify/catalog";
import type { PlaybackEngine } from "./playback";
import { createSoloistEngine, type SoloistEngineRuntime } from "./soloist/provider";
import { coordinateEngine } from "./command-coordinator";
import {
  oauthCancel,
  oauthStart,
  onOauthCallback,

  onOauthError,
  openExternal,
  secureClear,
  secureGet,
  secureSet,
  soloistIsConfigured,
  soloistSend,
} from "./native";

export type AuthPhase = "unconfigured" | "signed-out" | "authorizing" | "ready" | "error";

export type AuthState = {
  phase: AuthPhase;
  message?: string;
  clientId: string;
  /** True while Soloist is the running engine; otherwise `engineReason` says why not. */
  soloistRunning?: boolean;
  engineReason?: string;
};


type Listener = (state: AuthState) => void;

const storage = {
  load: () => secureGet(),
  save: (value: string) => secureSet(value),
  clear: () => secureClear(),
};

export function createSession() {
  let auth: AuthState = { phase: "unconfigured", clientId: readClientId() };
  const listeners = new Set<Listener>();
  let soloist: SoloistEngineRuntime | null = null;
  let playback: PlaybackEngine | null = null;

  let playbackSelectionComplete = false;
  let catalog: Catalog | null = null;
  let tokens: TokenSource | null = null;
  let verifier: string | null = null;
  let expectedState: string | null = null;
  // The exact redirect the pending authorize request carried. The listener can
  // fall back to another port when 8899 is busy, and Spotify rejects the exchange
  // unless the redirect matches the one it sent the code to.
  let pendingRedirect: string | null = null;
  let unlisten: (() => void)[] = [];
  let listenerGeneration = 0;
  let startupPromise: Promise<void> | null = null;
  let lifecycleQueue: Promise<void> = Promise.resolve();

  const serializeLifecycle = <T>(work: () => Promise<T>): Promise<T> => {
    const task = lifecycleQueue.then(work, work);

    lifecycleQueue = task.then(() => undefined, () => undefined);
    return task;
  };

  const emit = () => listeners.forEach((listener) => listener(auth));

  const setAuth = (patch: Partial<AuthState>) => {
    auth = { ...auth, ...patch };
    emit();
  };

  const recordEngine = (soloistRunning: boolean, engineReason?: string) => {
    setAuth({ soloistRunning, engineReason });
  };

  const clearAttempt = () => {
    verifier = null;
    expectedState = null;
    pendingRedirect = null;
  };


  const stopListeners = () => {
    listenerGeneration += 1;
    unlisten.forEach((stop) => stop());
    unlisten = [];
  };

  const detachListeners = () => {
    unlisten.forEach((stop) => stop());
    unlisten = [];
  };

  const teardown = () =>
    serializeLifecycle(async () => {
      stopListeners();
      clearAttempt();

      tokens?.cancelPending();
      const previousSoloist = soloist;
      soloist = null;
      playback = null;
      playbackSelectionComplete = false;
      catalog = null;
      tokens = null;
      await previousSoloist?.dispose().catch(() => undefined);
    });

  const build = () =>
    serializeLifecycle(async () => {
      tokens?.cancelPending();

      const previousSoloist = soloist;
      soloist = null;
      playback = null;
      catalog = null;
      tokens = null;
      await previousSoloist?.dispose().catch(() => undefined);
      const clientId = auth.clientId.trim();
      if (!clientIdPattern.test(clientId)) {
        setAuth({ phase: "unconfigured", message: undefined });
        return null;
      }
      tokens = createTokenSource({ clientId, storage });
      const api = createApi({ getToken: (force) => tokens!.get(force) });

      catalog = createCatalog(api);
      playbackSelectionComplete = false;
      return { tokens, catalog };
    });

  const selectPlaybackEngine = async (): Promise<boolean> => {
    soloist = null;
    playback = null;
    playbackSelectionComplete = false;

    let configured = false;
    try {
      configured = await soloistIsConfigured();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      recordEngine(false, `Cassette could not check Soloist configuration. ${detail}`.trim());
      playbackSelectionComplete = true;
      return false;
    }

    if (!configured) {
      recordEngine(false, "No Soloist API key is saved yet.");
      playbackSelectionComplete = true;
      return false;
    }

    const candidate = createSoloistEngine();
    try {
      await candidate.engine.start();
      soloist = candidate;
      playback = coordinateEngine(candidate.engine, {
        // Soloist pushes its own state; this asks it to push a fresh one.
        reconcile: () => soloistSend({ type: "command", command: "get_state" }),
      });
      recordEngine(true);
      playbackSelectionComplete = true;
      return true;
    } catch (error) {
      await candidate.dispose().catch(() => undefined);
      const detail =
        error instanceof Error ? error.message : "Soloist could not validate its local endpoint.";
      recordEngine(false, `Soloist could not start: ${detail}`);
      playbackSelectionComplete = true;
      return false;
    }
  };

  const listenForCallback = async () => {
    const generation = ++listenerGeneration;
    const stops = await Promise.all([
      onOauthCallback(async (rawQuery) => {
        if (generation !== listenerGeneration) return;
        const state = expectedState;
        const codeVerifier = verifier;
        const redirect = pendingRedirect;
        if (!state || !codeVerifier) return;

        try {

          const result = parseCallback(rawQuery, state);
          if (result.kind === "ignored") return;

          clearAttempt();
          detachListeners();

          if (result.kind === "error") {
            setAuth({
              phase: "error",
              message:
                result.error === "access_denied"
                  ? "You did not grant Cassette access to Spotify. Connect again when you are ready."
                  : `Spotify refused the sign-in: ${result.description ?? result.error}.`,
            });
            return;
          }

          if (!tokens) return;

          await tokens.exchangeCode(result.code, codeVerifier, redirect ?? undefined);
          if (generation !== listenerGeneration) return;
          if (generation !== listenerGeneration) return;
          setAuth({ phase: "ready", message: undefined });
        } catch (error) {
          if (generation !== listenerGeneration) return;
          clearAttempt();
          detachListeners();
          setAuth({
            phase: "error",
            message:
              error instanceof Error
                ? error.message

                : "Cassette could not finish signing in.",
          });
        }
      }),
      onOauthError((message) => {
        if (generation !== listenerGeneration) return;
        clearAttempt();
        detachListeners();
        setAuth({ phase: "error", message });
      }),
    ]);

    if (generation !== listenerGeneration) {
      stops.forEach((stop) => stop());
      return;
    }

    detachListeners();
    unlisten = stops;
  };

  return {
    subscribe(listener: Listener) {
      listeners.add(listener);
      listener(auth);
      return () => {
        listeners.delete(listener);
      };
    },

    state(): AuthState {
      return auth;
    },


    getPlaybackEngine(): PlaybackEngine | null {
      return playback ?? null;
    },

    getCatalog(): Catalog | null {
      return catalog;
    },

    /** Save the Client ID. A changed ID starts from a clean session. */
    async saveClientId(raw: string) {
      const clientId = raw.trim();
      if (!clientIdPattern.test(clientId)) {
        setAuth({ message: "A Client ID is 32 letters and numbers." });
        return false;
      }

      const changed = clientId !== auth.clientId;
      persistClientId(clientId);
      if (changed) {
        await teardown();
        await secureClear().catch(() => undefined);
        setAuth({ clientId, message: undefined, phase: "signed-out" });
        await build();
        await selectPlaybackEngine();
        return true;
      }
      setAuth({ clientId, message: undefined, phase: auth.phase });
      return true;
    },

    /** Startup: restore a stored session once, even if React replays its effect. */
    start() {

      if (startupPromise) return startupPromise;
      startupPromise = (async () => {
        if (!clientIdPattern.test(auth.clientId.trim())) {
          setAuth({ phase: "unconfigured" });
          return;
        }
        const parts = tokens && catalog ? { tokens, catalog } : await build();
        if (!parts) return;
        if (!playbackSelectionComplete) await selectPlaybackEngine();
        const restored = await parts.tokens.restore().catch(() => false);

        setAuth({ phase: restored ? "ready" : "signed-out", message: undefined });
      })();
      return startupPromise;
    },

    /** Full sign-in: loopback listener first, then the browser. */
    async connect() {
      stopListeners();
      clearAttempt();
      tokens?.cancelPending();

      await oauthCancel().catch(() => undefined);
      const parts = await build();
      if (!parts) {
        setAuth({ phase: "unconfigured", message: "Add your Spotify Client ID first." });
        return;
      }
      await selectPlaybackEngine();
      setAuth({ phase: "authorizing", message: undefined });
      const codeVerifier = randomString(64);
      const state = randomString(24);
      verifier = codeVerifier;
      expectedState = state;
      try {
        const challenge = await challengeFor(codeVerifier);
        const port = await oauthStart(REDIRECT_PORT);
        const redirect = redirectUri(port);

        pendingRedirect = redirect;
        await listenForCallback();
        const url = buildAuthorizeUrl({
          clientId: auth.clientId.trim(),
          state,
          challenge,
          redirect,
        });
        await openExternal(url);
      } catch (error) {
        stopListeners();
        clearAttempt();
        tokens?.cancelPending();
        await oauthCancel().catch(() => undefined);
        setAuth({
          phase: "error",

          message:
            error instanceof AuthError
              ? error.message
              : error instanceof Error
                ? error.message
                : "Cassette could not start the sign-in.",
        });
      }
    },

    async cancel() {
      stopListeners();
      clearAttempt();
      tokens?.cancelPending();
      await oauthCancel().catch(() => undefined);
      setAuth({ phase: "signed-out", message: undefined });

    },

    /** Disconnect: clear the device, the tokens and the stored refresh token. */
    async disconnect() {
      const currentTokens = tokens;
      await teardown();
      await currentTokens?.forget().catch(() => undefined);
      setAuth({ phase: "signed-out", message: undefined });
      await build();
    },

    /** Forget everything, including the Client ID. */
    async reset() {
      const currentTokens = tokens;
      await teardown();
      await currentTokens?.forget().catch(() => undefined);

      await secureClear().catch(() => undefined);
      clearClientId();
      setAuth({ phase: "unconfigured", clientId: "", message: undefined });
    },
  };
}

export type Session = ReturnType<typeof createSession>;
