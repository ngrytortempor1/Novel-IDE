import React, { useRef } from "react";

export function clampPanelWidth(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(240, Math.min(460, Math.round(value)))
    : fallback;
}

/** Pointer capture also makes resizing work outside the narrow grab area. */
export function PanelResizer(p: {
  className?: string;
  label: string;
  width: number;
  defaultWidth?: number;
  direction: 1 | -1;
  change(width: number): void;
}) {
  const origin = useRef<{ x: number; width: number } | null>(null);
  return (
    <div
      className={`panel-resizer${p.className ? ` ${p.className}` : ""}`}
      role="separator"
      aria-label={p.label}
      aria-orientation="vertical"
      aria-valuemin={240}
      aria-valuemax={460}
      aria-valuenow={p.width}
      tabIndex={0}
      title={`${p.label} · ドラッグ、左右キー、またはダブルクリックで既定値へ`}
      onDoubleClick={() => {
        if (p.defaultWidth !== undefined)
          p.change(clampPanelWidth(p.defaultWidth, p.width));
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        origin.current = { x: event.clientX, width: p.width };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!origin.current) return;
        p.change(
          clampPanelWidth(
            origin.current.width +
              p.direction * (event.clientX - origin.current.x),
            p.width,
          ),
        );
      }}
      onPointerUp={(event) => {
        origin.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => {
        origin.current = null;
      }}
      onLostPointerCapture={() => {
        origin.current = null;
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        let next: number | undefined;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight")
          next =
            p.width +
            p.direction *
              (event.key === "ArrowRight" ? 1 : -1) *
              (event.shiftKey ? 40 : 10);
        if (event.key === "Home") next = 240;
        if (event.key === "End") next = 460;
        if (next !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          p.change(clampPanelWidth(next, p.width));
        }
      }}
    />
  );
}

/** Generic horizontal/vertical resizer supporting px and container-% split ratios. */
export function AxisResizer(p: {
  className?: string;
  label: string;
  orientation: "horizontal" | "vertical";
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  direction?: 1 | -1;
  unit?: "px" | "%";
  containerRef?: React.RefObject<HTMLElement | null>;
  change(next: number): void;
}) {
  const origin = useRef<{ coord: number; value: number; span: number } | null>(
    null,
  );
  const clamp = (raw: number) =>
    Math.max(p.min, Math.min(p.max, Math.round(raw)));
  const dir = p.direction ?? 1;
  const step = p.step ?? (p.unit === "%" ? 2 : 12);

  return (
    <div
      className={`axis-resizer${p.className ? ` ${p.className}` : ""}`}
      role="separator"
      aria-label={p.label}
      aria-orientation={p.orientation}
      aria-valuemin={p.min}
      aria-valuemax={p.max}
      aria-valuenow={p.value}
      data-orientation={p.orientation}
      tabIndex={0}
      title={`${p.label} · ドラッグ・方向キー調整／ダブルクリックでリセット`}
      onDoubleClick={() => p.change(clamp(p.defaultValue))}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const rect = p.containerRef?.current?.getBoundingClientRect();
        const span =
          p.unit === "%" && rect
            ? p.orientation === "vertical"
              ? rect.width
              : rect.height
            : 1;
        origin.current = {
          coord: p.orientation === "vertical" ? event.clientX : event.clientY,
          value: p.value,
          span: Math.max(1, span),
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!origin.current) return;
        const coord =
          p.orientation === "vertical" ? event.clientX : event.clientY;
        const deltaPx = coord - origin.current.coord;
        const delta =
          p.unit === "%"
            ? (deltaPx / origin.current.span) * 100
            : deltaPx;
        p.change(clamp(origin.current.value + dir * delta));
      }}
      onPointerUp={(event) => {
        origin.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => {
        origin.current = null;
      }}
      onLostPointerCapture={() => {
        origin.current = null;
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        let next: number | undefined;
        const mult = event.shiftKey ? 3 : 1;
        if (
          p.orientation === "vertical" &&
          (event.key === "ArrowLeft" || event.key === "ArrowRight")
        ) {
          next =
            p.value + dir * (event.key === "ArrowRight" ? 1 : -1) * step * mult;
        } else if (
          p.orientation === "horizontal" &&
          (event.key === "ArrowUp" || event.key === "ArrowDown")
        ) {
          next =
            p.value + dir * (event.key === "ArrowDown" ? 1 : -1) * step * mult;
        } else if (event.key === "Home") {
          next = p.min;
        } else if (event.key === "End") {
          next = p.max;
        } else if (event.key === "Enter") {
          next = p.defaultValue;
        }
        if (next !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          p.change(clamp(next));
        }
      }}
    />
  );
}
