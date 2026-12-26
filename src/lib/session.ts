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

  const emit = () => listeners.forEach((listener) => listener(auth));

  const setAuth = (patch: Partial<AuthState>) => {
    auth = { ...auth, ...patch };
    emit();
  };

  const teardown = () => {
    unlisten.forEach((stop) => stop());
    unlisten = [];
    provider?.dispose();
    provider = null;
    catalog = null;
    tokens = null;
  };

  const build = () => {
    // A provider that is already running owns an SDK handle and a device; a new
    // one must not be created on top of it.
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

  const listenForCallback = () => {
    const stops: (() => void)[] = [];
    const collect = async (promise: Promise<() => void>) => {
      stops.push(await promise);
    };

    void collect(
      onOauthCallback(async (rawQuery) => {
        const state = expectedState;
        const codeVerifier = verifier;
        const redirect = pendingRedirect;
        verifier = null;
        expectedState = null;
        pendingRedirect = null;
        if (!state || !codeVerifier) return;
        try {
          const result = parseCallback(rawQuery, state);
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
          if (result.kind !== "code") return;
          if (!tokens) return;
          await tokens.exchangeCode(result.code, codeVerifier, redirect ?? undefined);
          await provider?.signedIn();
          setAuth({ phase: "ready", message: undefined });
        } catch (error) {
          setAuth({
            phase: "error",
            message:
              error instanceof Error ? error.message : "Cassette could not finish signing in.",
          });
        }
      }),
    );

    void collect(
      onOauthError((message) => {
        setAuth({ phase: "error", message });
      }),
    );

    void collect(
      onOauthCancelled(() => {
        setAuth({ phase: "signed-out", message: undefined });
      }),
    );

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
      const parts = build();
      if (!parts) {
        setAuth({ phase: "unconfigured", message: "Add your Spotify Client ID first." });
        return;
      }
      setAuth({ phase: "authorizing", message: undefined });
      verifier = randomString(64);
      expectedState = randomString(24);
      try {
        const challenge = await challengeFor(verifier);
        const port = await oauthStart(REDIRECT_PORT);
        pendingRedirect = redirectUri(port);
        listenForCallback();
        const url = buildAuthorizeUrl({
          clientId: auth.clientId.trim(),
          state: expectedState,
          challenge,
          redirect: pendingRedirect,
        });
        await openExternal(url);
      } catch (error) {
        verifier = null;
        expectedState = null;
        pendingRedirect = null;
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
      verifier = null;
      expectedState = null;
      pendingRedirect = null;
      await oauthCancel().catch(() => undefined);
      unlisten.forEach((stop) => stop());
      unlisten = [];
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
