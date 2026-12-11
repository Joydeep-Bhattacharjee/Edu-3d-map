import { lazy, Suspense } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { PlaceholderBanner } from "./components/PlaceholderBanner";
import { TopBar } from "./components/TopBar";
import { ListView } from "./features/list/ListView";
import { MapPage } from "./features/map/MapPage";
import { useUrlSync } from "./store/useUrlSync";

const UploadPage = lazy(() => import("./features/upload/UploadPage"));
const UploadDetailPage = lazy(() => import("./features/upload/UploadDetailPage"));
const AdminPage = lazy(() => import("./features/admin/AdminPage"));
const RoutinePage = lazy(() => import("./features/routine/RoutinePage"));
const SignInPage = lazy(() => import("./features/auth/SignInPage"));

function PageFallback() {
  return <p className="p-6 text-sm text-ink-3">Loading…</p>;
}

/** Mostly a page chunk that did not load: the phone is offline, or a new version replaced the file. */
function PageError() {
  return (
    <div role="alert" className="mx-auto max-w-md space-y-3 p-6">
      <h1 className="text-xl font-semibold">This page did not load</h1>
      <p className="text-sm text-ink-2">Check your connection, then reload. The room list works without the rest of the app.</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ink" onClick={() => window.location.reload()}>
          Reload
        </button>
        <Link to="/list" className="btn btn-line">
          Open the list view
        </Link>
      </div>
    </div>
  );
}

export function App() {
  useUrlSync();
  const section = useLocation().pathname.split("/")[1]; // a failed page must not block the others
  return (
    <div className="flex h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 btn btn-ink">
        Skip to content
      </a>
      <TopBar />
      <PlaceholderBanner />
      <main id="main" className="relative min-h-0 flex-1">
        <ErrorBoundary key={section} fallback={<PageError />}>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<MapPage />} />
              <Route path="/list" element={<ListView />} />
              <Route path="/routine" element={<RoutinePage />} />
              <Route path="/upload" element={<UploadPage />} />
              <Route path="/upload/:id" element={<UploadDetailPage />} />
              <Route path="/admin/*" element={<AdminPage />} />
              <Route path="/sign-in" element={<SignInPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
}
