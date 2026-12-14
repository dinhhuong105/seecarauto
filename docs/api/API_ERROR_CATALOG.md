# API Error Catalog — SeeCar Auto

| Trường | Nội dung |
| --- | --- |
| Task | M01-03 — API Specification |
| Milestone | M01 — Architecture & UI/UX |
| Trạng thái tài liệu | IN_REVIEW (đã báo cáo ChatGPT review ngày 26/11/2026) |
| Ngày | 26/11/2026 |
| Tài liệu chính | `docs/api/API_SPEC.md` (mục 12 — Xử lý lỗi) |

## Quy ước

- Mọi lỗi trả theo định dạng thống nhất `{ statusCode, message, error }` (INT-007); lỗi validation thêm `details: [{ field, code, message }]`.
- `message` tiếng Việt, thân thiện, không lộ chi tiết nội bộ (stack trace, SQL, tên bảng/cột, secret).
- Error code tiếng Anh UPPER_SNAKE_CASE, ổn định giữa các phiên bản minor; thêm error code mới thì ghi vào file này và CHANGELOG của API.
- Ví dụ trong file này là **ví dụ minh họa, không phải dữ liệu thật**.

## 1. Validation — 400

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `VALIDATION_ERROR` | Input sai định dạng, thiếu trường bắt buộc, giá trị ngoài enum, khoảng giá ngược, UUID sai định dạng | `{ "statusCode": 400, "message": "Dữ liệu gửi lên không hợp lệ.", "error": "VALIDATION_ERROR", "details": [{ "field": "quantity", "code": "MIN_VALUE", "message": "Số lượng phải từ 1 trở lên." }] }` |
| `EMPTY_CART` | Tạo đơn với giỏ trống (FR-056) | `{ "statusCode": 400, "message": "Giỏ hàng đang trống, không thể đặt hàng.", "error": "EMPTY_CART" }` |

## 2. Authentication — 401

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `UNAUTHENTICATED` | Thiếu token hoặc token sai định dạng ở endpoint yêu cầu auth | `{ "statusCode": 401, "message": "Bạn chưa đăng nhập.", "error": "UNAUTHENTICATED" }` |
| `INVALID_CREDENTIALS` | Sai tài khoản hoặc mật khẩu — message chung, không lộ tài khoản có tồn tại (FR-090) | `{ "statusCode": 401, "message": "Tài khoản hoặc mật khẩu không đúng.", "error": "INVALID_CREDENTIALS" }` |
| `TOKEN_EXPIRED` | Access token hết hạn (client dùng refresh token để đổi mới) | `{ "statusCode": 401, "message": "Phiên đăng nhập đã hết hạn.", "error": "TOKEN_EXPIRED" }` |
| `INVALID_REFRESH_TOKEN` | Refresh token đã thu hồi hoặc hết hạn (client phải đăng nhập lại) | `{ "statusCode": 401, "message": "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.", "error": "INVALID_REFRESH_TOKEN" }` |
| `TOKEN_REUSE_DETECTED` | Refresh token đã dùng rồi được gửi lại (nghi ngờ đánh cắp token) — thu hồi toàn bộ session của tài khoản | `{ "statusCode": 401, "message": "Phát hiện phiên đăng nhập bất thường, vui lòng đăng nhập lại.", "error": "TOKEN_REUSE_DETECTED" }` |

## 3. Authorization — 403

Hai mã `LAST_SUPER_ADMIN` / `LAST_SUPER_ADMIN_ROLE` có hiệu lực từ M06-08 (Step 2 triển khai factory + guard; tới khi M06-08 DONE, hai mã chưa được code nào sinh ra — release gate M06-02 GAP-02 / M06-04 GAP-05). Message nguyên văn trong bảng dưới là nguồn sự thật cho code (Step 2) và UI (Step 3).

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `FORBIDDEN` | Đã đăng nhập nhưng không có permission cho thao tác này (FR-086, BR-006) | `{ "statusCode": 403, "message": "Tài khoản của bạn không có quyền thực hiện thao tác này.", "error": "FORBIDDEN" }` |
| `LAST_SUPER_ADMIN` | Thao tác khiến tài khoản Super Admin cuối cùng mất quyền quản trị hoặc tự khóa mình (BR-007, FR-085) | `{ "statusCode": 403, "message": "Không thể thực hiện: đây là tài khoản Super Admin cuối cùng.", "error": "LAST_SUPER_ADMIN" }` |
| `LAST_SUPER_ADMIN_ROLE` | Xóa vai trò của Super Admin cuối cùng (FR-082, FR-085) | `{ "statusCode": 403, "message": "Không thể xóa vai trò này: đây là vai trò của tài khoản Super Admin cuối cùng.", "error": "LAST_SUPER_ADMIN_ROLE" }` |

## 4. Not found — 404

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `PRODUCT_NOT_FOUND` | Sản phẩm không tồn tại, đã ẩn (HIDDEN) hoặc đã soft delete — ở public, sản phẩm ẩn được coi như không tồn tại (FR-048). Ở fitments admin (M04-05): mutation gắn/gỡ trên sản phẩm không tồn tại **hoặc đã soft-delete** → mã này; riêng danh sách fitment + nhật ký của sản phẩm soft-delete vẫn `200` ở backend, chỉ sản phẩm không tồn tại mới 404 | `{ "statusCode": 404, "message": "Không tìm thấy sản phẩm.", "error": "PRODUCT_NOT_FOUND" }` |
| `CATEGORY_NOT_FOUND` | Danh mục không tồn tại hoặc đã ẩn (public) | `{ "statusCode": 404, "message": "Không tìm thấy danh mục.", "error": "CATEGORY_NOT_FOUND" }` |
| `BRAND_NOT_FOUND` | Thương hiệu không tồn tại hoặc đã ẩn (public) | `{ "statusCode": 404, "message": "Không tìm thấy thương hiệu.", "error": "BRAND_NOT_FOUND" }` |
| `VEHICLE_NOT_FOUND` | Hãng/dòng/thế hệ/phiên bản/cấu hình xe không tồn tại hoặc đã ẩn (cấu hình xe không có trạng thái ẩn — chỉ khi không tồn tại) | `{ "statusCode": 404, "message": "Không tìm thấy thông tin xe.", "error": "VEHICLE_NOT_FOUND" }` |
| `ORDER_NOT_FOUND` | Mã đơn sai hoặc đơn không tồn tại — message chung, không phân biệt "mã sai" hay "đơn không tồn tại" (FR-058) | `{ "statusCode": 404, "message": "Không tìm thấy đơn hàng với mã này.", "error": "ORDER_NOT_FOUND" }` |
| `ARTICLE_NOT_FOUND` | Bài viết không tồn tại hoặc đang nháp (public) | `{ "statusCode": 404, "message": "Không tìm thấy bài viết.", "error": "ARTICLE_NOT_FOUND" }` |
| `CART_ITEM_NOT_FOUND` | Món không có trong giỏ | `{ "statusCode": 404, "message": "Món hàng không có trong giỏ.", "error": "CART_ITEM_NOT_FOUND" }` |
| `ROLE_NOT_FOUND` | Vai trò không tồn tại | `{ "statusCode": 404, "message": "Không tìm thấy vai trò.", "error": "ROLE_NOT_FOUND" }` |
| `FITMENT_NOT_FOUND` | Gỡ liên kết fitment (M04-05 `DELETE /admin/products/{productId}/fitments/{vehicleApplicationId}`) khi cấu hình xe không tồn tại **hoặc** phụ tùng chưa được gắn với cấu hình đó — cùng một mã cho cả hai trường hợp | `{ "statusCode": 404, "message": "Phụ tùng chưa được gắn với cấu hình xe này.", "error": "FITMENT_NOT_FOUND" }` |
| `APPLICATION_NOT_FOUND` | Cấu hình xe không tồn tại ở `GET /admin/vehicles/applications/{applicationId}/fitments` (M04-05, resource trên path). Lưu ý: cấu hình xe không tồn tại trong **body** gắn đơn/bulk không dùng mã top-level này mà là detail code `APPLICATION_NOT_FOUND` trong `400 VALIDATION_ERROR` (mục 13) | `{ "statusCode": 404, "message": "Không tìm thấy cấu hình xe.", "error": "APPLICATION_NOT_FOUND" }` |
| `IMPORT_NOT_FOUND` | Lần import không tồn tại (importId sai hoặc đã hết hạn lưu trữ) | `{ "statusCode": 404, "message": "Không tìm thấy lần import này.", "error": "IMPORT_NOT_FOUND" }` |
| `NOT_FOUND` | Resource khác không tồn tại (dùng chung khi không có code riêng) | `{ "statusCode": 404, "message": "Không tìm thấy dữ liệu yêu cầu.", "error": "NOT_FOUND" }` |

## 5. Conflict / duplicate — 409

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `SKU_DUPLICATE` | SKU đã tồn tại (products.sku UNIQUE) | `{ "statusCode": 409, "message": "Mã SKU này đã tồn tại.", "error": "SKU_DUPLICATE" }` |
| `SLUG_DUPLICATE` | Slug đã tồn tại trong phạm vi unique của nó (danh mục/thương hiệu global; model theo make; generation theo model; variant theo generation) — khi slug gửi tường minh bị trùng, body kèm trường `suggestedSlug` với slug gợi ý (GAP-03 A, M03-02) | `{ "statusCode": 409, "message": "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác.", "error": "SLUG_DUPLICATE", "suggestedSlug": "dong-co-2", "details": [{ "field": "slug", "code": "DUPLICATE", "message": "Slug đã tồn tại." }] }` |
| `SLUG_AMBIGUOUS` | Slug tra cứu trùng với nhiều dòng xe hiển thị (slug dòng xe chỉ unique trong hãng — `UNIQUE(make_id, slug)`, không global unique): `GET /vehicles/models/{slug}` và `GET /vehicles/models/{slug}/generations` không được trả bừa bản ghi đầu tiên, phải trả lỗi rõ ràng; admin PATCH/DELETE `/vehicles/models/{slug}` tra cứu theo slug cũng trả lỗi này khi slug trùng nhiều dòng xe (dùng UUID để chỉ định đúng dòng xe) — FIX-1C-01, Q-1C-03 | `{ "statusCode": 409, "message": "Đường dẫn này trùng với nhiều dòng xe, vui lòng dùng địa chỉ đầy đủ gồm hãng xe và dòng xe.", "error": "SLUG_AMBIGUOUS", "details": [{ "field": "slug", "code": "AMBIGUOUS", "message": "Slug trùng với nhiều dòng xe." }] }` |
| `FITMENT_DUPLICATE` | Gắn đơn (M04-05 `POST /admin/products/{productId}/fitments`) khi liên kết (product + vehicle application) đã tồn tại (UNIQUE) — chỉ mã + message. Gắn bulk không trả mã này: cấu hình đã gắn được đếm `skipped` trong response `200` | `{ "statusCode": 409, "message": "Phụ tùng đã được gắn với cấu hình xe này.", "error": "FITMENT_DUPLICATE" }` |
| `APPLICATION_DUPLICATE` | Cấu hình xe trùng bộ 5 cột `(make_id, model_id, generation_id, variant_id, year)` theo UNIQUE NULLS NOT DISTINCT — kể cả trùng khi các cột nullable cùng NULL (vd: tạo General thứ hai cho cùng hãng + dòng); chỉ mã + message, không trả id/trường của bản ghi đã tồn tại (M04-04 D-09) | `{ "statusCode": 409, "message": "Cấu hình xe này đã tồn tại.", "error": "APPLICATION_DUPLICATE" }` |
| `APPLICATION_PARENT_CHANGED` | Thông tin cha (hãng/dòng/thế hệ/phiên bản) hoặc chính cấu hình xe thay đổi trong lúc xử lý tạo/sửa/xóa, sau một lần thử lại vẫn lệch trạng thái đã đọc — client đọc lại trạng thái mới nhất rồi quyết định thử lại, không tự retry mutation (M04-04) | `{ "statusCode": 409, "message": "Thông tin xe đã thay đổi trong lúc xử lý, vui lòng đọc lại trạng thái mới nhất rồi thử lại.", "error": "APPLICATION_PARENT_CHANGED" }` |
| `REDIRECT_DUPLICATE` | Redirect (entity_type, old_slug) đã tồn tại | `{ "statusCode": 409, "message": "Đã có chuyển hướng cho đường dẫn cũ này.", "error": "REDIRECT_DUPLICATE" }` |
| `CATEGORY_HAS_PRODUCTS` | Xóa danh mục còn sản phẩm (FR-020) — kèm số lượng sản phẩm để admin chuyển trước | `{ "statusCode": 409, "message": "Danh mục còn 12 sản phẩm, cần chuyển sản phẩm trước khi xóa.", "error": "CATEGORY_HAS_PRODUCTS" }` |
| `CATEGORY_HAS_CHILDREN` | Xóa danh mục còn danh mục con (FR-015, PD-05, GAP-02 A — M03-02) — kèm số lượng danh mục con để admin chuyển/xóa trước | `{ "statusCode": 409, "message": "Danh mục còn 3 danh mục con, cần chuyển hoặc xóa danh mục con trước khi xóa.", "error": "CATEGORY_HAS_CHILDREN" }` |
| `BRAND_HAS_PRODUCTS` | Xóa thương hiệu còn sản phẩm (FR-020) — kèm số lượng sản phẩm để admin chuyển trước (GAP-02 A, M03-02) | `{ "statusCode": 409, "message": "Thương hiệu còn 5 sản phẩm, cần chuyển sản phẩm trước khi xóa.", "error": "BRAND_HAS_PRODUCTS" }` |
| `VEHICLE_HAS_CHILDREN` | Xóa hãng/dòng/thế hệ/phiên bản/cấu hình xe còn dữ liệu con hoặc fitment (PD-05, RESTRICT) — kèm số lượng từng loại trong `details[]` (chỉ loại count > 0) để admin chuyển trước (M04-01: hãng xe kèm số dòng xe / cấu hình xe / mã OEM; M04-02: dòng xe kèm số thế hệ / cấu hình xe; thế hệ kèm số phiên bản / cấu hình xe; phiên bản kèm số cấu hình xe; M04-04: cấu hình xe kèm số phụ tùng tương thích `field: fitments` / nhật ký thay đổi tương thích `field: fitmentChangeLogs`, đếm mọi bản ghi vật lý kể cả của sản phẩm đã soft-delete, không cascade) | `{ "statusCode": 409, "message": "Cấu hình xe còn 2 phụ tùng tương thích và 1 nhật ký thay đổi tương thích.", "error": "VEHICLE_HAS_CHILDREN", "details": [{ "field": "fitments", "code": "VEHICLE_HAS_CHILDREN", "message": "Cấu hình xe còn 2 phụ tùng tương thích." }, { "field": "fitmentChangeLogs", "code": "VEHICLE_HAS_CHILDREN", "message": "Cấu hình xe còn 1 nhật ký thay đổi tương thích." }] }` |
| `PRODUCT_HAS_ORDERS` | Xóa (thay vì ẩn) sản phẩm đã có trong đơn hàng (ERD RESTRICT, PD-05) | `{ "statusCode": 409, "message": "Sản phẩm đã có trong đơn hàng, chỉ có thể ẩn chứ không xóa.", "error": "PRODUCT_HAS_ORDERS" }` |
| `INVALID_STATUS_TRANSITION` | Chuyển trạng thái đơn sai thứ tự (vd: PENDING → COMPLETED) hoặc thao tác không hợp lệ với trạng thái hiện tại | `{ "statusCode": 409, "message": "Không thể chuyển đơn từ trạng thái hiện tại sang trạng thái này.", "error": "INVALID_STATUS_TRANSITION" }` |
| `ORDER_CANCELLED` | Thao tác sửa trạng thái/thông tin trên đơn đã hủy (FR-064) | `{ "statusCode": 409, "message": "Đơn hàng đã hủy, không thể thay đổi.", "error": "ORDER_CANCELLED" }` |
| `ORDER_ALREADY_SHIPPED` | Sửa thông tin giao hàng của đơn đã giao (FR-065) | `{ "statusCode": 409, "message": "Đơn hàng đã giao, không thể sửa thông tin giao hàng.", "error": "ORDER_ALREADY_SHIPPED" }` |
| `CANNOT_CANCEL_SHIPPED_ORDER` | Hủy đơn đã giao (FR-064, quy tắc M05) | `{ "statusCode": 409, "message": "Đơn hàng đã giao, không thể hủy.", "error": "CANNOT_CANCEL_SHIPPED_ORDER" }` |
| `CART_CHANGED` | Sản phẩm trong giỏ bị ẩn/xóa hoặc đổi giá sau khi thêm — đơn không được tạo, khách xác nhận lại với giá/tình trạng mới (FR-057) | `{ "statusCode": 409, "message": "Một số sản phẩm trong giỏ đã thay đổi giá hoặc tình trạng, vui lòng xác nhận lại.", "error": "CART_CHANGED", "details": [{ "field": "items[0].price", "code": "PRICE_CHANGED", "message": "Giá đã đổi từ 500.000đ thành 550.000đ." }] }` |
| `DUPLICATE_ORDER` | Tạo đơn lần thứ hai từ cùng một giỏ (Idempotency-Key khác nhau) — trả kèm `orderCode` của đơn đã tạo | `{ "statusCode": 409, "message": "Đơn hàng đã được tạo trước đó.", "error": "DUPLICATE_ORDER", "details": [{ "field": "orderCode", "code": "DUPLICATE", "message": "Mã đơn đã tạo: SCA-XXXXXX." }] }` |
| `ROLE_NAME_DUPLICATE` | Tên vai trò đã tồn tại (`roles.name` UNIQUE) — khi `POST /roles` hoặc `PATCH /roles/{roleId}` dùng tên đã có (M02-06, RB-03) | `{ "statusCode": 409, "message": "Tên vai trò này đã tồn tại.", "error": "ROLE_NAME_DUPLICATE" }` |
| `ROLE_HAS_USERS` | Xóa vai trò đang được gán cho tài khoản (FR-082, FR-085, M06-02 Rev 02) — kèm số lượng tài khoản trong `details` để admin chuyển trước; đếm mọi tài khoản có bản ghi `UserRole`, kể cả tài khoản không hoạt động | `{ "statusCode": 409, "message": "Vai trò đang được gán cho 3 tài khoản. Vui lòng chuyển các tài khoản sang vai trò khác trước khi xóa.", "error": "ROLE_HAS_USERS", "details": [{ "field": "count", "code": "ROLE_HAS_USERS", "message": "Vai trò đang được gán cho 3 tài khoản." }] }` |

## 6. Precondition failed — 412

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `PRECONDITION_FAILED` | Header `If-Match` (etag) không khớp — dữ liệu đã bị sửa bởi người khác (mục 15 API_SPEC) | `{ "statusCode": 412, "message": "Dữ liệu đã thay đổi, vui lòng tải lại rồi thử lại.", "error": "PRECONDITION_FAILED" }` |

## 7. Business rule violation — 422

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `PAYMENT_NOT_CONFIRMED` | Chuyển đơn sang SHIPPING khi đơn chuyển khoản chưa được xác nhận đã nhận tiền (BR-010) | `{ "statusCode": 422, "message": "Đơn chuyển khoản chưa được xác nhận đã nhận tiền.", "error": "PAYMENT_NOT_CONFIRMED" }` |
| `PRODUCT_UNAVAILABLE` | Món trong giỏ đã bị ẩn/xóa (không tính vào tổng tiền; khách cần xóa món đó) | `{ "statusCode": 422, "message": "Một món trong giỏ không còn khả dụng.", "error": "PRODUCT_UNAVAILABLE" }` |

## 8. Locked — 423

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `ACCOUNT_LOCKED` | Tài khoản admin bị khóa tạm sau nhiều lần đăng nhập sai (FR-091) — kèm `retryAfter` (giây) | `{ "statusCode": 423, "message": "Tài khoản tạm thời bị khóa do đăng nhập sai nhiều lần. Vui lòng thử lại sau.", "error": "ACCOUNT_LOCKED", "retryAfter": 900 }` |

## 9. Rate limit — 429

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `RATE_LIMITED` | Vượt giới hạn tần suất — kèm header `Retry-After` (giây) | `{ "statusCode": 429, "message": "Bạn thao tác quá nhanh, vui lòng thử lại sau.", "error": "RATE_LIMITED", "retryAfter": 60 }` |

## 10. Payload / media — 413 / 415

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `PAYLOAD_TOO_LARGE` | Body JSON quá 1 MB hoặc file upload quá giới hạn (ảnh 5 MB, Excel 10 MB) | `{ "statusCode": 413, "message": "Dữ liệu gửi lên quá lớn.", "error": "PAYLOAD_TOO_LARGE" }` |
| `UNSUPPORTED_MEDIA_TYPE` | Sai Content-Type: mutation JSON của cấu hình xe (`POST /vehicles/applications`, `POST /vehicles/applications/general`, `PATCH /vehicles/applications/{id}` — M04-04) và gắn fitment (`POST /admin/products/{productId}/fitments`, `POST /admin/products/{productId}/fitments/bulk` — M04-05) yêu cầu `Content-Type: application/json`; endpoint upload file yêu cầu multipart | `{ "statusCode": 415, "message": "Content-Type phải là application/json.", "error": "UNSUPPORTED_MEDIA_TYPE" }` |

## 11. Internal server error / service unavailable — 500 / 503

| Error code | Ý nghĩa | Ví dụ response |
| --- | --- | --- |
| `INTERNAL_ERROR` | Lỗi server không lường trước — message chung, không lộ chi tiết; ghi log đầy đủ server-side kèm `X-Request-Id` | `{ "statusCode": 500, "message": "Hệ thống đang gặp sự cố, vui lòng thử lại sau.", "error": "INTERNAL_ERROR" }` |
| `SERVICE_UNAVAILABLE` | Dependency (DB/Redis/Meilisearch/S3) lỗi tạm thời — kèm `Retry-After` khi biết thời gian khôi phục. Ở fitments admin (M04-05): lỗi tạm thời không thuộc 3 mã `DATABASE_*` dưới đây (kể cả statement timeout) trả mã này với `retryAfter` mặc định 5 | `{ "statusCode": 503, "message": "Dịch vụ tạm thời không khả dụng, vui lòng thử lại sau.", "error": "SERVICE_UNAVAILABLE", "retryAfter": 30 }` |

| `DATABASE_DEADLOCK` | Xung đột khóa cơ sở dữ liệu (deadlock) khi tạo/sửa/xóa cấu hình xe (M04-04) hoặc gắn/gỡ fitment (M04-05), sau một lần thử lại an toàn vẫn xung đột — kèm `retryAfter` + header `Retry-After`; client không tự retry mutation, không diễn giải thành trùng cấu hình/liên kết (M04-04/M04-05) | `{ "statusCode": 503, "message": "Thao tác bị xung đột khóa dữ liệu (deadlock), vui lòng thử lại sau.", "error": "DATABASE_DEADLOCK", "retryAfter": 5 }` |
| `DATABASE_LOCK_TIMEOUT` | Chờ khóa cơ sở dữ liệu quá lâu khi tạo/sửa/xóa cấu hình xe (M04-04) hoặc gắn/gỡ fitment (M04-05) (không thử lại phía server) — kèm `retryAfter` + header `Retry-After`; client không tự retry mutation (M04-04/M04-05) | `{ "statusCode": 503, "message": "Thao tác chờ khóa dữ liệu quá lâu, vui lòng thử lại sau.", "error": "DATABASE_LOCK_TIMEOUT", "retryAfter": 5 }` |
| `DATABASE_SERIALIZATION` | Xung đột giao dịch cơ sở dữ liệu (serialization failure) khi tạo/sửa/xóa cấu hình xe (M04-04) hoặc gắn/gỡ fitment (M04-05), sau một lần thử lại vẫn xung đột — kèm `retryAfter` + header `Retry-After`; client không tự retry mutation, không diễn giải thành trùng cấu hình/liên kết (M04-04/M04-05) | `{ "statusCode": 503, "message": "Thao tác bị xung đột giao dịch dữ liệu, vui lòng thử lại sau.", "error": "DATABASE_SERIALIZATION", "retryAfter": 5 }` |

> **Lưu ý (M04-01, ruling Q-HK-01 (c)):** `"retryAfter": 30` trong ví dụ `SERVICE_UNAVAILABLE` ở trên là giá trị minh họa, không phải giá trị mặc định áp dụng cho mọi resource. Giá trị mặc định thực tế theo từng resource — ví dụ `vehicles/makes` là 5 (xem API_SPEC §11.5).

## 12. Quy tắc dùng mã lỗi

1. Một tình huống chỉ có một error code duy nhất — không dùng `VALIDATION_ERROR` chung cho mọi lỗi 400 khi đã có code riêng (`SKU_DUPLICATE`, `EMPTY_CART`...).
2. 400 = input sai (client sửa input là hết lỗi). 409 = xung đột trạng thái/dữ liệu (client phải thay đổi thao tác, không phải sửa input). 412 = điều kiện If-Match không thỏa (client tải lại rồi sửa tiếp). 422 = vi phạm quy tắc nghiệp vụ (client cần thực hiện bước nghiệp vụ trước — vd: xác nhận tiền rồi mới giao hàng). 423 = tài khoản bị khóa tạm (kèm `retryAfter`).
3. Không tạo error code mới trong code M02 mà không ghi vào file này trước (Error Catalog là nguồn duy nhất của error code).
4. `details` chỉ xuất hiện khi có thông tin từng trường cụ thể (validation, `CART_CHANGED`, `DUPLICATE_ORDER`); các lỗi khác không có `details`. Danh sách mã chi tiết trong `details[]` xem mục 13.

## 13. Mã chi tiết trong `details[]` (M03-03 Stage 1, D-07)

Các mã dưới đây **không phải mã lỗi top-level** — chúng chỉ xuất hiện trong `details: [{ field, code, message }]` của một lỗi top-level (chủ yếu `400 VALIDATION_ERROR`, một số trong `409`). Trường `error` ở tầng HTTP luôn là mã top-level (xem mục 12 và API_SPEC §12); client không được khớp `body.error` với các mã này (tiền lệ M06-04: test assert mã trong `details[]`, không assert `body.error` bằng `UNKNOWN_PERMISSION` / `DUPLICATE_PERMISSION`). Danh sách này liệt kê đúng các detail code implementation thực sự trả về tại HEAD `ce9498f` (đếm từ `code: "..."` trong `backend/src` + bảng map `CONSTRAINT_CODES` ở `backend/src/app-setup.ts`); thêm detail code mới thì ghi vào đây trước (quy tắc mục 12.3). M04-05 Step 5 bổ sung 2 detail code fitments ở cuối bảng (`GENERAL_CONFIRMATION_REQUIRED`, `APPLICATION_NOT_FOUND` dạng detail) theo implementation Step 3.

| Detail code | Ý nghĩa | Xuất hiện trong | Top-level kèm theo |
| --- | --- | --- | --- |
| `REQUIRED` | Thiếu trường bắt buộc | ValidationPipe (`isNotEmpty`/`isDefined` → `REQUIRED`); service validation | `400 VALIDATION_ERROR` |
| `INVALID_TYPE` | Giá trị không đúng kiểu (vd: gửi số cho trường chuỗi) | ValidationPipe (`isString` → `INVALID_TYPE`) | `400 VALIDATION_ERROR` |
| `MIN_LENGTH` | Chuỗi ngắn hơn độ dài tối thiểu | ValidationPipe (`minLength` → `MIN_LENGTH`) | `400 VALIDATION_ERROR` |
| `MAX_LENGTH` | Chuỗi dài hơn độ dài tối đa (vd: tên > 255, logoUrl > 1024) | ValidationPipe (`maxLength` → `MAX_LENGTH`) | `400 VALIDATION_ERROR` |
| `INVALID_FORMAT` | Giá trị sai định dạng: UUID sai định dạng; **mã chỉ gồm dấu phân cách hoặc chuẩn hóa thành rỗng (SKU, identifier value — D-02, M03-03)** | ValidationPipe (`isUUID` → `INVALID_FORMAT`); `assertUuidField` ở các service; validation mã M03-03 | `400 VALIDATION_ERROR` |
| `ISARRAY` | Giá trị phải là mảng | ValidationPipe (fallback `isArray` → `ISARRAY`) | `400 VALIDATION_ERROR` |
| `ISBOOLEAN` | Giá trị phải là boolean | ValidationPipe (fallback `isBoolean` → `ISBOOLEAN`) | `400 VALIDATION_ERROR` |
| `INVALID_RANGE` | Khoảng giá trị ngược hoặc ngoài khoảng cho phép (vd: minPrice > maxPrice) | Service validation (products, audit-logs) | `400 VALIDATION_ERROR` |
| `INVALID_VALUE` | Giá trị không hợp lệ (không thuộc tập cho phép) | Audit helper validation | `400 VALIDATION_ERROR` |
| `INVALID_SLUG` | Slug sai pattern (chỉ cho phép `[a-z0-9-]`) | Service validation (categories/brands) | `400 VALIDATION_ERROR` |
| `UNSLUGIFIABLE` | Tên không tạo được slug (không có ký tự chữ/số) | Service validation (categories/brands) | `400 VALIDATION_ERROR` |
| `NOT_FOUND` | Tham chiếu trong body không tồn tại (category/brand/issuer gửi kèm trong POST product) — dùng làm detail trong 400, không phải 404 top-level (vì đây là tham chiếu trong body, không phải resource trong path) | Service validation (products) | `400 VALIDATION_ERROR` |
| `INVALID_ISSUER` | Mã định danh sai ma trận issuer (FIX-01 M01-02 — vd: OEM_NUMBER kèm `issuingBrandId`, MPN thiếu `issuingBrandId`) | Service validation (products) | `400 VALIDATION_ERROR` |
| `DUPLICATE_IDENTIFIER` | Trùng mã định danh: trùng (type, `normalizedValue`) trong cùng sản phẩm hoặc cùng một POST; MPN trùng (cùng `normalizedValue` + cùng `issuingBrandId`) trên sản phẩm khác (D-08, M03-03) | Service validation (products) | `400 VALIDATION_ERROR` |
| `DUPLICATE` | Trùng giá trị unique (vd: slug gửi tường minh bị trùng; mã đơn đã tạo) | Service validation (categories/brands); `DUPLICATE_ORDER` | `409 SLUG_DUPLICATE` / `409 DUPLICATE_ORDER` |
| `AMBIGUOUS` | Slug tra cứu trùng với nhiều dòng xe hiển thị (slug chỉ unique trong hãng, không global unique) | Vehicle slug lookup (FIX-1C-01, Q-1C-03) | `409 SLUG_AMBIGUOUS` |
| `CYCLE` | `parentId` tạo chu trình (trỏ chính mình hoặc hậu duệ) | Service validation (categories) | `400 VALIDATION_ERROR` |
| `FORBIDDEN_FIELD` | Trường cấm xuất hiện trong `before`/`after` của audit (password/token/secret/hash) | Audit helper | `400 VALIDATION_ERROR` |
| `UNKNOWN_PERMISSION` | Permission code không có trong catalog | PUT ngoại lệ theo tài khoản (M06-04) | `400 VALIDATION_ERROR` |
| `DUPLICATE_PERMISSION` | Permission code trùng trong một request | PUT ngoại lệ theo tài khoản (M06-04) | `400 VALIDATION_ERROR` |
| `UNKNOWN_ACTION` | Action không có trong catalog audit | Audit helper | `400 VALIDATION_ERROR` |
| `ROLE_HAS_USERS` | Số tài khoản đang gán vai trò (kèm trong `details` để admin chuyển trước) | `DELETE /roles/{roleId}` (M06-02) | `409 ROLE_HAS_USERS` |
| `CATEGORY_HAS_PRODUCTS` | Số sản phẩm trong danh mục (kèm trong `details` để admin chuyển trước) | `DELETE /categories/{slug}` (M03-02) | `409 CATEGORY_HAS_PRODUCTS` |
| `CATEGORY_HAS_CHILDREN` | Số danh mục con (kèm trong `details` để admin chuyển/xóa trước) | `DELETE /categories/{slug}` (M03-02) | `409 CATEGORY_HAS_CHILDREN` |
| `BRAND_HAS_PRODUCTS` | Số sản phẩm của thương hiệu (kèm trong `details` để admin chuyển trước) | `DELETE /brands/{slug}` (M03-02) | `409 BRAND_HAS_PRODUCTS` |
| `VEHICLE_HAS_CHILDREN` | Số dòng xe / cấu hình xe / mã OEM của hãng xe; số thế hệ / cấu hình xe của dòng xe; số phiên bản / cấu hình xe của thế hệ; số cấu hình xe của phiên bản; số phụ tùng tương thích (`field: fitments`) / nhật ký thay đổi tương thích (`field: fitmentChangeLogs`) của cấu hình xe — chỉ loại count > 0, đếm mọi bản ghi vật lý kể cả product soft-delete (kèm trong `details` để admin chuyển trước) | `DELETE /vehicles/makes/{slug}` (M04-01), `DELETE /vehicles/models/{slug}`, `DELETE /vehicles/generations/{generationId}`, `DELETE /vehicles/variants/{variantId}` (M04-02), `DELETE /vehicles/applications/{id}` (M04-04) | `409 VEHICLE_HAS_CHILDREN` |
| `SLUG_AMBIGUOUS` | Slug tra cứu trùng với nhiều dòng xe hiển thị (kèm trong `details` để client dùng địa chỉ đầy đủ `/vehicles/{makeSlug}/{modelSlug}` hoặc UUID) | `GET /vehicles/models/{slug}`, `GET /vehicles/models/{slug}/generations`, `PATCH/DELETE /vehicles/models/{slug}` (M04-02, FIX-1C-01) | `409 SLUG_AMBIGUOUS` |
| `PARENT_NOT_FOUND` | Hãng/dòng/thế hệ/phiên bản cha gửi trong body tạo/sửa cấu hình xe không tồn tại — message theo field: "Hãng xe không tồn tại." / "Dòng xe không tồn tại." / "Thế hệ xe không tồn tại." / "Phiên bản xe không tồn tại." | Tạo/sửa cấu hình xe (M04-04) | `400 VALIDATION_ERROR` |
| `INVALID_RELATION` | Quan hệ cha không khớp: dòng xe không thuộc hãng, thế hệ không thuộc dòng, phiên bản không thuộc thế hệ, hoặc phiên bản không có thế hệ | Tạo/sửa cấu hình xe (M04-04) | `400 VALIDATION_ERROR` |
| `YEAR_OUT_OF_RANGE` | Năm không nằm trong khoảng sản xuất `[yearFrom, yearTo]` của thế hệ (`yearTo = null` = còn sản xuất) | Tạo/sửa cấu hình xe có generation (M04-04 D-02) | `400 VALIDATION_ERROR` |
| `MUST_BE_ABSENT_OR_NULL` | Gửi giá trị cho `generationId`/`variantId`/`year` khi tạo cấu hình xe chung (General chỉ gồm hãng + dòng) | `POST /vehicles/applications/general` (M04-04) | `400 VALIDATION_ERROR` |
| `EMPTY_PATCH` | Body PATCH rỗng, không có trường thay đổi nào (`field: body`) | `PATCH /vehicles/applications/{id}` (M04-04) | `400 VALIDATION_ERROR` |
| `NOT_NULL` | `makeId`/`modelId` gửi tường minh là null khi sửa cấu hình xe | `PATCH /vehicles/applications/{id}` (M04-04) | `400 VALIDATION_ERROR` |
| `D07_GENERAL_YEAR` | Đặt năm cho cấu hình xe chung (không chuyển General → Fitment) | `PATCH /vehicles/applications/{id}` (M04-04 D-07) | `400 VALIDATION_ERROR` |
| `D07_FITMENT_YEAR` | Xóa năm của cấu hình xe theo năm bằng `year: null` (không chuyển Fitment → General) | `PATCH /vehicles/applications/{id}` (M04-04 D-07) | `400 VALIDATION_ERROR` |
| `PRODUCT_HAS_ORDERS` | Sản phẩm đã có trong đơn hàng (kèm trong `details`) | `DELETE /admin/products/{productId}` | `409 PRODUCT_HAS_ORDERS` |
| `GENERAL_CONFIRMATION_REQUIRED` | Gắn cấu hình chung General (`year = null`) mà chưa xác nhận riêng: `field: confirmGeneral`, message "Cấu hình chung áp dụng cho mọi năm của dòng xe; cần xác nhận riêng." — client gửi lại kèm `confirmGeneral: true` sau khi admin xác nhận (M04-05) | `POST /admin/products/{productId}/fitments`, `POST /admin/products/{productId}/fitments/bulk` | `400 VALIDATION_ERROR` |
| `APPLICATION_NOT_FOUND` | Cấu hình xe tham chiếu trong body gắn fitment không tồn tại: `field: vehicleApplicationIds`, kèm thêm trường `applicationId` chứa ID thiếu; bulk liệt kê **mọi** ID thiếu và từ chối toàn bộ (atomic). Khác với mã top-level `404 APPLICATION_NOT_FOUND` ở mục 4 (resource trên path) — client không khớp `body.error` với mã detail này (M04-05) | `POST /admin/products/{productId}/fitments`, `POST /admin/products/{productId}/fitments/bulk` | `400 VALIDATION_ERROR` |

Ghi chú: `MIN_VALUE` chỉ xuất hiện trong ví dụ minh họa của `VALIDATION_ERROR` ở mục 1, hiện chưa có code nào sinh ra (constraint `@Min` của class-validator map thành `MIN` qua fallback ở `app-setup.ts`) — giữ nguyên ví dụ, không đổi semantics ở Stage 1; nếu implementation sau này sinh `MIN_VALUE` thật thì bổ sung vào bảng trên.

## 14. Cảnh báo trong response thành công — không phải lỗi (M04-05)

`GENERAL_YEAR_OVERLAP` **không phải mã lỗi** (không phải top-level, không nằm trong `details[]` của lỗi): nó xuất hiện trong trường `warnings: [{ code: GENERAL_YEAR_OVERLAP, modelId }]` của response thành công `201` (gắn đơn) / `200` (gắn bulk) khi sản phẩm đồng thời có liên kết cấu hình chung General và liên kết theo năm của cùng một dòng xe (`modelId`). Cả hai liên kết đều được giữ nguyên; client chỉ hiển thị cảnh báo cho admin, không coi thao tác là thất bại và không tự gỡ liên kết nào. Tương tự, cấu hình đã gắn trước đó trong bulk không phải lỗi: được đếm vào `skipped` của response `200` (không `409`, không change log/audit giả).

> M04-07 (14/12/2026): endpoint products-by-application dùng mã thật `VALIDATION_ERROR` (400), `VEHICLE_NOT_FOUND` (404, gồm parent ẩn), `RATE_LIMITED` (429), `SERVICE_UNAVAILABLE` (503) — không mã mới.
