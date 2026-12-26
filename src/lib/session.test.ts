import { describe, expect, it, vi } from "vitest";

/**
 * The sign-in round trip crosses three things that can disagree with each other:
 * the port the listener actually bound, the redirect the authorize request
 * carried, and the redirect sent with the code. These tests drive the real
 * session with only the native layer and the network stubbed, because the bug
 * they cover was that the last two could name different ports.
 */

type Handler = (payload: string) => void;

const native = {
  started: 8899,
  opened: [] as string[],
  callbacks: [] as Handler[],
};

vi.mock("./native", () => ({
  isTauri: () => true,
  secureGet: async () => null,
  secureSet: async () => undefined,
  secureClear: async () => undefined,
  openExternal: async (url: string) => {
    native.opened.push(url);
  },
  oauthStart: async () => native.started,
  oauthCancel: async () => undefined,
  onOauthCallback: async (handler: Handler) => {
    native.callbacks.push(handler);
    return () => undefined;
  },
  onOauthError: async () => () => undefined,
  onOauthCancelled: async () => () => undefined,
  probeTarget: async () => null,
  probeResult: async () => undefined,
}));

const playbackRuntime = vi.hoisted(() => ({
  instances: 0,
  restores: 0,
  starts: 0,
  restoreGate: null as Promise<void> | null,
  restoreStarted: null as (() => void) | null,
}));

vi.mock("./spotify/provider", () => ({
  createSpotifyEngine: () => {
    playbackRuntime.instances += 1;
    const engine = {
      start: async () => {
        playbackRuntime.starts += 1;
      },
      stop: async () => undefined,
    };
    return {
      engine,
      restore: async () => {
        playbackRuntime.restores += 1;
        playbackRuntime.restoreStarted?.();
        if (playbackRuntime.restoreGate) await playbackRuntime.restoreGate;
        await engine.start();
        return true;
      },
      afterAuthorization: () => engine.start(),
      refreshNow: async () => undefined,
      dispose: vi.fn(),
    };
  },
}));

const CLIENT_ID = "a".repeat(32);

async function signInWith(listenerPort: number) {
  const { createSession } = await import("./session");
  native.started = listenerPort;
  native.opened = [];
  native.callbacks = [];

  const bodies: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: URLSearchParams }) => {
      bodies.push(init.body);
      return {
        ok: true,
        json: async () => ({ access_token: "at", refresh_token: "rt", expires_in: 3600 }),
      };
    }),
  );

  const session = createSession();
  await session.saveClientId(CLIENT_ID);
  await session.start();
  await session.connect();

  const authorize = new URL(native.opened[0] ?? "https://accounts.spotify.com/authorize");
  const state = authorize.searchParams.get("state") ?? "";
  const redirect = authorize.searchParams.get("redirect_uri") ?? "";
  for (const handler of native.callbacks) handler(`code=the-code&state=${state}`);

  // let the async callback handler finish
  for (let i = 0; i < 5; i += 1) await Promise.resolve();

  return { session, bodies, redirect };
}

describe("startup", () => {
  it("coalesces overlapping session starts into one playback engine", async () => {
    const { createSession } = await import("./session");
    const session = createSession();
    await session.saveClientId(CLIENT_ID);
    playbackRuntime.instances = 0;
    playbackRuntime.restores = 0;
    playbackRuntime.starts = 0;

    let release!: () => void;
    let notifyRestore!: () => void;
    const restoreStarted = new Promise<void>((resolve) => {
      notifyRestore = resolve;
    });
    playbackRuntime.restoreGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    playbackRuntime.restoreStarted = notifyRestore;
    const first = session.start();
    const second = session.start();
    try {
      await restoreStarted;
      expect(playbackRuntime.instances).toBe(1);
    } finally {
      release();
    }
    await Promise.all([first, second]);
    playbackRuntime.restoreGate = null;
    playbackRuntime.restoreStarted = null;

    expect(playbackRuntime.restores).toBe(1);
    expect(playbackRuntime.starts).toBe(1);
  });
});

describe("reconnect", () => {
  it("replaces the playback engine when reconnecting", async () => {
    const { session } = await signInWith(8899);
    const first = session.getPlaybackEngine();
    expect(first).not.toBeNull();
    await session.connect();

    expect(session.getPlaybackEngine()).not.toBe(first);
  });
});

describe("sign-in redirect", () => {
  it("exchanges the code with the same redirect the authorize request carried", async () => {
    const { bodies, redirect } = await signInWith(8899);
    expect(redirect).toBe("http://127.0.0.1:8899/callback");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].get("redirect_uri")).toBe(redirect);
  });

  it("follows the listener to a fallback port instead of insisting on 8899", async () => {
    const { bodies, redirect } = await signInWith(54321);
    expect(redirect).toBe("http://127.0.0.1:54321/callback");
    expect(bodies).toHaveLength(1);
    expect(bodies[0].get("redirect_uri")).toBe("http://127.0.0.1:54321/callback");
  });
});
