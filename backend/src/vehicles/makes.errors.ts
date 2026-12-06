import { HttpException } from "@nestjs/common";

// Makes error responses (M04-01 Step 1c). Same shape as
// BrandsException: { statusCode, message, error } plus `retryAfter`,
// `details` and `suggestedSlug` on SLUG_DUPLICATE (GAP-03 A analogue).
// Messages are the Error Catalog's Vietnamese strings verbatim
// (VEHICLE_HAS_CHILDREN: "Hãng xe còn 3 dòng xe, 2 cấu hình xe và
// 1 mã OEM.").

export type MakesErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "MAKE_NOT_FOUND"
  | "VEHICLE_HAS_CHILDREN"
  | "SLUG_DUPLICATE"
  | "VALIDATION_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface MakesValidationDetail {
  field: string;
  code: string;
  message: string;
}

/** Per-type reference counts blocking a make delete (plan §3.3). */
export interface MakeChildrenCounts {
  models: number;
  applications: number;
  oemIdentifiers: number;
}

export interface MakesErrorBody {
  statusCode: number;
  message: string;
  error: MakesErrorCode;
  retryAfter?: number;
  details?: MakesValidationDetail[];
  suggestedSlug?: string;
}

export class MakesException extends HttpException {
  readonly retryAfter?: number;

  constructor(
    statusCode: number,
    code: MakesErrorCode,
    message: string,
    options?: {
      retryAfter?: number;
      details?: MakesValidationDetail[];
      suggestedSlug?: string;
    },
  ) {
    const body: MakesErrorBody = { statusCode, message, error: code };
    if (options?.retryAfter !== undefined) body.retryAfter = options.retryAfter;
    if (options?.details !== undefined) body.details = options.details;
    if (options?.suggestedSlug !== undefined) {
      body.suggestedSlug = options.suggestedSlug;
    }
    super(body, statusCode);
    this.retryAfter = options?.retryAfter;
  }

  static unauthenticated(message = "Bạn chưa đăng nhập."): MakesException {
    return new MakesException(401, "UNAUTHENTICATED", message);
  }

  static forbidden(
    message = "Tài khoản của bạn không có quyền thực hiện thao tác này.",
  ): MakesException {
    return new MakesException(403, "FORBIDDEN", message);
  }

  static makeNotFound(message = "Không tìm thấy hãng xe."): MakesException {
    return new MakesException(404, "MAKE_NOT_FOUND", message);
  }

  /**
   * Make is still referenced (PD-05, RESTRICT) and cannot be deleted.
   * The three reference types are counted separately (plan §3.3 —
   * unlike brands, which UNIONs products into one count): models,
   * vehicle applications, and OEM identifiers issued by the make.
   * Only non-zero types appear in the message and in `details`
   * (Error Catalog example: "Hãng xe còn 3 dòng xe, 2 cấu hình xe
   * và 1 mã OEM.").
   */
  static makeHasChildren(counts: MakeChildrenCounts): MakesException {
    const parts: string[] = [];
    const details: MakesValidationDetail[] = [];
    if (counts.models > 0) {
      parts.push(`${counts.models} dòng xe`);
      details.push({
        field: "models",
        code: "VEHICLE_HAS_CHILDREN",
        message: `Hãng xe còn ${counts.models} dòng xe.`,
      });
    }
    if (counts.applications > 0) {
      parts.push(`${counts.applications} cấu hình xe`);
      details.push({
        field: "applications",
        code: "VEHICLE_HAS_CHILDREN",
        message: `Hãng xe còn ${counts.applications} cấu hình xe.`,
      });
    }
    if (counts.oemIdentifiers > 0) {
      parts.push(`${counts.oemIdentifiers} mã OEM`);
      details.push({
        field: "oemIdentifiers",
        code: "VEHICLE_HAS_CHILDREN",
        message: `Hãng xe còn ${counts.oemIdentifiers} mã OEM.`,
      });
    }
    const joined =
      parts.length > 1
        ? `${parts.slice(0, -1).join(", ")} và ${parts[parts.length - 1]}`
        : (parts[0] ?? "dữ liệu liên quan");
    return new MakesException(
      409,
      "VEHICLE_HAS_CHILDREN",
      `Hãng xe còn ${joined}.`,
      { details },
    );
  }

  /**
   * An explicitly sent slug collides (GAP-03 A analogue). The body
   * carries the first free suggestion (`suggestedSlug`) — never
   * silently suffixed.
   */
  static slugDuplicate(suggestedSlug: string): MakesException {
    return new MakesException(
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

  static validationError(details: MakesValidationDetail[]): MakesException {
    return new MakesException(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { details },
    );
  }

  static serviceUnavailable(retryAfter = 5): MakesException {
    return new MakesException(
      503,
      "SERVICE_UNAVAILABLE",
      "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.",
      { retryAfter },
    );
  }
}
