import SearchRetry from "../../components/search/SearchRetry";
import { vehicleErrorMessage } from "./[make]/[model]/vehicle-page-logic";

/**
 * API failure state for vehicle pages (S4-C01): 5xx/429/network render
 * this error + retry, clearly separated from a genuine empty result.
 * `onRetry` is a server action (revalidatePath) supplied by the page.
 */
export default function VehicleLoadError({
  status,
  retryAfterSeconds,
  onRetry,
}: {
  status: number;
  retryAfterSeconds?: number;
  onRetry: () => Promise<void>;
}) {
  return (
    <div
      role="alert"
      className="mt-6 rounded-sm border border-neutral-200 bg-white p-6"
    >
      <p className="text-base text-slate-900">
        {vehicleErrorMessage(status, retryAfterSeconds)}
      </p>
      <SearchRetry
        retryAfterSeconds={
          status === 429 ? (retryAfterSeconds ?? null) : null
        }
        label="Thử lại"
        onRetry={onRetry}
      />
    </div>
  );
}
