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
    const sdkSnapshot = {
      connection: "signed-out",
      activeDevice: null,
      pending: false,
      playing: false,

      track: null,
      positionMs: 0,
      durationMs: 0,
      volume: 1,
      shuffle: false,
      repeat: "off",
    };
    const engine = {
      start: async () => {
        playbackRuntime.starts += 1;
      },
      stop: async () => undefined,
      getSnapshot: async () => sdkSnapshot,
      subscribe: (listener: (snapshot: typeof sdkSnapshot) => void) => {
        listener(sdkSnapshot);
        return () => undefined;

      },
      play: async () => undefined,
      playHere: async () => undefined,
      pause: async () => undefined,
      next: async () => undefined,
      previous: async () => undefined,
      seek: async () => undefined,
      setVolume: async () => undefined,
      playTracks: async () => undefined,
      playContext: async () => undefined,
      enqueue: async () => undefined,
      setShuffle: async () => undefined,
      setRepeat: async () => undefined,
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
  vi.unstubAllGlobals();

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

async function freshSession() {
  vi.unstubAllGlobals();
  native.started = 8899;
  native.opened = [];
  native.callbacks = [];
  const { createSession } = await import("./session");
  return createSession();
}

describe("startup", () => {
  it("coalesces overlapping session starts into one playback engine", async () => {
    const { createSession } = await import("./session");
    playbackRuntime.instances = 0;
    const session = createSession();
    await session.saveClientId(CLIENT_ID);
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

describe("authentication playback state", () => {
  it("leaves a newly configured player signed out before the user connects", async () => {
    const session = await freshSession();
    await session.saveClientId(CLIENT_ID);

    expect((await session.getPlaybackEngine()?.getSnapshot())?.connection).toBe("signed-out");
  });

  it("leaves a cancelled sign-in signed out", async () => {
    const session = await freshSession();
    await session.saveClientId(CLIENT_ID);
    await session.connect();
    await session.cancel();

    expect(session.state().phase).toBe("signed-out");
    expect((await session.getPlaybackEngine()?.getSnapshot())?.connection).toBe("signed-out");
  });

  it("preserves the access-denied reason without leaving the player connecting", async () => {
    const session = await freshSession();
    await session.saveClientId(CLIENT_ID);
    await session.connect();
    const state =
      new URL(native.opened[0] ?? "https://accounts.spotify.com/authorize").searchParams.get("state") ?? "";
    native.callbacks[0]?.(`error=access_denied&state=${state}`);
    for (let i = 0; i < 5; i += 1) await Promise.resolve();

    expect(session.state()).toMatchObject({
      phase: "error",
      message: expect.stringContaining("did not grant Cassette access"),
    });
    expect((await session.getPlaybackEngine()?.getSnapshot())?.connection).toBe("signed-out");
  });

  it("leaves the replacement player signed out after disconnect", async () => {
    const session = await freshSession();
    await session.saveClientId(CLIENT_ID);
    await session.disconnect();

    expect(session.state().phase).toBe("signed-out");
    expect((await session.getPlaybackEngine()?.getSnapshot())?.connection).toBe("signed-out");
  });
});

describe("playback engine selection", () => {
  it("plays through Spotify's own player, which is the only engine left", async () => {
    const { createSession } = await import("./session");
    playbackRuntime.starts = 0;

    const session = createSession();
    await session.saveClientId(CLIENT_ID);
    await session.start();

    expect(session.getPlaybackEngine()).not.toBeNull();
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
