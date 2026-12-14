import { api } from "@convex/_generated/api";
import { Globe02, Plus, Trash01 } from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { FieldLabel, Input, Select } from "@/components/ui/Controls";
import { NoProvidersState } from "@/components/ui/NoProvidersState";
import { EmptyState } from "@/components/ui/Overlay";
import { ProviderBadge } from "@/components/ui/ResourceBadge";
import { useAccountOptions } from "@/hooks/useCredentialStatus";
import {
  type AccountOption,
  BASE_OS_IMAGES,
  formatLocationName,
  formatServerTypeName,
  getDefaultLocation,
  getDefaultServerType,
  getLocationOptions,
  getServerTypeOptions,
} from "@/lib/providerCatalog";

type CandidateDraft = {
  key: string;
  account: string;
  location: string;
  serverType: string;
  image: string;
};

function AvailabilityPanel({ regionName }: { regionName: string }) {
  const availability = useQuery(api.infrastructure.getRegionAvailability, {
    region: regionName,
  });

  if (!availability) return null;

  return (
    <div className="mt-3 space-y-2 border-t border-border-secondary pt-3">
      <div className="text-[11px] font-medium text-text-tertiary">
        Live Advisory Availability & Headroom
      </div>
      <div className="space-y-1.5">
        {availability.candidates.map((c) => (
          <div
            key={`${c.index}-${c.account}-${c.location}-${c.serverType}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg-secondary px-3 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-text-quaternary">
                #{c.index + 1}
              </span>
              <ProviderBadge provider={c.provider} />
              <span className="font-medium text-text-primary">
                {formatLocationName(c.provider, c.location)}
              </span>
              <span className="text-text-tertiary">
                · {formatServerTypeName(c.provider, c.serverType)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                tone={
                  c.available === true
                    ? "success"
                    : c.available === false
                      ? "error"
                      : "neutral"
                }
                dot
              >
                {c.available === true
                  ? "In Stock"
                  : c.available === false
                    ? "Out of Stock"
                    : "Stock Unknown"}
              </Badge>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A candidate moved to `account`, with that provider's default location and size. */
function candidateOn(
  c: Pick<CandidateDraft, "key" | "image">,
  account: string,
): CandidateDraft {
  return {
    ...c,
    account,
    location: getDefaultLocation(account),
    serverType: getDefaultServerType(account),
  };
}

/** A new fallback's account: the next configured one after the last candidate's. */
function nextFallbackAccount(
  accounts: readonly AccountOption[],
  last: string | undefined,
): string {
  const i = accounts.findIndex((a) => a.id === last);
  return accounts[(i + 1) % accounts.length]?.id ?? "";
}

export function RegionsPage() {
  const regions = useQuery(api.infrastructure.listRegions);
  const saveRegion = useMutation(api.infrastructure.saveRegion);
  const deleteRegion = useMutation(api.infrastructure.deleteRegion);
  const configured = useAccountOptions();
  const accountOptions = configured ?? [];
  const noProviders = configured !== undefined && configured.length === 0;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [candidates, setCandidates] = useState<CandidateDraft[]>([
    {
      key: "cand-0",
      account: "",
      location: "",
      serverType: "",
      image: "ubuntu-24.04",
    },
  ]);

  // Candidates on an account that isn't configured move to the first one.
  const firstAccount = configured?.[0]?.id;
  const offeredIds = (configured ?? []).map((a) => a.id).join(",");
  useEffect(() => {
    if (firstAccount === undefined) return;
    const offered = new Set(offeredIds.split(","));
    setCandidates((prev) =>
      prev.some((c) => !offered.has(c.account))
        ? prev.map((c) =>
            offered.has(c.account) ? c : candidateOn(c, firstAccount),
          )
        : prev,
    );
  }, [firstAccount, offeredIds]);
  const [error, setError] = useState<string | null>(null);

  const updateCandidate = (
    idx: number,
    patch: Partial<Omit<CandidateDraft, "key">>,
  ) => {
    setCandidates((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    );
  };

  const handleAccountChange = (idx: number, nextAccount: string) => {
    updateCandidate(idx, {
      account: nextAccount,
      location: getDefaultLocation(nextAccount),
      serverType: getDefaultServerType(nextAccount),
    });
  };

  const handleSave = async () => {
    setError(null);
    try {
      await saveRegion({
        name,
        description: description.trim() || undefined,
        candidates: candidates.map((c) => ({
          account: c.account,
          location: c.location.trim(),
          serverType: c.serverType.trim(),
          ...(c.image.trim() ? { image: c.image.trim() } : {}),
        })),
      });
      setName("");
      setDescription("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
          Failover Regions
        </h1>
        <p className="mt-1 text-sm text-text-tertiary">
          Declare ordered multi-provider candidate chains. When a provider
          refuses on capacity or quota, convex-fleet automatically fails over to
          the next candidate.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader
            title="New Failover Region"
            description="Pick providers, locations, and sizes in failover priority order."
          />
          {noProviders ? (
            <div className="p-5">
              <NoProvidersState what="declare a failover region" />
            </div>
          ) : (
            <div className="space-y-4 p-5">
              {error && (
                <div className="rounded-lg border border-border-error bg-bg-error-primary px-3 py-2 text-xs text-text-error-primary">
                  {error}
                </div>
              )}
              <div>
                <FieldLabel label="Region Name" />
                <Input
                  className="font-mono"
                  placeholder="e.g. eu-primary"
                  tooltip="A friendly alias (e.g. eu-primary) you pick when launching failover-enabled instances."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel label="Description" />
                <Input
                  placeholder="Hetzner Falkenstein → Helsinki → AWS Frankfurt"
                  tooltip="Optional note describing this failover chain."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-secondary">
                    Ordered Candidates
                  </span>
                  <Button
                    variant="tertiary"
                    size="xs"
                    onClick={() =>
                      setCandidates([
                        ...candidates,
                        candidateOn(
                          {
                            key: `cand-${Date.now()}-${candidates.length}`,
                            image: "ubuntu-24.04",
                          },
                          nextFallbackAccount(
                            accountOptions,
                            candidates.at(-1)?.account,
                          ),
                        ),
                      ])
                    }
                    iconLeading={<Plus className="size-3.5" />}
                  >
                    Add Fallback
                  </Button>
                </div>
                {candidates.map((cand, idx) => {
                  const locationOptions = getLocationOptions(cand.account);
                  const typeOptions = getServerTypeOptions(cand.account);
                  return (
                    <div
                      key={cand.key}
                      className="space-y-2.5 rounded-lg border border-border-secondary bg-bg-secondary p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-text-secondary">
                          Candidate #{idx + 1}
                          {idx === 0 ? " (Primary)" : " (Fallback)"}
                        </span>
                        {candidates.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove candidate ${idx + 1}`}
                            onClick={() =>
                              setCandidates(
                                candidates.filter((_, i) => i !== idx),
                              )
                            }
                            className="cursor-pointer text-text-quaternary transition-colors hover:text-text-error-primary"
                          >
                            <Trash01 className="size-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="space-y-2.5">
                        <div>
                          <span className="mb-1 block text-[11px] text-text-tertiary">
                            Provider
                          </span>
                          <Select
                            aria-label={`Candidate ${idx + 1} provider`}
                            value={cand.account}
                            options={accountOptions.map((a) => ({
                              value: a.id,
                              label: a.label,
                            }))}
                            onValueChange={(next) =>
                              handleAccountChange(idx, next)
                            }
                          />
                        </div>
                        <div>
                          <span className="mb-1 block text-[11px] text-text-tertiary">
                            Location
                          </span>
                          <Select
                            aria-label={`Candidate ${idx + 1} location`}
                            value={cand.location}
                            options={locationOptions}
                            onValueChange={(val) =>
                              updateCandidate(idx, { location: val })
                            }
                          />
                        </div>
                        <div>
                          <span className="mb-1 block text-[11px] text-text-tertiary">
                            Instance Size
                          </span>
                          <Select
                            aria-label={`Candidate ${idx + 1} instance size`}
                            value={cand.serverType}
                            options={typeOptions}
                            onValueChange={(val) =>
                              updateCandidate(idx, { serverType: val })
                            }
                          />
                        </div>
                        <div>
                          <span className="mb-1 block text-[11px] text-text-tertiary">
                            Operating System
                          </span>
                          <Select
                            aria-label={`Candidate ${idx + 1} operating system`}
                            value={cand.image}
                            onChange={(e) =>
                              updateCandidate(idx, { image: e.target.value })
                            }
                          >
                            {BASE_OS_IMAGES.map((img) => (
                              <option key={img.code} value={img.code}>
                                {img.label}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <Button
                variant="primary"
                className="w-full"
                disabled={!name.trim()}
                onClick={() => void handleSave()}
              >
                Save Failover Region
              </Button>
            </div>
          )}
        </Card>

        <div className="space-y-4 lg:col-span-3">
          {(regions ?? []).length === 0 ? (
            <EmptyState
              icon={<Globe02 className="size-5" />}
              title="No failover regions declared"
              description="Create a region with two or more candidates to test automatic capacity and quota failover across locations or clouds."
            />
          ) : (
            (regions ?? []).map((reg) => (
              <Card key={reg._id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-mono text-sm font-semibold text-text-primary">
                        {reg.name}
                      </h3>
                      <Badge tone="brand">
                        {reg.candidates.length} candidates
                      </Badge>
                    </div>
                    {reg.description && (
                      <p className="mt-1 text-xs text-text-tertiary">
                        {reg.description}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={`Delete region ${reg.name}`}
                    onClick={() => void deleteRegion({ id: reg._id })}
                  >
                    <Trash01 className="size-4 text-text-error-primary" />
                  </Button>
                </div>
                <AvailabilityPanel regionName={reg.name} />
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
