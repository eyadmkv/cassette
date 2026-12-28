import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NowPlaying } from "../NowPlaying";
import { deckView, toggleDeck, type ShelfPreview } from "./deck-view";
import { emptySnapshot, type PlaybackEngine, type PlaybackSnapshot, type Track } from "./playback";

const ready: PlaybackSnapshot = { ...emptySnapshot, connection: "ready" };
const tape: Track = { id: "spotify:album:new", title: "New", artist: "B", album: "New", durationMs: 0 };
const old: Track = { id: "spotify:track:old", title: "Old", artist: "A", album: "Old", albumId: "spotify:album:old", durationMs: 200_000 };
const fromTape: Track = { ...old, id: "spotify:track:first", title: "First", albumId: tape.id, durationMs: 185_000 };
const pull = (previousId: string | null = null): ShelfPreview => ({ track: tape, previousId });

const render = (preview: ShelfPreview | null, snapshot: PlaybackSnapshot) =>
  renderToStaticMarkup(
    createElement(NowPlaying, {
      ...deckView(preview, snapshot, null),
      snapshot,
      engine: null,
      draft: null,
      setDraft: () => undefined,
      run: async () => undefined,
      toggle: () => undefined,
    }),
  );

const quiet = (markup: string) => {
  expect(markup).toContain('class="cassette"');
  expect(markup).not.toContain('class="counter"');
  expect(markup).not.toContain("0:00");
  expect(markup).toMatch(/<input[^>]*disabled=""[^>]*aria-label="Seek"/);
};

describe("what the deck shows", () => {
  it("is quiet with nothing pulled and nothing playing", () => {
    const markup = render(null, ready);
    quiet(markup);
    expect(markup).toContain('aria-label="Play playback"');
    expect(markup).toContain("Nothing is playing.");
  });

  it("shows a pulled tape without claiming playback", () => {
    const markup = render(pull(), ready);
    quiet(markup);
    expect(markup).toContain('aria-label="Play playback"');
    expect(markup).toContain("Cassette label: New, B");
    expect(markup).not.toContain("Now playing");
  });

  it("keeps Pause for what is still playing, without moving the pulled tape", () => {
    const markup = render(pull(old.id), { ...ready, playing: true, track: old, positionMs: 61_000, durationMs: 200_000 });
    quiet(markup);
    expect(markup).toContain('aria-label="Pause playback"');
    expect(markup).not.toContain("1:01");
  });

  it("shows no lyrics panel under a pulled tape", () => {
    expect(render(pull(), ready)).not.toContain("lyrics-panel");
    expect(render(null, { ...ready, track: old })).toContain("lyrics-panel");
  });

  it("plays once the engine reports the pulled tape", () => {
    const markup = render(pull(old.id), { ...ready, playing: true, track: fromTape, positionMs: 61_000, durationMs: 185_000 });
    expect(markup).toContain('aria-label="Pause playback"');
    expect(markup).toContain('class="cassette playing"');
    expect(markup).toContain("1:01");
    expect(markup).toContain("3:05");
  });

  it("keeps a restored tape's fields when the engine reports the same track thinly", () => {
    const restored: Track = {
      ...old,
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/old",
    };
    const thin: Track = { ...old, title: "Engine Title" };
    const snapshot = { ...ready, playing: true, track: thin, durationMs: 200_000 };
    const view = deckView({ track: restored, previousId: null, positionMs: 61_000 }, snapshot, null);
    expect(view.pulled).toBe(false);
    // The engine's own words win where it has them; its silence does not strip the rest.
    expect(view.track).toMatchObject({
      title: "Engine Title",
      isrc: "GBAYE0000001",
      discNumber: 2,
      popularity: 55,
      spotifyUrl: "https://open.spotify.com/track/old",
    });

    const other = deckView(
      { track: restored, previousId: null },
      { ...snapshot, track: fromTape },
      null,
    );
    expect(other.track?.isrc).toBeUndefined();
  });

  it("is taken when the engine resumes the same first track", () => {
    const paused = { ...ready, track: fromTape, durationMs: 185_000 };
    expect(deckView(pull(fromTape.id), paused, null).pulled).toBe(true);
    expect(deckView(pull(fromTape.id), { ...paused, playing: true }, null).pulled).toBe(false);
  });
});

describe("pressing play", () => {
  const fake = () => {
    const engine = { play: vi.fn(async () => {}), pause: vi.fn(async () => {}), playContext: vi.fn(async () => {}), playTracks: vi.fn(async () => {}) };
    return { engine, as: engine as unknown as PlaybackEngine };
  };

  it("starts the pulled tape when the engine has nothing loaded", async () => {
    const { engine, as } = fake();
    await toggleDeck(as, deckView(pull(), ready, null));
    expect(engine.playContext).toHaveBeenCalledWith(tape.id);
    expect(engine.play).not.toHaveBeenCalled();
  });

  it("starts a single track in uris, because Spotify rejects a track as a context", async () => {
    const { engine, as } = fake();
    // What a restored tape carries: a real track id, not an album's. Handed over as context_uri
    // Spotify answers 400 "Non supported context uri" and the tape never starts.
    const single: Track = { ...old, id: "spotify:track:restored", albumId: "spotify:album:old" };
    await toggleDeck(as, deckView({ track: single, previousId: null }, ready, null));
    expect(engine.playTracks).toHaveBeenCalledWith(["spotify:track:restored"]);
    expect(engine.playContext).not.toHaveBeenCalled();
  });

  it("pauses and resumes what the engine has while a pull is pending", async () => {
    const { engine, as } = fake();
    await toggleDeck(as, deckView(pull(old.id), { ...ready, playing: true, track: old }, null));
    expect(engine.pause).toHaveBeenCalledOnce();
    await toggleDeck(as, deckView(pull(old.id), { ...ready, playing: false, track: old }, null));
    expect(engine.play).toHaveBeenCalledOnce();
    expect(engine.playContext).not.toHaveBeenCalled();
  });

  it("otherwise plays or pauses as before", async () => {
    const { engine, as } = fake();
    await toggleDeck(as, deckView(null, ready, null));
    await toggleDeck(as, deckView(null, { ...ready, playing: true, track: old }, null));
    expect(engine.play).toHaveBeenCalledOnce();
    expect(engine.pause).toHaveBeenCalledOnce();
    expect(engine.playContext).not.toHaveBeenCalled();
  });
});
