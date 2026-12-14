import { toast } from "@/components/ui/Toast";
import type { Notice } from "@/lib/adoptionToasts";

/** Shows a notice as a toast, with an optional action button. */
export function showNotice(
  notice: Notice,
  action?: { label: string; onClick: () => void },
  duration?: number,
): void {
  toast[notice.tone](notice.title, {
    ...(notice.description ? { description: notice.description } : {}),
    ...(action ? { action } : {}),
    ...(duration ? { duration } : {}),
  });
}
