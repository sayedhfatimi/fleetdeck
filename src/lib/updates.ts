import type { UpdateStatus } from "./tauri";

export type UpdateNotice = {
  badge: string;
  message: string;
  canInstall: boolean;
};

/** What to tell the user about an available update, or null if nothing to say. */
export function updateNotice(status: UpdateStatus): UpdateNotice | null {
  const version = status.availableVersion;
  if (!version) return null;
  switch (status.mode) {
    case "selfUpdate":
      return {
        badge: "Update Ready",
        message: `FleetDeck v${version} has been downloaded and signature-verified.`,
        canInstall: true,
      };
    case "packageManager":
      return {
        badge: "Update Available",
        message: `FleetDeck v${version} is available. This copy was installed with a package manager, so update it there: on Arch, fleetdeck-bin from the AUR; for a .deb or .rpm, download the new package from the GitHub release.`,
        canInstall: false,
      };
    default:
      return null;
  }
}
