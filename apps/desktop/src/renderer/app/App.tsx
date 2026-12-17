import { ModelPreview } from "./ModelPreview";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { TooltipProvider } from "../components/Tooltip";
import { queryClient } from "../queries/projects";
import { useApplyAppearance } from "../stores/appearance";
import { RouteView } from "./RouteView";
import { TitleBar } from "./TitleBar";

export function App() {
  useApplyAppearance();
  return (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={300}>
          <div className="flex h-full flex-col bg-app text-fg">
            <TitleBar />
            <ModelPreview />
            <main className="min-h-0 flex-1">
              <RouteView />
            </main>
          </div>
        </TooltipProvider>
      </QueryClientProvider>
    </StrictMode>
  );
}
