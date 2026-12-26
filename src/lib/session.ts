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
import { createSpotifyProvider, type SpotifyProvider } from "./spotify/provider";
import {
  oauthCancel,
  oauthStart,
  onOauthCallback,
  onOauthCancelled,
  onOauthError,
  openExternal,
  secureClear,
  secureGet,
  secureSet,
} from "./native";

export type AuthPhase = "unconfigured" | "signed-out" | "authorizing" | "ready" | "error";

export type AuthState = {
  phase: AuthPhase;
  message?: string;
  clientId: string;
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
  let provider: SpotifyProvider | null = null;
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

  const emit = () => listeners.forEach((listener) => listener(auth));

  const setAuth = (patch: Partial<AuthState>) => {
    auth = { ...auth, ...patch };
    emit();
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

  const teardown = () => {
    stopListeners();
    clearAttempt();
    tokens?.cancelPending();
    provider?.dispose();
    provider = null;
    catalog = null;
    tokens = null;
  };

  const build = () => {
    // A provider that is already running owns an SDK handle and a device; a new
    // one must not be created on top of it.
    tokens?.cancelPending();
    provider?.dispose();
    provider = null;
    catalog = null;
    const clientId = auth.clientId.trim();
    if (!clientIdPattern.test(clientId)) {
      setAuth({ phase: "unconfigured", message: undefined });
      return null;
    }
    tokens = createTokenSource({ clientId, storage });
    const api = createApi({ getToken: (force) => tokens!.get(force) });
    catalog = createCatalog(api);
    provider = createSpotifyProvider({ tokens, api });
    return { tokens, catalog, provider };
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
          await provider?.signedIn();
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
      onOauthCancelled(() => {
        if (generation !== listenerGeneration) return;
        clearAttempt();
        detachListeners();
        setAuth({ phase: "signed-out", message: undefined });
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

    getProvider(): SpotifyProvider | null {
      return provider;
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
        teardown();
        await secureClear().catch(() => undefined);
      }
      setAuth({ clientId, message: undefined, phase: changed ? "signed-out" : auth.phase });
      if (changed) build();
      return true;
    },

    /** Startup: restore a stored session if there is one. */
    async start() {
      if (!clientIdPattern.test(auth.clientId.trim())) {
        setAuth({ phase: "unconfigured" });
        return;
      }
      const parts = build();
      if (!parts) return;
      setAuth({ phase: "signed-out", message: undefined });
      const restored = await parts.provider.start();
      if (restored) setAuth({ phase: "ready" });
      else setAuth({ phase: "signed-out" });
    },

    /** Full sign-in: loopback listener first, then the browser. */
    async connect() {
      stopListeners();
      clearAttempt();
      tokens?.cancelPending();
      await oauthCancel().catch(() => undefined);
      const parts = build();
      if (!parts) {
        setAuth({ phase: "unconfigured", message: "Add your Spotify Client ID first." });
        return;
      }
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
      await provider?.provider.disconnect().catch(() => undefined);
      teardown();
      setAuth({ phase: "signed-out", message: undefined });
      build();
    },

    /** Forget everything, including the Client ID. */
    async reset() {
      await provider?.provider.disconnect().catch(() => undefined);
      teardown();
      await secureClear().catch(() => undefined);
      clearClientId();
      setAuth({ phase: "unconfigured", clientId: "", message: undefined });
    },
  };
}

export type Session = ReturnType<typeof createSession>;
