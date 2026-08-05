"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Star, StarHalf } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StarRatingProps {
  value: number | null;
  onChange: (newRating10: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

export function ratingToStars(rating10: number | null) {
  if (rating10 == null) return { full: 0, half: false, empty: 5 };
  const stars = Math.max(0, Math.min(10, rating10)) / 2;
  const full = Math.floor(stars);
  const fraction = stars - full;
  const half = fraction >= 0.25 && fraction < 0.75;
  return { full, half, empty: 5 - full - (half ? 1 : 0) };
}

export function StarRating({ value, onChange, disabled = false, size = "md" }: StarRatingProps) {
  const [displayValue, setDisplayValue] = useState(value);
  const [expanded, setExpanded] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [pressedIndex, setPressedIndex] = useState<number | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerRef = useRef<{ id: number; startX: number; startY: number } | null>(null);
  const expandedRef = useRef(false);
  const dragValueRef = useRef<number | null>(null);

  useEffect(() => setDisplayValue(value), [value]);
  useEffect(() => () => clearTimer(), []);

  function clearTimer() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }

  function valueFromPointer(clientX: number, steps: number) {
    const bounds = rowRef.current?.getBoundingClientRect();
    if (!bounds) return 1;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - bounds.left) / bounds.width));
    return Math.max(1, Math.min(steps, Math.floor(ratio * steps) + 1));
  }

  function beginExpanded(clientX: number) {
    expandedRef.current = true;
    setExpanded(true);
    const next = valueFromPointer(clientX, 10);
    dragValueRef.current = next;
    setDragValue(next);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    rowRef.current?.setPointerCapture(event.pointerId);
    pointerRef.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY };
    setPressedIndex(valueFromPointer(event.clientX, 5));
    timerRef.current = setTimeout(() => beginExpanded(event.clientX), LONG_PRESS_MS);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!expandedRef.current) {
      if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > MOVE_TOLERANCE_PX) {
        clearTimer();
        setPressedIndex(null);
      }
      return;
    }
    const next = valueFromPointer(event.clientX, 10);
    dragValueRef.current = next;
    setDragValue(next);
  }

  function finish(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    clearTimer();
    if (!cancelled) {
      const next = expandedRef.current
        ? dragValueRef.current ?? valueFromPointer(event.clientX, 10)
        : valueFromPointer(event.clientX, 10);
      setDisplayValue(next);
      onChange(next);
    }
    pointerRef.current = null;
    expandedRef.current = false;
    dragValueRef.current = null;
    setPressedIndex(null);
    setDragValue(null);
    setExpanded(false);
  }

  const compact = ratingToStars(displayValue);
  const iconSize = size === "sm" ? "h-5 w-5" : "h-7 w-7";
  const cellSize = size === "sm" ? 24 : 32;
  const visibleValue = expanded ? dragValue ?? displayValue ?? 0 : displayValue ?? 0;

  return (
    <div
      ref={rowRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-valuemin={1}
      aria-valuemax={10}
      aria-valuenow={displayValue ?? undefined}
      aria-disabled={disabled}
      className={cn(
        "flex touch-none select-none overflow-hidden rounded-md transition-[width] duration-200",
        expanded ? "ease-out" : "ease-in",
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      )}
      style={{ width: `${(expanded ? 10 : 5) * cellSize}px` }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finish(event)}
      onPointerCancel={(event) => finish(event, true)}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = Math.max(1, Math.min(10, (displayValue ?? 0) + (event.key === "ArrowRight" ? 1 : -1)));
        setDisplayValue(next);
        onChange(next);
      }}
    >
      {expanded
        ? Array.from({ length: 10 }, (_, index) => {
            const score = index + 1;
            return (
              <span
                key={score}
                className="flex shrink-0 items-center justify-center transition-all duration-150 ease-in-out"
                style={{ width: cellSize, opacity: expanded ? 1 : 0 }}
              >
                <Star className={cn(iconSize, "transition-all duration-150 ease-in-out", score <= visibleValue ? "fill-accent text-accent" : "text-muted-foreground/40")} />
              </span>
            );
          })
        : Array.from({ length: 5 }, (_, index) => {
            const isFull = index < compact.full;
            const isHalf = index === compact.full && compact.half;
            const isPressed = pressedIndex === index + 1;
            return (
              <span key={index} className="flex shrink-0 items-center justify-center" style={{ width: cellSize }}>
                {isHalf ? (
                  <StarHalf className={cn(iconSize, "fill-accent text-accent transition-all duration-150 ease-in-out", isPressed && "scale-110")} />
                ) : (
                  <Star className={cn(iconSize, "transition-all duration-150 ease-in-out", isFull ? "fill-accent text-accent" : "text-muted-foreground/40", isPressed && "scale-110")} />
                )}
              </span>
            );
          })}
    </div>
  );
}
