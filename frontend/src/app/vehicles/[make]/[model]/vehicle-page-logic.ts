import type {
  ApplicationProductSort,
  VehicleApplication,
} from "../../../../lib/vehicles-api";
import type { CategoryTreeNode } from "../../../../lib/search-api";

/**
 * Pure logic for the public vehicle page (M04-07 Step 4, S4-C03…C08).
 * No React, no fetch, no router — every branch (chưa chọn / nhiều cấu
 * hình cùng năm / năm sai / applicationId chết / filter / lỗi) is
 * decided here so it can be unit-tested without rendering.
 */

export const YEAR_SEMANTICS_WARNING =
  "Lưu ý: “Năm xe” có thể chỉ năm đời xe hoặc năm xe lưu hành tại Việt Nam tùy dữ liệu của từng dòng xe. Nếu chưa chắc chắn, hãy đối chiếu giấy tờ xe hoặc liên hệ cửa hàng trước khi đặt phụ tùng.";

export interface VehicleSelectionLike {
  makeSlug: string;
  modelSlug: string;
  applicationId: string;
  year: number | null;
  label: string;
}

export interface VehiclePageQuery {
  /** Raw `?year=` value exactly as it arrived (undefined = absent). */
  yearRaw: string | undefined;
  /** Parsed year, null when absent or not a plain integer. */
  year: number | null;
  /** True when `?year=` is present but not a plain integer. */
  yearInvalid: boolean;
  applicationId: string | undefined;
  categorySlug: string | undefined;
  brandSlug: string | undefined;
  sort: ApplicationProductSort;
  page: number;
}

const VALID_SORTS: ApplicationProductSort[] = [
  "newest",
  "price_asc",
  "price_desc",
  "name_asc",
];

export const DEFAULT_VEHICLE_SORT: ApplicationProductSort = "newest";
export const VEHICLE_PAGE_LIMIT = 20;

function firstValue(
  raw: { [key: string]: string | string[] | undefined },
  key: string,
): string | undefined {
  const value = raw[key];
  if (Array.isArray(value)) return value.length > 0 ? value[0] : undefined;
  return value;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value !== "" ? value : undefined;
}

/** Normalise raw searchParams. Never throws; bad values degrade safely. */
export function parseVehicleQuery(raw: {
  [key: string]: string | string[] | undefined;
}): VehiclePageQuery {
  const yearRaw = firstValue(raw, "year");
  let year: number | null = null;
  let yearInvalid = false;
  if (yearRaw !== undefined && yearRaw !== "") {
    if (/^\d+$/.test(yearRaw)) {
      year = Number(yearRaw);
    } else {
      yearInvalid = true;
    }
  }
  const sortRaw = firstValue(raw, "sort");
  const sort = (VALID_SORTS as string[]).includes(sortRaw ?? "")
    ? (sortRaw as ApplicationProductSort)
    : DEFAULT_VEHICLE_SORT;
  const pageRaw = firstValue(raw, "page");
  const pageParsed =
    pageRaw !== undefined && /^\d+$/.test(pageRaw) ? Number(pageRaw) : 1;
  return {
    yearRaw: yearRaw === "" ? undefined : yearRaw,
    year,
    yearInvalid,
    applicationId: nonEmpty(firstValue(raw, "applicationId")),
    categorySlug: nonEmpty(firstValue(raw, "categorySlug")),
    brandSlug: nonEmpty(firstValue(raw, "brandSlug")),
    sort,
    page: pageParsed >= 1 ? pageParsed : 1,
  };
}

export type VehicleSelectionResolution =
  | {
      kind: "selected";
      application: VehicleApplication;
      source: "url" | "session";
    }
  | {
      kind: "choose-configuration";
      year: number;
      configurations: VehicleApplication[];
    }
  | { kind: "invalid-year"; yearRaw: string }
  | { kind: "dead-application"; applicationId: string }
  | { kind: "unselected" }
  | { kind: "no-applications" };

/**
 * Decide what the vehicle page shows (S4-C03/C04/C05).
 *
 * Priority: URL `?applicationId=` > URL `?year=` > session > chưa chọn.
 * - applicationId in URL but not among this model's applications →
 *   dead-application (caller clears the session and asks to re-choose;
 *   products are NOT fetched).
 * - `?year=` not a number, or a year this model does not have →
 *   invalid-year (empty + choose again; never guess the nearest year).
 * - `?year=` with several configurations → choose-configuration, unless
 *   the session points at exactly one of them. Never auto-pick the
 *   first, never merge products across configurations.
 * - `?year=` with exactly one configuration → that one is selected.
 * - No year/applicationId: a session selection for THIS make/model
 *   whose application still exists is selected; otherwise unselected
 *   (products are NOT fetched, General is never auto-applied).
 * - A session selection for a different make/model is ignored here.
 */
export function resolveVehicleSelection(input: {
  applications: VehicleApplication[];
  query: VehiclePageQuery;
  session: VehicleSelectionLike | null;
  makeSlug: string;
  modelSlug: string;
}): VehicleSelectionResolution {
  const { applications, query, session, makeSlug, modelSlug } = input;

  if (query.applicationId !== undefined) {
    const found = applications.find((app) => app.id === query.applicationId);
    if (found !== undefined) {
      return { kind: "selected", application: found, source: "url" };
    }
    return { kind: "dead-application", applicationId: query.applicationId };
  }

  if (applications.length === 0) {
    return { kind: "no-applications" };
  }

  const sessionApp =
    session !== null &&
    session.makeSlug === makeSlug &&
    session.modelSlug === modelSlug
      ? applications.find((app) => app.id === session.applicationId)
      : undefined;

  if (query.yearInvalid) {
    return { kind: "invalid-year", yearRaw: query.yearRaw ?? "" };
  }

  if (query.year !== null) {
    const ofYear = applications.filter((app) => app.year === query.year);
    if (ofYear.length === 0) {
      return { kind: "invalid-year", yearRaw: String(query.year) };
    }
    if (ofYear.length === 1) {
      return { kind: "selected", application: ofYear[0], source: "url" };
    }
    if (sessionApp !== undefined && sessionApp.year === query.year) {
      return { kind: "selected", application: sessionApp, source: "session" };
    }
    return {
      kind: "choose-configuration",
      year: query.year,
      configurations: ofYear,
    };
  }

  if (sessionApp !== undefined) {
    return { kind: "selected", application: sessionApp, source: "session" };
  }
  return { kind: "unselected" };
}

/** Unique non-null years, newest first. General (year null) is separate. */
export function vehicleYears(applications: VehicleApplication[]): number[] {
  const years = new Set<number>();
  for (const app of applications) {
    if (app.year !== null) years.add(app.year);
  }
  return [...years].sort((a, b) => b - a);
}

export function generalApplication(
  applications: VehicleApplication[],
): VehicleApplication | undefined {
  return applications.find((app) => app.year === null);
}

export interface VehicleUrlState {
  year?: number | null;
  applicationId?: string;
  categorySlug?: string;
  brandSlug?: string;
  sort?: ApplicationProductSort;
  page?: number;
}

/**
 * Build the vehicle-page URL for a state. Defaults are omitted
 * (sort=newest, page=1) so shared links stay clean; General carries
 * applicationId without year.
 */
export function buildVehiclePageUrl(
  basePath: string,
  state: VehicleUrlState,
): string {
  const params = new URLSearchParams();
  if (state.year !== undefined && state.year !== null) {
    params.set("year", String(state.year));
  }
  if (state.applicationId !== undefined && state.applicationId !== "") {
    params.set("applicationId", state.applicationId);
  }
  if (state.categorySlug !== undefined && state.categorySlug !== "") {
    params.set("categorySlug", state.categorySlug);
  }
  if (state.brandSlug !== undefined && state.brandSlug !== "") {
    params.set("brandSlug", state.brandSlug);
  }
  if (state.sort !== undefined && state.sort !== DEFAULT_VEHICLE_SORT) {
    params.set("sort", state.sort);
  }
  if (state.page !== undefined && state.page > 1) {
    params.set("page", String(state.page));
  }
  const query = params.toString();
  return query === "" ? basePath : `${basePath}?${query}`;
}

/** Changing any filter/sort resets pagination to page 1 (S4-C06). */
export function withFilterChange(
  current: VehicleUrlState,
  patch: Partial<
    Pick<VehicleUrlState, "categorySlug" | "brandSlug" | "sort">
  >,
): VehicleUrlState {
  return { ...current, ...patch, page: 1 };
}

export interface FlatCategory {
  slug: string;
  name: string;
  depth: number;
}

export function flattenCategories(
  nodes: CategoryTreeNode[],
  depth = 0,
): FlatCategory[] {
  const flat: FlatCategory[] = [];
  for (const node of nodes) {
    flat.push({ slug: node.slug, name: node.name, depth });
    flat.push(...flattenCategories(node.children, depth + 1));
  }
  return flat;
}

/**
 * Customer-facing message for a failed vehicle API call. 5xx/429/network
 * are errors with retry — never disguised as an empty result (S4-C01).
 */
export function vehicleErrorMessage(
  status: number,
  retryAfterSeconds?: number,
): string {
  if (status === 429) {
    return retryAfterSeconds !== undefined && retryAfterSeconds > 0
      ? `Hệ thống đang nhận quá nhiều yêu cầu. Vui lòng thử lại sau ${retryAfterSeconds} giây.`
      : "Hệ thống đang nhận quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.";
  }
  if (status === 0) {
    return "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.";
  }
  return "Đã xảy ra lỗi khi tải dữ liệu xe. Vui lòng thử lại sau.";
}
