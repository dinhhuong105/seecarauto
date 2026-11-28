import { forwardRef, useId, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

/**
 * Shared text input (DESIGN_SYSTEM §5.6): 40px high, neutral-200 border,
 * sm radius, focus border primary-500 + ring. Errors show an inline message
 * below the field (body-sm, error-600) — never a toast. The placeholder is a
 * format example, never a replacement for the label.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, helperText, id, className = "", ...rest },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = error
    ? `${inputId}-error`
    : helperText
      ? `${inputId}-hint`
      : undefined;
  return (
    <div className="w-full">
      {label ? (
        <label
          htmlFor={inputId}
          className="mb-1 block text-sm font-medium text-neutral-900"
        >
          {label}
        </label>
      ) : null}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={messageId}
        className={`h-10 w-full rounded-sm border bg-white px-3 text-body text-neutral-900 placeholder:text-neutral-500 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none ${error ? "border-error-600" : "border-neutral-200"} ${className}`}
        {...rest}
      />
      {error ? (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="mt-1 text-body-sm text-error-600"
        >
          {error}
        </p>
      ) : helperText ? (
        <p
          id={`${inputId}-hint`}
          className="mt-1 text-body-sm text-neutral-500"
        >
          {helperText}
        </p>
      ) : null}
    </div>
  );
});
