import { useRegisterSW } from "virtual:pwa-register/react";

const CHECK_EVERY_MS = 60 * 60_000;

/** Offers a new version instead of forcing it, so nobody loses a half-edited routine. */
export function UpdatePrompt() {
  const {
    needRefresh: [isUpdateReady, setUpdateReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW: (_url, registration) => {
      if (registration) window.setInterval(() => void registration.update().catch(() => undefined), CHECK_EVERY_MS);
    },
  });
  if (!isUpdateReady) return null;
  return (
    <div role="status" className="plate fixed inset-x-3 bottom-3 z-50 flex flex-wrap items-center gap-2 p-3 text-sm sm:left-auto sm:w-96">
      <span className="flex-1">A new version of Campus Twin is ready.</span>
      <button type="button" className="btn btn-ink h-9" onClick={() => void updateServiceWorker(true)}>
        Update
      </button>
      <button type="button" className="btn btn-ghost h-9" onClick={() => setUpdateReady(false)}>
        Later
      </button>
    </div>
  );
}
