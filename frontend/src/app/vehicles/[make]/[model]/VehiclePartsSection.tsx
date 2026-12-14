"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiError,
  listBrands,
  listCategories,
  type BrandSummary,
  type CategoryTreeNode,
} from "../../../../lib/search-api";
import {
  applicationLabel,
  listApplicationProducts,
  type ApplicationProductSort,
  type ApplicationProductsResult,
  type VehicleApplication,
} from "../../../../lib/vehicles-api";
import { useVehicleSelection } from "../../../../components/vehicles/VehicleSelectionProvider";
import ResultCard from "../../../../components/search/ResultCard";
import SearchPagination from "../../../../components/search/SearchPagination";
import SearchRetry from "../../../../components/search/SearchRetry";
import ContactCta from "../../ContactCta";
import {
  buildVehiclePageUrl,
  flattenCategories,
  generalApplication,
  resolveVehicleSelection,
  vehicleErrorMessage,
  vehicleYears,
  withFilterChange,
  YEAR_SEMANTICS_WARNING,
  VEHICLE_PAGE_LIMIT,
  type VehiclePageQuery,
  type VehicleUrlState,
} from "./vehicle-page-logic";

/**
 * Year/configuration picker + parts list for one model (M04-07 Step 4,
 * S4-C03…C08). URL query wins over the session selection; products are
 * fetched ONLY after a single configuration is resolved — never merged
 * across years/configurations, General only when chosen explicitly.
 * Filters/sort/page live in the URL query and are applied by the API.
 */

type ProductsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; result: ApplicationProductsResult }
  | { status: "error"; httpStatus: number; retryAfterSeconds?: number };

const SORT_OPTIONS: { value: ApplicationProductSort; label: string }[] = [
  { value: "newest", label: "Mới nhất" },
  { value: "price_asc", label: "Giá tăng dần" },
  { value: "price_desc", label: "Giá giảm dần" },
  { value: "name_asc", label: "Tên A–Z" },
];

export default function VehiclePartsSection({
  makeName,
  makeSlug,
  modelName,
  modelSlug,
  applications,
  query,
}: {
  makeName: string;
  makeSlug: string;
  modelName: string;
  modelSlug: string;
  applications: VehicleApplication[];
  query: VehiclePageQuery;
}) {
  const router = useRouter();
  const { selection, setSelection, clearSelection } = useVehicleSelection();
  const basePath = `/vehicles/${makeSlug}/${modelSlug}`;

  const resolution = useMemo(
    () =>
      resolveVehicleSelection({
        applications,
        query,
        session: selection,
        makeSlug,
        modelSlug,
      }),
    [applications, query, selection, makeSlug, modelSlug],
  );
  const selectedApp =
    resolution.kind === "selected" ? resolution.application : null;

  const [products, setProducts] = useState<ProductsState>({ status: "idle" });
  const [retryNonce, setRetryNonce] = useState(0);
  const [deadNotice, setDeadNotice] = useState(false);
  const handledDeadRef = useRef<string | null>(null);

  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [brands, setBrands] = useState<BrandSummary[]>([]);
  const [catalogueError, setCatalogueError] = useState(false);
  const [catalogueNonce, setCatalogueNonce] = useState(0);
  const catalogueLoadedRef = useRef(false);

  // URL selection wins: mirror it into the shared session state.
  useEffect(() => {
    if (
      resolution.kind === "selected" &&
      resolution.source === "url" &&
      selection?.applicationId !== resolution.application.id
    ) {
      setSelection({
        makeSlug,
        modelSlug,
        applicationId: resolution.application.id,
        year: resolution.application.year,
        label: applicationLabel(resolution.application),
      });
    }
  }, [resolution, selection, setSelection, makeSlug, modelSlug]);

  // Dead applicationId in the URL: drop the session copy, ask to re-choose.
  useEffect(() => {
    if (
      resolution.kind === "dead-application" &&
      selection?.applicationId === resolution.applicationId
    ) {
      clearSelection();
    }
  }, [resolution, selection, clearSelection]);

  // Session selection for THIS model whose application no longer exists
  // (not in the server-fetched list): clear it and ask to re-choose.
  useEffect(() => {
    if (
      selection !== null &&
      selection.makeSlug === makeSlug &&
      selection.modelSlug === modelSlug &&
      !applications.some((app) => app.id === selection.applicationId)
    ) {
      setDeadNotice(true);
      clearSelection();
    }
  }, [selection, applications, makeSlug, modelSlug, clearSelection]);

  // Category/brand filter options, loaded once a configuration is chosen.
  useEffect(() => {
    if (selectedApp === null) return;
    if (catalogueLoadedRef.current && catalogueNonce === 0) return;
    let cancelled = false;
    Promise.all([listCategories(), listBrands()])
      .then(([cats, brs]) => {
        if (cancelled) return;
        catalogueLoadedRef.current = true;
        setCategories(cats);
        setBrands(brs);
        setCatalogueError(false);
      })
      .catch(() => {
        if (!cancelled) setCatalogueError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedApp, catalogueNonce]);

  // Products for the resolved configuration only.
  const selectedId = selectedApp?.id;
  const selectedYear = selectedApp?.year;
  useEffect(() => {
    if (selectedId === undefined) {
      setProducts({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setProducts({ status: "loading" });
    listApplicationProducts(
      selectedId,
      {
        ...(query.categorySlug !== undefined
          ? { categorySlug: query.categorySlug }
          : {}),
        ...(query.brandSlug !== undefined
          ? { brandSlug: query.brandSlug }
          : {}),
        sort: query.sort,
        page: query.page,
        limit: VEHICLE_PAGE_LIMIT,
      },
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          setProducts({ status: "ready", result });
        }
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        const apiError =
          caught instanceof ApiError
            ? caught
            : new ApiError(0, "NETWORK_ERROR", "Không thể kết nối.");
        if (apiError.status === 404) {
          // Application died server-side: clear session + URL id, re-choose.
          if (handledDeadRef.current !== selectedId) {
            handledDeadRef.current = selectedId;
            setDeadNotice(true);
            clearSelection();
            router.replace(
              buildVehiclePageUrl(basePath, { year: selectedYear ?? null }),
              { scroll: false },
            );
          }
          setProducts({ status: "idle" });
          return;
        }
        setProducts({
          status: "error",
          httpStatus: apiError.status,
          retryAfterSeconds: apiError.retryAfter,
        });
      });
    return () => controller.abort();
    // basePath/clearSelection/router are stable enough; refetch keys below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedId,
    selectedYear,
    query.categorySlug,
    query.brandSlug,
    query.sort,
    query.page,
    retryNonce,
  ]);

  const years = vehicleYears(applications);
  const general = generalApplication(applications);
  const currentYear =
    selectedApp !== null ? selectedApp.year : query.year;

  const currentUrlState: VehicleUrlState = {
    year: currentYear,
    ...(selectedApp !== null ? { applicationId: selectedApp.id } : {}),
    ...(query.categorySlug !== undefined
      ? { categorySlug: query.categorySlug }
      : {}),
    ...(query.brandSlug !== undefined ? { brandSlug: query.brandSlug } : {}),
    sort: query.sort,
    page: query.page,
  };

  function chooseYear(year: number) {
    setDeadNotice(false);
    const ofYear = applications.filter((app) => app.year === year);
    router.push(
      buildVehiclePageUrl(basePath, {
        year,
        ...(ofYear.length === 1 ? { applicationId: ofYear[0].id } : {}),
      }),
    );
  }

  function chooseConfiguration(app: VehicleApplication) {
    setDeadNotice(false);
    setSelection({
      makeSlug,
      modelSlug,
      applicationId: app.id,
      year: app.year,
      label: applicationLabel(app),
    });
    router.push(
      buildVehiclePageUrl(basePath, {
        year: app.year,
        applicationId: app.id,
      }),
    );
  }

  function changeFilter(
    patch: Partial<
      Pick<VehicleUrlState, "categorySlug" | "brandSlug" | "sort">
    >,
  ) {
    router.replace(
      buildVehiclePageUrl(basePath, withFilterChange(currentUrlState, patch)),
      { scroll: false },
    );
  }

  function changePage(page: number) {
    router.replace(
      buildVehiclePageUrl(basePath, { ...currentUrlState, page }),
      { scroll: false },
    );
  }

  const hasActiveFilters =
    query.categorySlug !== undefined || query.brandSlug !== undefined;
  const flatCategories = flattenCategories(categories);
  const selectClass =
    "mt-1 w-full rounded-sm border border-neutral-200 bg-white px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-500";

  return (
    <section aria-label={`Chọn năm xe ${makeName} ${modelName}`}>
      {applications.length > 0 ? (
        <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-4">
          <h2 className="text-base font-semibold text-slate-900">Năm xe</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {years.map((year) => (
              <button
                key={year}
                type="button"
                aria-pressed={currentYear === year}
                onClick={() => chooseYear(year)}
                className={
                  currentYear === year
                    ? "rounded-sm border border-primary-600 bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                    : "rounded-sm border border-neutral-200 bg-white px-3 py-1.5 text-sm text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
                }
              >
                {year}
              </button>
            ))}
            {general !== undefined ? (
              <button
                type="button"
                aria-pressed={selectedApp?.id === general.id}
                onClick={() => chooseConfiguration(general)}
                className={
                  selectedApp?.id === general.id
                    ? "rounded-sm border border-primary-600 bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-primary-500"
                    : "rounded-sm border border-neutral-200 bg-white px-3 py-1.5 text-sm text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
                }
              >
                Mọi năm (cấu hình chung)
              </button>
            ) : null}
          </div>
          <p className="mt-3 text-sm text-slate-600">
            {YEAR_SEMANTICS_WARNING}
          </p>
        </div>
      ) : null}

      {deadNotice || resolution.kind === "dead-application" ? (
        <div
          role="alert"
          className="mt-6 rounded-sm border border-neutral-200 bg-white p-6"
        >
          <p className="text-base text-slate-900">
            Cấu hình xe đã chọn không còn tồn tại. Hãy chọn lại năm xe và cấu
            hình ở trên.
          </p>
          <ContactCta />
        </div>
      ) : null}

      {resolution.kind === "no-applications" ? (
        <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
          <p className="text-base text-slate-900">
            Chưa có dữ liệu năm xe cho {makeName} {modelName} — danh mục năm
            xe có thể chưa đầy đủ và đang được cập nhật.
          </p>
          <p className="mt-3 text-sm text-slate-600">
            {YEAR_SEMANTICS_WARNING}
          </p>
          <ContactCta />
        </div>
      ) : null}

      {resolution.kind === "invalid-year" ? (
        <div
          role="alert"
          className="mt-6 rounded-sm border border-neutral-200 bg-white p-6"
        >
          <p className="text-base text-slate-900">
            Năm xe “{resolution.yearRaw}” không có trong danh mục của{" "}
            {makeName} {modelName}. Hãy chọn lại năm xe ở trên.
          </p>
          <ContactCta />
        </div>
      ) : null}

      {resolution.kind === "unselected" && !deadNotice ? (
        <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
          <p className="text-base text-slate-900">
            Hãy chọn năm xe ở trên để xem phụ tùng cho {makeName} {modelName}.
          </p>
        </div>
      ) : null}

      {resolution.kind === "choose-configuration" ? (
        <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">
            {makeName} {modelName} năm {resolution.year} có nhiều cấu hình —
            hãy chọn đúng cấu hình xe của bạn
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {resolution.configurations.map((app) => (
              <li key={app.id}>
                <button
                  type="button"
                  onClick={() => chooseConfiguration(app)}
                  className="w-full rounded-sm border border-neutral-200 bg-white p-4 text-left font-semibold text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
                >
                  {applicationLabel(app)}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-slate-600">
            Chưa chắc chắn cấu hình? Liên hệ cửa hàng để được hỗ trợ chọn đúng
            phụ tùng.
          </p>
          <ContactCta />
        </div>
      ) : null}

      {selectedApp !== null ? (
        <div className="mt-8">
          <h2 className="text-xl font-semibold text-slate-900">
            Phụ tùng cho {applicationLabel(selectedApp)} theo dữ liệu cửa
            hàng đã gắn
          </h2>

          <div className="mt-4 grid gap-4 rounded-sm border border-neutral-200 bg-white p-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="vehicle-filter-category"
                className="text-sm font-semibold text-slate-900"
              >
                Danh mục
              </label>
              <select
                id="vehicle-filter-category"
                className={selectClass}
                value={query.categorySlug ?? ""}
                onChange={(event) =>
                  changeFilter({
                    categorySlug:
                      event.target.value === ""
                        ? undefined
                        : event.target.value,
                  })
                }
              >
                <option value="">Tất cả danh mục</option>
                {flatCategories.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {"— ".repeat(category.depth)}
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="vehicle-filter-brand"
                className="text-sm font-semibold text-slate-900"
              >
                Thương hiệu
              </label>
              <select
                id="vehicle-filter-brand"
                className={selectClass}
                value={query.brandSlug ?? ""}
                onChange={(event) =>
                  changeFilter({
                    brandSlug:
                      event.target.value === ""
                        ? undefined
                        : event.target.value,
                  })
                }
              >
                <option value="">Tất cả thương hiệu</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.slug}>
                    {brand.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="vehicle-filter-sort"
                className="text-sm font-semibold text-slate-900"
              >
                Sắp xếp
              </label>
              <select
                id="vehicle-filter-sort"
                className={selectClass}
                value={query.sort}
                onChange={(event) =>
                  changeFilter({
                    sort: event.target.value as ApplicationProductSort,
                  })
                }
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            {catalogueError ? (
              <div className="sm:col-span-3">
                <p className="text-sm text-slate-600">
                  Không tải được danh mục/thương hiệu để lọc.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    catalogueLoadedRef.current = false;
                    setCatalogueNonce((nonce) => nonce + 1);
                  }}
                  className="mt-2 rounded-sm bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
                >
                  Thử lại
                </button>
              </div>
            ) : null}
          </div>

          {products.status === "loading" || products.status === "idle" ? (
            <p aria-busy="true" className="mt-6 text-base text-slate-600">
              Đang tải phụ tùng…
            </p>
          ) : null}

          {products.status === "error" ? (
            <div
              role="alert"
              className="mt-6 rounded-sm border border-neutral-200 bg-white p-6"
            >
              <p className="text-base text-slate-900">
                {vehicleErrorMessage(
                  products.httpStatus,
                  products.retryAfterSeconds,
                )}
              </p>
              <SearchRetry
                retryAfterSeconds={
                  products.httpStatus === 429
                    ? (products.retryAfterSeconds ?? null)
                    : null
                }
                label="Thử lại"
                onRetry={() => setRetryNonce((nonce) => nonce + 1)}
              />
            </div>
          ) : null}

          {products.status === "ready" &&
          products.result.data.length === 0 &&
          products.result.meta.total > 0 ? (
            <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
              <p className="text-base text-slate-900">
                Trang này không còn phụ tùng nào.
              </p>
              <button
                type="button"
                onClick={() => changePage(1)}
                className="mt-3 rounded-sm bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                Về trang đầu
              </button>
            </div>
          ) : null}

          {products.status === "ready" &&
          products.result.data.length === 0 &&
          products.result.meta.total === 0 ? (
            <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
              <p className="text-base text-slate-900">
                {hasActiveFilters
                  ? "Chưa tìm thấy phụ tùng phù hợp với bộ lọc đang chọn — danh mục đang được cập nhật."
                  : "Chưa tìm thấy phụ tùng phù hợp — danh mục đang được cập nhật."}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() =>
                    changeFilter({
                      categorySlug: undefined,
                      brandSlug: undefined,
                    })
                  }
                  className="mt-3 rounded-sm border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
                >
                  Xóa bộ lọc
                </button>
              ) : null}
              <ContactCta />
            </div>
          ) : null}

          {products.status === "ready" &&
          products.result.data.length > 0 ? (
            <>
              <p className="mt-6 text-sm text-slate-600">
                {products.result.meta.total} phụ tùng
              </p>
              <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {products.result.data.map((product) => (
                  <li key={product.id}>
                    {/*
                      ApplicationProduct has no matchType (not a search
                      hit); mapping to "NAME" renders no match badge.
                    */}
                    <ResultCard
                      product={{ ...product, matchType: "NAME" }}
                    />
                  </li>
                ))}
              </ul>
              <SearchPagination
                page={products.result.meta.page}
                totalPages={products.result.meta.totalPages}
                onPageChange={changePage}
              />
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
