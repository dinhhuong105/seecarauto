"use client";

import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";

export interface TooltipProps {
  /** Text shown on hover AND on keyboard focus (max 1 sentence, no links). */
  label: string;
  children: ReactNode;
}

/**
 * Shared tooltip (DESIGN_SYSTEM §5.5): shows on hover/focus after a 300ms
 * delay, hides on Escape, blur or mouse leave. Reachable by keyboard focus,
 * not only mouse hover.
 */
export function Tooltip({ label, children }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tooltipId = useId();

  function show() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(true), 300);
  }

  function hide() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setVisible(false);
  }

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") hide();
  }

  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement, {
        "aria-describedby": visible ? tooltipId : undefined,
      })
    : children;

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={handleKeyDown}
    >
      {trigger}
      {visible ? (
        <span
          role="tooltip"
          id={tooltipId}
          className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs text-white shadow-lg"
        >
          {label}
        </span>
      ) : null}
    </span>
  );
}
