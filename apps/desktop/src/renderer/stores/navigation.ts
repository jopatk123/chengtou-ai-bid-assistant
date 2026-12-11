import { create } from "zustand";
import { formatRoute, parseRoute, type Route } from "../app/routes";

const LAST_ROUTE_KEY = "navigation:last-route";

function storedRoute(): string {
  try {
    return localStorage.getItem(LAST_ROUTE_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberRoute(route: Route) {
  try {
    localStorage.setItem(LAST_ROUTE_KEY, formatRoute(route));
  } catch {
    // 本机存储不可用时不记录位置。
  }
}

/** 启动时没有明确链接就回到上次位置（M1-09-07）。 */
function initialRoute(): Route {
  const hash = window.location.hash;
  if (hash && hash !== "#" && hash !== "#/") return parseRoute(hash);
  const stored = storedRoute();
  if (!stored) return parseRoute(hash);
  const route = parseRoute(stored);
  window.location.hash = formatRoute(route);
  return route;
}

type NavigationState = {
  route: Route;
  navigate: (route: Route) => void;
};

export const useNavigation = create<NavigationState>()((set) => ({
  route: initialRoute(),
  navigate: (route) => {
    const hash = formatRoute(route);
    if (window.location.hash !== hash) window.location.hash = hash;
    set({ route });
  },
}));

window.addEventListener("hashchange", () => {
  useNavigation.setState({ route: parseRoute(window.location.hash) });
});

useNavigation.subscribe((state) => rememberRoute(state.route));
