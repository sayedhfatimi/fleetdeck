import { createContext, useContext } from "react";
import type { ActivityRoute } from "@/lib/navigation";

export type Navigation = {
  /** Opens the Activity & Sync page at the given tab (and run, if any). */
  openActivity(route: ActivityRoute): void;
};

export const NavigationContext = createContext<Navigation>({
  openActivity: () => {},
});

export function useNavigation(): Navigation {
  return useContext(NavigationContext);
}
