import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// jsdom has no WebGL. These are drawn for real in e2e/smoke.spec.ts; their maths is in tested modules.
const WEBGL_ONLY = ["CampusScene.tsx", "CameraRig.tsx", "WalkRig.tsx", "walkPointer.tsx", "GltfBuilding.tsx", "ProceduralBuilding.tsx", "SceneLabels.tsx", "SiteModel.tsx", "Daylight.tsx", "surfaces.ts", "plants.ts", "paintedTextures.ts", "useContextLoss.ts"].map(
  (file) => `src/features/map/${file}`,
);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable app that opens offline (PRD P1). API answers are never cached here: the last
    // synced data lives in api/offlineCache, where the app can tell how old it is.
    VitePWA({
      registerType: "prompt", // a silent update would reload the page under a half-edited routine
      manifest: {
        name: "Campus Twin",
        short_name: "Campus Twin",
        description: "Find an empty room on campus right now, and how long it stays free.",
        start_url: "/",
        display: "standalone",
        background_color: "#f4f1ea",
        theme_color: "#f4f1ea",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["index.html", "assets/*.{js,css}", "assets/*-latin-[0-9]*.woff2"],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Always the newest: an old floor plan (walk.json) in a new model would lead through its walls.
            urlPattern: ({ url }) => url.pathname.startsWith("/models/"),
            handler: "NetworkFirst",
            options: { cacheName: "building-models", expiration: { maxEntries: 40 } },
          },
          {
            urlPattern: ({ url }) => /^\/(draco|textures)\//.test(url.pathname),
            handler: "StaleWhileRevalidate",
            options: { cacheName: "model-parts", expiration: { maxEntries: 40 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: Number(process.env.CT_WEB_PORT ?? 5173),
    proxy: {
      // CT_API_PROXY lets the e2e run talk to its own throwaway API on another port.
      "/api": { target: process.env.CT_API_PROXY ?? "http://127.0.0.1:8000", changeOrigin: false },
    },
  },
  build: {
    target: "es2022",
    // three.js lives only in the lazily imported CampusScene chunk (~350 kB gzip), so the
    // first paint and the list view never load it. No manualChunks: grouping three.js by
    // hand pulls shared deps (react, zustand) into that chunk and makes the entry preload it.
    chunkSizeWarningLimit: 1400,
  },
  test: {
    environment: "jsdom",
    // Tests use dev sign-in, whatever Supabase settings a developer keeps in .env.local.
    env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    testTimeout: 20_000,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/test/**", "src/main.tsx", "src/**/*.d.ts", "src/api/types.ts", ...WEBGL_ONLY],
    },
  },
});
