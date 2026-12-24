import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { formatDay } from "./format";
import styles from "./DatePicker.module.css";

const EDGE_GAP = 8;

interface DatePickerProps {
  label: string;
  name: string;
  /** YYYY-MM-DD, or whatever else the URL held. */
  defaultValue: string;
  /** The only days that can be picked, as YYYY-MM-DD in any order. */
  tradingDays: string[];
  /** The control shown until JavaScript runs. */
  fallback: React.ReactNode;
  className?: string;
  submitOnPick?: boolean;
}

// Local, not UTC, because the calendar works in the browser's own time zone.
function dateFromIso(text: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return undefined;
  const [year, month, dayOfMonth] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(year, month - 1, dayOfMonth);
  return isoFromDate(date) === text ? date : undefined;
}

function isoFromDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const subscribeToNothing = () => () => {};

export function DatePicker(props: DatePickerProps) {
  const { label, name, defaultValue, tradingDays, fallback, className = "", submitOnPick } = props;
  const isHydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const [value, setValue] = useState(defaultValue);
  const [isOpen, setIsOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const valueId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsidePress = (e: PointerEvent) => {
      if (!field.current?.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [isOpen]);

  // Keeps the calendar on screen when its field sits near the right edge.
  useLayoutEffect(() => {
    const calendar = popover.current;
    if (!calendar) return;
    const overflow = calendar.getBoundingClientRect().right - document.documentElement.clientWidth + EDGE_GAP;
    if (overflow > 0) calendar.style.left = `${-overflow}px`;
  }, [isOpen]);

  if (!isHydrated) {
    return (
      <label className={className}>
        <span>{label}</span>
        {fallback}
      </label>
    );
  }

  const selected = dateFromIso(value);
  const selectable = new Set(tradingDays);
  const oldestFirst = [...tradingDays].sort();
  const firstDay = dateFromIso(oldestFirst[0] ?? "");
  const lastDay = dateFromIso(oldestFirst.at(-1) ?? "");

  const close = () => {
    setIsOpen(false);
    trigger.current?.focus();
  };

  const pick = (date: Date) => {
    const picked = isoFromDate(date);
    close();
    if (picked === value) return;
    flushSync(() => setValue(picked));
    if (submitOnPick) input.current?.form?.requestSubmit();
  };

  // Not a <label>: one would pass every click inside the calendar on to the button.
  return (
    <div
      ref={field}
      className={className}
      onKeyDown={(e) => {
        if (e.key === "Escape" && isOpen) close();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setIsOpen(false);
      }}
    >
      <span id={labelId}>{label}</span>
      <input ref={input} type="hidden" name={name} value={value} />
      <span className={styles.anchor}>
        <button
          ref={trigger}
          type="button"
          className={styles.trigger}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-labelledby={`${labelId} ${valueId}`}
          onClick={() => setIsOpen(!isOpen)}
        >
          <span id={valueId}>{selected ? formatDay(value) : value}</span>
          <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
            <rect x="2" y="3" width="12" height="11" rx="1.5" />
            <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
          </svg>
        </button>
        {isOpen && (
          <div ref={popover} className={styles.popover} role="dialog" aria-label={label}>
            <DayPicker
              className={styles.calendar}
              mode="single"
              required
              autoFocus
              captionLayout="dropdown"
              weekStartsOn={1}
              selected={selected}
              defaultMonth={selected ?? lastDay}
              startMonth={firstDay}
              endMonth={lastDay}
              disabled={(date) => !selectable.has(isoFromDate(date))}
              onSelect={pick}
            />
          </div>
        )}
      </span>
    </div>
  );
}
