import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { TOOLS, toolHref } from "./tools";

export function ToolGrid() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {TOOLS.map((tool) => {
        const { slug, title, description, icon: Icon, ready } = tool;
        const body = (
          <>
            <Icon className="text-primary mt-0.5 size-6 shrink-0" aria-hidden />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">{title}</h3>
                {!ready && <Badge variant="secondary">Скоро</Badge>}
              </div>
              <p className="text-muted-foreground text-sm">{description}</p>
            </div>
          </>
        );
        const box = "bg-card flex h-full gap-4 rounded-xl border p-4";
        return (
          <li key={slug} data-testid="tool-card">
            {ready ? (
              <Link
                href={toolHref(tool)}
                className={cn(box, "hover:border-primary focus-visible:ring-ring/50 outline-none focus-visible:ring-3")}
              >
                {body}
              </Link>
            ) : (
              <div className={cn(box, "opacity-70")}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
