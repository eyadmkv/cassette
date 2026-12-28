import { useCallback, useEffect, useRef, useState } from "react";
import { angleOf, clamp01, dragValue, knobAngle, readoutVisible, stepValue } from "./lib/knob";

/**
 * The volume wheel, as one of the deck's round controls.
 *
 * It is drawn in the deck's own coordinates so it can sit on the control strip, sized
 * with the parts around it. Dragging measures the change of angle from where the drag
 * started, so the wheel never jumps to the pointer. Arrow keys step it, Home and End
 * take it to the ends. The number appears while it is being turned and fades a moment
 * later, so the strip stays quiet. Every change goes out through `onChange` (the caller
 * throttles the network) and the value the gesture ended on through `onCommit`.
 */

const SIZE = 40;
const CENTER = SIZE / 2;
const FACE = 13.5;
const LIMIT = 135;

const point = (angle: number, radius: number): [number, number] => {
  const radians = (angle * Math.PI) / 180;
  return [CENTER + Math.sin(radians) * radius, CENTER - Math.cos(radians) * radius];
};

const arcPath = (from: number, to: number, radius: number): string => {
  const [x1, y1] = point(from, radius);
  const [x2, y2] = point(to, radius);
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

export function VolumeKnob({
  value,
  disabled,
  onChange,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  const face = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ angle: number; value: number } | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shown, setShown] = useState(clamp01(value));
  const [turning, setTurning] = useState(false);
  const [changedAt, setChangedAt] = useState(0);
  const [clock, setClock] = useState(0);

  useEffect(() => {
    if (!drag.current) setShown(clamp01(value));
  }, [value]);

  useEffect(
    () => () => {
      if (hide.current) clearTimeout(hide.current);
    },
    [],
  );

  const wake = () => {
    setChangedAt(Date.now());
    setClock(Date.now());
    if (hide.current) clearTimeout(hide.current);
    hide.current = setTimeout(() => setClock(Date.now()), 1_300);
  };

  const angleAt = useCallback((clientX: number, clientY: number): number | null => {
    const node = face.current;
    if (!node) return null;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    return angleOf(clientX - (box.left + box.width / 2), clientY - (box.top + box.height / 2));
  }, []);

  const start = (event: React.PointerEvent<SVGSVGElement>) => {
    if (disabled) return;
    const at = angleAt(event.clientX, event.clientY);
    if (at === null) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { angle: at, value: shown };
    setTurning(true);
    wake();
  };

  const move = (event: React.PointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current) return;
    const at = angleAt(event.clientX, event.clientY);
    if (at === null) return;
    const next = dragValue(current.value, current.angle, at);
    drag.current = { angle: at, value: next };
    if (next === current.value) return;
    setShown(next);
    onChange(next);
    wake();
  };

  const end = (event: React.PointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    setTurning(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onCommit(current.value);
    wake();
  };

  const key = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (disabled) return;
    const step = event.shiftKey ? 0.1 : 0.05;
    let next: number | null = null;
    if (event.key === "ArrowUp" || event.key === "ArrowRight") next = stepValue(shown, 1, step);
    else if (event.key === "ArrowDown" || event.key === "ArrowLeft") next = stepValue(shown, -1, step);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = 1;
    if (next === null) return;
    event.preventDefault();
    setShown(next);
    onChange(next);
    onCommit(next);
    wake();
  };

  const angle = knobAngle(shown);
  const percent = Math.round(shown * 100);
  const reading = readoutVisible(turning, changedAt, Math.max(clock, changedAt));

  return (
    <svg
      ref={face}
      className={turning ? "knob turning" : "knob"}
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent} percent`}
      aria-disabled={disabled || undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={key}
    >
      <defs>
        <radialGradient id="knob-metal" cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="#f7f8f9" />
          <stop offset="1" stopColor="#aeb4b9" />
        </radialGradient>
      </defs>
      <path className="knob-track" d={arcPath(-LIMIT, LIMIT, 16)} />
      {percent > 0 && <path className="knob-fill" d={arcPath(-LIMIT, angle, 16)} />}
      {[-135, -90, -45, 0, 45, 90, 135].map((tick) => {
        const [x1, y1] = point(tick, 18);
        const [x2, y2] = point(tick, 19.4);
        return <line key={tick} className="knob-tick" x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
      <circle className="knob-face" cx={CENTER} cy={CENTER} r={FACE} fill="url(#knob-metal)" />
      <circle className="knob-edge" cx={CENTER} cy={CENTER} r={FACE} />
      <line
        className="knob-pointer"
        x1={point(angle, 8)[0]}
        y1={point(angle, 8)[1]}
        x2={point(angle, 12)[0]}
        y2={point(angle, 12)[1]}
      />
      <rect className="knob-focus-inner" x="-1.25" y="-1.25" width={SIZE + 2.5} height={SIZE - 2.5} rx="3" />
      <rect className="knob-focus-outer" x="-3.75" y="-3.75" width={SIZE + 7.5} height={SIZE + 2.5} rx="5" />
      {reading && (
        <g className="knob-readout-group">
          <rect x={CENTER - 10} y={CENTER - 6} width="20" height="12" rx="2" />
          <text className="knob-readout" x={CENTER} y={CENTER + 3} textAnchor="middle">
            {percent}
          </text>
        </g>
      )}
    </svg>
  );
}
