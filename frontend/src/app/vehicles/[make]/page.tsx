import { revalidatePath } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ApiError } from "../../../lib/search-api";
import {
  getVehicleMake,
  listVehicleModels,
  vehiclePageUrl,
  type VehicleMake,
  type VehicleModel,
} from "../../../lib/vehicles-api";
import ContactCta from "../ContactCta";
import VehicleLoadError from "../VehicleLoadError";
import { hasSearchQuery, vehicleMakeMetadata } from "../vehicle-seo";

/**
 * /vehicles/[make] — models of one make (M04-07 Step 4, S4-C01/C09).
 * Unknown/hidden make slug → real 404 via notFound(); 5xx/429 →
 * error + retry, never an empty list.
 */

type PageProps = {
  params: { make: string };
  searchParams: { [key: string]: string | string[] | undefined };
};

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  try {
    const make = await getVehicleMake(params.make, { cache: "no-store" });
    return vehicleMakeMetadata({
      makeName: make.name,
      makeSlug: make.slug,
      hasQuery: hasSearchQuery(searchParams),
    });
  } catch {
    return { robots: { index: false, follow: true } };
  }
}

export default async function VehicleMakePage({ params }: PageProps) {
  let make: VehicleMake | null = null;
  let models: VehicleModel[] = [];
  let error: ApiError | null = null;
  try {
    make = await getVehicleMake(params.make, { cache: "no-store" });
    models = await listVehicleModels(params.make, { cache: "no-store" });
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 404) {
      notFound();
    }
    error =
      caught instanceof ApiError
        ? caught
        : new ApiError(0, "NETWORK_ERROR", "Không thể kết nối tới máy chủ.");
  }
  if (error === null && make === null) {
    notFound();
  }

  async function retryMakePage() {
    "use server";
    revalidatePath(`/vehicles/${params.make}`);
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
      <p className="text-sm text-slate-600">
        <Link href="/vehicles" className="font-semibold text-blue-700 underline">
          Hãng xe
        </Link>
        {make !== null ? ` / ${make.name}` : ""}
      </p>
      <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
        {make !== null
          ? `Phụ tùng ô tô ${make.name} theo dòng xe`
          : "Phụ tùng ô tô theo dòng xe"}
      </h1>
      {error !== null ? (
        <VehicleLoadError
          status={error.status}
          retryAfterSeconds={error.retryAfter}
          onRetry={retryMakePage}
        />
      ) : models.length === 0 ? (
        <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
          <p className="text-base text-slate-900">
            Danh mục dòng xe {make?.name} đang được cập nhật.
          </p>
          <ContactCta />
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {models.map((model) => (
            <li key={model.id}>
              <Link
                href={vehiclePageUrl(params.make, model.slug)}
                className="block rounded-sm border border-neutral-200 bg-white p-4 font-semibold text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                {make?.name} {model.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
