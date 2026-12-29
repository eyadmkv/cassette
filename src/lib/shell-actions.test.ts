/**
 * One press, one command.
 *
 * The tray popup's presses arrived as "A newer press replaced this one": a source command was
 * started by one listener and cancelled by a pause from another, because the channel had been
 * opened more than once. `listen` is asynchronous, so a channel re-opened whenever the handler's
 * identity changed (which is several times a second, since the handler is derived from the deck)
 * could leave its predecessor registered: the cleanup ran while the open was still in flight, `stop`
 * was still undefined, and the old listener was never removed.
 *
 * These tests hold the property that failure broke: the channel is opened once however often the
 * handler changes, and one delivery calls one handler.
 */
import { describe, expect, it } from "vitest";
import { holdChannel, type ShellHandler } from "./shell-actions";
import type { MiniAction } from "./mini-bridge";

/** A stand-in for `listen`: it records what was opened and lets a test deliver a press. */
function fakeChannel() {
  const handlers: ShellHandler[] = [];
  let opens = 0;
  const open = async (handler: ShellHandler) => {
    opens += 1;
    handlers.push(handler);
    return () => {
      const at = handlers.indexOf(handler);
      if (at >= 0) handlers.splice(at, 1);
    };
  };
  return {
    open,
    /** Press a control once, the way the tray window does. */
    press: (action: MiniAction) => {
      for (const handler of [...handlers]) handler(action);
    },
    live: () => handlers.length,
    opens: () => opens,
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a channel from the tray or the taskbar", () => {
  it("opens once and stays open while the handler changes underneath it", async () => {
    const channel = fakeChannel();
    const seen: string[] = [];
    let current: ShellHandler = () => seen.push("first");
    const held = holdChannel(channel.open, () => current);
    await held.ready;

    // The deck repaints: a new handler every tick, which is what the app does while playing.
    for (let index = 0; index < 25; index += 1) {
      current = () => seen.push(`next-${index}`);
      await tick();
    }

    expect(channel.opens()).toBe(1);
    expect(channel.live()).toBe(1);

    // One press reaches the newest handler exactly once. Twice is the bug: the second toggle
    // submits a pause that cancels the command the first one started.
    channel.press({ kind: "toggle" });
    expect(seen).toEqual(["next-24"]);

    held.close();
    expect(channel.live()).toBe(0);
  });

  it("unsubscribes a channel that resolves after it was closed", async () => {
    // The same fault one layer down: an open that lands after the effect has been torn down must
    // not leave a listener behind, or a closed window keeps answering presses.
    let finish: ((stop: () => void) => void) | undefined;
    let live = 0;
    const open = () => new Promise<() => void>((resolve) => {
      finish = (stop) => { live += 1; resolve(stop); };
    });
    const held = holdChannel(open, () => () => undefined);
    held.close();
    finish?.(() => { live -= 1; });
    await held.ready;
    expect(live).toBe(0);
  });

  it("can go red: opening per handler change delivers a press more than once", async () => {
    // The shape this replaced, kept here as the negative control. If this ever stops delivering
    // twice, the tests above are no longer describing the fault they exist for.
    const channel = fakeChannel();
    let current: ShellHandler = () => undefined;
    // The old pattern: the channel's lifetime was the handler's lifetime.
    const naive = (handler: ShellHandler) => holdChannel(channel.open, () => handler);
    for (let index = 0; index < 3; index += 1) {
      current = () => undefined;
      naive(current);
      await tick();
    }
    expect(channel.opens()).toBe(3);
    let presses = 0;
    const counting = () => { presses += 1; };
    naive(counting);
    await tick();
    channel.press({ kind: "next" });
    expect(presses).toBe(1);
    expect(channel.live()).toBe(4);
  });
});
