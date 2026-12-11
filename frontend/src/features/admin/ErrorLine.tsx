import { errorMessage } from "../../api/client";

export function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="text-sm text-occupied" role="alert">
      {errorMessage(error)}
    </p>
  );
}
