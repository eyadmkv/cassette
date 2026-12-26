import type { PlaybackProvider, PlaybackSnapshot, Track } from "./playback-provider";

// Fictional, silent sample catalogue.
const albums = [
  ["Night Buses", "The Paper Lanterns", ["Last Stop", "Window Seat", "Orange Streetlight"]],
  ["Salt Air", "Mara Vale", ["Low Tide", "Harbour Radio", "Driftwood"]],
  ["Second Floor", "Quiet Engines", ["Spare Key", "Static Bloom", "Morning Shift"]],
] as const;

export const tracks: Track[] = albums.flatMap(([album, artist, titles], a) =>
  titles.map((title, i) => ({ id: `demo-${a}-${i}`, title, artist, album, durationMs: 180000 + ((a * 3 + i) % 5) * 23000 })),
);

export type Repeat = "off" | "all" | "one";
export type DemoSnapshot = PlaybackSnapshot & { shuffle: boolean; repeat: Repeat; queue: Track[]; recent: Track[] };
export type DemoProvider = PlaybackProvider & {
  subscribe(listener: (s: DemoSnapshot) => void): () => void;
  playTrack(id: string, list?: Track[]): Promise<void>;
  enqueue(id: string): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
};

export function createDemoProvider(): DemoProvider {
  let context = tracks;
  let state: DemoSnapshot = { connected: false, playing: false, track: tracks[0], progressMs: 0, volume: 1, shuffle: false, repeat: "off", queue: [], recent: [] };
  let timer: number | undefined;
  let last = 0;
  const listeners = new Set<(s: DemoSnapshot) => void>();

  const set = (patch: Partial<DemoSnapshot>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l(state));
  };
  const load = (track: Track) => {
    const old = state.track;
    set({ track, progressMs: 0, recent: old ? [old, ...state.recent.filter((t) => t.id !== old.id)].slice(0, 6) : state.recent });
  };
  const position = () => context.findIndex((t) => t.id === state.track?.id);
  const pause = () => {
    window.clearInterval(timer);
    timer = undefined;
    set({ playing: false });
  };
  const advance = () => {
    const [queued, ...queue] = state.queue;
    if (queued) {
      set({ queue });
      return load(queued);
    }
    if (state.shuffle && context.length > 1) {
      const others = context.filter((t) => t.id !== state.track?.id);
      return load(others[Math.floor(Math.random() * others.length)]);
    }
    const next = position() + 1;
    if (next >= context.length && state.repeat === "off") pause();
    load(context[next % context.length]);
  };
  const tick = () => {
    const now = performance.now();
    const progressMs = state.progressMs + now - last;
    last = now;
    if (progressMs < (state.track?.durationMs ?? 0)) set({ progressMs });
    else if (state.repeat === "one") set({ progressMs: 0 });
    else advance();
  };
  const play = () => {
    if (timer !== undefined) return;
    last = performance.now();
    timer = window.setInterval(tick, 250);
    set({ playing: true });
  };

  return {
    connect: async () => { throw new Error("Spotify is not implemented yet."); },
    disconnect: async () => {},
    getSnapshot: async () => state,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => { listeners.delete(listener); };
    },
    play: async () => play(),
    pause: async () => pause(),
    next: async () => advance(),
    async previous() {
      const i = position();
      load(state.progressMs > 3000 || i < 0 ? (state.track ?? context[0]) : context[(i - 1 + context.length) % context.length]);
    },
    seek: async (ms) => set({ progressMs: Math.min(Math.max(ms, 0), state.track?.durationMs ?? 0) }),
    setVolume: async (volume) => set({ volume }),
    async playTrack(id, list = tracks) {
      const track = list.find((t) => t.id === id);
      if (!track) return;
      context = list;
      load(track);
      play();
    },
    enqueue(id) {
      const track = tracks.find((t) => t.id === id);
      if (track) set({ queue: [...state.queue, track] });
    },
    toggleShuffle: () => set({ shuffle: !state.shuffle }),
    cycleRepeat: () => set({ repeat: state.repeat === "off" ? "all" : state.repeat === "all" ? "one" : "off" }),
  };
}
