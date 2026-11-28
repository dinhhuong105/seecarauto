"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ToastKind = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastProps {
  kind: ToastKind;
  /** Short title. */
  title: string;
  /** Optional description under the title. */
  description?: string;
  /** Optional action (e.g. "Hoàn tác"). */
  action?: ToastAction;
  onClose?: () => void;
}

const KIND_STYLES: Record<
  ToastKind,
  { border: string; icon: string; path: string }
> = {
  success: {
    border: "border-success-600",
    icon: "text-success-600",
    path: "M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  },
  error: {
    border: "border-error-600",
    icon: "text-error-600",
    path: "M9.75 9.75l4.5 4.5m0-4.5l-4.5 4.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  },
  warning: {
    border: "border-warning-700",
    icon: "text-warning-700",
    path: "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z",
  },
  info: {
    border: "border-info-600",
    icon: "text-info-600",
    path: "M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  },
};

/**
 * Shared toast (DESIGN_SYSTEM §5.5): status icon + short title + optional
 * description, 4px left border in the status color. Never use a toast for
 * form input errors — those are inline. Use `role="status"` for
 * success/info/warning and `role="alert"` for errors.
 */
export function Toast({
  kind,
  title,
  description,
  action,
  onClose,
}: ToastProps) {
  const style = KIND_STYLES[kind];
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex items-start gap-3 rounded-md border-l-4 bg-white px-4 py-3 shadow-md transition-opacity duration-fast motion-reduce:transition-none ${style.border}`}
    >
      <span aria-hidden="true" className={`mt-0.5 shrink-0 ${style.icon}`}>
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d={style.path} />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-neutral-900">{title}</p>
        {description ? (
          <p className="mt-0.5 text-body-sm text-neutral-500">{description}</p>
        ) : null}
        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            className="mt-1 text-sm font-medium text-primary-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            {action.label}
          </button>
        ) : null}
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="shrink-0 rounded px-1 font-bold text-neutral-500 hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        >
          ✕
        </button>
      ) : null}
    </div>
  );
}

export interface ToastOptions {
  kind: ToastKind;
  title: string;
  description?: string;
  action?: ToastAction;
}

interface ToastItem extends ToastOptions {
  id: number;
}

const ToastContext = createContext<{
  showToast: (options: ToastOptions) => void;
} | null>(null);

/** Show a toast from any component inside `<ToastProvider>`. */
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return context;
}

/**
 * Toast provider (DESIGN_SYSTEM §5.5): auto-close 4s (6s for errors),
 * at most 3 stacked. The viewport is top-right on desktop and bottom
 * full-width on mobile.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (options: ToastOptions) => {
      const id = ++idRef.current;
      const duration = options.kind === "error" ? 6000 : 4000;
      setToasts((current) => [...current, { ...options, id }].slice(-3));
      timersRef.current.set(
        id,
        setTimeout(() => dismiss(id), duration),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <ToastContainer>
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            kind={toast.kind}
            title={toast.title}
            description={toast.description}
            action={toast.action}
            onClose={() => dismiss(toast.id)}
          />
        ))}
      </ToastContainer>
    </ToastContext.Provider>
  );
}

export function ToastContainer({ children }: { children: ReactNode }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2 sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:w-full sm:max-w-sm"
    >
      {children}
    </div>
  );
}
