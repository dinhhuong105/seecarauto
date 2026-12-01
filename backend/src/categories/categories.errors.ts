import { HttpException } from "@nestjs/common";

// Categories error responses (M03-02 Step 2). Every categories error
// follows the Error Catalog exactly: { statusCode, message, error } plus
// `retryAfter` (seconds) where the Catalog specifies it, `details` for
// validation / blocked-delete errors, and `suggestedSlug` on
// SLUG_DUPLICATE (GAP-03 A — OpenAPI Error schema). Messages are the
// Catalog's Vietnamese strings verbatim — never stack traces, SQL,
// table/column names or secrets.
//
// This class is separate from ProductsException / RbacException on
// purpose: each domain owns its codes; the global AuthExceptionFilter
// passes any HttpException body through as-is.

export type CategoriesErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "CATEGORY_NOT_FOUND"
  | "CATEGORY_HAS_PRODUCTS"
  | "CATEGORY_HAS_CHILDREN"
  | "SLUG_DUPLICATE"
  | "VALIDATION_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface CategoriesValidationDetail {
  field: string;
  code: string;
  message: string;
}

export interface CategoriesErrorBody {
  statusCode: number;
  message: string;
  error: CategoriesErrorCode;
  retryAfter?: number;
  details?: CategoriesValidationDetail[];
  suggestedSlug?: string;
}

export class CategoriesException extends HttpException {
  readonly retryAfter?: number;

  constructor(
    statusCode: number,
    code: CategoriesErrorCode,
    message: string,
    options?: {
      retryAfter?: number;
      details?: CategoriesValidationDetail[];
      suggestedSlug?: string;
    },
  ) {
    const body: CategoriesErrorBody = { statusCode, message, error: code };
    if (options?.retryAfter !== undefined) body.retryAfter = options.retryAfter;
    if (options?.details !== undefined) body.details = options.details;
    if (options?.suggestedSlug !== undefined) {
      body.suggestedSlug = options.suggestedSlug;
    }
    super(body, statusCode);
    this.retryAfter = options?.retryAfter;
  }

  static unauthenticated(message = "Bạn chưa đăng nhập."): CategoriesException {
    return new CategoriesException(401, "UNAUTHENTICATED", message);
  }

  static forbidden(
    message = "Tài khoản của bạn không có quyền thực hiện thao tác này.",
  ): CategoriesException {
    return new CategoriesException(403, "FORBIDDEN", message);
  }

  static categoryNotFound(
    message = "Không tìm thấy danh mục.",
  ): CategoriesException {
    return new CategoriesException(404, "CATEGORY_NOT_FOUND", message);
  }

  /**
   * Category is still referenced by >= 1 product (direct categoryId or
   * the product_categories junction) and cannot be deleted (Error
   * Catalog §5, PD-05, GAP-02 A). The count is carried in `details`
   * and in the message itself (the Catalog example message carries the
   * count: "Danh mục còn 12 sản phẩm...").
   */
  static categoryHasProducts(count: number): CategoriesException {
    return new CategoriesException(
      409,
      "CATEGORY_HAS_PRODUCTS",
      `Danh mục còn ${count} sản phẩm, cần chuyển sản phẩm trước khi xóa.`,
      {
        details: [
          {
            field: "products",
            code: "CATEGORY_HAS_PRODUCTS",
            message: `Danh mục còn ${count} sản phẩm.`,
          },
        ],
      },
    );
  }

  /**
   * Category still has >= 1 child category (GAP-02 A). The child count
   * is carried in `details` and in the message (Catalog example:
   * "Danh mục còn 3 danh mục con...").
   */
  static categoryHasChildren(count: number): CategoriesException {
    return new CategoriesException(
      409,
      "CATEGORY_HAS_CHILDREN",
      `Danh mục còn ${count} danh mục con, cần chuyển hoặc xóa danh mục con trước khi xóa.`,
      {
        details: [
          {
            field: "children",
            code: "CATEGORY_HAS_CHILDREN",
            message: `Danh mục còn ${count} danh mục con.`,
          },
        ],
      },
    );
  }

  /**
   * An explicitly sent slug collides (GAP-03 A). The body carries the
   * first free suggestion (`suggestedSlug`) — never silently suffixed.
   */
  static slugDuplicate(suggestedSlug: string): CategoriesException {
    return new CategoriesException(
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
    details: CategoriesValidationDetail[],
  ): CategoriesException {
    return new CategoriesException(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { details },
    );
  }

  static serviceUnavailable(retryAfter = 5): CategoriesException {
    return new CategoriesException(
      503,
      "SERVICE_UNAVAILABLE",
      "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.",
      { retryAfter },
    );
  }
}
