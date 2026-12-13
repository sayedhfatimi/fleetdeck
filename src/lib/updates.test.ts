import { describe, expect, it } from "vitest";
import type { UpdateStatus } from "./tauri";
import { updateNotice } from "./updates";

const status = (over: Partial<UpdateStatus>): UpdateStatus => ({
  currentVersion: "0.1.0",
  availableVersion: "0.2.0",
  notes: null,
  readyToInstall: false,
  mode: "selfUpdate",
  ...over,
});

describe("updateNotice", () => {
  it("offers install for a self-updating build", () => {
    expect(updateNotice(status({ mode: "selfUpdate" }))).toEqual({
      badge: "Update Ready",
      message: "FleetDeck v0.2.0 has been downloaded and signature-verified.",
      canInstall: true,
    });
  });

  it("points package-manager installs at the package manager", () => {
    expect(updateNotice(status({ mode: "packageManager" }))).toEqual({
      badge: "Update Available",
      message:
        "FleetDeck v0.2.0 is available. This copy was installed with a package manager, so update it there: on Arch, fleetdeck-bin from the AUR; for a .deb or .rpm, download the new package from the GitHub release.",
      canInstall: false,
    });
  });

  it("returns null when updates are unavailable", () => {
    expect(updateNotice(status({ mode: "unavailable" }))).toBeNull();
  });

  it("returns null without an available version", () => {
    expect(updateNotice(status({ availableVersion: null }))).toBeNull();
  });
});
