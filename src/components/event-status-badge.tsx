import { Badge } from "@/components/ui/badge";
import type { Event } from "@/db/schema";

/**
 * One badge for the three lifecycle states, so "draft" looks the same on the
 * dashboard and on the event page. Purely presentational (no database access),
 * which is why it can be used from any server component.
 */

const STATUS_STYLES: Record<
  Event["status"],
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  draft: { label: "Draft", variant: "outline" },
  published: { label: "Published", variant: "default" },
  closed: { label: "Closed", variant: "secondary" },
};

export function EventStatusBadge({ status }: { status: Event["status"] }) {
  const { label, variant } = STATUS_STYLES[status];
  return <Badge variant={variant}>{label}</Badge>;
}
