import type { SelectOption } from "@/components/ui/Controls";
import type { AccountOption } from "@/lib/providerCatalog";

export type CatalogTab = "types" | "capabilities";

export const CATALOG_TABS: readonly { id: CatalogTab; label: string }[] = [
  { id: "types", label: "Synced Server Types" },
  { id: "capabilities", label: "Provider Capabilities Matrix" },
];

/** The Catalog's provider filter: every provider, or one account. */
export function catalogFilterOptions(
  accounts: readonly AccountOption[],
): SelectOption[] {
  return [
    { value: "", label: "All providers" },
    ...accounts.map((a) => ({ value: a.id, label: a.label })),
  ];
}
