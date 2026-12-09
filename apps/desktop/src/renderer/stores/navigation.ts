import { create } from "zustand";
import { formatRoute, parseRoute, type Route } from "../app/routes";

type NavigationState = {
  route: Route;
  navigate: (route: Route) => void;
};

export const useNavigation = create<NavigationState>()((set) => ({
  route: parseRoute(window.location.hash),
  navigate: (route) => {
    const hash = formatRoute(route);
    if (window.location.hash !== hash) window.location.hash = hash;
    set({ route });
  },
}));

window.addEventListener("hashchange", () => {
  useNavigation.setState({ route: parseRoute(window.location.hash) });
});
