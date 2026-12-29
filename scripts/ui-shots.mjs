#!/usr/bin/env node
/**
 * Screenshots of the real screens, rendered in a browser with only the Tauri bridge stubbed.
 *
 *   node scripts/ui-shots.mjs [screen ...]
 *
 * Writes one PNG per screen at each size into SHOT_OUT (/downloads/ui-shots by default), and
 * fails the run when a frame does not hold what that screen is supposed to hold.
 *
 * The viewport is pinned through the browser's own device emulation, not through a window flag:
 * a 640px window laid the page out at 553px and every fold measurement made from it was against
 * a window smaller than the one it claimed to be. The size is read back out of the page after
 * every navigation and the run fails if it is not the size that was pinned.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Where the frames go. CI has no /downloads, so it names its own directory rather than the job
// failing on a folder this machine happens to have.
const OUT = process.env.SHOT_OUT ?? "/downloads/ui-shots";
/** The content areas to shoot at. 1440x790 is the window he runs; 900x640 is the floor. */
const SIZES = process.env.SHOT_SIZES
  ? process.env.SHOT_SIZES.split(",").map((pair) => {
      const [width, height] = pair.split("x").map(Number);
      return { width, height };
    })
  : [
      { width: 1440, height: 790 },
      { width: 900, height: 640 },
      { width: 1280, height: 800 },
    ];
const SCREENS = ["now-playing", "library", "local-shelf", "local-album", "crate-return", "crate", "crate-loading", "crate-empty", "crate-failed", "library-artists", "library-artists-count", "artist-page", "album-page", "album-failed", "album-missing", "liked", "liked-hover", "liked-readonly", "lyrics", "lyrics-local", "lyrics-plain", "lyrics-empty", "lyrics-error", "lyrics-words", "settings", "lyrics-dark", "source-open-dark", "verdict-win-dark", "app", "launch-shelf", "launch-crate", "launch-album", "launch-deck-a", "launch-deck-b", "launch-search"];

/**
 * What each screen must hold once it has settled, per content area.
 *
 * A gate that only prints the numbers still needs a person to read them, and a person is not
 * always looking. Tape counts are exact: a shelf that lays out one tape instead of the rack is
 * the failure this exists to catch. Wall widths get a small tolerance because the measured
 * content width is not pixel-stable.
 */
const EXPECT = {
  "local-shelf@1440x790": { leastTapes: 24, leastLocal: 2, leastPaper: 1 },
  "local-shelf@1280x800": { leastTapes: 24, leastLocal: 2, leastPaper: 1 },
  "local-shelf@900x640": { leastTapes: 18, leastLocal: 2, leastPaper: 1 },
  "playlists@900x640": { leastTapes: 8 },
  "playlists@1280x800": { leastTapes: 8 },
  "library@900x640": { leastTapes: 24 },
  "library@1280x800": { leastTapes: 24 },
};
/** The header's two groups: tabs a fixed distance from the brand, right group on the margin. */
const HEADER = { navFromBrand: 24, rightGutter: 32, tolerance: 4 };

/** The words on the first line of the word-timed fixture, counted from its source. */
const WORDS_IN_FIRST_LINE = 7;

const PORT = 5199;
const DEBUG_PORT = 9333;
const CHROME = process.env.CHROME_BIN ?? "google-chrome";

const BASE = [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--hide-scrollbars",
  // A still frame, not a frame caught mid-animation: the app already has a reduced-motion
  // mode, so ask for it instead of racing a transition with a timer.
  "--force-prefers-reduced-motion",
  `--remote-debugging-port=${DEBUG_PORT}`,
];

/** Is something already answering on our port? */
async function serving() {
  try {
    // eslint-disable-next-line no-undef -- node's fetch and AbortSignal, not the browser's
    const res = await fetch(`http://localhost:${PORT}/index.html`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** A devtools connection, so the viewport can be pinned and the page asked what it shows. */
/** Run an expression in whatever page is loaded, before the next navigation. */
async function evaluateOnPage(client, session, expression) {
  try {
    const answer = await client.send("Runtime.evaluate", { expression, returnByValue: true }, session);
    return answer.result?.result?.value;
  } catch {
    // Nothing is loaded yet, which is fine: there is no front to forget.
    return false;
  }
}

async function devtools() {
  const chrome = spawn(CHROME, [...BASE, "about:blank"], { stdio: "ignore", detached: true });
  let wsUrl = null;
  for (let tries = 0; tries < 60 && !wsUrl; tries += 1) {
    await delay(250);
    try {
      // eslint-disable-next-line no-undef -- node's fetch, not the browser's
      const res = await fetch(`http://localhost:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(1000) });
      wsUrl = (await res.json()).webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) {
    try { process.kill(-chrome.pid, "SIGKILL"); } catch { chrome.kill("SIGKILL"); }
    throw new Error(`the browser never opened its devtools port ${DEBUG_PORT}`);
  }
  // eslint-disable-next-line no-undef -- node's WebSocket, not the browser's
  const socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let next = 0;
  const waiting = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => {
      const id = (next += 1);
      waiting.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return {
    send,
    close: () => {
      socket.close();
      try { process.kill(-chrome.pid, "SIGKILL"); } catch { chrome.kill("SIGKILL"); }
    },
  };
}

/**
 * Photograph one screen at one pinned size.
 *
 * Order matters: pin the size, navigate, press what the screen needs pressing, then let the page
 * settle and hand back its numbers. Nothing is captured on a timer, and a frame that never
 * settles is reported rather than saved as the truth.
 */
async function shoot(client, screen, size) {
  // A shot in a named theme keeps the theme in its name, so a light set and a dark set sit side by
  // side in the folder instead of one overwriting the other. Every surface has to be looked at in
  // both, and that is only possible if both survive the run.
  const theme = process.env.SHOT_THEME ? `-${process.env.SHOT_THEME}` : "";
  const file = path.join(OUT, `${screen}${theme}-${size.width}x${size.height}.png`);
  let probe = "";
  const created = await client.send("Target.createTarget", { url: "about:blank" });
  const attached = await client.send("Target.attachToTarget", { targetId: created.result.targetId, flatten: true });
  const session = attached.result.sessionId;
  try {
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: size.width,
      height: size.height,
      deviceScaleFactor: 1,
      mobile: false,
    }, session);
    await client.send("Page.enable", {}, session);
    // The deck pair differs in one thing only: which record is playing. The session stub reads it
    // from the URL, so both frames are the same screen with a different record in it.
    const track = screen === "launch-deck-b" ? "&track=b" : screen === "launch-deck-a" ? "&track=a" : "";
    // The crate remembers its front across a page load, which is the point of it, so a screen shot
    // after the one that flipped the crate inherited that record and `library-artists-count` read
    // the previous screen's artist instead of the busiest one. Each screen starts with no
    // remembered front. The theme choice is left alone: that one is meant to persist.
    await evaluateOnPage(client, session, "(() => { try { localStorage.removeItem('cassette.crate.front'); return true; } catch { return false; } })()");
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/index.html?screen=${screen}${track}${process.env.SHOT_THEME ? `&theme=${process.env.SHOT_THEME}` : ""}` }, session);

    const evaluate = async (expression) => {
      const answer = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
      return answer.result?.result?.value;
    };

    // Wait for the app to have mounted before pressing anything.
    let mounted = false;
    for (let tries = 0; tries < 80 && !mounted; tries += 1) {
      mounted = Boolean(await evaluate("Boolean(window.__settle)"));
      if (!mounted) await delay(250);
    }
    if (!mounted) return { file, ok: false, settled: false, state: "", numbers: null, note: "the page never mounted" };

    if (screen.startsWith("lyrics")) {
      // The sheet is opened the way a person opens it, and the press has to land before the
      // page is asked to settle: pressing on a timer raced the capture and sometimes shot a
      // closed sheet.
      const pressed = await evaluate(`(() => { const key = document.querySelector('.key-lyrics'); if (!key) return false; key.click(); return true; })()`);
      if (!pressed) return { file, ok: false, settled: false, state: "", numbers: null, note: "the transport has no Lyrics key" };
      let open = false;
      for (let tries = 0; tries < 40 && !open; tries += 1) {
        open = Boolean(await evaluate("(() => { const panel = document.querySelector('.lyrics-panel'); return !!panel && panel.getBoundingClientRect().height > 0; })()"));
        if (!open) await delay(100);
      }
      if (!open) return { file, ok: false, settled: false, state: "", numbers: null, note: "the Lyrics key did not open the sheet" };
    }

    if (screen === "launch-search") {
      // Typed, not assigned: React's onChange does not fire from a value setter, and a synthetic
      // input event is not worth fighting. Input.insertText goes through the browser's own text
      // path, so the box behaves exactly as it does under a pair of hands.
      const focused = await evaluate(`(() => { const input = document.querySelector('.s-input'); if (!input) return false; input.focus(); return document.activeElement === input; })()`);
      if (!focused) return { file, ok: false, settled: false, state: "", numbers: null, note: "the search page has no box to type in" };
      await client.send("Input.insertText", { text: "low tide" }, session);
      const value = await evaluate("document.querySelector('.s-input')?.value ?? ''");
      if (value !== "low tide") return { file, ok: false, settled: false, state: "", numbers: null, note: `the box holds "${value}" after typing` };
      // The box debounces before it asks, so wait for the answer rather than for a timer.
      let found = 0;
      for (let tries = 0; tries < 40 && !found; tries += 1) {
        found = Number(await evaluate("document.querySelectorAll('.s-row, .s-result, [role=\"option\"]').length")) || 0;
        if (!found) await delay(150);
      }
      if (!found) return { file, ok: false, settled: false, state: "", numbers: null, note: "the search never answered" };
    }

    if (screen === "liked-hover") {
      // The panel, the tape and the label all follow the hand, so the still is taken with the
      // hand actually on a row: the pointer is moved through the page's own event.
      // The list arrives with the first page of songs, so the row is waited for rather than
      // assumed: a still taken before it lands would fail for the wrong reason.
      let hovered = false;
      for (let tries = 0; tries < 60 && !hovered; tries += 1) {
        hovered = Boolean(await evaluate(`(() => {
          const row = document.querySelectorAll(".liked-list .tracklist li")[2];
          if (!row) return false;
          row.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
          return true;
        })()`));
        if (!hovered) await delay(100);
      }
      if (!hovered) return { file, ok: false, settled: false, state: "", numbers: null, note: "the Liked list has no third row to point at" };
      // The shell is sampled from the cover on a canvas, so it lands a frame or two later.
      for (let tries = 0; tries < 40; tries += 1) {
        const shell = String(await evaluate(`getComputedStyle(document.querySelector(".top-tape")).getPropertyValue("--liked-shell")`)).trim();
        if (shell && shell.toLowerCase() !== "#c9a03c") break;
        await delay(100);
      }
    }

    if (screen === "library-artists-count") {
      // The filing is changed through the control, not by a prop: a still that reached the
      // second order some other way would not show what pressing it does.
      // The control arrives with the filing it sorts, so it is waited for rather than assumed:
      // pressing before it lands failed this screen intermittently and looked like a broken crate.
      let opened = false;
      for (let tries = 0; tries < 60 && !opened; tries += 1) {
        opened = Boolean(await evaluate(`(() => { const button = document.querySelector('.crate-sort-button'); if (!button) return false; button.click(); return true; })()`));
        if (!opened) await delay(150);
      }
      if (!opened) return { file, ok: false, settled: false, state: "", numbers: null, note: "the Artists tab has no sort control" };
      let chosen = false;
      for (let tries = 0; tries < 20 && !chosen; tries += 1) {
        chosen = Boolean(await evaluate(`(() => {
          const option = Array.from(document.querySelectorAll('.crate-sort-menu [role="option"]')).find((item) => item.textContent === 'Most records');
          if (!option) return false;
          option.click();
          return true;
        })()`));
        if (!chosen) await delay(100);
      }
      if (!chosen) return { file, ok: false, settled: false, state: "", numbers: null, note: "the sort menu never offered Most records" };
    }

    if (screen === "crate-return") {
      const front = () => evaluate("document.querySelector('.crate-caption strong')?.textContent ?? ''");
      const press = (key) =>
        evaluate(`(() => {
          const box = document.querySelector('.crate-box');
          if (!box) return false;
          box.focus();
          box.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true }));
          return true;
        })()`);
      const waitFor = async (expression, tries = 40) => {
        for (let attempt = 0; attempt < tries; attempt += 1) {
          if (await evaluate(expression)) return true;
          await delay(150);
        }
        return false;
      };

      if (!(await waitFor("Boolean(document.querySelector('.crate-caption strong'))"))) {
        return { file, ok: false, settled: false, state: "", numbers: null, note: "the Artists tab drew no crate front" };
      }
      const first = await front();
      for (let flips = 0; flips < 3; flips += 1) {
        if (!(await press("ArrowRight"))) return { file, ok: false, settled: false, state: "", numbers: null, note: "the crate has no box to flip" };
        await delay(120);
      }
      const flipped = await front();
      if (!flipped || flipped === first) {
        return { file, ok: false, settled: false, state: "", numbers: null, note: `the crate stayed on "${first}" through three flips` };
      }
      if (!(await press("Enter"))) return { file, ok: false, settled: false, state: "", numbers: null, note: "the crate has no box to open" };
      if (!(await waitFor("Boolean(document.querySelector('.detail-head .key'))"))) {
        return { file, ok: false, settled: false, state: "", numbers: null, note: `Enter on "${flipped}" opened no record` };
      }
      const pressed = await evaluate(`(() => {
        const back = Array.from(document.querySelectorAll('.detail-head .key')).find((button) => button.textContent.trim() === 'Back');
        if (!back) return false;
        back.click();
        return true;
      })()`);
      if (!pressed) return { file, ok: false, settled: false, state: "", numbers: null, note: "the record page has no Back button" };
      if (!(await waitFor("Boolean(document.querySelector('.crate-caption strong'))"))) {
        return { file, ok: false, settled: false, state: "", numbers: null, note: "Back did not return to the crate" };
      }
      const returned = await front();
      if (returned !== flipped) {
        return { file, ok: false, settled: false, state: "", numbers: null, note: `left on "${flipped}", came back to "${returned}"` };
      }
      probe = `left on ${flipped}, came back to ${returned}`;
    }

    const numbers = await evaluate("window.__settle()");
    if (probe && numbers) numbers.probe = probe;
    if (!numbers) return { file, ok: false, settled: false, state: "", numbers: null, note: "the page never reported that it stopped moving" };

    const state = describe(numbers);
    if (numbers.innerWidth !== size.width || numbers.innerHeight !== size.height) {
      return { file, ok: false, settled: true, state, numbers, note: `viewport ${numbers.innerWidth}x${numbers.innerHeight}, pinned ${size.width}x${size.height}` };
    }

    const clip = clipFor(screen, numbers, size);
    const shot = await client.send("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }, session);
    if (!shot.result?.data) return { file, ok: false, settled: true, state, numbers, note: "the browser returned no image" };
    // eslint-disable-next-line no-undef -- node's Buffer, not the browser's
    await writeFile(file, Buffer.from(shot.result.data, "base64"));
    return { file, ok: true, settled: true, state: clip ? `${state} [cut ${clip.width}x${clip.height} at ${clip.x},${clip.y}]` : state, numbers, note: "" };
  } finally {
    await client.send("Target.closeTarget", { targetId: created.result.targetId });
  }
}

/**
 * Where a picture for the page is cut. The shelf is cut on its lowest plank, never through the
 * tapes standing on it; the deck pair is cut to the cassette, so both frames are the same box and
 * only the record and the shell colour differ.
 */
function clipFor(screen, numbers, size) {
  if (screen === "launch-shelf") {
    const bottom = numbers?.plankBottom;
    if (!bottom) return null;
    return { x: 0, y: 0, width: size.width, height: Math.min(size.height, bottom) };
  }
  if (screen === "launch-search") {
    // Cut under the first section of the answer, so the still ends on a whole list instead of
    // slicing the next section's heading at the frame edge.
    const bottom = numbers?.searchSectionBottom;
    if (!bottom) return null;
    return { x: 0, y: 0, width: size.width, height: Math.min(size.height, bottom + 12) };
  }
  if (screen === "launch-deck-a" || screen === "launch-deck-b") {
    if (!numbers?.cassetteWidth) return null;
    const margin = 16;
    const x = Math.max(0, numbers.cassetteLeft - margin);
    const y = Math.max(0, numbers.cassetteTop - margin);
    return {
      x,
      y,
      width: Math.min(size.width - x, numbers.cassetteWidth + margin * 2),
      height: Math.min(size.height - y, numbers.cassetteHeight + margin * 2),
    };
  }
  return null;
}

/** What was on screen, in one line. */
function describe(numbers) {
  const parts = [];
  if (numbers.tapes !== null && numbers.tapes !== undefined) {
    parts.push(`${numbers.tapes} tapes in ${numbers.rows} rows, wall ${numbers.wallClientWidth}px wide, ${numbers.wallHeight}px tall (content ${numbers.wallScrollHeight}px), tape ${numbers.slotHeight}px`);
  }
  if (numbers.sheetTop !== null && numbers.sheetTop !== undefined) {
    parts.push(`deck ${numbers.deckHeight}px at ${numbers.deckTop}`);
    parts.push(`sheet ${numbers.sheetTop}..${numbers.sheetBottom} (${numbers.sheetHeight}px)`);
    parts.push(`scroller ${numbers.scrollerHeight}/${numbers.scrollerScrollHeight}`);
    parts.push(`credit at ${numbers.creditTop}`);
    parts.push(`deck ${numbers.deckLeft}..${numbers.deckRight}, sheet ${numbers.sheetLeft}..${numbers.sheetRight}, main ${numbers.mainLeft}..${numbers.mainRight}`);
  }
  if (numbers.navFromBrand !== null && numbers.navFromBrand !== undefined) {
    parts.push(`tabs ${numbers.navFromBrand}px from the brand, right group ${numbers.rightGutter}px from the edge`);
  }
  // The lit tab's ink, the face it is painted on, and the ratio between them, with the room it was
  // taken in: a capture that cannot say its own contrast is a picture somebody has to interpret.
  if (numbers.tabContrast !== null && numbers.tabContrast !== undefined) {
    parts.push(`tab ink ${numbers.tabInk} on ${numbers.tabFace} = ${numbers.tabContrast}:1 in ${numbers.theme}`);
  } else {
    parts.push(`tab ink not measured in ${numbers.theme}`);
  }
  if (numbers.searchResults !== null && numbers.searchResults !== undefined) {
    parts.push(`${numbers.searchResults} results, first section ends at ${numbers.searchSectionBottom}`);
  }
  if (numbers.probe) parts.push(String(numbers.probe));
  if (numbers.spineArtBox) parts.push(`spine art: ${numbers.spineArtBox}`);
  if (numbers.ledgeArtBox) parts.push(`ledge art: ${numbers.ledgeArtBox}`);
  parts.push(`page ${numbers.documentScrollHeight} tall, scrolled ${numbers.documentScrollTop}`);
  return `  [${parts.join(", ")}]`;
}

/**
 * The rules the lyric sheet has to keep, whatever size it is shot at: the page itself never
 * scrolls, the sheet is inside the viewport, and the credit scrolls with the lyrics rather than
 * pinning to the foot of the paper where it clips the last line.
 */
function foldFault(shot) {
  const n = shot.numbers;
  if (!n) return "no numbers to judge";
  if (n.documentScrollHeight > n.innerHeight) return `the page scrolls: ${n.documentScrollHeight} tall in ${n.innerHeight}`;
  if (n.documentScrollTop !== 0) return `the page is scrolled to ${n.documentScrollTop}`;
  if (n.sheetBottom === null || n.sheetBottom === undefined) return "the sheet is not on screen";
  if (n.sheetBottom > n.innerHeight) return `the sheet ends at ${n.sheetBottom}, below the ${n.innerHeight} viewport`;
  if (n.creditInsideScroller === false) return "the credit is outside the scrolling lyrics";
  // The paper keeps the page's outer margin: a sheet welded to the window edge is what this
  // catches. In the two-column layout the sheet's left edge is a column gap, not a gutter, so
  // only the right gutter is checked there.
  const GUTTER = 24;
  const rightGutter = n.innerWidth - (n.sheetRight ?? 0);
  if (rightGutter < GUTTER) return `the sheet ends ${rightGutter}px from the window edge`;
  if (n.innerWidth <= 1020 && (n.sheetLeft ?? 0) < GUTTER) {
    return `the sheet starts ${n.sheetLeft}px from the window edge`;
  }
  return "";
}

/** Does this settled frame hold what this screen is supposed to hold? */
function expectation(screen, size, shot) {
  // The header reads as two groups with the slack between them: the tabs a fixed distance from
  // the brand, and the right-hand group on the same margin as the rest of the page.
  const n = shot.numbers;
  // The same cover rule in both places that draw one: an image sized at auto is painted at its
  // own pixels and clipped, so only its top-left corner shows inside the tape.
  if (n && n.artBoxFits === false) {
    return `cover art is drawn outside its tape (${n.spineArtBox ?? n.ledgeArtBox ?? "no box"})`;
  }
  if (n && n.navFromBrand !== null && n.navFromBrand !== undefined) {
    if (Math.abs(n.navFromBrand - HEADER.navFromBrand) > HEADER.tolerance) {
      return `the tabs sit ${n.navFromBrand}px from the brand, expected ${HEADER.navFromBrand}`;
    }
    if (Math.abs(n.rightGutter - HEADER.rightGutter) > HEADER.tolerance) {
      return `the right group ends ${n.rightGutter}px from the window edge, expected ${HEADER.rightGutter}`;
    }
  }
  if (screen === "liked") {
    // The list is the reason the tab exists, so the tape is capped: a tape that grows with the
    // window would push the songs off the page at the floor size.
    if (!n || n.topTapeHeight === null || n.topTapeHeight === undefined) return "the Liked songs tape is missing";
    if (n.topTapeHeight > n.innerHeight * 0.3) {
      return `the tape is ${n.topTapeHeight}px of a ${n.innerHeight}px window`;
    }
  }
  if (screen === "liked-hover") {
    // The tape, its label and the panel all stand for the same record. A tape left on the
    // collection's gold while the panel shows a cover is the defect, and so is a label that
    // still reads the collection.
    if (!n || !n.panelTitle) return "the Liked panel is empty while a row is under the hand";
    if (n.tapeTitle !== n.panelTitle) {
      return `the tape's label reads ${JSON.stringify(n.tapeTitle)} while the panel shows ${JSON.stringify(n.panelTitle)}`;
    }
    if (!n.tapeShell || n.tapeShell.toLowerCase() === "#c9a03c") {
      return `the tape's shell is still the collection's gold (${n.tapeShell}) while a record is under the hand`;
    }
    if (!n.tapeShellDeep || n.tapeShellDeep.toLowerCase() === "#8a6a1f") {
      return `the tape's deep shade is still the collection's gold (${n.tapeShellDeep}) while a record is under the hand`;
    }
  }
  if (screen === "app") {
    // The playing state is the whole point of this screen: a record on the tape and the line
    // being sung printed under the artist. A blank tape or a label with no line is the fault.
    if (!n || !n.labelLine) return "the tape's label carries no sung line";
  }
  if (screen.startsWith("launch-")) {
    if (!n) return "the screen reported nothing";
    if (screen === "launch-shelf") {
      // The shot is cut on a plank: no plank in frame means the cut would go through the tapes.
      if (!n.plankBottom) return "no shelf plank is in frame to cut on";
      if (!n.tapes || n.tapes < 20) return `only ${n.tapes} tapes are mounted, expected the shelf to be full`;
    }
    if (screen === "launch-crate") {
      if (!n.crateFrontName) return "the crate shows no front record";
      if (n.crateRailOff) return "the rail is off";
      if (!n.crateRailWidth) return "the rail is not on screen";
    }
    if (screen === "launch-album" && (n.albumSides ?? 0) < 2) {
      return `the album page shows ${n.albumSides} sides, expected both`;
    }
    if (screen === "launch-search") {
      if (!n.searchResults) return "the search page shows no results";
      if (!n.searchQuery) return "the search box is empty";
    }
    if (screen.startsWith("launch-deck")) {
      if (!n.labelLine) return "the label carries no sung line";
      if (!n.cassetteWidth) return "the cassette is not on screen";
    }
  }
  if (screen === "library-artists" || screen === "library-artists-count") {
    if (!n || !n.crateFrontName) return "the crate shows no front record";
    if (screen === "library-artists") {
      if (n.crateSortLabel !== "Artist (A-Z, then #)") return `the control reads "${n.crateSortLabel}", expected the letter filing`;
      if (n.crateRailOff) return "the rail is off in the letter filing";
      if (!n.crateDividers) return "the letter filing draws no divider tabs";
    } else {
      // Filed by count: the control says so, the rail is closed to 28px, and the front record is
      // an artist holding the most records in the fixture (three).
      if (n.crateSortLabel !== "Most records") return `the control reads "${n.crateSortLabel}" after choosing Most records`;
      if (n.crateRailWidth !== 28) return `the rail is ${n.crateRailWidth}px wide, expected 28 in the count filing`;
      if (n.crateDividers) return `the count filing still draws ${n.crateDividers} letter tabs`;
      if (n.crateFrontRecords !== 3) return `the front record holds ${n.crateFrontRecords} records, expected the busiest artist's 3`;
    }
  }
  if (screen === "lyrics-words") {
    // Every word boundary in the source has to survive to the screen with a gap at it: in Arabic
    // two words with no space between them do not read as two words, they read as one wrong one.
    const words = n?.lyricWords;
    if (!words) return "the sheet has no line with more than one word";
    if (words.count !== WORDS_IN_FIRST_LINE) return `${words.count} words on the line, expected ${WORDS_IN_FIRST_LINE}`;
    // A boundary is measured against the line it is on, not against a number copied from another
    // screen. The bug this exists for: on a real Arabic sheet every healthy boundary measured 11 to
    // 13px and the collapsed one measured 7, which is 0.58 of the line's own median - a gap you can
    // see, wide enough to pass a `< 3` check, and still one wrong word on screen. This sheet's line
    // measures a uniform 5px at this size, which is healthy for its font, so an absolute floor
    // borrowed from the other measurement would fail a good line and say nothing about a bad one.
    const sorted = [...words.gaps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const tight = words.gaps.filter((gap) => gap < 2 || gap < median * 0.75);
    if (tight.length) {
      return `${tight.length} of ${words.gaps.length} word boundaries are collapsed (${words.gaps.join(", ")}; the line's median is ${median}px)`;
    }
    // Every line of this sheet is Arabic, including the one that opens with a digit and a Latin
    // word, so every line has to have resolved right to left.
    const wrong = (n?.lyricDirections ?? []).filter((direction) => direction !== "rtl");
    if (wrong.length) return `${wrong.length} of ${n.lyricDirections.length} lines did not resolve right to left`;
  }
  if (screen === "lyrics-local") {
    // The words come from the file beside the song, so an empty sheet means the sidecar never
    // reached the panel: that is the fault, and it looks exactly like a fixture problem.
    if (!n) return "the sheet reported nothing";
    if ((n.lyricLines ?? 0) < 4) return `${n.lyricLines ?? 0} lyric lines on the sheet, expected the sidecar's`;
    if (!n.lyricTimed) return "the sheet is not following the song: the sidecar's timing did not arrive";
  }
  if (screen.startsWith("lyrics")) {
    const fault = foldFault(shot);
    if (fault) return fault;
  }
  if (screen === "library") {
    // The shelf is the screen he looks at most, and its gate is a set of relationships rather than
    // a pixel count: tapes may not be painted over each other, because a still of overlapping
    // tapes looks like a shelf and cannot be used. The count floor and the wall checks below are
    // the rest of it.
    if (!n) return "the shelf reported nothing";
    if ((n.overlappingTapes ?? 0) > 0) return `${n.overlappingTapes} pairs of tapes are drawn over each other`;
  }
  if (screen === "album-page") {
    // A record page rests on two relationships: the sleeve is square, and the art fills it. Both
    // are rules the app holds everywhere, and both broke for real this afternoon - a square box
    // with the picture inside it letterboxed, and a sleeve whose art was drawn at its own size.
    if (!n?.sleeve) return "the record page has no sleeve";
    if (!n.sleeve.square) return `the sleeve is ${n.sleeve.width}x${n.sleeve.height}, which is not square`;
    if (n.sleeve.fit !== "cover") return `the sleeve's art is drawn ${n.sleeve.fit}, and print fills its label`;
    if (n.sleeve.artFills === false) return "the sleeve's art does not fill the sleeve";
  }
  if (screen === "now-playing") {
    // The transport is the thing a hand reaches for, so its gate is a relationship to the hand:
    // every key at least 44px tall, and no two keys drawn over each other.
    if (!n?.keys) return "the deck has no transport keys";
    if (n.keys.minHeight < 44) return `the smallest transport key is ${n.keys.minHeight}px tall, under the 44 a hand needs`;
    if (n.keys.overlaps > 0) return `${n.keys.overlaps} pairs of transport keys are drawn over each other`;
  }
  if (screen === "local-album") {
    // The record page for a folder: the sleeve draws the cover the files carried, and the rows
    // are the album's tracks, so a page with no sleeve and no rows is the fault this catches.
    if (!n) return "the screen reported nothing";
    if (!n.sleeveBox) return "the local album page has no sleeve";
    if (!n.trackRows) return "the local album page lists no tracks";
  }
  const want = EXPECT[`${screen}@${size.width}x${size.height}`];
  if (!want) return "";
  if (!shot.numbers || shot.numbers.tapes === null) return "the screen has no shelf, but this size expects one";
  // The rack mounts the rows in view plus a row of slack, so the count is a floor, not an
  // exact number: what it catches is a shelf that laid out one tape instead of the rack.
  if (shot.numbers.tapes < want.leastTapes) {
    return `${shot.numbers.tapes} tapes mounted, expected at least ${want.leastTapes}`;
  }
  // The rack wraps, so it no longer scrolls sideways: a row that runs past the wall is a tape
  // nobody can reach.
  if (shot.numbers.wallWidth > shot.numbers.wallClientWidth + 1) {
    return `the rack runs ${shot.numbers.wallWidth - shot.numbers.wallClientWidth}px past the wall`;
  }
  // The wall is full of planks, not a board with one row at the foot: its content covers it.
  if (shot.numbers.wallScrollHeight < shot.numbers.wallHeight - 1) {
    return `the rows cover ${shot.numbers.wallScrollHeight}px of a ${shot.numbers.wallHeight}px wall`;
  }
  if (!shot.numbers.rows) return "the wall laid out no rows";
  // The local shelf exists to show local tapes and a printed card beside the records. A frame
  // with none of them is a shelf that has not finished laying out, however many tapes it holds.
  if (want.leastLocal && (shot.numbers.localTapes ?? 0) < want.leastLocal) {
    return `${shot.numbers.localTapes ?? 0} local tapes in frame, expected at least ${want.leastLocal}`;
  }
  if (want.leastPaper && (shot.numbers.paperTapes ?? 0) < want.leastPaper) {
    return `${shot.numbers.paperTapes ?? 0} paper tapes in frame, expected at least ${want.leastPaper}`;
  }
  return "";
}

async function main() {
  const requested = process.argv.slice(2);
  // A name that is not a screen used to shoot nothing and exit 0, which is the same shape as the
  // typecheck that read no files: the run looks like a pass because it did no work.
  const unknown = requested.filter((name) => !SCREENS.includes(name));
  if (unknown.length) {
    console.error(`No such screen: ${unknown.join(", ")}. Known screens: ${SCREENS.join(", ")}`);
    process.exitCode = 1;
    return;
  }
  const screens = requested.length ? requested : SCREENS;
  if (!screens.length) {
    console.error("No screens to shoot, so this run proves nothing.");
    process.exitCode = 1;
    return;
  }
  await mkdir(OUT, { recursive: true });

  // A server left running from another checkout answers these URLs with that checkout's code,
  // and --strictPort fails silently underneath it, so every shot would be of the wrong build
  // while looking perfectly normal. Refuse to shoot rather than hand back someone else's pixels.
  if (await serving()) {
    console.error(`Port ${PORT} is already serving. Kill that server and run again: the shots would come from it, not from this checkout.`);
    process.exitCode = 1;
    return;
  }

  const server = spawn(
    "npx",
    ["vite", "--config", "scripts/ui-shots/vite.config.mjs", "--port", String(PORT), "--strictPort"],
    // Own process group, so the finally below stops vite itself and not just the npx wrapper.
    // A vite left behind keeps the port and quietly serves later shots from a stale build.
    { stdio: "ignore", detached: true },
  );
  let client = null;
  try {
    let up = false;
    for (let waited = 0; waited < 30000 && !up; waited += 250) {
      await delay(250);
      up = await serving();
    }
    if (!up) throw new Error(`the screenshot server never answered on port ${PORT}`);

    client = await devtools();
    const results = [];
    for (const screen of screens) {
      for (const size of SIZES) {
        const shot = await shoot(client, screen, size);
        const wrong = expectation(screen, size, shot);
        results.push({ screen, ...size, ...shot, wrong });
        const note = shot.note ? `  [${shot.note}]` : "";
        console.log(`${shot.ok && !wrong ? "wrote" : "FAILED"} ${shot.file}${shot.state}${note}${wrong ? `  [${wrong}]` : ""}`);
      }
    }
    const failed = results.filter((entry) => !entry.ok || !entry.settled || entry.wrong);
    // Every screen asked for, at every size, has to have produced a result. A run that shot fewer
    // frames than it was asked for is a run that skipped work, not one that passed.
    const expected = screens.length * SIZES.length;
    if (results.length !== expected) {
      console.error(`shot ${results.length} of ${expected} frames: ${screens.length} screens at ${SIZES.length} sizes.`);
      process.exitCode = 1;
      return;
    }
    console.log(`${results.length - failed.length}/${results.length} frames held.`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    client?.close();
    try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill(); }
  }
}

void main();
