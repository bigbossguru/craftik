import { cn } from "@/lib/utils";

/** One choice out of a few, as a row of toggle buttons. */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {options.map(([v, text]) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "h-9 rounded-lg border px-3 text-sm",
              value === v ? "border-stamp bg-stamp/10 text-stamp font-medium" : "hover:bg-muted",
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
