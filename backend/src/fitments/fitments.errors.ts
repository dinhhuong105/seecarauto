import { HttpException } from "@nestjs/common";

// Fitment errors (M04-05 Step 3, S3-FIX-01). Body shape mirrors
// VehiclesException/ProductsException: {statusCode,message,error}
// plus retryAfter/details.

export type FitmentsErrorCode =
  | "VALIDATION_ERROR"
  | "PRODUCT_NOT_FOUND"
  | "APPLICATION_NOT_FOUND"
  | "FITMENT_NOT_FOUND"
  | "FITMENT_DUPLICATE"
  | "DATABASE_DEADLOCK"
  | "DATABASE_LOCK_TIMEOUT"
  | "DATABASE_SERIALIZATION"
  | "SERVICE_UNAVAILABLE";

export interface FitmentsValidationDetail {
  field: string;
  code: string;
  message: string;
  applicationId?: string;
}

export class FitmentsException extends HttpException {
  readonly retryAfter?: number;

  constructor(
    statusCode: number,
    code: FitmentsErrorCode,
    message: string,
    options?: {
      retryAfter?: number;
      details?: FitmentsValidationDetail[];
    },
  ) {
    super(
      {
        statusCode,
        message,
        error: code,
        ...(options?.retryAfter !== undefined
          ? { retryAfter: options.retryAfter }
          : {}),
        ...(options?.details !== undefined ? { details: options.details } : {}),
      },
      statusCode,
    );
    this.retryAfter = options?.retryAfter;
  }

  static validationError(
    details: FitmentsValidationDetail[],
  ): FitmentsException {
    return new FitmentsException(
      400,
      "VALIDATION_ERROR",
      "Dữ liệu gửi lên không hợp lệ.",
      { details },
    );
  }

  static productNotFound(): FitmentsException {
    return new FitmentsException(
      404,
      "PRODUCT_NOT_FOUND",
      "Không tìm thấy sản phẩm.",
    );
  }

  static applicationNotFound(): FitmentsException {
    return new FitmentsException(
      404,
      "APPLICATION_NOT_FOUND",
      "Không tìm thấy cấu hình xe.",
    );
  }

  static fitmentNotFound(): FitmentsException {
    return new FitmentsException(
      404,
      "FITMENT_NOT_FOUND",
      "Phụ tùng chưa được gắn với cấu hình xe này.",
    );
  }

  static fitmentDuplicate(): FitmentsException {
    return new FitmentsException(
      409,
      "FITMENT_DUPLICATE",
      "Phụ tùng đã được gắn với cấu hình xe này.",
    );
  }

  static databaseDeadlock(retryAfter = 5): FitmentsException {
    return new FitmentsException(
      503,
      "DATABASE_DEADLOCK",
      "Thao tác bị xung đột khóa dữ liệu (deadlock), vui lòng thử lại sau.",
      { retryAfter },
    );
  }

  static databaseLockTimeout(retryAfter = 5): FitmentsException {
    return new FitmentsException(
      503,
      "DATABASE_LOCK_TIMEOUT",
      "Thao tác chờ khóa dữ liệu quá lâu, vui lòng thử lại sau.",
      { retryAfter },
    );
  }

  static databaseSerialization(retryAfter = 5): FitmentsException {
    return new FitmentsException(
      503,
      "DATABASE_SERIALIZATION",
      "Thao tác bị xung đột giao dịch dữ liệu, vui lòng thử lại sau.",
      { retryAfter },
    );
  }

  static serviceUnavailable(retryAfter = 5): FitmentsException {
    return new FitmentsException(
      503,
      "SERVICE_UNAVAILABLE",
      "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.",
      { retryAfter },
    );
  }
}
