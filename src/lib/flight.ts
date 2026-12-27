/** The move from shelf to deck: lift, turn to face the viewer, slide into the well. */
let flying = false;

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const pose = (x: number, y: number, scale: number, turn: number, tip = 0) =>
  `perspective(900px) translate3d(${x}px, ${y}px, 0) scale(${scale}) rotateY(${turn}deg) rotateX(${tip}deg)`;

export async function flyToDeck(
  source: HTMLElement,
  openDeck: () => void,
  play: () => void,
): Promise<void> {
  if (flying) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {

    openDeck();
    play();
    return;
  }
  flying = true;

  const rect = source.getBoundingClientRect();
  const width = source.offsetWidth;
  const height = source.offsetHeight;
  const left = rect.left + (rect.width - width) / 2;
  const top = rect.top + (rect.height - height) / 2;

  // The stage hangs off <body>, so it outlives the screen the tape came from.
  const stage = document.createElement("div");
  stage.className = "flight";
  stage.setAttribute("aria-hidden", "true");

  const box = document.createElement("div");
  Object.assign(box.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  // The flight carries only the printed label. The unmodified cover appears when the deck opens.
  const spine = document.createElement("div");
  spine.className = "flight-spine";
  if (source.firstElementChild) spine.append(source.firstElementChild.cloneNode(true));
  box.append(spine);
  stage.append(box);
  document.body.append(stage);
  source.style.visibility = "hidden";

  let current = pose(0, 0, 1.07, 0, -6);
  const move = async (next: string, duration: number, easing: string) => {
    const animation = box.animate([{ transform: current }, { transform: next }], {
      duration,
      easing,
      fill: "forwards",
    });
    current = next;
    await animation.finished;
  };


  try {
    await move(pose(-(width + height) / 2, -48, 1, -90), 380, "ease-in-out");
    openDeck();
    window.scrollTo(0, 0);
    await frame();
    await frame();
    const well = document.querySelector<HTMLElement>(".well");
    if (!well) return;
    const view = well.closest<HTMLElement>(".view");
    // The incoming screen is still sliding in; aim at where the well will rest.
    const drift = view ? new DOMMatrix(getComputedStyle(view).transform).m41 : 0;
    const target = well.getBoundingClientRect();
    const slot = target.top + 8;
    const size = Math.min(180, target.width * 0.34, slot);
    const x = target.left - drift + target.width / 2 - (left + width + size / 2);

    const y = slot - size / 2 - (top + height / 2);
    await move(pose(x, y, size / height, -90), 460, "cubic-bezier(.3, .1, .2, 1)");
    // Everything below the slot is inside the deck. Nothing is there yet, so this is unseen.
    stage.style.clipPath = `inset(0 0 ${window.innerHeight - slot}px 0)`;
    await move(pose(x, y + size, size / height, -90), 300, "ease-in");
  } finally {
    stage.remove();
    source.style.visibility = "";
    flying = false;
    play();
  }
}
