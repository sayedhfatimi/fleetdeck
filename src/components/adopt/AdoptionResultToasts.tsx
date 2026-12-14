import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useEffect, useSyncExternalStore } from "react";
import { useNavigation } from "@/hooks/useNavigation";
import { adoptionWatches, describeAdoptResult } from "@/lib/adoptionToasts";
import { showNotice } from "@/lib/notice";

function AdoptionWatcher({ runId }: { runId: string }) {
  const report = useQuery(api.adopt.getAdoptReport, { runId });
  const { openActivity } = useNavigation();
  useEffect(() => {
    if (!report) return;
    const notice = describeAdoptResult(report);
    if (!notice) return;
    adoptionWatches.remove(runId);
    showNotice(
      notice,
      {
        label: "View run",
        onClick: () => openActivity({ tab: "adoption", runId }),
      },
      10_000,
    );
  }, [report, runId, openActivity]);
  return null;
}

/** Announces each started adoption run's result, wherever the user is. Mount once. */
export function AdoptionResultToasts() {
  const runs = useSyncExternalStore(
    adoptionWatches.subscribe,
    adoptionWatches.list,
  );
  return (
    <>
      {runs.map((runId) => (
        <AdoptionWatcher key={runId} runId={runId} />
      ))}
    </>
  );
}
