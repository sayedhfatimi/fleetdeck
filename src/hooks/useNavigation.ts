import { createContext, useContext } from "react";
import type { ActivityRoute } from "@/lib/navigation";
import type { SettingsTab } from "@/pages/SettingsPage";

export type Navigation = {
  /** Opens the Activity & Sync page at the given tab (and run, if any). */
  openActivity(route: ActivityRoute): void;
  /** Opens Settings at the given tab. */
  openSettings(tab: SettingsTab): void;
};

export const NavigationContext = createContext<Navigation>({
  openActivity: () => {},
  openSettings: () => {},
});

export function useNavigation(): Navigation {
  return useContext(NavigationContext);
}
