import { useId } from "react";

/** One choice of a few, side by side. The arrow keys move it. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly {
    readonly value: T;
    readonly label: string;
    readonly disabled?: boolean;
  }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <div className="segmented">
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
