import { useId } from "react";

/** One choice of a few, side by side. The arrow keys move it. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly {
    readonly value: T;
    readonly label: string;
    readonly disabled?: boolean;
  }[];
  value: T;
  onChange: (value: T) => void;
  /** What is being chosen, when no label beside it says so. */
  label?: string;
}) {
  const name = useId();
  return (
    <div
      className="segmented"
      {...(label ? { role: "radiogroup", "aria-label": label } : {})}
    >
      {options.map((option) => (
        <label
          key={option.value}
          data-checked={value === option.value}
          data-disabled={option.disabled || undefined}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
