import { revalidatePath } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ApiError } from "../../../../lib/search-api";
import {
  getVehicleMake,
  listVehicleApplications,
  listVehicleModels,
  type VehicleApplication,
  type VehicleMake,
  type VehicleModel,
} from "../../../../lib/vehicles-api";
import VehicleLoadError from "../../VehicleLoadError";
import { hasSearchQuery, vehicleModelMetadata } from "../../vehicle-seo";
import VehiclePartsSection from "./VehiclePartsSection";
import { parseVehicleQuery } from "./vehicle-page-logic";

/**
 * /vehicles/[make]/[model]?year=&applicationId= — vehicle page
 * (M04-07 Step 4, S4-C01/C03…C09). Server-fetches make/model/
 * applications: unknown or hidden make, or a model that does not
 * belong to the make, is a real 404; 5xx/429 is an error + retry.
 * Year/configuration resolution and the parts list live in the
 * client section (session state + URL priority).
 */

type PageProps = {
  params: { make: string; model: string };
  searchParams: { [key: string]: string | string[] | undefined };
};

async function loadMakeModel(params: PageProps["params"]): Promise<{
  make: VehicleMake;
  model: VehicleModel;
}> {
  const make = await getVehicleMake(params.make, { cache: "no-store" });
  const models = await listVehicleModels(params.make, {
    cache: "no-store",
  });
  const model = models.find((candidate) => candidate.slug === params.model);
  if (model === undefined) {
    throw new ApiError(404, "VEHICLE_MODEL_NOT_FOUND", "Không tìm thấy dòng xe.");
  }
  return { make, model };
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  try {
    const { make, model } = await loadMakeModel(params);
    return vehicleModelMetadata({
      makeName: make.name,
      modelName: model.name,
      makeSlug: make.slug,
      modelSlug: model.slug,
      hasQuery: hasSearchQuery(searchParams),
    });
  } catch {
    return { robots: { index: false, follow: true } };
  }
}

export default async function VehicleModelPage({
  params,
  searchParams,
}: PageProps) {
  let make: VehicleMake | null = null;
  let model: VehicleModel | null = null;
  let applications: VehicleApplication[] = [];
  let error: ApiError | null = null;
  try {
    const loaded = await loadMakeModel(params);
    make = loaded.make;
    model = loaded.model;
    applications = await listVehicleApplications(
      { modelId: model.id },
      { cache: "no-store" },
    );
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 404) {
      notFound();
    }
    error =
      caught instanceof ApiError
        ? caught
        : new ApiError(0, "NETWORK_ERROR", "Không thể kết nối tới máy chủ.");
  }
  if (error === null && (make === null || model === null)) {
    notFound();
  }

  async function retryModelPage() {
    "use server";
    revalidatePath(`/vehicles/${params.make}/${params.model}`);
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
      <p className="text-sm text-slate-600">
        <Link href="/vehicles" className="font-semibold text-blue-700 underline">
          Hãng xe
        </Link>
        {make !== null ? (
          <>
            {" / "}
            <Link
              href={`/vehicles/${make.slug}`}
              className="font-semibold text-blue-700 underline"
            >
              {make.name}
            </Link>
          </>
        ) : null}
        {model !== null ? ` / ${model.name}` : ""}
      </p>
      <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
        {make !== null && model !== null
          ? `Phụ tùng ô tô ${make.name} ${model.name}`
          : "Phụ tùng ô tô theo xe"}
      </h1>
      {error !== null ? (
        <VehicleLoadError
          status={error.status}
          retryAfterSeconds={error.retryAfter}
          onRetry={retryModelPage}
        />
      ) : make !== null && model !== null ? (
        <VehiclePartsSection
          makeName={make.name}
          makeSlug={make.slug}
          modelName={model.name}
          modelSlug={model.slug}
          applications={applications}
          query={parseVehicleQuery(searchParams)}
        />
      ) : null}
    </main>
  );
}
