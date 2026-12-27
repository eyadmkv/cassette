import { paletteFromArtwork } from "./artwork-color";
import { DEFAULT_PALETTE, type Palette } from "./palette";

type FlightDetails = { title: string; artist: string; artworkUrl?: string };

const SVG = "http://www.w3.org/2000/svg";
let flying = false;

function shape(tag: string, attributes: Record<string, string>, text?: string): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

function buildCassette(details: FlightDetails, source: HTMLElement, palette: Palette): HTMLDivElement {
  const body = document.createElement("div");
  body.className = "flight-cassette";

  const front = document.createElement("div");
  front.className = "flight-cassette-front";
  const art = document.createElementNS(SVG, "svg");
  art.setAttribute("viewBox", "0 0 600 382");
  art.setAttribute("aria-hidden", "true");
  art.classList.add("flight-cassette-art");
  art.append(shape("rect", {x:"4",y:"4",width:"592",height:"366",rx:"18",fill:"#20252b",stroke:"#0e1012","stroke-width":"8"}));
  art.append(shape("rect", {x:"16",y:"16",width:"568",height:"342",rx:"12",fill:"none",stroke:"#ffffff","stroke-opacity":".2","stroke-width":"2"}));
  art.append(shape("rect", {x:"34",y:"28",width:"532",height:"250",rx:"8",fill:"var(--paper)"}));
  art.append(shape("rect", {x:"42",y:"32",width:"144",height:"144",rx:"3",fill:"#273b45"}));
  if (details.artworkUrl) {
    art.append(shape("image", {href:details.artworkUrl,x:"42",y:"32",width:"144",height:"144","preserveAspectRatio":"xMidYMid slice"}));
  }
  art.append(shape("text", {x:"202",y:"81",fill:"var(--paper-ink)","font-family":"Archivo,Segoe UI,sans-serif","font-size":"15","font-weight":"700"}, "SIDE A · C-90"));
  art.append(shape("text", {x:"202",y:"116",fill:"var(--paper-ink)","font-family":"Archivo,Segoe UI,sans-serif","font-size":"29","font-weight":"800"}, details.title));
  art.append(shape("text", {x:"202",y:"146",fill:"var(--paper-ink-secondary)","font-family":"Archivo,Segoe UI,sans-serif","font-size":"17","font-weight":"500"}, details.artist));
  art.append(shape("rect", {x:"34",y:"184",width:"532",height:"60",fill:palette.accent}));
  art.append(shape("rect", {x:"34",y:"252",width:"532",height:"5",fill:palette.accentDeep}));
  art.append(shape("rect", {x:"145",y:"177",width:"310",height:"74",rx:"37",fill:palette.accentDeep,stroke:"var(--paper)","stroke-width":"3"}));
  art.append(shape("rect", {x:"150",y:"182",width:"300",height:"64",rx:"32",fill:"#292c29"}));
  for (const x of [200,400]) {
    art.append(shape("circle", {cx:String(x),cy:"214",r:"31",fill:"#4a362b",stroke:"#927257","stroke-width":"3"}));
    art.append(shape("circle", {cx:String(x),cy:"214",r:"20",fill:"#eee6d3"}));
    art.append(shape("circle", {cx:String(x),cy:"214",r:"11",fill:"#232623"}));
    for (const angle of [0,60,120,180,240,300]) {
      art.append(shape("rect", {x:String(x-2),y:"193",width:"4",height:"8",rx:"1",fill:"#eee6d3",transform:`rotate(${angle} ${x} 214)`}));
    }
  }
  art.append(shape("path", {d:"M278 196v12M289 200v8M300 196v12M311 200v8M322 196v12",stroke:"#d2c6af","stroke-opacity":".7","stroke-width":"2"}));
  art.append(shape("path", {d:"M128 370 150 298Q153 290 162 290H438Q447 290 450 298L472 370Z",fill:"#171a1e",stroke:"#0e1012","stroke-width":"3"}));
  art.append(shape("circle", {cx:"186",cy:"332",r:"9",fill:"#0e1012",stroke:"#737a82","stroke-width":"2"}));
  art.append(shape("circle", {cx:"414",cy:"332",r:"9",fill:"#0e1012",stroke:"#737a82","stroke-width":"2"}));
  front.append(art);

  const back = document.createElement("div");
  back.className = "flight-cassette-back";
  const spineArt = source.querySelector<HTMLImageElement>(".tape-art");
  if (spineArt) {
    const image = spineArt.cloneNode(true) as HTMLImageElement;
    image.className = "flight-spine-art";
    back.append(image);
  }
  body.append(front, back);
  for (const side of ["top", "bottom", "left", "right"]) {
    const edge = document.createElement("div");
    edge.className = `flight-cassette-edge flight-cassette-edge-${side}`;
    body.append(edge);
  }
  return body;
}

const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;

function frame(x: number, y: number, z: number, scale: number, rx: number, ry: number, rz: number): string {
  return `translate3d(${x - 300}px, ${y - 191}px, ${z}px) rotateZ(${rz}deg) rotateY(${ry}deg) rotateX(${rx}deg) scale(${scale})`;
}

export async function flyToDeck(
  source: HTMLElement,
  openDeck: () => void,
  play: () => void,
  details: FlightDetails,
): Promise<void> {
  if (flying) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    play();
    openDeck();
    return;
  }
  flying = true;

  const palette = details.artworkUrl
    ? (await paletteFromArtwork(details.artworkUrl)) ?? DEFAULT_PALETTE
    : DEFAULT_PALETTE;
  const sourceRect = source.getBoundingClientRect();
  const startX = sourceRect.left + sourceRect.width / 2;
  const startY = sourceRect.top + sourceRect.height / 2;
  const endX = window.innerWidth / 2;
  const endY = window.innerHeight * 0.42;
  const endWidth = Math.min(880, Math.max(480, (window.innerHeight - 350) * 1.57)) - 28;
  const startScale = sourceRect.height / 600;
  const endScale = endWidth / 600;
  const dx = endX - startX;
  const lift = Math.min(160, Math.max(100, Math.abs(dx) * 0.18));
  const controlOne = {x:startX + dx * 0.18, y:Math.min(startY,endY) - lift};
  const controlTwo = {x:startX + dx * 0.82, y:Math.min(startY,endY) - lift * 1.05};
  const stage = document.createElement("div");
  stage.className = "flight";
  stage.setAttribute("aria-hidden", "true");
  const shadow = document.createElement("div");
  shadow.className = "flight-shadow";
  const box = buildCassette(details, source, palette);
  const shelf = source.closest<HTMLElement>(".shelf");

  try {
    // The front artwork is decoded before the flight appears, so the first frame is never a blank label.
    if (details.artworkUrl) {
      const cover = new Image();
      cover.src = details.artworkUrl;
      await cover.decode().catch(() => undefined);
    }
    const keyframes = [0, .16, .4, .72, .9, 1].map((time) => {
      const x = cubic(startX, controlOne.x, controlTwo.x, endX, time);
      const y = cubic(startY, controlOne.y, controlTwo.y, endY, time);
      const rotateY = 80 * (1 - time);
      const turnProgress = (80 - rotateY) / 80;
      // Apparent growth follows the turn: the cassette face opens toward the viewer first.
      const scale = startScale + (endScale - startScale) * (1 - Math.cos(turnProgress * Math.PI / 2));
      const rotateX = 7 * (1 - time) + 2 * Math.sin(Math.PI * time);
      const rotateZ = 90 * (1 - time);
      const z = 150 * Math.sin(Math.PI * time);
      return {offset:time,transform:frame(x,y,z,scale,rotateX,rotateY,rotateZ)};
    });
    const shadowFrames = [0, .16, .4, .72, .9, 1].map((time) => {
      const x = cubic(startX, controlOne.x, controlTwo.x, endX, time);
      const y = cubic(startY, controlOne.y, controlTwo.y, endY, time) + 96;
      const spread = .7 + Math.sin(Math.PI * time) * 1.3;
      const opacity = .42 - Math.sin(Math.PI * time) * .23;
      const blur = 5 + Math.sin(Math.PI * time) * 16;
      return {offset:time,transform:`translate3d(${x - 105}px, ${y - 18}px, 0) scaleX(${spread})`,opacity,filter:`blur(${blur}px)`};
    });

    // Give the shadow and 3D shell their exact origin pose before the browser can paint them.
    box.style.transform = keyframes[0].transform;
    shadow.style.transform = shadowFrames[0].transform;
    shadow.style.opacity = String(shadowFrames[0].opacity);
    shadow.style.filter = shadowFrames[0].filter;
    stage.append(shadow, box);
    document.body.append(stage);
    source.style.visibility = "hidden";
    shelf?.classList.add("is-flight-leaving");

    const travel = box.animate(keyframes, {duration:430,easing:"cubic-bezier(.2,.75,.25,1)",fill:"forwards"});
    const shadowTravel = shadow.animate(shadowFrames, {duration:430,easing:"cubic-bezier(.2,.75,.25,1)",fill:"forwards"});
    await travel.finished;
    void shadowTravel.finished;
    play();
    openDeck();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    box.animate([{opacity:1},{opacity:0}],{duration:150,easing:"ease-out",fill:"forwards"});
    await new Promise<void>((resolve) => window.setTimeout(resolve,160));
  } finally {
    stage.remove();
    source.style.visibility = "";
    shelf?.classList.remove("is-flight-leaving");
    flying = false;
  }
}
