"use client";

import { createPortal } from "react-dom";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type ModalSize = "sm" | "md" | "lg";

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Optional description shown under the title. */
  description?: string;
  /** sm 400px, md 640px (default), lg 960px (DESIGN_SYSTEM §5.4). */
  size?: ModalSize;
  /** Footer content (secondary action left, primary action right). */
  footer?: ReactNode;
  /**
   * When false, Escape and overlay clicks do NOT close the modal
   * (ConfirmDialog for dangerous actions, DESIGN_SYSTEM §5.4).
   */
  dismissable?: boolean;
}

// DESIGN_SYSTEM §5.4: sm 400px, md 640px, lg 960px.
const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "sm:max-w-[400px]",
  md: "sm:max-w-[640px]",
  lg: "sm:max-w-[960px]",
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Shared modal/dialog (DESIGN_SYSTEM §5.4): h3 title, close X, overlay
 * neutral-900 50%, 200ms ease-out, Esc + overlay click close (unless
 * dismissable=false), focus trap, focus restored on close. Mobile renders as
 * a full-screen sheet sliding from the bottom.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  description,
  size = "md",
  footer,
  dismissable = true,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!open) {
      setMounted(false);
      return;
    }
    const frame = requestAnimationFrame(() => setMounted(true));
    const previouslyFocused = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (dismissable) onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      // Visibility is checked via computed style, not offsetParent: jsdom
      // has no layout engine, so offsetParent is always null there (and
      // would wrongly empty this list in component tests).
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((element) => {
        if (element.hidden) return false;
        if ((element as HTMLInputElement).type === "hidden") return false;
        const style = window.getComputedStyle(element);
        return style.visibility !== "hidden" && style.display !== "none";
      });
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, onClose, dismissable]);

  if (!open) return null;

  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      onClick={dismissable ? onClose : undefined}
    >
      <div
        className="absolute inset-0 bg-neutral-900/50 motion-reduce:transition-none"
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className={`relative max-h-[90vh] w-full overflow-y-auto rounded-t-lg bg-white p-6 shadow-xl outline-none transition-all duration-base ease-out motion-reduce:transition-none sm:rounded-lg ${SIZE_CLASSES[size]} ${mounted ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"}`}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h3 className="text-h3 text-neutral-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-md px-2 py-1 text-neutral-500 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            ✕
          </button>
        </div>
        {description ? (
          <p id={descriptionId} className="mb-4 text-body-sm text-neutral-500">
            {description}
          </p>
        ) : null}
        {children}
        {footer ? (
          <div className="mt-6 flex items-center justify-between gap-3 border-t border-neutral-200 pt-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
