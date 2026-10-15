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
      title={`${p.label} · ドラッグ、または左右キーで調整`}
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
