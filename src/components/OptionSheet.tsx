import { X } from "lucide-react";
export type Option<T> = { value: T; label: string; hint?: string };

/**
 * A full-width list of choices behind a filter chip. Chips used to cycle through
 * their values, which is impossible to browse on a phone; this shows every
 * option at once and marks the one in use.
 */
export default function OptionSheet<T extends string | number>({
  title,
  options,
  value,
  onClose,
  onPick,
}: {
  title: string;
  options: Option<T>[];
  value: T;
  onClose: () => void;
  onPick: (value: T) => void;
}) {
  return (
    <div className="settings">
      <div className="settings-head">
        <h2>{title}</h2>
        <button className="close" aria-label="Close" onClick={onClose}>
          <X size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
      <div className="settings-scroll">
        <div className="opt-list">
          {options.map((option) => (
            <button
              key={String(option.value)}
              className={`opt-row${option.value === value ? " on" : ""}`}
              onClick={() => {
                onPick(option.value);
                onClose();
              }}
            >
              <span className="opt-label">{option.label}</span>
              {option.hint ? <span className="opt-hint">{option.hint}</span> : null}
              <span className="tick" aria-hidden="true">
                ✓
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
