import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./index.css";

import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import { offlineCache } from "./api/offlineCache";
import { bindSessionToCache, createQueryClient } from "./api/queryClient";
import { App } from "./App";
import { initAuth } from "./auth/session";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { hydrateMapStateFromUrl } from "./store/useUrlSync";

const queryClient = createQueryClient();
bindSessionToCache(queryClient);

initAuth();
// Shared links (?campus=&b=&f=&r=&date=&time=) open on the same view (PRD F1).
hydrateMapStateFromUrl(window.location.search);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={offlineCache}>
      {/* The map store updates at once. A URL that follows in a slow transition would miss a quick Back. */}
      <BrowserRouter useTransitions={false}>
        <App />
      </BrowserRouter>
      <UpdatePrompt />
    </PersistQueryClientProvider>
  </StrictMode>,
);
