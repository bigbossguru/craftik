import { Badge } from "@/components/ui/badge";
import { TOOLS } from "./tools";

export function ToolGrid() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {TOOLS.map(({ slug, title, description, icon: Icon, ready }) => (
        <li
          key={slug}
          data-testid="tool-card"
          className="bg-card flex gap-4 rounded-xl border p-4"
        >
          <Icon className="text-primary mt-0.5 size-6 shrink-0" aria-hidden />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium">{title}</h3>
              {!ready && <Badge variant="secondary">Скоро</Badge>}
            </div>
            <p className="text-muted-foreground text-sm">{description}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
