import { Key01 } from "@untitledui/icons";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Overlay";
import { useNavigation } from "@/hooks/useNavigation";

/** Shown where a provider must be picked but none has credentials yet. */
export function NoProvidersState({ what }: { what: string }) {
  const { openSettings } = useNavigation();
  return (
    <EmptyState
      icon={<Key01 className="size-5" />}
      title="No provider configured"
      description={`Add a provider's API key in Settings → Providers to ${what}.`}
      action={
        <Button
          variant="primary"
          size="sm"
          onClick={() => openSettings("providers")}
        >
          Open Settings → Providers
        </Button>
      }
    />
  );
}
