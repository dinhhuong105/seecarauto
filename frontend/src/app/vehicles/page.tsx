import { revalidatePath } from "next/cache";
import type { Metadata } from "next";
import { ApiError } from "../../lib/search-api";
import { listVehicleMakes, type VehicleMake } from "../../lib/vehicles-api";
import ContactCta from "./ContactCta";
import MakesList from "./MakesList";
import VehicleLoadError from "./VehicleLoadError";
import { hasSearchQuery, vehiclesIndexMetadata } from "./vehicle-seo";

/**
 * /vehicles — public make index (M04-07 Step 4, S4-C01/C09).
 * Server-fetched; API errors render an error + retry, never an
 * empty list. Hidden makes are already filtered by vehicles-api.
 */

export function generateMetadata({
  searchParams,
}: {
  searchParams: { [key: string]: string | string[] | undefined };
}): Metadata {
  return vehiclesIndexMetadata(hasSearchQuery(searchParams));
}

export default async function VehiclesPage() {
  let makes: VehicleMake[] | null = null;
  let error: ApiError | null = null;
  try {
    makes = await listVehicleMakes({ cache: "no-store" });
  } catch (caught) {
    error =
      caught instanceof ApiError
        ? caught
        : new ApiError(0, "NETWORK_ERROR", "Không thể kết nối tới máy chủ.");
  }

  async function retryVehiclesPage() {
    "use server";
    revalidatePath("/vehicles");
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
        Phụ tùng ô tô theo hãng xe
      </h1>
      <p className="mt-3 max-w-2xl text-base text-slate-600">
        Chọn hãng xe, dòng xe và năm xe để xem phụ tùng phù hợp theo dữ liệu
        cửa hàng đã gắn.
      </p>
      {error !== null ? (
        <VehicleLoadError
          status={error.status}
          retryAfterSeconds={error.retryAfter}
          onRetry={retryVehiclesPage}
        />
      ) : makes !== null && makes.length === 0 ? (
        <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
          <p className="text-base text-slate-900">
            Danh mục hãng xe đang được cập nhật.
          </p>
          <ContactCta />
        </div>
      ) : (
        <MakesList makes={makes ?? []} />
      )}
    </main>
  );
}
