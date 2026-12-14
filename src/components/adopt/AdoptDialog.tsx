import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FieldLabel, Input, Select, Textarea } from "@/components/ui/Controls";
import { NoProvidersState } from "@/components/ui/NoProvidersState";
import { SlideOver } from "@/components/ui/Overlay";
import { toast } from "@/components/ui/Toast";
import { useNavigation } from "@/hooks/useNavigation";
import { accountsState } from "@/lib/accounts";
import { ADOPT_KIND_LABELS, type AdoptKind, buildAdoptArgs } from "@/lib/adopt";
import { adoptionWatches, describeAdoptStart } from "@/lib/adoptionToasts";
import { showNotice } from "@/lib/notice";
import type { AccountOption } from "@/lib/providerCatalog";

/**
 * Adopts existing provider resources of the given `kinds` into FleetDeck.
 * Instances uses it for servers, Infrastructure for everything else.
 */
export function AdoptDialog({
  open,
  onClose,
  kinds,
  accounts,
  title,
  description,
}: {
  open: boolean;
  onClose: () => void;
  kinds: readonly AdoptKind[];
  /** Configured accounts; `undefined` while credential status loads. */
  accounts: readonly AccountOption[] | undefined;
  title: string;
  description: string;
}) {
  const startAdopt = useMutation(api.adopt.startAdopt);
  const { openActivity } = useNavigation();
  // The first offered account (the sandbox in Sandbox Mode) until the user
  // picks one, and again if their pick stops being offered.
  const [picked, setPicked] = useState<string | null>(null);
  const state = accountsState(accounts);
  const offered = accounts ?? [];
  const account =
    picked && offered.some((a) => a.id === picked)
      ? picked
      : (offered[0]?.id ?? "");
  const [kind, setKind] = useState<AdoptKind>(kinds[0] ?? "server");
  const [prefix, setPrefix] = useState("");
  const [ids, setIds] = useState("");
  const [labelKey, setLabelKey] = useState("");
  const [labelValue, setLabelValue] = useState("");
  const [tenant, setTenant] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) setErrorMsg(null);
  }, [open]);

  const handleAdopt = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const runId = await startAdopt(
        buildAdoptArgs({
          account,
          kind,
          ids,
          namePrefix: prefix,
          labelKey,
          labelValue,
          tenant,
        }),
      );
      adoptionWatches.add(runId);
      showNotice(describeAdoptStart({ kind, account }), {
        label: "View run",
        onClick: () => openActivity({ tab: "adoption", runId }),
      });
      onClose();
      setPrefix("");
      setIds("");
    } catch (err) {
      const message = (err as Error).message;
      setErrorMsg(message);
      toast.error(`Couldn't start the adoption: ${message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <span className="text-xs text-text-tertiary">
            Other fleets’ resources are never touched.
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={submitting || !account}
              onClick={() => void handleAdopt()}
            >
              {submitting ? "Starting…" : "Start Adoption"}
            </Button>
          </div>
        </>
      }
    >
      {state === "loading" ? (
        <p className="text-sm text-text-tertiary">Loading providers…</p>
      ) : state === "none" ? (
        <NoProvidersState what="adopt existing resources" />
      ) : (
        <div className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-border-error bg-bg-error-primary px-3.5 py-2.5 text-xs text-text-error-primary">
              {errorMsg}
            </div>
          )}
          <div className={kinds.length > 1 ? "grid grid-cols-2 gap-3" : ""}>
            <div>
              <FieldLabel label="Provider Account" />
              <Select
                value={account}
                onValueChange={setPicked}
                options={offered.map((a) => ({ value: a.id, label: a.label }))}
              />
            </div>
            {kinds.length > 1 && (
              <div>
                <FieldLabel label="Resource Kind" />
                <Select
                  value={kind}
                  onValueChange={(v) => setKind(v as AdoptKind)}
                  options={kinds.map((k) => ({
                    value: k,
                    label: ADOPT_KIND_LABELS[k],
                  }))}
                />
              </div>
            )}
          </div>

          <div>
            <FieldLabel label="Match by Name Prefix" />
            <Input
              placeholder="e.g. prod-worker-"
              tooltip="Matches resources whose provider name starts with this prefix (not supported for Reserved IPs)."
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel
              label="Match by Provider IDs"
              tooltip="Comma or newline-separated provider resource IDs."
            />
            <Textarea
              rows={2}
              className="font-mono text-xs"
              placeholder="e.g. 48291032, i-0abc123def"
              value={ids}
              onChange={(e) => setIds(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Label / Tag Key" />
              <Input
                placeholder="e.g. env"
                value={labelKey}
                onChange={(e) => setLabelKey(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel label="Label / Tag Value" />
              <Input
                placeholder="e.g. staging"
                value={labelValue}
                onChange={(e) => setLabelValue(e.target.value)}
              />
            </div>
          </div>

          <div>
            <FieldLabel label="Assign Project / Tenant" />
            <Input
              placeholder="e.g. legacy-infra"
              tooltip="Optional project label applied to adopted resources for cost grouping."
              value={tenant}
              onChange={(e) => setTenant(e.target.value)}
            />
          </div>
        </div>
      )}
    </SlideOver>
  );
}
