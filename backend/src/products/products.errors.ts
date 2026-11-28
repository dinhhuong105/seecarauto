import { HttpException } from "@nestjs/common";

// Products error responses (M03-01, Stage 2 B2). Every products error
// follows the Error Catalog exactly: { statusCode, message, error } plus
// `retryAfter` (seconds) where the Catalog specifies it, and `details`
// for validation errors. Messages are the Catalog's Vietnamese strings
// verbatim — never stack traces, SQL, table/column names or secrets.
//
// This class is separate from AuthException (M02-05) and RbacException
// (M02-06) on purpose: each domain owns its codes; the global
// AuthExceptionFilter passes any HttpException body through as-is.

export type ProductsErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "PRODUCT_NOT_FOUND"
  | "SKU_DUPLICATE"
  | "PRODUCT_HAS_ORDERS"
  | "VALIDATION_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface ProductsValidationDetail {
  field: string;
  code: string;
  message: string;
}

export interface ProductsErrorBody {
  statusCode: number;
  message: string;
  error: ProductsErrorCode;
  retryAfter?: number;
  details?: ProductsValidationDetail[];
}

export class ProductsException extends HttpException {
  readonly retryAfter?: number;

  constructor(
    statusCode: number,
    code: ProductsErrorCode,
    message: string,
    options?: { retryAfter?: number; details?: ProductsValidationDetail[] },
  ) {
    const body: ProductsErrorBody = { statusCode, message, error: code };
    if (options?.retryAfter !== undefined) body.retryAfter = options.retryAfter;
    if (options?.details !== undefined) body.details = options.details;
    super(body, statusCode);
    this.retryAfter = options?.retryAfter;
  }

  static unauthenticated(message = "Bạn chưa đăng nhập."): ProductsException {
    return new ProductsException(401, "UNAUTHENTICATED", message);
  }

  static forbidden(
    message = "Tài khoản của bạn không có quyền thực hiện thao tác này.",
  ): ProductsException {
    return new ProductsException(403, "FORBIDDEN", message);
  }

  static productNotFound(
    message = "Không tìm thấy sản phẩm.",
  ): ProductsException {
    return new ProductsException(404, "PRODUCT_NOT_FOUND", message);
  }

  static skuDuplicate(
    message = "Mã SKU này đã tồn tại.",
  ): ProductsException {
    return new ProductsException(409, "SKU_DUPLICATE", message);
  }

  /**
   * Product is referenced by >= 1 order item and cannot be deleted
   * (Error Catalog §5, PD-05). The count is carried in `details` so the
   * admin knows how many orders block the delete; the message stays the
   * Catalog string verbatim.
   */
  static productHasOrders(count: number): ProductsException {
    return new ProductsException(
      409,
      "PRODUCT_HAS_ORDERS",
      "Sản phẩm đã có trong đơn hàng, chỉ có thể ẩn chứ không xóa.",
      {
        details: [
          {
            field: "orders",
            code: "PRODUCT_HAS_ORDERS",
            message: `Sản phẩm đã có trong ${count} đơn hàng.`,
          },
        ],
      },
    );
  }

  static validationError(
    details: ProductsValidationDetail[],
  ): ProductsException {
    return new ProductsException(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { details },
    );
  }

  static serviceUnavailable(retryAfter = 5): ProductsException {
    return new ProductsException(
      503,
      "SERVICE_UNAVAILABLE",
      "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.",
      { retryAfter },
    );
  }
}
