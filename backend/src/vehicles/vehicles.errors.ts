import { HttpException } from "@nestjs/common";

// Shared exception factory for the three vehicle resources
// (models / generations / variants — M04-02 Step 1c). One file for
// all three (brief-record §4.1 allows the 3 planned errors files to
// collapse into one shared file; the error codes are identical
// across resources by contract, only the messages differ).
//
// Mirrors MakesException (M04-01 Step 1c) exactly: same body shape
// { statusCode, message, error } plus `retryAfter`, `details` and
// `suggestedSlug` on SLUG_DUPLICATE; messages are the Error
// Catalog's Vietnamese strings verbatim.
//
// Error codes (API_SPEC §11.5, Error Catalog):
// - 404 VEHICLE_NOT_FOUND — "Không tìm thấy thông tin xe." — the
//   same code/message for every vehicle 404, whether the row is
//   missing, hidden, or the parent chain is hidden (no distinction,
//   per contract).
// - 409 VEHICLE_HAS_CHILDREN — DELETE RESTRICT (PD-05): the message
//   carries the child counts ("Dòng xe còn 2 thế hệ, 1 cấu hình xe.")
//   and `details` carries the same counts as DETAIL objects.
// - 409 SLUG_DUPLICATE — explicit slug collision inside its scope,
//   with `suggestedSlug`.
// - 409 SLUG_AMBIGUOUS — a slug lookup matches several visible
//   models (FIX-1C-01, Q-1C-03): the model slug is only unique
//   inside its make (@@unique([makeId, slug])), so a bare
//   /vehicles/models/{slug} address cannot pick one. The client
//   must use the full page address /vehicles/{makeSlug}/{modelSlug}.
//   `details` carries field "slug", code "AMBIGUOUS".
// - 400 VALIDATION_ERROR — parent missing (field + NOT_FOUND), bad
//   slug pattern (DTO), yearTo < yearFrom (INVALID_RANGE), name
//   that cannot produce a slug (UNSLUGIFIABLE).
// - 503 SERVICE_UNAVAILABLE — slug retry exhausted (10 attempts) or
//   a concurrent parent delete surfacing as P2003; retryAfter = 5s
//   (same default as MakesException).

export type VehiclesErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_HAS_CHILDREN"
  | "SLUG_DUPLICATE"
  | "SLUG_AMBIGUOUS"
  | "VALIDATION_ERROR"
  | "SERVICE_UNAVAILABLE"
  // M04-04 Step 3 (Plan Rev 03 §3.9): application duplicate /
  // stale-read / database concurrency codes.
  | "APPLICATION_DUPLICATE"
  | "APPLICATION_PARENT_CHANGED"
  | "DATABASE_DEADLOCK"
  | "DATABASE_LOCK_TIMEOUT"
  | "DATABASE_SERIALIZATION";

export interface VehiclesValidationDetail {
  field: string;
  code: string;
  message: string;
}

export interface VehiclesErrorBody {
  statusCode: number;
  message: string;
  error: VehiclesErrorCode;
  retryAfter?: number;
  details?: VehiclesValidationDetail[];
  suggestedSlug?: string;
}

/** Per-type reference counts blocking a model delete (plan §3.3). */
export interface ModelChildrenCounts {
  generations: number;
  applications: number;
}

/** Per-type reference counts blocking a generation delete. */
export interface GenerationChildrenCounts {
  variants: number;
  applications: number;
}

/** Per-type reference counts blocking an application delete
 *  (M04-04 Step 3, FIX-04): fitments + fitment change logs, counted
 *  separately; F-01 every physical row counts. */
export interface ApplicationChildrenCounts {
  fitments: number;
  fitmentChangeLogs: number;
}

/** Per-type reference counts blocking a variant delete. */
export interface VariantChildrenCounts {
  applications: number;
}

export class VehiclesException extends HttpException {
  readonly retryAfter?: number;

  constructor(
    statusCode: number,
    code: VehiclesErrorCode,
    message: string,
    options?: {
      retryAfter?: number;
      details?: VehiclesValidationDetail[];
      suggestedSlug?: string;
    },
  ) {
    const body: VehiclesErrorBody = { statusCode, message, error: code };
    if (options?.retryAfter !== undefined) body.retryAfter = options.retryAfter;
    if (options?.details !== undefined) body.details = options.details;
    if (options?.suggestedSlug !== undefined) {
      body.suggestedSlug = options.suggestedSlug;
    }
    super(body, statusCode);
    this.retryAfter = options?.retryAfter;
  }

  static unauthenticated(message = "Bạn chưa đăng nhập."): VehiclesException {
    return new VehiclesException(401, "UNAUTHENTICATED", message);
  }

  static forbidden(
    message = "Tài khoản của bạn không có quyền thực hiện thao tác này.",
  ): VehiclesException {
    return new VehiclesException(403, "FORBIDDEN", message);
  }

  static notFound(message = "Không tìm thấy thông tin xe."): VehiclesException {
    return new VehiclesException(404, "VEHICLE_NOT_FOUND", message);
  }

  /**
   * Builds a VEHICLE_HAS_CHILDREN 409 from per-type counts. Only
   * non-zero types appear in the message and in `details` (same
   * format as MakesException.makeHasChildren: "… còn 2 thế hệ và
   * 1 cấu hình xe.").
   */
  private static hasChildren(
    subject: string,
    counts: { label: string; field: string; count: number }[],
  ): VehiclesException {
    const parts: string[] = [];
    const details: VehiclesValidationDetail[] = [];
    for (const { label, field, count } of counts) {
      if (count > 0) {
        parts.push(`${count} ${label}`);
        details.push({
          field,
          code: "VEHICLE_HAS_CHILDREN",
          message: `${subject} còn ${count} ${label}.`,
        });
      }
    }
    const joined =
      parts.length > 1
        ? `${parts.slice(0, -1).join(", ")} và ${parts[parts.length - 1]}`
        : (parts[0] ?? "dữ liệu liên quan");
    return new VehiclesException(
      409,
      "VEHICLE_HAS_CHILDREN",
      `${subject} còn ${joined}.`,
      { details },
    );
  }

  /** Model is still referenced (PD-05, RESTRICT): generations and/or
   *  vehicle applications. F-01: every physical application row
   *  counts, including rows for soft-deleted products. */
  static modelHasChildren(counts: ModelChildrenCounts): VehiclesException {
    return VehiclesException.hasChildren("Dòng xe", [
      { label: "thế hệ", field: "generations", count: counts.generations },
      {
        label: "cấu hình xe",
        field: "applications",
        count: counts.applications,
      },
    ]);
  }

  /** Generation is still referenced: variants and/or vehicle
   *  applications. */
  static generationHasChildren(
    counts: GenerationChildrenCounts,
  ): VehiclesException {
    return VehiclesException.hasChildren("Thế hệ", [
      { label: "phiên bản", field: "variants", count: counts.variants },
      {
        label: "cấu hình xe",
        field: "applications",
        count: counts.applications,
      },
    ]);
  }

  /** Variant is still referenced: vehicle applications only. */
  static variantHasChildren(counts: VariantChildrenCounts): VehiclesException {
    return VehiclesException.hasChildren("Phiên bản", [
      {
        label: "cấu hình xe",
        field: "applications",
        count: counts.applications,
      },
    ]);
  }

  /**
   * An explicitly sent slug collides (GAP-03 A). The body carries
   * the first free suggestion (`suggestedSlug`) — never silently
   * suffixed.
   */
  static slugDuplicate(suggestedSlug: string): VehiclesException {
    return new VehiclesException(
      409,
      "SLUG_DUPLICATE",
      "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác.",
      {
        suggestedSlug,
        details: [
          {
            field: "slug",
            code: "DUPLICATE",
            message: "Slug đã tồn tại.",
          },
        ],
      },
    );
  }

  static validationError(
    details: VehiclesValidationDetail[],
  ): VehiclesException {
    return new VehiclesException(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { details },
    );
  }

  /**
   * A slug lookup matches several visible models (FIX-1C-01,
   * Q-1C-03). Proposed code + status for ChatGPT to accept or
   * change: 409 SLUG_AMBIGUOUS (same 409 family as SLUG_DUPLICATE
   * — the address conflicts with the resource state; it is not a
   * client validation error (400) and the resource is not missing
   * (404)). The message tells the client to use the full page
   * address /vehicles/{makeSlug}/{modelSlug}.
   */
  static slugAmbiguous(): VehiclesException {
    return new VehiclesException(
      409,
      "SLUG_AMBIGUOUS",
      "Đường dẫn này trùng với nhiều dòng xe, vui lòng dùng địa chỉ đầy đủ gồm hãng xe và dòng xe.",
      {
        details: [
          {
            field: "slug",
            code: "AMBIGUOUS",
            message: "Slug trùng với nhiều dòng xe.",
          },
        ],
      },
    );
  }

  /** Application still referenced by fitments and/or change logs. */
  static applicationHasChildren(
    counts: ApplicationChildrenCounts,
  ): VehiclesException {
    return VehiclesException.hasChildren("Cấu hình xe", [
      {
        label: "phụ tùng tương thích",
        field: "fitments",
        count: counts.fitments,
      },
      {
        label: "nhật ký thay đổi tương thích",
        field: "fitmentChangeLogs",
        count: counts.fitmentChangeLogs,
      },
    ]);
  }

  /**
   * Duplicate U2 tuple (M04-04 D-09): code + Vietnamese message
   * ONLY — never the id or any field of the existing application.
   */
  static applicationDuplicate(): VehiclesException {
    return new VehiclesException(
      409,
      "APPLICATION_DUPLICATE",
      "Cấu hình xe này đã tồn tại.",
    );
  }

  /** Stale-read after the single retry (Plan Rev 03 §4.3 step 6). */
  static applicationParentChanged(): VehiclesException {
    return new VehiclesException(
      409,
      "APPLICATION_PARENT_CHANGED",
      "Thông tin xe đã thay đổi trong lúc xử lý, vui lòng đọc lại trạng thái mới nhất rồi thử lại.",
    );
  }

  /** Deadlock 40P01 after the single safe retry (§4.5). */
  static databaseDeadlock(retryAfter = 5): VehiclesException {
    return new VehiclesException(
      503,
      "DATABASE_DEADLOCK",
      "Thao tác bị xung đột khóa dữ liệu (deadlock), vui lòng thử lại sau.",
      { retryAfter },
    );
  }

  /** Lock timeout 55P03, no retry (§4.5). */
  static databaseLockTimeout(retryAfter = 5): VehiclesException {
    return new VehiclesException(
      503,
      "DATABASE_LOCK_TIMEOUT",
      "Thao tác chờ khóa dữ liệu quá lâu, vui lòng thử lại sau.",
      { retryAfter },
    );
  }

  /** Serialization failure 40001 after the single retry (§4.5). */
  static databaseSerialization(retryAfter = 5): VehiclesException {
    return new VehiclesException(
      503,
      "DATABASE_SERIALIZATION",
      "Thao tác bị xung đột giao dịch dữ liệu, vui lòng thử lại sau.",
      { retryAfter },
    );
  }

  static serviceUnavailable(retryAfter = 5): VehiclesException {
    return new VehiclesException(
      503,
      "SERVICE_UNAVAILABLE",
      "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.",
      { retryAfter },
    );
  }
}
