"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label?: string;
  error?: string;
  helperText?: string;
  options: SelectOption[];
  placeholder?: string;
  /** "native" (default): styled <select> for short lists. "combobox": input + searchable listbox for long lists. */
  mode?: "native" | "combobox";
  value?: string;
  onChange?: (value: string) => void;
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}

function ChevronDown() {
  return (
    <svg
      className="h-4 w-4 text-neutral-500"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/**
 * Shared select (DESIGN_SYSTEM §5.6): native <select> for short lists,
 * combobox with search + keyboard navigation for long lists. 40px high,
 * neutral-200 border, sm radius, focus border primary-500 + ring.
 * Errors show an inline message below the field (body-sm, error-600).
 */
export function Select({
  label,
  error,
  helperText,
  options,
  placeholder,
  mode = "native",
  value = "",
  onChange,
  id,
  name,
  disabled,
  required,
  className = "",
}: SelectProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = error
    ? `${fieldId}-error`
    : helperText
      ? `${fieldId}-hint`
      : undefined;

  if (mode === "combobox") {
    return (
      <Combobox
        label={label}
        error={error}
        helperText={helperText}
        options={options}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        fieldId={fieldId}
        messageId={messageId}
        name={name}
        disabled={disabled}
        required={required}
        className={className}
      />
    );
  }

  return (
    <div className="w-full">
      {label ? (
        <label
          htmlFor={fieldId}
          className="mb-1 block text-sm font-medium text-neutral-900"
        >
          {label}
        </label>
      ) : null}
      <div className="relative">
        <select
          id={fieldId}
          name={name}
          value={value}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={messageId}
          onChange={(event) => onChange?.(event.target.value)}
          className={`h-10 w-full appearance-none rounded-sm border bg-white px-3 pr-10 text-body text-neutral-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none ${error ? "border-error-600" : "border-neutral-200"} ${className}`}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
          <ChevronDown />
        </span>
      </div>
      <FieldMessage
        error={error}
        helperText={helperText}
        messageId={messageId}
      />
    </div>
  );
}

function FieldMessage({
  error,
  helperText,
  messageId,
}: {
  error?: string;
  helperText?: string;
  messageId?: string;
}) {
  if (error) {
    return (
      <p
        id={messageId}
        role="alert"
        className="mt-1 text-body-sm text-error-600"
      >
        {error}
      </p>
    );
  }
  if (helperText) {
    return (
      <p id={messageId} className="mt-1 text-body-sm text-neutral-500">
        {helperText}
      </p>
    );
  }
  return null;
}

function Combobox({
  label,
  error,
  helperText,
  options,
  placeholder,
  value,
  onChange,
  fieldId,
  messageId,
  name,
  disabled,
  required,
  className,
}: {
  label?: string;
  error?: string;
  helperText?: string;
  options: SelectOption[];
  placeholder?: string;
  value: string;
  onChange?: (value: string) => void;
  fieldId: string;
  messageId?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}) {
  const listboxId = `${fieldId}-listbox`;
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? "";
  const [inputValue, setInputValue] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Keep the displayed label in sync when the value changes externally.
  useEffect(() => {
    setInputValue(selectedLabel);
  }, [selectedLabel]);

  const filtered = useMemo(() => {
    const query = inputValue.trim().toLowerCase();
    if (!query) return options;
    return options.filter((option) =>
      option.label.toLowerCase().includes(query),
    );
  }, [inputValue, options]);

  const clampedActive = Math.min(activeIndex, Math.max(filtered.length - 1, 0));

  function choose(option: SelectOption) {
    onChange?.(option.value);
    setInputValue(option.label);
    setOpen(false);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
        return;
      }
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (open) {
        setActiveIndex((index) => Math.max(index - 1, 0));
      }
    } else if (event.key === "Enter") {
      if (open && filtered.length > 0) {
        event.preventDefault();
        choose(filtered[clampedActive]);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setInputValue(selectedLabel);
      setOpen(false);
    }
  }

  return (
    <div className="w-full">
      {label ? (
        <label
          htmlFor={fieldId}
          className="mb-1 block text-sm font-medium text-neutral-900"
        >
          {label}
        </label>
      ) : null}
      <div className="relative">
        <input
          ref={inputRef}
          id={fieldId}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={
            open && filtered.length > 0
              ? `${listboxId}-${clampedActive}`
              : undefined
          }
          aria-autocomplete="list"
          aria-invalid={error ? true : undefined}
          aria-describedby={messageId}
          autoComplete="off"
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          value={inputValue}
          onChange={(event) => {
            setInputValue(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Clicks on an option use onMouseDown (fires before blur), so
            // resetting here is safe: it restores the selected label when
            // the typed text matches no option.
            setOpen(false);
            setInputValue(selectedLabel);
          }}
          onKeyDown={handleKeyDown}
          className={`h-10 w-full rounded-sm border bg-white px-3 pr-10 text-body text-neutral-900 placeholder:text-neutral-500 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 motion-reduce:transition-none ${error ? "border-error-600" : "border-neutral-200"} ${className}`}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
          <ChevronDown />
        </span>
        {name ? <input type="hidden" name={name} value={value} /> : null}
        {open && !disabled && filtered.length > 0 ? (
          <ul
            id={listboxId}
            role="listbox"
            aria-label={label ?? placeholder ?? "Lựa chọn"}
            className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 shadow-md"
          >
            {filtered.map((option, index) => (
              <li
                key={option.value}
                id={`${listboxId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(option);
                }}
                onMouseEnter={() => setActiveIndex(index)}
                className={`cursor-pointer px-3 py-2 text-body text-neutral-900 ${
                  index === clampedActive ? "bg-primary-50" : ""
                } ${option.value === value ? "font-medium" : ""}`}
              >
                {option.label}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <FieldMessage
        error={error}
        helperText={helperText}
        messageId={messageId}
      />
    </div>
  );
}
