import type { FleetEvent, ResourceKind } from "@sayedhfatimi/convex-fleet";
import { describe, expect, it } from "vitest";
import { describeFleetEvent } from "./fleetEventText";

const quiet = { publicBootCallback: false };

function d(
  event: FleetEvent,
  name: string | undefined = "web-1",
  opts = quiet,
  kind: ResourceKind | undefined = "server",
) {
  return describeFleetEvent(event, { name, kind }, opts);
}

describe("describeFleetEvent", () => {
  it("status created notifies as success", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "creating",
      status: "created",
    });
    expect(r).toMatchObject({
      title: "web-1 is running",
      tone: "success",
      notify: true,
    });
  });

  it("status failed notifies as error", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "creating",
      status: "failed",
    });
    expect(r).toMatchObject({
      title: "web-1 failed",
      tone: "error",
      notify: true,
    });
  });

  it("status failed while failing over is quiet", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "creating",
      status: "failed",
      failingOver: true,
    });
    expect(r).toMatchObject({
      title: "web-1 failed; trying another region",
      tone: "info",
      notify: false,
    });
  });

  it("status deleted notifies as info", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "deleting",
      status: "deleted",
    });
    expect(r).toMatchObject({
      title: "web-1 was destroyed",
      tone: "info",
      notify: true,
    });
  });

  it("other status changes are quiet", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "created",
      status: "deleting",
    });
    expect(r).toMatchObject({
      title: "web-1: created → deleting",
      tone: "info",
      notify: false,
    });
  });

  it("booted is quiet success", () => {
    const r = d({ type: "booted", id: "x" });
    expect(r).toMatchObject({
      title: "web-1 finished booting",
      tone: "success",
      notify: false,
    });
  });

  it("bootMissed is quiet without a public boot callback", () => {
    const r = d({ type: "bootMissed", id: "x" });
    expect(r).toMatchObject({
      title: "web-1 didn't report its boot",
      tone: "warning",
      notify: false,
    });
    const loud = d({ type: "bootMissed", id: "x" }, "web-1", {
      publicBootCallback: true,
    });
    expect(loud).toMatchObject({ tone: "warning", notify: true });
  });

  it("refusals and stuck deletes carry the reason", () => {
    const cases: [FleetEvent, string][] = [
      [
        { type: "deleteRefused", id: "x", reason: "r1" },
        "Couldn't delete web-1",
      ],
      [
        { type: "deleteStuck", id: "x", reason: "r1" },
        "web-1 is stuck deleting",
      ],
      [
        { type: "updateRefused", id: "x", reason: "r1" },
        "Couldn't update web-1",
      ],
      [
        { type: "attachFailed", id: "x", reason: "r1", reservedIp: "1.2.3.4" },
        "Couldn't attach a reserved IP to web-1",
      ],
    ];
    for (const [event, title] of cases) {
      expect(d(event)).toMatchObject({
        title,
        body: "r1",
        tone: "error",
        notify: true,
      });
    }
  });

  it("sweepDeleted names the kind", () => {
    const r = d({
      type: "sweepDeleted",
      account: "a",
      kind: "reservedIp",
      providerId: "p",
      runId: "r",
    } as FleetEvent);
    expect(r).toMatchObject({
      title: "Sweep deleted an unmanaged reserved IP",
      tone: "warning",
      notify: true,
    });
    const s = d({
      type: "sweepDeleted",
      account: "a",
      kind: "sshKey",
      providerId: "p",
      runId: "r",
    } as FleetEvent);
    expect(s.title).toBe("Sweep deleted an unmanaged SSH key");
  });

  it("sweepReported and catalogChanged are quiet info", () => {
    expect(
      d({
        type: "sweepReported",
        account: "a",
        kind: "server",
        providerId: "p",
        reason: "x",
        runId: "r",
      } as FleetEvent),
    ).toMatchObject({
      title: "Sweep found unmanaged resources",
      tone: "info",
      notify: false,
    });
    expect(
      d({
        type: "catalogChanged",
        account: "a",
        field: "hourly",
        serverType: "cx",
      } as FleetEvent),
    ).toMatchObject({
      title: "Provider catalog changed",
      tone: "info",
      notify: false,
    });
  });

  it("falls back to A server without a name", () => {
    const r = describeFleetEvent(
      { type: "status", id: "x", previous: "creating", status: "created" },
      {},
      quiet,
    );
    expect(r.title).toBe("A server is running");
  });

  it("an unknown kind behaves as a server", () => {
    const r = d(
      { type: "status", id: "x", previous: "creating", status: "created" },
      "web-1",
      quiet,
      undefined,
    );
    expect(r).toMatchObject({ title: "web-1 is running", notify: true });
  });

  it("server creating to booted notifies as running", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "creating",
      status: "booted",
    });
    expect(r).toMatchObject({
      title: "web-1 is running",
      tone: "success",
      notify: true,
    });
  });

  it("server created to booted is quiet", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "created",
      status: "booted",
    });
    expect(r).toMatchObject({
      title: "web-1 finished booting",
      tone: "success",
      notify: false,
    });
  });

  it("a refused delete (deleting to created) is quiet", () => {
    const r = d({
      type: "status",
      id: "x",
      previous: "deleting",
      status: "created",
    });
    expect(r).toMatchObject({
      title: "web-1 is still running",
      tone: "info",
      notify: false,
    });
  });

  it("an image reaching created announces the snapshot", () => {
    const r = d(
      { type: "status", id: "x", previous: "creating", status: "created" },
      "snap-1",
      quiet,
      "image",
    );
    expect(r).toMatchObject({
      title: "Snapshot snap-1 is ready",
      tone: "success",
      notify: true,
    });
  });

  it("an image failing reports the snapshot", () => {
    const r = d(
      { type: "status", id: "x", previous: "creating", status: "failed" },
      "snap-1",
      quiet,
      "image",
    );
    expect(r).toMatchObject({
      title: "Snapshot snap-1 failed",
      tone: "error",
      notify: true,
    });
  });

  it("other kinds are quiet transitions", () => {
    const r = d(
      { type: "status", id: "x", previous: "creating", status: "created" },
      "fw-1",
      quiet,
      "firewall",
    );
    expect(r).toMatchObject({
      title: "fw-1: creating → created",
      tone: "info",
      notify: false,
    });
  });
});
