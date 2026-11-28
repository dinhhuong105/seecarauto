import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant =
  "primary" | "secondary" | "accent" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

// DESIGN_SYSTEM §5.1. Focus ring is primary-500 2px + offset 2px for every
// variant. Hover darkens one step where the token scale has a darker step
// (primary → primary-700, secondary → neutral-100, ghost → primary-50).
// Accent and danger have no darker token in M01-06, so hover uses
// brightness-95 instead of inventing a color outside the tokens.
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary-600 text-white hover:bg-primary-700 focus-visible:ring-primary-500",
  secondary:
    "border border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-100 focus-visible:ring-primary-500",
  accent:
    "bg-accent-500 text-neutral-900 hover:brightness-95 focus-visible:ring-primary-500",
  danger:
    "bg-error-600 text-white hover:brightness-95 focus-visible:ring-primary-500",
  ghost:
    "bg-transparent text-primary-700 hover:bg-primary-50 focus-visible:ring-primary-500",
};

// DESIGN_SYSTEM §5.1: sm 32px (in tables), md 40px (default), lg 48px (CTA).
const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-base",
};

/**
 * Shared button (DESIGN_SYSTEM §5.1). Disabled state is neutral-200
 * background + neutral-500 text (never opacity-only). Loading shows a
 * spinner + "Đang xử lý…" and disables clicks.
 */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  children,
  className = "",
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors duration-fast focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:bg-neutral-200 disabled:text-neutral-500 motion-reduce:transition-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <>
          <svg
            className="h-4 w-4 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
            />
          </svg>
          <span>Đang xử lý…</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
