import { HttpException } from "@nestjs/common";

// Brands error responses (M03-02 Step 2). Same shape as
// CategoriesException: { statusCode, message, error } plus `retryAfter`,
// `details` and `suggestedSlug` on SLUG_DUPLICATE (GAP-03 A). Messages
// are the Error Catalog's Vietnamese strings verbatim.

export type BrandsErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "BRAND_NOT_FOUND"
  | "BRAND_HAS_PRODUCTS"
  | "SLUG_DUPLICATE"
  | "VALIDATION_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface BrandsValidationDetail {
  field: string;
  code: string;
  message: string;
}

export interface BrandsErrorBody {
  statusCode: number;
  message: string;
  error: BrandsErrorCode;
  retryAfter?: number;
  details?: BrandsValidationDetail[];
  suggestedSlug?: string;
}

export class BrandsException extends HttpException {
  readonly retryAfter?: number;

  constructor(
    statusCode: number,
    code: BrandsErrorCode,
    message: string,
    options?: {
      retryAfter?: number;
      details?: BrandsValidationDetail[];
      suggestedSlug?: string;
    },
  ) {
    const body: BrandsErrorBody = { statusCode, message, error: code };
    if (options?.retryAfter !== undefined) body.retryAfter = options.retryAfter;
    if (options?.details !== undefined) body.details = options.details;
    if (options?.suggestedSlug !== undefined) {
      body.suggestedSlug = options.suggestedSlug;
    }
    super(body, statusCode);
    this.retryAfter = options?.retryAfter;
  }

  static unauthenticated(message = "Bạn chưa đăng nhập."): BrandsException {
    return new BrandsException(401, "UNAUTHENTICATED", message);
  }

  static forbidden(
    message = "Tài khoản của bạn không có quyền thực hiện thao tác này.",
  ): BrandsException {
    return new BrandsException(403, "FORBIDDEN", message);
  }

  static brandNotFound(
    message = "Không tìm thấy thương hiệu.",
  ): BrandsException {
    return new BrandsException(404, "BRAND_NOT_FOUND", message);
  }

  /**
   * Brand is still referenced by >= 1 product (direct brandId or as
   * the issuer of an MPN) and cannot be deleted (Error Catalog §5,
   * PD-05, GAP-02 A). The count is carried in `details` and in the
   * message itself (Catalog example: "Thương hiệu còn 5 sản phẩm...").
   */
  static brandHasProducts(count: number): BrandsException {
    return new BrandsException(
      409,
      "BRAND_HAS_PRODUCTS",
      `Thương hiệu còn ${count} sản phẩm, cần chuyển sản phẩm trước khi xóa.`,
      {
        details: [
          {
            field: "products",
            code: "BRAND_HAS_PRODUCTS",
            message: `Thương hiệu còn ${count} sản phẩm.`,
          },
        ],
      },
    );
  }

  /**
   * An explicitly sent slug collides (GAP-03 A). The body carries the
   * first free suggestion (`suggestedSlug`) — never silently suffixed.
   */
  static slugDuplicate(suggestedSlug: string): BrandsException {
    return new BrandsException(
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

  static validationError(details: BrandsValidationDetail[]): BrandsException {
    return new BrandsException(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { details },
    );
  }

  static serviceUnavailable(retryAfter = 5): BrandsException {
    return new BrandsException(
      503,
      "SERVICE_UNAVAILABLE",
      "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.",
      { retryAfter },
    );
  }
}
