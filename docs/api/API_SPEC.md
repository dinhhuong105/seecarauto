# API Specification — SeeCar Auto

| Trường | Nội dung |
| --- | --- |
| Task | M01-03 — API Specification |
| Milestone | M01 — Architecture & UI/UX |
| Trạng thái tài liệu | IN_REVIEW (đã báo cáo ChatGPT review ngày 26/11/2026) |
| Ngày | 26/11/2026 |
| Product Owner | Henry |
| Project Manager | ChatGPT |
| Developer | Muse (Pi Em) |
| Nguồn sự thật | `docs/product/PRD.md`, `docs/product/SRS.md` (M01-01 DONE), `docs/database/ERD.md`, `docs/database/DATA_DICTIONARY.md`, `docs/database/diagrams/product-fitment-erd.mmd` (M01-02 DONE, ChatGPT ACCEPT Revision 02) |
| Tài liệu đi kèm | `docs/api/openapi.yaml` (OpenAPI 3.1.x — contract máy đọc được, phải khớp tài liệu này), `docs/api/API_ERROR_CATALOG.md`, `docs/api/API_SCENARIOS.md`, `docs/api/API_SECURITY.md`, `docs/project-management/tasks/M01-03.md` |

## Quy ước đọc tài liệu này

- **Đã duyệt (Approved):** chỉ những nội dung đã được Henry duyệt trong Charter/ADR/PRD/SRS/ERD, hoặc ChatGPT ACCEPT ở M01-01/M01-02. Mọi nội dung khác là đề xuất thiết kế hoặc đang chờ quyết định, được ghi rõ như vậy.
- **PROVISIONAL:** thiết kế dự kiến cho một endpoint/quy tắc phụ thuộc vào một Pending Decision (PD-01 → PD-09 của ERD hoặc D-01 → D-09 của PRD) — mô tả hướng thiết kế, nêu rõ giả định và hệ quả, **không phải implementation contract chính thức**. Không dùng phương án giả định để kiểm thử như nghiệp vụ đã chốt.
- **BLOCKED_BY_PD-XX / BLOCKED_BY_D-XX:** endpoint/quy tắc không thể chốt contract cho tới khi quyết định đó được Henry duyệt — chỉ mô tả khung, không đưa schema/request/response cuối cùng.
- **P0 / P1 / P2:** theo PRD mục 5 (Charter mục 2). Tài liệu này đặc tả đầy đủ contract cho **P0**; các endpoint P1 được liệt kê ở mục 20 với mức chi tiết catalogue (path + mục đích + FR mapping), full schema thuộc milestone của module đó; P2 chỉ ghi điểm mở rộng, không đặc tả endpoint.
- **Không bịa dữ liệu:** mọi ví dụ request/response trong tài liệu này đều là **ví dụ minh họa, không phải dữ liệu thật** (tên sản phẩm, mã, giá, tên khách, địa chỉ đều là ví dụ). Không có sản phẩm, giá, số liệu bán hàng, chính sách hay thông tin liên hệ thật nào ngoài những gì đã duyệt (hotline/Zalo 0886706338, fanpage đã công bố).
- **Ngôn ngữ:** URL, slug, endpoint, field JSON, error code, permission code 100% tiếng Anh (ADR-004, BR-015). Nội dung hiển thị (tên sản phẩm, mô tả, message lỗi thân thiện) bằng tiếng Việt.
- **Trạng thái trước nghiệm thu là IN_REVIEW.** Tài liệu này chỉ chuyển DONE khi ChatGPT ACCEPT M01-03 (15 tiêu chí AC-01 → AC-15, xem `docs/project-management/tasks/M01-03.md`).

## 1. Mục đích và phạm vi

### 1.1 Mục đích

Tài liệu này đặc tả toàn bộ API REST của website SeeCar Auto (backend NestJS, prefix `/api/v1`) làm cơ sở duy nhất cho M02 triển khai backend mà không phải tự suy đoán contract: frontend (Next.js, port 3000) và admin (Next.js, port 3001) chỉ gọi backend qua API này (INT-001, INT-002); mọi dữ liệu public và admin đều đi qua cùng một backend với phân quyền theo token.

### 1.2 Phạm vi P0 (đặc tả đầy đủ)

- Catalogue public: sản phẩm, danh mục, thương hiệu, xe (Make → Model → Generation → Variant), fitment hai chiều, tra cứu mã định danh (SKU/OEM/MPN/Part Number/Alternate), tìm kiếm (Meilisearch), trang chi tiết, sản phẩm liên quan.
- Giỏ hàng và đặt hàng: giỏ hàng (cơ chế lưu xem mục 11.1), tạo đơn hàng COD/chuyển khoản kèm snapshot (BR-003), tra cứu đơn công khai an toàn (FR-058, D-09).
- Liên hệ: form liên hệ (FR-089; đích nhận do M01-04/M05 chốt — xem mục 11.4).
- Bài viết/SEO public: danh sách và chi tiết bài viết đã xuất bản (FR-004, FR-067).
- Admin: quản lý sản phẩm (kèm identifiers, hình ảnh, trạng thái còn hàng), danh mục, thương hiệu, xe, fitment (kèm import Excel và change log), đơn hàng (kèm vòng đời trạng thái, xác nhận chuyển khoản, hủy, sửa thông tin giao hàng), bài viết + SEO (Rule Engine + AI Generate + manual override), phân quyền động RBAC (vai trò, ma trận quyền, ngoại lệ theo tài khoản, audit log), dashboard tổng quan, redirect 301.
- Chuẩn chung: versioning, response/error thống nhất (INT-007), phân trang/lọc/sắp xếp, validation, xác thực JWT + Refresh Token, RBAC, rate limiting, security headers, input sanitization, idempotency, logging/audit, cache (theo ADR-006, chỉ ghi chú mức API — TTL cụ thể xem SRS NFR-004/NFR-005).

### 1.3 Ngoài phạm vi (không đặc tả contract ở đây)

- **Không triển khai backend/frontend thật** (task này chỉ là tài liệu đặc tả; M02 mới triển khai).
- **Không Prisma schema/migration, không thay đổi PostgreSQL, không seed data** (tuyệt đối cấm theo brief M01-03).
- **Không sửa PRD/SRS/ERD đã nghiệm thu** để dễ triển khai — mâu thuẫn giữa các tài liệu được ghi nhận thành issue ở mục 22 và đề xuất hướng xử lý, không tự sửa.
- P1 (Customer, Wholesale, Promotion, Inventory, Analytics, VNPay/MoMo, GHN/GHTK/Viettel Post, Zalo OA, GA4/GTM/Search Console): chỉ liệt kê catalogue ở mục 20, không phải contract P0.
- P2 (Warranty, ERP): chỉ ghi điểm mở rộng ở mục 20.
- Ứng dụng di động riêng, bán hàng trên sàn/mạng xã hội: không thuộc website này (PRD mục 8).

## 2. Tài liệu tham chiếu

| # | Tài liệu | Dùng cho M01-03 như thế nào |
| --- | --- | --- |
| 1 | `docs/product/PRD.md` (M01-01 DONE) | Quyết định chức năng: module, hành trình, P0/P1/P2, D-01 → D-09 |
| 2 | `docs/product/SRS.md` (M01-01 DONE) | Yêu cầu chi tiết: FR-001 → FR-094, NFR-001 → NFR-020, BR-001 → BR-016, INT-001 → INT-007, AC-01 → AC-19 |
| 3 | `docs/database/ERD.md` (M01-02 DONE) | Quyết định dữ liệu/quan hệ: 17 bảng, PK/FK/index, 12 ràng buộc, snapshot, PD-01 → PD-09 |
| 4 | `docs/database/DATA_DICTIONARY.md` (M01-02 DONE) | Ý nghĩa/kiểu/ràng buộc từng trường — nguồn duy nhất cho schema field |
| 5 | `docs/database/diagrams/product-fitment-erd.mmd` (M01-02 DONE) | Sơ đồ quan hệ (đã render kiểm chứng trên mermaid.live 26/11/2026) |
| 6 | `docs/project-management/ARCHITECTURE_DECISIONS.md` (ADR-001 → ADR-011) | Stack, URL, RBAC, cache, SEO, Docker, UI/UX |
| 7 | `docs/project-management/PROJECT_CHARTER.md` | Phạm vi, nguyên tắc không bịa dữ liệu |
| 8 | `docs/api/openapi.yaml` | Contract máy đọc được — phải khớp tài liệu này (kiểm tra bằng script, xem mục 23) |
| 9 | `docs/api/API_ERROR_CATALOG.md`, `API_SCENARIOS.md`, `API_SECURITY.md` | Chi tiết lỗi, kịch bản, bảo mật (tách file để tài liệu chính đọc được) |

**Thứ tự ưu tiên khi các tài liệu mâu thuẫn:** PRD/SRS quyết định chức năng → ERD quyết định dữ liệu/quan hệ → Data Dictionary quyết định ý nghĩa/kiểu/ràng buộc trường → tài liệu này quyết định contract API. Pending Decisions (PD-01 → PD-09, D-01 → D-09) **không được xem là quyết định đã duyệt** — endpoint phụ thuộc PD được đánh dấu PROVISIONAL hoặc BLOCKED_BY_PD-XX (mục 21).

## 3. Kiến trúc API

- **Kiến trúc:** Modular Monolith, API-first (ADR-002). Frontend và admin là 2 client khác nhau của cùng một backend; không có endpoint riêng cho từng client ngoài phân quyền (INT-001, INT-002).
- **Phong cách:** RESTful JSON, thiết kế theo **resource, không theo từng màn hình** — một màn hình frontend có thể gọi nhiều endpoint; không tạo endpoint aggregate theo màn hình, trừ 2 ngoại lệ có lý do ghi rõ: `GET /admin/dashboard/summary` (tổng quan admin, xem mục 11.5) và `GET /search/suggest` (gợi ý khi gõ, xem mục 10.6).
- **Backend:** NestJS + TypeScript, port 3002 (ADR-003). Swagger/OpenAPI tại `/api/docs` (INT-003) — phục vụ từ `docs/api/openapi.yaml` ở M02.
- **Swagger `/api/docs` (M06-05 Step 2A, D-2):** chỉ phục vụ khi `SWAGGER_ENABLED=true`; mặc định (không khai báo / `false`) tắt, giá trị sai → app fail-fast lúc khởi động. Khi bật, docs vẫn public (không auth) — kiểm soát duy nhất là biến môi trường. Xem `.env.example`.
- **Dữ liệu:** PostgreSQL + Prisma (M02); cache Redis theo ADR-006 (TTL xem SRS NFR-005); tìm kiếm Meilisearch đồng bộ qua BullMQ (INT-004); ảnh qua S3/R2, URL tuyệt đối (INT-005, D-06).
- **Đồng bộ tìm kiếm:** khi sản phẩm/danh mục/thương hiệu thay đổi qua API admin, backend đồng bộ sang Meilisearch qua BullMQ (INT-004); API tìm kiếm đọc từ Meilisearch, không truy vấn trực tiếp bảng sản phẩm cho full-text (xem mục 10.6).
- **Idempotency và concurrency:** xem mục 15.
- **Lỗi và phân trang thống nhất:** xem mục 12 và mục 13 (INT-007).

## 4. Base URL, versioning và content type

- **Base URL (môi trường dev):** `http://localhost:3002/api/v1`. Production: domain theo D-01 (chưa chốt) + `/api/v1` — không hard-code domain trong code, cấu hình qua biến môi trường (SRS mục 8, rủi ro 5).
- **Versioning:** URL versioning — mọi endpoint bắt đầu bằng `/api/v1`. Khi có breaking change, tạo `/api/v2` và giữ `/api/v1` song song tối thiểu một phiên bản; không đổi hành vi của `/api/v1` đã công bố. Header `Accept: application/json` bắt buộc; server luôn trả `Content-Type: application/json; charset=utf-8`.
- **Định dạng thời gian:** ISO 8601 UTC, ví dụ minh họa `2026-11-26T05:30:00.000Z`. Múi giờ hiển thị do frontend chuyển đổi; API không nhận giờ địa phương không kèm múi giờ.
- **Định dạng tiền:** số nguyên VND (đơn vị đồng), không dùng số thập phân cho tiền; trường tiền trong response là `amount` (integer, VND) kèm `currency: "VND"`. Giá trong ERD là `DECIMAL(12,2)` ở database; API trả về số nguyên đồng (làm tròn xuống đơn vị đồng khi đọc — ghi chú cho M02: không để lẻ đồng trong API).
- **Ngôn ngữ nội dung:** trường hiển thị tiếng Việt (`name`, `description`, `message` thân thiện); field kỹ thuật, enum, error code tiếng Anh.
- **Trailing slash:** không dùng trailing slash (`/api/v1/products`, không phải `/api/v1/products/`); request có trailing slash được chuẩn hóa về không slash (301 hoặc xử lý tương đương — M02 chốt cơ chế, không đổi semantics).
- **Case:** path chữ thường, kebab-case cho resource (`/vehicle-applications`); query param camelCase (`vehicleApplicationId`); JSON field camelCase (`productId`); enum UPPER_SNAKE_CASE (`IN_STOCK`).

## 5. Xác thực (Authentication)

- **Cơ chế (ADR-003):** JWT access token (ngắn hạn) + Refresh Token (dài hạn, xoay vòng khi dùng — refresh token cũ bị thu hồi sau khi đổi mới). Mật khẩu admin hash Argon2id (NFR-006). Không trả mật khẩu, hash, token hay secret trong bất kỳ response nào.
- **Truyền token:** header `Authorization: Bearer <access_token>`. Không nhận token qua query string (trừ trường hợp ngoại lệ duy nhất: không có — mọi endpoint yêu cầu auth đều dùng header).
- **Endpoint xác thực admin (FR-090, FR-091):**

| Method + Path | Mục đích | Ghi chú |
| --- | --- | --- |
| `POST /api/v1/auth/admin/login` | Admin đăng nhập bằng tài khoản + mật khẩu → access token + refresh token | Sai mật khẩu → lỗi chung, không lộ tài khoản có tồn tại hay không (FR-090). Sai liên tiếp tới ngưỡng (ngưỡng do M02 chốt, FR-091) → khóa tạm tài khoản |
| `POST /api/v1/auth/admin/refresh` | Đổi refresh token lấy access token mới (xoay vòng refresh token) | Refresh token đã dùng rồi → thu hồi toàn bộ session của tài khoản (nghi ngờ đánh cắp token) |
| `POST /api/v1/auth/admin/logout` | Đăng xuất → thu hồi access token + refresh token hiện tại | Sau logout, token cũ không dùng được nữa (FR-090) |
| `GET /api/v1/auth/admin/me` | Lấy thông tin tài khoản admin hiện tại + danh sách quyền của mình | Dùng để frontend/admin hiển thị đúng nút theo quyền (FR-081, FR-086) |

- **Khách (guest):** không có tài khoản ở P0, không đăng nhập để mua hàng (FR-092). Khách không có token; các endpoint public không yêu cầu auth. Tài khoản khách hàng đầy đủ là P1 (FR-093/FR-094) — endpoint auth khách ở mục 20, không phải contract P0.
- **Token hết hạn:** access token hết hạn → `401 UNAUTHENTICATED` (xem Error Catalog); client dùng refresh token để đổi mới; refresh token hết hạn → client phải đăng nhập lại.
- **Bảo mật token:** access token chỉ chứa `sub` (admin id), `roles` (danh sách role id), `type: "access"`, `sid` (id của row `admin_refresh_sessions` đã cấp token), `iat`, `exp` (15 phút); refresh token chỉ chứa `sub`, `sid`, `type: "refresh"`, `iat`, `exp` (7 ngày) — không chứa hash, permission list hay PII khác. Access token gắn với đúng session đã cấp nó (`sid`): sau khi refresh thành công, access token cũ hết hiệu lực ngay (session cũ đã `ROTATED`), không chờ tới hết hạn 15 phút. Refresh token lưu hash SHA-256 ở database (không lưu plaintext), có thể thu hồi từng session; mọi endpoint auth đều rate limit riêng (xem mục 16).

## 6. Phân quyền (Authorization — Dynamic RBAC, ADR-005)

- **Nguyên tắc bắt buộc (BR-006, FR-086):** frontend chỉ ẩn nút theo quyền; **backend kiểm tra quyền trên mọi request**. Gọi trực tiếp API bằng tài khoản không có quyền → `403 FORBIDDEN` dù frontend đã ẩn nút.
- **Permission code:** dạng `<module>.<action>`, ví dụ minh họa `products.view`, `products.create` (ADR-005). Module = resource nhóm (xem bảng dưới); action = `view`, `create`, `update`, `delete`, `export`, `cancel`, `manage`, `confirm` (danh sách action cụ thể theo module — M02/M01-05 chốt danh sách cuối, ma trận checkbox hiển thị đúng các action của từng module).
- **Ma trận quyền (FR-080):** vai trò × module × hành động, cấu hình bằng checkbox trong admin; thay đổi có hiệu lực qua cache invalidation (TTL quyền 300 giây, ADR-006); mọi thay đổi quyền ghi audit log (FR-084, BR-008).
- **Ngoại lệ theo tài khoản (FR-083):** bảng `user_permissions` cho phép gán/bỏ quyền riêng cho một tài khoản, chỉ tài khoản đó đổi quyền — hạn chế dùng giai đoạn đầu.
- **Chặn tự khóa (BR-007, FR-085):** thao tác khiến tài khoản Super Admin cuối cùng mất quyền quản trị hoặc tự khóa mình → hệ thống chặn kèm thông báo rõ.
- **Ma trận module × quyền (P0):** `Public` = không cần auth; `Admin` = cần token admin + permission tương ứng; `*` ở cột Permission nghĩa là mọi tài khoản admin đã đăng nhập (không cần permission riêng) — chỉ dùng cho endpoint lấy thông tin của chính mình.

| Module (resource nhóm) | Quyền | Endpoint nhóm |
| --- | --- | --- |
| Public catalogue | Public | `GET /products`, `GET /categories`, `GET /brands`, `GET /vehicles/**`, `GET /search`, `GET /articles` (đã xuất bản) |
| Cart / Checkout | Public | `GET/POST/PATCH/DELETE /cart`, `POST /orders` (tạo đơn), `GET /orders/lookup` |
| Contact | Public | `POST /contact` |
| products | `products.view/create/update/delete` | `POST/PATCH/DELETE /products`, identifiers, images, availability |
| categories | `categories.view/create/update/delete` | `POST/PATCH/DELETE /categories`, `GET /admin/categories` |
| brands | `brands.view/create/update/delete` | `POST/PATCH/DELETE /brands`, `GET /admin/brands` |
| vehicles | `vehicles.view/create/update/delete` | `POST/PATCH/DELETE /vehicles/**`, import Excel |
| fitments | `fitments.view/create/update/delete` | `POST/DELETE /products/{id}/fitments`, import, change log |
| orders | `orders.view/update/cancel/confirm` | `GET /orders`, `PATCH /orders/{id}/status`, confirm-payment, cancel, shipping |
| articles | `articles.view/create/update/delete` | `POST/PATCH/DELETE /articles`, SEO generate/override |
| redirects | `redirects.view/create/delete` | `POST/DELETE /redirects` |
| roles | `roles.view/create/update/delete` | `POST/PATCH/DELETE /roles`, ma trận quyền |
| users | `users.view/update` | Gán vai trò, ngoại lệ `user_permissions` |
| audit | `audit.view` | `GET /audit-logs` |
| dashboard | `dashboard.view` | `GET /admin/dashboard/summary` |
| auth | `*` (đã đăng nhập) | `GET /auth/admin/me`, `POST /auth/admin/logout` |

- **Quy tắc kiểm tra quyền ở M02:** middleware/guard kiểm tra permission code trước khi vào handler; mọi endpoint admin đều khai báo permission trong OpenAPI (`x-required-permission` — xem `openapi.yaml`); endpoint public không có `security` requirement; endpoint nào thiếu khai báo permission trong OpenAPI là lỗi kiểm thử Test 2 (xem mục 23).

## 7. Mô hình tài nguyên (Resource model — mapping sang ERD)

Mỗi resource API map tới một bảng (hoặc một nhóm bảng) trong ERD M01-02. Trường API lấy tên/kiểu/ý nghĩa từ Data Dictionary; trường nào không có trong ERD thì ghi rõ nguồn (mục 22 nếu là gap).

| Resource API | Bảng ERD | PK | Trường chính (API) | Ghi chú |
| --- | --- | --- | --- | --- |
| Product | `products` | `id` UUID | `sku`, `name`, `slug`, `brandId`, `categoryId`, `price` (VND, integer), `availabilityStatus` (`IN_STOCK`/`OUT_OF_STOCK`), `status` (`DRAFT`/`PUBLISHED`/`HIDDEN`), `publishedAt`, `deletedAt` | P0 chỉ có trạng thái còn hàng, **không có trường số lượng tồn kho** (BR-012; tồn kho số lượng là P1) |
| ProductIdentifier | `product_identifiers` | `id` UUID | `productId`, `identifierType` (`PART_NUMBER`/`OEM_NUMBER`/`MANUFACTURER_PART_NUMBER`/`ALTERNATE_NUMBER`), `identifierValue`, `normalizedValue`, `issuingMakeId`, `issuingBrandId`, `isPrimary` | Ma trận issuer CHECK theo ERD §3.3/§4.4 (FIX-01 M01-02); OEM không unique toàn hệ thống (PD-03) |
| Category | `categories` | `id` UUID | `name`, `slug` (global UNIQUE), `parentId`, `displayOrder`, `isVisible` | Cây nhiều cấp; không có chu trình (application-level, ERD §7) |
| Brand | `brands` | `id` UUID | `name`, `slug` (global UNIQUE), `logoUrl`, `description`, `isVisible` | Brand sản phẩm (khác Make xe) |
| VehicleMake | `vehicle_makes` | `id` UUID | `name`, `slug` (UNIQUE toàn cục trong `vehicle_makes` — xem ERD §4.8 và schema `VehicleMake.slug @unique`), `logoUrl`, `isVisible` | Hãng xe (vd: Toyota — ví dụ minh họa) |
| VehicleModel | `vehicle_models` | `id` UUID | `makeId`, `name`, `slug` (UNIQUE(make_id, slug)), `isVisible` | Dòng xe (vd: Vios — ví dụ minh họa) |
| VehicleGeneration | `vehicle_generations` | `id` UUID | `modelId`, `name`, `slug` (UNIQUE(model_id, slug)), `yearFrom`, `yearTo` (nullable — NULL = còn sản xuất), `isVisible` | Thế hệ; CHECK 1900–2100, `yearTo >= yearFrom` |
| VehicleVariant | `vehicle_variants` | `id` UUID | `generationId`, `name`, `slug` (UNIQUE(generation_id, slug)), `isVisible`, `note` (nullable, optional — FIX-1C-01, Q-1C-01) | Phiên bản; yêu cầu phải có generation (ERD) |
| VehicleApplication | `vehicle_applications` | `id` UUID | `makeId`, `modelId`, `generationId` (nullable), `variantId` (nullable), `year` (nullable) | **Đích duy nhất của fitment** (Option D, M01-02); UNIQUE NULLS NOT DISTINCT (make_id, model_id, generation_id, variant_id, year) — 5 cột (M04-04 U2); General = year NULL, tồn tại song song với Fitment theo năm |
| ProductVehicleFitment | `product_vehicle_fitments` | `id` UUID | `productId`, `vehicleApplicationId`, `fitmentNote` (nullable) | UNIQUE(product_id, vehicle_application_id); không có `source`/`verification_status` ở P0 (PD-09) |
| FitmentChangeLog | `fitment_change_logs` | `id` UUID | `productVehicleFitmentId`, `action` (`ATTACH`/`DETACH`), `changedByAdminId`, `changedAt` | FR-033; `changedByAdminId` chưa có FK (users là M02) |
| Order | `orders` | `id` UUID | `orderCode` (UNIQUE, không đoán được, không liên tục — FR-058), `customerName`, `customerPhone`, `shippingAddress`, `customerId` (nullable, P1), `paymentMethod` (`COD`/`BANK_TRANSFER`), `status`, `totalAmount` | Vòng đời status: PROPOSED trong ERD — P0 dùng khung mới đặt → xác nhận → đang giao → hoàn tất + hủy/hoàn; tên cuối do M05 chốt (PD-08) — xem mục 11.3 |
| OrderItem | `order_items` | `id` UUID | `orderId`, `productId` (tham chiếu, RESTRICT), `productNameSnapshot`, `skuSnapshot`, `unitPriceSnapshot`, `quantity`, `lineTotal` | Snapshot tại thời điểm đặt (BR-003); hiển thị đơn đã đặt chỉ đọc snapshot, không join products lấy tên/giá |
| UrlRedirect | `url_redirects` | `id` UUID | `entityType` (`CATEGORY`/`BRAND`/`PRODUCT`), `entityId`, `oldSlug`, `newSlug` | UNIQUE(entity_type, old_slug); FR-018 redirect 301 |
| ProductImage | `product_images` | `id` UUID | `productId`, `imageUrl` (tuyệt đối, S3/R2), `displayOrder`, `altText` | URL ảnh tuyệt đối, không hard-code domain (INT-005) |
| ProductSpecification | `product_specifications` | `id` UUID | `productId`, `specKey`, `specValue` | Key/value P1 (PD-07); P0 chỉ đọc qua product detail, lọc theo thông số là P1 (FR-013) |
| Article / ArticleSEO | (M01-05/M02 — chưa có trong ERD M01-02) | UUID | `title`, `slug`, `content`, `categoryId`, `status` (`DRAFT`/`PUBLISHED`), SEO fields (`seoTitle`, `metaDescription`, `focusKeyword`, `secondaryKeywords`, `searchIntent`, `manualOverrideFlags`) | ERD M01-02 ghi connection point ở §4.18; bảng Article/ArticleSEO do M01-05/M02 chốt schema — API này đặc tả contract với trường đã liệt kê, đánh dấu PROVISIONAL ở mức schema DB (không phải mức endpoint public) |
| Role / Permission / UserPermission / AuditLog | (M01-05/M02 — chưa có trong ERD M01-02) | UUID | `role.name`, `permissions[]` (permission code), `userId`, `action`, `changedByAdminId`, `changedAt` | RBAC nền tảng thuộc M01-05/M02; API này đặc tả contract theo ADR-005 + FR-080 → FR-086; schema DB do M02 chốt |

**Gap ghi nhận cho M02 (không phải lỗi của ERD):** ERD M01-02 không có bảng giỏ hàng (cart) và bảng liên hệ (contact message) — xem mục 11.1 và 11.4: API giỏ hàng dùng session cart keyed bằng cookie token, contact form lưu hay gửi email do M01-04/M05 chốt; M02 quyết định có cần bảng lưu trữ cho 2 nhóm này không. API này không tự tạo bảng mới trong ERD.

## 8. Chuẩn response chung (INT-007)

### 8.1 Envelope thành công

Mọi response thành công (2xx) đều có dạng:

```json
{
  "data": { "...": "..." },
  "meta": { "page": 1, "limit": 20, "total": 137, "totalPages": 7 }
}
```

- `data`: object (chi tiết) hoặc array (danh sách). Danh sách luôn kèm `meta` phân trang (xem mục 13); chi tiết một resource không có `meta` (trừ khi resource đó có phân trang lồng nhau — khi đó `meta` nằm trong trường con tương ứng).
- Không trả thêm trường bọc khác (`success`, `status`, `code` ở top-level của response thành công — chỉ dùng HTTP status code).
- `id` luôn là UUID string; `createdAt`/`updatedAt` ISO 8601 UTC khi resource có 2 trường này trong ERD.

### 8.2 Envelope lỗi

Mọi response lỗi đều theo định dạng thống nhất `{ statusCode, message, error }` (INT-007):

```json
{
  "statusCode": 404,
  "message": "Không tìm thấy sản phẩm.",
  "error": "PRODUCT_NOT_FOUND"
}
```

- `statusCode`: HTTP status (số, trùng với status của response).
- `message`: tiếng Việt, thân thiện, không lộ chi tiết nội bộ (không lộ stack trace, câu SQL, tên bảng).
- `error`: error code tiếng Anh UPPER_SNAKE_CASE, ổn định theo Error Catalog (`docs/api/API_ERROR_CATALOG.md`).
- Lỗi validation (400) kèm thêm `details`: array các `{ field, code, message }` cho từng trường sai. Xem mục 12 và Error Catalog.

### 8.3 Response rỗng

- `204 No Content`: chỉ dùng cho DELETE thành công không trả body. Mọi DELETE trong tài liệu này trả `204` (không body), trừ `DELETE /cart/items/{id}` trả `200` kèm giỏ cập nhật (xem mục 11.1 — lý do: frontend cần tổng tiền mới ngay).
- Danh sách rỗng trả `200` với `data: []` và `meta.total = 0`, không trả 404.

## 9. Validation chung

- **Input validation:** mọi request body/query param đều được validate trước khi vào handler; sai validation → `400 VALIDATION_ERROR` kèm `details` từng trường (xem Error Catalog). Không để lỗi validation lọt xuống database rồi mới báo.
- **UUID:** mọi `{id}` trong path phải là UUID hợp lệ, sai định dạng → `400 VALIDATION_ERROR` (không phải 404).
- **Slug:** chỉ cho phép `[a-z0-9-]` (chữ thường, số, gạch ngang), không dấu, không khoảng trắng, không bắt đầu/kết thúc bằng `-`; sai → `400`. Slug không đổi khi đổi tên hiển thị (BR-005, FR-017).
- **Chuỗi:** trim khoảng trắng 2 đầu; chuỗi rỗng sau trim được coi là thiếu (bắt buộc) hoặc `null` (không bắt buộc); chuỗi chỉ gồm ký tự phân cách (`---`, `___`) bị từ chối ở các trường mã (FIX-03 M01-02 — áp dụng cho `sku` và `identifierValue`): từ chối trước khi chạm DB, `400 VALIDATION_ERROR` với detail code `INVALID_FORMAT` (D-02, M03-03); không để DB CHECK biến lỗi đầu vào thành 503.
- **Chuẩn hóa mã (ADR-010, ERD §3.1):** mọi mã định danh (SKU, OEM, MPN, Part Number, Alternate) được chuẩn hóa khi lưu và khi tìm: uppercase, bỏ khoảng trắng/gạch ngang/gạch dưới/dấu chấm; bản gốc giữ trong `identifierValue`, bản chuẩn hóa trong `normalizedValue`; tìm kiếm khớp `normalizedValue` chính xác (không fuzzy mạnh với mã OEM — BR-002, FR-036). **SKU lưu chuẩn hóa (D-01, M03-03):** SKU được chuẩn hóa tại service write path bằng cùng hàm `normalizeSearchCode` dùng cho identifier (clash check + giá trị lưu dùng cùng dạng chuẩn hóa); `products.sku` lưu dạng chuẩn hóa, unique constraint DB bảo vệ SKU sau chuẩn hóa. **Preflight collision (FIX-M03-03-01, M03-03):** trước khi hoàn tất chuẩn hóa SKU, phải chạy preflight kiểm tra collision trên dữ liệu hiện có — nếu hai SKU khác nhau chuẩn hóa thành cùng một giá trị thì DỪNG rollout phần ghi SKU và báo cáo, không tự sửa hoặc backfill dữ liệu. Không backfill dữ liệu cũ trong M03-03.
- **Số:** `price` (VND) là số nguyên ≥ 0; `quantity` là số nguyên ≥ 1; `page` ≥ 1, `limit` 1–100 (mặc định 20, xem mục 13); `year` 1900–2100 (ERD CHECK).
- **Enum:** giá trị ngoài enum → `400 VALIDATION_ERROR`; không tự động map/suy đoán giá trị enum.
- **XSS/SQLi:** mọi input chuỗi được sanitize/escape ở tầng API (NFR-007); không nối chuỗi thô vào truy vấn; payload chứa script/SQL injection → bị chặn hoặc escape, không thực thi.
- **Kích thước request:** body JSON tối đa 1 MB (trừ upload file — xem mục 11.2); vượt quá → `413 PAYLOAD_TOO_LARGE`.
- **Content-Type:** `POST`/`PATCH` nhận `application/json`, trừ endpoint upload file nhận `multipart/form-data`; sai Content-Type → `415 UNSUPPORTED_MEDIA_TYPE`.

## 10. Endpoint catalogue (tổng quan)

Mỗi endpoint trong catalogue này đều có đặc tả chi tiết ở mục 11 (P0) hoặc mục 20 (P1). Cột **Trạng thái**: `P0` = contract đầy đủ; `P0-PROVISIONAL` = contract dự kiến, phụ thuộc quyết định đang chờ (ghi rõ PD/D); `P1` = chỉ catalogue, full schema thuộc milestone của module đó.

**Quy ước path gộp (áp dụng cho 4 nhóm resource có cả GET public theo slug và PATCH/DELETE admin theo UUID):** một path template duy nhất dùng `{slug}` cho cả hai loại thao tác — `GET /categories/{slug}` nhận slug, `PATCH/DELETE /categories/{slug}` nhận UUID (server phân biệt theo định dạng UUID). Áp dụng cho `/categories/{slug}`, `/brands/{slug}`, `/vehicles/models/{slug}`, `/articles/{slug}` (kể cả `/articles/{slug}/seo` và `/articles/{slug}/seo/generate`). Lý do: tránh 2 path template giống hệt nhau chỉ khác tên tham số (Redocly `no-identical-paths`); tham số được khai báo rõ trong OpenAPI với mô tả "Slug (public GET) hoặc UUID (admin PATCH/DELETE)". **Ngoại lệ makes (M04-01, Henry chốt Phương án A ngày 06/12):** `/vehicles/makes/{slug}` sử dụng slug cho cả public GET và admin PATCH/DELETE; admin PATCH/DELETE không nhận UUID. Tham số OpenAPI của updateVehicleMake và deleteVehicleMake.

### 10.1 Public — Catalogue, danh mục, thương hiệu (FR-001 → FR-020, FR-042 → FR-049)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `GET /api/v1/products` | Danh sách sản phẩm: lọc (danh mục, thương hiệu, khoảng giá, tình trạng, tương thích xe), sắp xếp, phân trang | Public | — | FR-007 → FR-012 | P0 |
| `GET /api/v1/products/{productId}` | Chi tiết sản phẩm (kèm 4 loại mã, hình ảnh, thông số, giá, tình trạng, fitment, sản phẩm liên quan) | Public | — | FR-042 → FR-049 | P0 |
| `GET /api/v1/products/{productId}/fitments` | Danh sách xe tương thích của một sản phẩm (tra cứu 1 chiều) | Public | — | FR-028, FR-030 | P0 |
| `GET /api/v1/products/{productId}/related` | Sản phẩm liên quan / thay thế | Public | — | FR-046 | P0-PROVISIONAL (tiêu chí liên quan do M01-04/M03 chốt, Henry duyệt) |
| `GET /api/v1/categories` | Cây danh mục (nhiều cấp), chỉ danh mục hiển thị | Public | — | FR-002, FR-015 | P0 |
| `GET /api/v1/categories/{slug}` | Chi tiết danh mục theo slug | Public | — | FR-007, FR-017 | P0 |
| `GET /api/v1/categories/{slug}/products` | Danh sách sản phẩm của một danh mục (lọc/sắp xếp/phân trang như `/products`) | Public | — | FR-007 → FR-012 | P0 |
| `GET /api/v1/brands` | Danh sách thương hiệu (chỉ thương hiệu hiển thị) | Public | — | FR-002, FR-016 | P0 |
| `GET /api/v1/brands/{slug}` | Chi tiết thương hiệu theo slug | Public | — | FR-016 | P0 |
| `GET /api/v1/brands/{slug}/products` | Danh sách sản phẩm của một thương hiệu | Public | — | FR-016 | P0 |

### 10.2 Public — Xe và fitment (FR-021 → FR-033)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `GET /api/v1/vehicles/makes` | Danh sách hãng xe (chỉ hãng hiển thị) | Public | — | FR-021, FR-024 | P0 |
| `GET /api/v1/vehicles/makes/{slug}` | Chi tiết hãng xe theo slug | Public | — | FR-021 | P0 |
| `GET /api/v1/vehicles/makes/{slug}/models` | Danh sách dòng xe của một hãng | Public | — | FR-022, FR-024 | P0 |
| `GET /api/v1/vehicles/models/{slug}` | Chi tiết dòng xe theo slug (kèm hãng) | Public | — | FR-022 | P0 |
| `GET /api/v1/vehicles/models/{slug}/generations` | Danh sách thế hệ của một dòng xe | Public | — | FR-022 | P0 |
| `GET /api/v1/vehicles/generations/{generationId}/variants` | Danh sách phiên bản của một thế hệ | Public | — | FR-022 | P0 |
| `GET /api/v1/vehicles/{makeSlug}/{modelSlug}` | Trang xe: thông tin xe + danh sách phụ tùng tương thích | Public | — | FR-023 | P0 |
| `GET /api/v1/vehicles/applications` | Danh sách cấu hình xe (Fitment theo năm + General year=null; lọc makeId/modelId/generationId/variantId/year, phân trang) | Public | — | FR-022 | P0 |
| `GET /api/v1/vehicles/applications/{id}` | Chi tiết cấu hình xe kèm fitmentCount + fitmentChangeLogCount | Public | — | FR-022 | P0 |
| `GET /api/v1/vehicle-applications/{applicationId}/products` | Tra cứu ngược: toàn bộ phụ tùng tương thích với một vehicle application | Public | — | FR-030 | P0 |
| `GET /api/v1/fitment/check` | Kiểm tra một sản phẩm có tương thích với một vehicle application không (kèm ghi chú áp dụng) | Public | — | FR-029 | P0 |
| `GET /api/v1/fitments` | Danh sách fitment (lọc theo `productId` hoặc `vehicleApplicationId`) | Public | — | FR-030 | P0 |

### 10.3 Public — Tìm kiếm và tra cứu mã (FR-034 → FR-041, FR-043)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `GET /api/v1/search` | Tìm kiếm toàn website (Meilisearch): từ khóa + lọc (danh mục, thương hiệu, tương thích xe) + sắp xếp | Public | — | FR-034, FR-035, FR-038, FR-039 | P0 |
| `GET /api/v1/search/suggest` | Gợi ý khi gõ (autocomplete) theo tên/mã/thương hiệu, < 1s (NFR-003) | Public | — | FR-037 | P0 |
| `GET /api/v1/identifiers/lookup` | Tra cứu chính xác theo mã: `?type=SKU\|OEM_NUMBER\|MANUFACTURER_PART_NUMBER\|PART_NUMBER\|ALTERNATE_NUMBER&code=...` — không fuzzy với mã OEM; chỉ trả sản phẩm PUBLISHED + chưa soft-delete; rate limit 100 lần/phút/IP, fail-closed (D-03, M03-03) | Public | — | FR-034, FR-035, FR-036, FR-043 | P0 |

### 10.4 Public — Giỏ hàng, đơn hàng, liên hệ, bài viết (FR-050 → FR-058, FR-067, FR-087 → FR-089)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `GET /api/v1/cart` | Lấy giỏ hàng hiện tại (theo cart token) | Public | — | FR-050, FR-051 | P0-PROVISIONAL (cơ chế lưu do mục 11.1 chốt khung; bảng lưu trữ do M02 quyết — xem mục 7) |
| `POST /api/v1/cart/items` | Thêm món vào giỏ (kèm kiểm tra tương thích với xe đã chọn — cảnh báo, không chặn) | Public | — | FR-045, FR-050 | P0-PROVISIONAL (như trên) |
| `PATCH /api/v1/cart/items/{itemId}` | Sửa số lượng một món trong giỏ | Public | — | FR-050 | P0-PROVISIONAL (như trên) |
| `DELETE /api/v1/cart/items/{itemId}` | Xóa một món khỏi giỏ | Public | — | FR-050 | P0-PROVISIONAL (như trên) |
| `DELETE /api/v1/cart` | Xóa toàn bộ giỏ | Public | — | FR-050 | P0-PROVISIONAL (như trên) |
| `POST /api/v1/orders` | Tạo đơn hàng từ giỏ: COD/chuyển khoản, snapshot (BR-003), mã đơn không đoán được | Public | — | FR-052 → FR-055 | P0-PROVISIONAL (BLOCKED_BY_D-08 ở mức trường bắt buộc checkout chi tiết — xem mục 11.3) |
| `GET /api/v1/orders/lookup` | Tra cứu trạng thái đơn bằng mã đơn công khai (không đăng nhập, rate limit, không lộ thông tin người khác) | Public | — | FR-058 | P0-PROVISIONAL (BLOCKED_BY_D-09 ở mức phương thức xác minh bổ sung — xem mục 11.3) |
| `POST /api/v1/contact` | Gửi form liên hệ | Public | — | FR-088, FR-089 | P0-PROVISIONAL (đích nhận do M01-04/M05 chốt — xem mục 11.4) |
| `GET /api/v1/articles` | Danh sách bài viết đã xuất bản (phân trang) | Public | — | FR-004, FR-067 | P0 |
| `GET /api/v1/articles/{slug}` | Chi tiết bài viết theo slug (kèm SEO metadata) | Public | — | FR-067, FR-068, FR-074 | P0 |

### 10.5 Admin — Xác thực, dashboard, redirect (FR-075 → FR-079, FR-090 → FR-091, FR-018)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `POST /api/v1/auth/admin/login` | Admin đăng nhập | Public (auth) | — | FR-090, FR-091 | P0 |
| `POST /api/v1/auth/admin/refresh` | Đổi refresh token (xoay vòng; header `Idempotency-Key` bắt buộc) | Public (auth) | — | FR-090 | P0 |
| `POST /api/v1/auth/admin/logout` | Đăng xuất, thu hồi token (có `refreshToken`: một phiên; không có: toàn bộ phiên) | Admin | `*` | FR-090 | P0 |
| `GET /api/v1/auth/admin/me` | Thông tin tài khoản + quyền của mình | Admin | `*` | FR-081 | P0 |
| `GET /api/v1/admin/dashboard/summary` | Tổng quan admin: đơn cần xử lý, sản phẩm, bài viết — chỉ số liệu thật, theo quyền | Admin | `dashboard.view` | FR-075 → FR-077 | P0 |
| `GET /api/v1/redirects` | Danh sách redirect 301 đã cấu hình | Admin | `redirects.view` | FR-018 | P0 |
| `POST /api/v1/redirects` | Tạo redirect 301 (khi slug đã công bố thay đổi) | Admin | `redirects.create` | FR-018 | P0 |
| `DELETE /api/v1/redirects/{redirectId}` | Xóa redirect | Admin | `redirects.delete` | FR-018 | P0 |

### 10.6 Admin — Sản phẩm, danh mục, thương hiệu (FR-013 → FR-020, FR-042 → FR-049)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `POST /api/v1/admin/products` | Tạo sản phẩm (kèm SKU, identifiers, danh mục, thương hiệu, giá, trạng thái) | Admin | `products.create` | FR-042, FR-043 | P0 |
| `PATCH /api/v1/admin/products/{productId}` | Sửa sản phẩm (kể cả đổi trạng thái DRAFT/PUBLISHED/HIDDEN, đổi trạng thái còn hàng) | Admin | `products.update` | FR-042, FR-047 | P0 |
| `DELETE /api/v1/admin/products/{productId}` | Xóa sản phẩm (soft delete; chặn khi đã có trong đơn hàng — theo ERD RESTRICT) | Admin | `products.delete` | FR-048, PD-05 | P0 |
| `GET /api/v1/admin/products` | Danh sách sản phẩm cho admin (kèm DRAFT/HIDDEN + `meta.draftCount`) | Admin | `products.view` | FR-007 → FR-012 | P0 |
| `GET /api/v1/admin/products/{productId}` | Chi tiết sản phẩm cho admin (mọi trạng thái, kể cả DRAFT) | Admin | `products.view` | FR-042 | P0 |
| `POST /api/v1/products/{productId}/images` | Thêm hình ảnh sản phẩm (upload S3/R2) | Admin | `products.update` | FR-042 | P0 |
| `DELETE /api/v1/products/{productId}/images/{imageId}` | Xóa hình ảnh sản phẩm | Admin | `products.update` | FR-042 | P0 |
| `POST /api/v1/products/{productId}/identifiers` | Thêm mã định danh cho sản phẩm (kèm issuer CHECK) | Admin | `products.update` | FR-043, BR-001 | P0 |
| `DELETE /api/v1/products/{productId}/identifiers/{identifierId}` | Xóa mã định danh | Admin | `products.update` | FR-043 | P0 |
| `POST /api/v1/categories` | Tạo danh mục (cha–con, slug, thứ tự, ẩn/hiện) | Admin | `categories.create` | FR-015 | P0 |
| `PATCH /api/v1/categories/{slug}` | Sửa danh mục | Admin | `categories.update` | FR-015, FR-017 | P0 |
| `DELETE /api/v1/categories/{slug}` | Xóa danh mục (RESTRICT khi còn tham chiếu — FR-020, PD-05) | Admin | `categories.delete` | FR-020 | P0 |
| `POST /api/v1/brands` | Tạo thương hiệu | Admin | `brands.create` | FR-016 | P0 |
| `PATCH /api/v1/brands/{slug}` | Sửa thương hiệu | Admin | `brands.update` | FR-016 | P0 |
| `DELETE /api/v1/brands/{slug}` | Xóa thương hiệu (RESTRICT khi còn tham chiếu — FR-020, PD-05) | Admin | `brands.delete` | FR-020 | P0 |
| `GET /api/v1/admin/categories` | Danh sách danh mục cho admin (kèm đã ẩn, flat list) | Admin | `categories.view` | FR-015 | P0 |
| `GET /api/v1/admin/brands` | Danh sách thương hiệu cho admin (kèm đã ẩn) | Admin | `brands.view` | FR-016 | P0 |

### 10.7 Admin — Xe, fitment, đơn hàng (FR-021 → FR-033, FR-060 → FR-066)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `POST /api/v1/vehicles/makes` | Tạo hãng xe | Admin | `vehicles.create` | FR-021 | P0 |
| `PATCH /api/v1/vehicles/makes/{slug}` | Sửa hãng xe | Admin | `vehicles.update` | FR-021 | P0 |
| `DELETE /api/v1/vehicles/makes/{slug}` | Xóa hãng xe (RESTRICT khi còn model/fitment) | Admin | `vehicles.delete` | FR-021, PD-05 | P0 |
| `GET /api/v1/admin/vehicles/makes` | Danh sách hãng xe cho admin (kèm đã ẩn, flat list) | Admin | `vehicles.view` | FR-021 | P0 |
| `GET /api/v1/admin/vehicles/models` | Danh sách dòng xe cho admin (kèm đã ẩn, flat list) | Admin | `vehicles.view` | FR-022 | P0 |
| `GET /api/v1/admin/vehicles/generations` | Danh sách thế hệ cho admin (kèm đã ẩn, flat list) | Admin | `vehicles.view` | FR-022 | P0 |
| `GET /api/v1/admin/vehicles/variants` | Danh sách phiên bản cho admin (kèm đã ẩn, flat list) | Admin | `vehicles.view` | FR-022 | P0 |
| `POST /api/v1/vehicles/models` | Tạo dòng xe (thuộc một hãng) | Admin | `vehicles.create` | FR-022 | P0 |
| `PATCH /api/v1/vehicles/models/{slug}` | Sửa dòng xe | Admin | `vehicles.update` | FR-022 | P0 |
| `DELETE /api/v1/vehicles/models/{slug}` | Xóa dòng xe (RESTRICT khi còn generation/fitment) | Admin | `vehicles.delete` | FR-022, PD-05 | P0 |
| `POST /api/v1/vehicles/generations` | Tạo thế hệ (thuộc một dòng) | Admin | `vehicles.create` | FR-022 | P0 |
| `PATCH /api/v1/vehicles/generations/{generationId}` | Sửa thế hệ | Admin | `vehicles.update` | FR-022 | P0 |
| `DELETE /api/v1/vehicles/generations/{generationId}` | Xóa thế hệ (RESTRICT khi còn variant/fitment) | Admin | `vehicles.delete` | FR-022, PD-05 | P0 |
| `POST /api/v1/vehicles/variants` | Tạo phiên bản (thuộc một thế hệ) | Admin | `vehicles.create` | FR-022 | P0 |
| `PATCH /api/v1/vehicles/variants/{variantId}` | Sửa phiên bản | Admin | `vehicles.update` | FR-022 | P0 |
| `DELETE /api/v1/vehicles/variants/{variantId}` | Xóa phiên bản (RESTRICT khi còn fitment) | Admin | `vehicles.delete` | FR-022, PD-05 | P0 |
| `GET /api/v1/admin/vehicles/applications` | Danh sách cấu hình xe cho admin (flat list, lọc 5 trường + phân trang) | Admin | `vehicles.view` | FR-022 | P0 |
| `POST /api/v1/vehicles/applications` | Tạo cấu hình xe theo năm — Fitment (makeId + modelId + year bắt buộc) | Admin | `vehicles.create` | FR-022 | P0 |
| `POST /api/v1/vehicles/applications/general` | Tạo cấu hình xe chung hãng + dòng — General (chỉ makeId + modelId, year=null) | Admin | `vehicles.create` | FR-022 | P0 |
| `PATCH /api/v1/vehicles/applications/{id}` | Sửa cấu hình xe (không chuyển General ↔ Fitment, body rỗng → 400) | Admin | `vehicles.update` | FR-022 | P0 |
| `DELETE /api/v1/vehicles/applications/{id}` | Xóa cấu hình xe (hard-delete; RESTRICT 409 khi còn fitment/change-log) | Admin | `vehicles.delete` | FR-022, PD-05 | P0 |
| `POST /api/v1/vehicles/import` | Nhập dữ liệu xe hàng loạt bằng Excel (FR-026; định dạng file do M04 chốt) | Admin | `vehicles.create` | FR-026 | P0-PROVISIONAL (định dạng file do M04 chốt) |
| `GET /api/v1/vehicles/import/{importId}` | Theo dõi tiến độ nhập xe (importId từ response 202 của POST import) | Admin | `vehicles.view` | FR-026 | P0-PROVISIONAL (định dạng file do M04 chốt) |
| `POST /api/v1/products/{productId}/fitments` | Gắn fitment cho sản phẩm (1 sản phẩm ↔ 1 vehicle application + ghi chú) | Admin | `fitments.create` | FR-027, FR-033 | P0 |
| `DELETE /api/v1/products/{productId}/fitments/{fitmentId}` | Bỏ gắn fitment | Admin | `fitments.delete` | FR-027, FR-033 | P0 |
| `POST /api/v1/fitments/import` | Nhập fitment hàng loạt bằng Excel (FR-032; định dạng file do M04 chốt) | Admin | `fitments.create` | FR-032 | P0-PROVISIONAL (định dạng file do M04 chốt) |
| `GET /api/v1/fitments/import/{importId}` | Theo dõi tiến độ nhập fitment (importId từ response 202 của POST import) | Admin | `fitments.view` | FR-032 | P0-PROVISIONAL (định dạng file do M04 chốt) |
| `GET /api/v1/fitments/change-logs` | Nhật ký thay đổi fitment (ai, khi nào, sản phẩm, xe) | Admin | `fitments.view` | FR-033 | P0 |
| `GET /api/v1/orders` | Danh sách đơn hàng (lọc trạng thái, tìm mã đơn/tên/SĐT khách) | Admin | `orders.view` | FR-060 | P0 |
| `GET /api/v1/orders/{orderId}` | Chi tiết đơn (snapshot, lịch sử trạng thái) | Admin | `orders.view` | FR-061, FR-066 | P0 |
| `PATCH /api/v1/orders/{orderId}/status` | Cập nhật trạng thái đơn theo vòng đời | Admin | `orders.update` | FR-062 | P0-PROVISIONAL (tên trạng thái cuối do M05 chốt — PD-08) |
| `POST /api/v1/orders/{orderId}/confirm-payment` | Admin xác nhận đã nhận tiền (đơn chuyển khoản) | Admin | `orders.confirm` | FR-063, BR-010 | P0 |
| `POST /api/v1/orders/{orderId}/cancel` | Hủy đơn (xác nhận + lý do) | Admin | `orders.cancel` | FR-064 | P0-PROVISIONAL (danh mục lý do hủy do Henry duyệt ở M05) |
| `PATCH /api/v1/orders/{orderId}/shipping` | Sửa thông tin giao hàng của đơn chưa giao | Admin | `orders.update` | FR-065 | P0 |

### 10.8 Admin — Bài viết/SEO, RBAC, audit (FR-067 → FR-074, FR-080 → FR-086)

| Method + Path | Mục đích | Access | Permission | FR | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `POST /api/v1/articles` | Tạo bài viết (nháp/xuất bản) | Admin | `articles.create` | FR-067 | P0 |
| `PATCH /api/v1/articles/{slug}` | Sửa bài viết | Admin | `articles.update` | FR-067, FR-068 | P0 |
| `DELETE /api/v1/articles/{slug}` | Xóa bài viết | Admin | `articles.delete` | FR-067 | P0 |
| `POST /api/v1/articles/{slug}/seo/generate` | Generate SEO: Lớp 1 Rule Engine (luôn chạy) + Lớp 2 AI (khi có nhà cung cấp) | Admin | `articles.update` | FR-069, FR-070 | P0-PROVISIONAL (Lớp 2 BLOCKED_BY_D-04 — chưa chốt nhà cung cấp AI) |
| `PATCH /api/v1/articles/{slug}/seo` | Sửa tay SEO (manual override — không bao giờ bị ghi đè) | Admin | `articles.update` | FR-071, FR-072 | P0 |
| `GET /api/v1/roles` | Danh sách vai trò | Admin | `roles.view` | FR-080, FR-082 | P0 |
| `POST /api/v1/roles` | Tạo vai trò | Admin | `roles.create` | FR-082 | P0 |
| `PATCH /api/v1/roles/{roleId}` | Sửa vai trò (tên, mô tả) | Admin | `roles.update` | FR-082 | P0 |
| `DELETE /api/v1/roles/{roleId}` | Xóa vai trò (chặn khi là vai trò của Super Admin cuối cùng — BR-007) | Admin | `roles.delete` | FR-082, FR-085 | P0 |
| `GET /api/v1/roles/{roleId}/permissions` | Ma trận quyền của một vai trò | Admin | `roles.view` | FR-080 | P0 |
| `PUT /api/v1/roles/{roleId}/permissions` | Cập nhật ma trận quyền của một vai trò (checkbox) | Admin | `roles.update` | FR-080, FR-081, FR-084 | P0 |
| `GET /api/v1/permissions` | Danh sách toàn bộ permission code theo module | Admin | `roles.view` | FR-080 | P0 |
| `POST /api/v1/users/{userId}/roles` | Gán vai trò cho tài khoản admin | Admin | `users.update` | FR-082 | P0 |
| `DELETE /api/v1/users/{userId}/roles/{roleId}` | Bỏ gán vai trò | Admin | `users.update` | FR-082 | P0 |
| `GET /api/v1/users/{userId}/permissions` | Ngoại lệ quyền theo tài khoản (`user_permissions`) | Admin | `users.view` | FR-083 | P0 |
| `PUT /api/v1/users/{userId}/permissions` | Cập nhật ngoại lệ quyền theo tài khoản | Admin | `users.update` | FR-083, FR-084 | P0 |
| `GET /api/v1/audit-logs` | Nhật ký audit (thay đổi quyền, trạng thái đơn, fitment — lọc theo actor/entity/thời gian) | Admin | `audit.view` | FR-084, FR-066, FR-033 | P0 |

**Ghi chú đếm endpoint:** số endpoint trong catalogue này được kiểm chứng bằng script đối chiếu ở mục 23 (Test 2) — số endpoint trong `openapi.yaml` là nguồn đếm chính xác, không ghi số tổng cố định vào tài liệu để tránh sai lệch khi catalogue đổi trong quá trình review.

## 11. Đặc tả chi tiết từng endpoint (P0)

Quy ước trong mục này: mỗi endpoint có Method + Path, Purpose, Access, Authentication, Permission, Parameters, Request/Response Schema, Validation, Errors, Database mapping (entity/field trong ERD), PRD/SRS mapping (Requirement ID), Pending dependency (nếu có). Ví dụ request/response là **ví dụ minh họa, không phải dữ liệu thật**.

### 11.1 Giỏ hàng (Cart) — FR-050, FR-051, FR-045, FR-057

**Quyết định khung của M01-03 (FR-051):** giỏ hàng lưu server-side, định danh bằng **cart token** — một UUID ngẫu nhiên do server cấp lần đầu (`GET /cart` khi chưa có token sẽ cấp token mới), lưu ở cookie HttpOnly `seecarauto_cart` (SameSite=Lax, Secure ở production, hết hạn 30 ngày không hoạt động) và client gửi kèm trong header `X-Cart-Token` cho mọi thao tác giỏ. Lý do chọn server-side thay vì localStorage: giỏ phải tồn tại qua phiên (FR-051 — đóng trình duyệt mở lại vẫn thấy giỏ), giá và tình trạng phải được server kiểm tra lại tại checkout (FR-057), và tránh client tự quyết định giá (xem mục 11.3). **Gap cho M02:** ERD M01-02 không có bảng giỏ hàng — M02 quyết định bảng lưu trữ giỏ (cột: cart token, product_id, quantity, giá tại thời điểm thêm, created/updated) hoặc lưu Redis; API này không tự tạo bảng trong ERD. Nếu M02 chọn Redis cho giỏ, TTL 30 ngày. **Quyết định đã chốt (Henry phê duyệt 27/11/2026, theo đề xuất của ChatGPT ở review M02-02 — FIX-04): khi Redis lỗi, giỏ tạm thời không truy cập được và API trả lỗi dependency 503 — KHÔNG trả giỏ rỗng giả** (trả giỏ rỗng sẽ làm khách hiểu nhầm đã mất đồ). Ghi chú fallback cũ 'giỏ rỗng tạm thời, không lỗi 500' đã bị quyết định này thay thế.

**Quy tắc chung giỏ hàng:**
- Thêm/sửa số lượng: server kiểm tra sản phẩm tồn tại, đã xuất bản (PUBLISHED), không bị soft delete; nếu sản phẩm OUT_OF_STOCK thì vẫn cho thêm vào giỏ nhưng đánh dấu `availabilityWarning: "OUT_OF_STOCK"` (khách được cảnh báo, quyết định cuối ở checkout — FR-057); nếu sản phẩm bị ẩn/xóa sau khi đã trong giỏ thì item đó được đánh dấu `unavailable: true` và không tính vào tổng tiền.
- Giá trong giỏ luôn là **giá hiện tại của catalogue** (không phải giá lúc thêm); giá chỉ được chốt thành snapshot khi tạo đơn (BR-003). Tổng tiền giỏ được tính lại server-side mỗi lần đọc giỏ.
- Cảnh báo tương thích (FR-029): khi thêm sản phẩm vào giỏ mà xe đã chọn (client gửi `vehicleApplicationId` trong body hoặc đã lưu trong session) không tương thích, response kèm `fitmentWarning` — cảnh báo, **không chặn** thêm vào giỏ (quyết định chặn hay cảnh báo thuộc về frontend theo FR-029: hệ thống phải cảnh báo rõ trước khi khách thêm vào giỏ — API cung cấp cảnh báo, frontend hiển thị và để khách quyết định).

**GET /api/v1/cart**
- Purpose: lấy giỏ hiện tại (kèm tổng tiền, cảnh báo từng món).
- Access: Public. Auth: không bắt buộc; nhận diện bằng cookie `seecarauto_cart` hoặc header `X-Cart-Token`. Chưa có token → tạo giỏ trống mới + cấp token (response header `Set-Cookie` và field `cartToken` trong body lần đầu).
- Response `200`: `Cart` — `{ cartToken, items: [CartItem], subtotal, itemCount, warnings: [] }`; `CartItem` — `{ itemId, productId, productName, sku, price, quantity, lineTotal, imageUrl, availabilityStatus, unavailable, fitmentWarning }`.
- Errors: không có lỗi 404 cho giỏ trống (trả giỏ rỗng).
- DB mapping: giỏ hàng — M02 quyết bảng (gap, xem trên); `products.id`, `products.price`, `products.availability_status`, `products.status`.
- PRD/SRS: FR-050, FR-051.

**POST /api/v1/cart/items**
- Purpose: thêm một món vào giỏ.
- Access: Public. Request: `{ productId (UUID, bắt buộc), quantity (integer ≥ 1, bắt buộc), vehicleApplicationId (UUID, không bắt buộc — xe đã chọn để kiểm tra tương thích) }`.
- Response `201`: `Cart` đầy đủ sau khi thêm (kèm `fitmentWarning` trong item nếu không tương thích).
- Validation: `productId` sai định dạng UUID → `400 VALIDATION_ERROR`; `quantity` < 1 → `400`; sản phẩm không tồn tại / chưa xuất bản / đã soft delete → `404 PRODUCT_NOT_FOUND`; sản phẩm OUT_OF_STOCK → vẫn thêm, kèm `availabilityWarning`.
- Idempotency: gửi lại cùng `Idempotency-Key` trong 24h → trả lại kết quả lần đầu, không thêm trùng (xem mục 15).
- DB mapping: giỏ hàng (M02); `products.id`, `products.status`, `products.availability_status`, `product_vehicle_fitments` (kiểm tra tương thích).
- PRD/SRS: FR-045, FR-050.

**PATCH /api/v1/cart/items/{itemId}** — sửa số lượng một món. Request: `{ quantity (integer ≥ 1, bắt buộc) }`; `quantity = 0` không hợp lệ (muốn xóa dùng DELETE). Response `200`: `Cart` đầy đủ. Errors: item không có trong giỏ → `404 CART_ITEM_NOT_FOUND`; sản phẩm đã bị ẩn/xóa → `422 PRODUCT_UNAVAILABLE` (item giữ trong giỏ với cờ `unavailable`, frontend hiển thị và cho khách xóa).
**DELETE /api/v1/cart/items/{itemId}** — xóa một món. Response `200`: `Cart` đầy đủ (lý do trả 200 thay vì 204: frontend cần tổng tiền mới ngay — xem mục 8.3). Item không có → `404 CART_ITEM_NOT_FOUND`.
**DELETE /api/v1/cart** — xóa toàn bộ giỏ. Response `204` (không body).

### 11.2 Sản phẩm public và admin (FR-007 → FR-020, FR-042 → FR-049, FR-013/FR-014 P1)

**GET /api/v1/products** — danh sách sản phẩm.
- Purpose: catalogue có lọc/sắp xếp/phân trang, dùng được ở 2.000–10.000 SKU (FR-011 — phân trang server-side, không trả toàn bộ catalogue).
- Access: Public. Query params: `categorySlug`, `brandSlug`, `minPrice`, `maxPrice` (VND, integer ≥ 0), `availabilityStatus` (`IN_STOCK`/`OUT_OF_STOCK`), `vehicleApplicationId` (chỉ sản phẩm tương thích với xe đã chọn — FR-008, FR-012), `q` (tìm theo tên — tìm nâng cao dùng `/search`, xem mục 11.6), `sort` (`newest` | `price_asc` | `price_desc` | `name_asc` — danh sách cuối do M01-04 chốt, FR-009), `page` (mặc định 1), `limit` (mặc định 20, tối đa 100).
- Response `200`: `{ data: [ProductSummary], meta: { page, limit, total, totalPages, notice? } }`; `ProductSummary` — `{ id, sku, name, slug, brand: { id, name, slug }, category: { id, name, slug }, price, availabilityStatus, imageUrl (ảnh chính), }`.
- Quy tắc: chỉ trả sản phẩm `status = PUBLISHED` và chưa soft delete (FR-048 — sản phẩm ẩn/xóa không xuất hiện ở public); xe đã chọn không có sản phẩm tương thích → trả `data: []` kèm `meta.notice: "NO_FITMENT_FOR_VEHICLE"` để frontend hiển thị thông báo + hotline/Zalo (FR-012) — không trả 404.
- Validation: `minPrice > maxPrice` → `400`; `limit > 100` → clamp về 100 (không lỗi); `sort` ngoài enum → `400`.
- DB mapping: `products` (+ join `brands`, `categories`, `product_images` ảnh chính, `product_vehicle_fitments` khi lọc theo xe).
- PRD/SRS: FR-007 → FR-012. NFR: NFR-002 (hiệu năng API danh sách — ngưỡng do M02/M03 đo), NFR-004/NFR-005 (cache danh sách 300–900s).

**GET /api/v1/products/{productId}** — chi tiết sản phẩm.
- Purpose: trang quyết định mua (FR-042).
- Access: Public. `{productId}` có thể là UUID hoặc slug (server thử UUID trước, nếu không khớp định dạng UUID thì tra theo slug — ghi chú M02: 2 lookup path, ưu tiên slug khi chuỗi không phải UUID).
- Response `200`: `ProductDetail` — `{ id, sku, name, slug, brand, category, price, availabilityStatus, status, images: [{ id, imageUrl, altText, displayOrder }], specifications: [{ specKey, specValue }] (P1 — xem PD-07), identifiers: [ProductIdentifier] (đầy đủ `id`, `productId`, `identifierType`, `identifierValue`, `normalizedValue`, `issuingMakeId`, `issuingBrandId`, `isPrimary` — theo OpenAPI), description, fitments: [VehicleApplicationSummary], seo: { title, description, canonical } }`.
- Quy tắc: sản phẩm `DRAFT`/`HIDDEN`/soft delete → `404 PRODUCT_NOT_FOUND` kèm gợi ý (frontend hiển thị 404 thân thiện + gợi ý sản phẩm/danh mục khác — FR-048; GAP-08 — chỉ PUBLISHED mới hiển thị ở public); sản phẩm chưa có fitment → `fitments: []` kèm `fitmentNotice: "NO_FITMENT_INFO"` (FR-031 — hiển thị "chưa có thông tin tương thích — liên hệ để được tư vấn", không đoán xe).
- DB mapping: `products`, `product_identifiers`, `product_images`, `product_specifications`, `product_vehicle_fitments` + `vehicle_applications`, `brands`, `categories`.
- PRD/SRS: FR-042 → FR-049, BR-001, BR-012.

**GET /api/v1/products/{productId}/fitments** — danh sách xe tương thích. Response `200`: `{ data: [VehicleApplicationSummary + fitmentNote] }`. Sản phẩm chưa có fitment → `data: []` + `fitmentNotice`. FR-028, FR-030.
**GET /api/v1/products/{productId}/related** — sản phẩm liên quan/thay thế. **P0-PROVISIONAL:** tiêu chí liên quan do M01-04/M03 chốt, Henry duyệt (FR-046) — contract: `GET` trả danh sách `ProductSummary` (tối đa 8), chỉ sản phẩm PUBLISHED thật; chưa có tiêu chí → trả `data: []` (không bịa quan hệ). DB mapping: chưa có bảng quan hệ sản phẩm liên quan trong ERD — M03 quyết định (bảng mới hoặc rule-based theo cùng danh mục/thương hiệu/fitment chung); API này không tự tạo bảng.
**GET /api/v1/categories** — cây danh mục: response `200` `{ data: [CategoryTree] }` (đệ quy `children`), chỉ danh mục `isVisible = true`; danh mục ẩn không xuất hiện nhưng sản phẩm trong đó không bị xóa (FR-015). Cây không có `meta` — ngoại lệ của mục 13 (cây không phân trang theo thiết kế — GAP-07 A). Thứ tự anh em trong cây: `displayOrder` ASC → `name` ASC → `id` ASC. Danh mục cha ẩn → ẩn cả cây con ở public tree (con chỉ hiện khi toàn bộ chuỗi tổ tiên đều hiển thị); `parentId` được trỏ tới danh mục ẩn (ẩn/hiện độc lập với cấu trúc). **GET /api/v1/categories/{slug}** — chi tiết danh mục (404 nếu slug không tồn tại hoặc danh mục ẩn — ẩn thì coi như không tồn tại ở public). **GET /api/v1/categories/{slug}/products** — như `GET /products` với `categorySlug` cố định. Tương tự cho `GET /api/v1/brands`, `GET /api/v1/brands/{slug}`, `GET /api/v1/brands/{slug}/products`.

**POST /api/v1/admin/products** (Admin, `products.create`) — tạo sản phẩm. (M03-01 Stage 2 B2: đường dẫn admin dời từ `/api/v1/products` sang `/api/v1/admin/products` theo lệnh giao B2 — xem cờ đường dẫn ở brief M03-01 §10; nhãn P0-PROVISIONAL/BLOCKED_BY_PD-02 đã hết hiệu lực theo GAP-02 — PD-02 đã quyết định từ 26/11/2026.)
- Request: `{ name (bắt buộc), sku (bắt buộc, UNIQUE — trùng → 409), categoryId (UUID, bắt buộc), brandId (UUID, bắt buộc), price (integer ≥ 0, bắt buộc), availabilityStatus (bắt buộc), status (DRAFT mặc định), description, identifiers: [{ type, value, issuingMakeId?, issuingBrandId?, isPrimary? }] (không bắt buộc — có thể thêm sau qua endpoint identifiers) }`. Không nhận `slug`/`shortDescription` trong body — slug do server tự sinh từ `name` (xem dưới).
- Slug (GAP-06): server tự sinh từ `name` (lowercase, bỏ dấu tiếng Việt, nối bằng `-`); trùng → tự thêm hậu tố `-2`, `-3`, ... (unique constraint + retry có giới hạn, tối đa 10 lần thử — hết retry → `503 SERVICE_UNAVAILABLE`); tên không tạo được slug (không có ký tự chữ/số) → `400 VALIDATION_ERROR`.
- Validation: SKU được chuẩn hóa khi ghi (D-01, M03-03 — `normalizeSearchCode` tại service; SKU lưu dạng chuẩn hóa; SKU chuẩn hóa trùng → `409 SKU_DUPLICATE`; SKU chỉ gồm dấu phân cách hoặc chuẩn hóa thành rỗng → `400 VALIDATION_ERROR`, detail `INVALID_FORMAT` — D-02); issuer sai ma trận CHECK (vd: OEM_NUMBER kèm `issuingBrandId`) → `400 VALIDATION_ERROR` (FIX-01 M01-02); `categoryId`/`brandId` không tồn tại → `400 VALIDATION_ERROR` (không phải 404 — vì đây là tham chiếu trong body, không phải resource trong path); `price` phải là số nguyên VND — giá lẻ/chuỗi → `400`, không làm tròn ngầm (giá lưu `Decimal(12,2)` với giá trị nguyên).
- Identifiers trong POST (GAP-01): tạo cùng transaction với sản phẩm; `normalizedValue` chuẩn hóa (uppercase, bỏ khoảng trắng/`-`/`_`/.`); `isPrimary` theo quy tắc M03-03 (tối đa một primary mỗi type — nhiều identifier cùng type cùng `isPrimary: true` thì cái cuối thắng). Ma trận issuer (FIX-01 M01-02, kiểm tra trước khi ghi — sai → `400 VALIDATION_ERROR`): OEM_NUMBER bắt buộc có `issuingMakeId` và không được có `issuingBrandId`; MANUFACTURER_PART_NUMBER bắt buộc có `issuingBrandId` và không được có `issuingMakeId`; PART_NUMBER không được có `issuingMakeId`; ALTERNATE_NUMBER không được có `issuingMakeId` hay `issuingBrandId`. `issuingMakeId`/`issuingBrandId` gửi kèm phải trỏ tới hãng xe/thương hiệu đang tồn tại (không tồn tại → `400 VALIDATION_ERROR`); MPN trùng (cùng `normalizedValue` + cùng `issuingBrandId`) hoặc trùng (type, `normalizedValue`) trong cùng một POST → `400 VALIDATION_ERROR` (`DUPLICATE_IDENTIFIER`).
- `publishedAt` (GAP-05): tạo trực tiếp với `status=PUBLISHED` → `publishedAt = now()` ngay khi tạo; tạo `DRAFT` → `publishedAt = null`.
- Response `201`: `ProductDetail` đầy đủ (kèm identifiers đã tạo).
- Sau tạo: đồng bộ Meilisearch qua BullMQ (INT-004); invalidate cache danh sách sản phẩm (ADR-006).
- DB mapping: `products`, `product_identifiers`. PRD/SRS: FR-042, FR-043, BR-001.

**GET /api/v1/admin/products** (Admin, `products.view`) — danh sách sản phẩm cho admin (GAP-03, FIX-M03-01-R02-01).
- Query params: `status` (DRAFT/PUBLISHED/HIDDEN — vắng mặt → tất cả trạng thái), `categorySlug`, `brandSlug`, `availabilityStatus`, `q` (chỉ tìm theo tên sản phẩm — không tìm SKU/OEM), `sort` (`newest` | `price_asc` | `price_desc` | `name_asc`, mặc định `newest` = `publishedAt` DESC, null cuối, tie-breaker `id`), `page` (mặc định 1), `limit` (mặc định 20, tối đa 100, clamp).
- Response `200`: `{ data: [AdminProductSummary], meta: { page, limit, total, totalPages, draftCount } }`; `AdminProductSummary` = `ProductSummary` + `status`. `meta.draftCount` = tổng số sản phẩm DRAFT chưa soft delete sau khi áp dụng mọi filter khác ngoại trừ `status`, không phụ thuộc phân trang.
- DB mapping: `products` (+ join `brands`, `categories`, `product_images` ảnh chính).
- PRD/SRS: FR-007 → FR-012.

**GET /api/v1/admin/products/{productId}** (Admin, `products.view`) — chi tiết sản phẩm cho admin (lệnh giao Stage 2 B2 — endpoint mới, chưa có trong brief §2.1 gốc; admin cần để tải sản phẩm DRAFT cho form B3 vì public GET trả 404 với DRAFT).
- `{productId}` phải là UUID (sai định dạng → `400 VALIDATION_ERROR`); sản phẩm không tồn tại/đã soft delete → `404 PRODUCT_NOT_FOUND`. Trả `ProductDetail` đầy đủ ở mọi trạng thái (kể cả DRAFT/HIDDEN).
- DB mapping: `products` (+ `product_identifiers`, `product_images`, `product_vehicle_fitments`).
- PRD/SRS: FR-042.

**PATCH /api/v1/admin/products/{productId}** (Admin, `products.update`) — sửa sản phẩm: body là tập con các field (partial update); đổi `status` DRAFT ↔ PUBLISHED ↔ HIDDEN; đổi `availabilityStatus` (BR-012 — admin quản lý trạng thái còn hàng); đổi giá → trang chi tiết cập nhật sau cache invalidate (TTL 900s, FR-047); đơn đã đặt không đổi giá (BR-003). Gửi `sku` trong body → `400 VALIDATION_ERROR` (GAP-04 — đổi SKU hoãn sang task/decision riêng, không lặng lẽ bỏ qua). Đổi tên không đổi `slug` (GAP-06 — slug đã công bố ổn định). `publishedAt` chỉ set khi sản phẩm chưa từng xuất bản (`publishedAt` đang null) và chuyển sang PUBLISHED; chuyển về DRAFT/HIDDEN không clear (GAP-05). Last-write-wins, không yêu cầu `If-Match` ở P0 (mục 15 — chỉ `PATCH /orders/{id}/status` và `PUT /roles/{id}/permissions` bắt buộc). Sản phẩm không tồn tại/đã soft delete → `404 PRODUCT_NOT_FOUND`; `productId` sai định dạng UUID → `400 VALIDATION_ERROR`. Response `200`: `ProductDetail`.
**DELETE /api/v1/admin/products/{productId}** (Admin, `products.delete`) — soft delete (`deleted_at` = now, không xóa vật lý); chặn khi sản phẩm đã có trong đơn hàng (ERD RESTRICT — `order_items.product_id` tham chiếu; chỉ cho ẩn HIDDEN thay vì xóa — FR-048, PD-05). Response `204`. Đã soft delete → `404 PRODUCT_NOT_FOUND` ở public, admin xem được qua `GET /orders/{id}` snapshot (không join products).
**POST /api/v1/products/{productId}/images** (Admin, `products.update`) — upload 1 ảnh: `multipart/form-data`, field `file` (jpg/png/webp, tối đa 5 MB), `altText`, `displayOrder`; server upload lên S3/R2 (D-06), trả `imageUrl` tuyệt đối (INT-005). Response `201`: `ProductImage`. **DELETE /api/v1/products/{productId}/images/{imageId}** — `204`.
**POST /api/v1/products/{productId}/identifiers** (Admin, `products.update`) — thêm mã (M03-03, P0): body `{ type, value, issuingMakeId?, issuingBrandId?, isPrimary? }`; validation theo ma trận issuer CHECK (FIX-01 — xem mục POST tạo sản phẩm ở trên); `value` chỉ gồm dấu phân cách hoặc chuẩn hóa thành rỗng → `400 VALIDATION_ERROR`, detail `INVALID_FORMAT` (D-02 — validate trước khi chạm DB); `isPrimary = true` thì các identifier cùng type khác của sản phẩm đó tự bỏ primary **trong cùng transaction** (partial unique — ERD; nếu không index sẽ reject); MPN trùng (cùng `normalizedValue` + cùng `issuingBrandId` trên sản phẩm khác) → `400 VALIDATION_ERROR` (`DUPLICATE_IDENTIFIER` — D-08); trùng (type, `normalizedValue`) trong cùng sản phẩm → `400 VALIDATION_ERROR` (`DUPLICATE_IDENTIFIER`); `issuingMakeId`/`issuingBrandId` gửi kèm phải trỏ tới hãng xe/thương hiệu đang tồn tại (không tồn tại → `400 VALIDATION_ERROR`); sản phẩm không tồn tại → `404 PRODUCT_NOT_FOUND`; `productId` sai định dạng UUID → `400 VALIDATION_ERROR`. Response `201`: `ProductIdentifier`. Sau thêm: ghi audit `product.identifier_added` (cùng transaction — D-04); invalidate cache sản phẩm; đồng bộ Meilisearch qua BullMQ (INT-004). **DELETE /api/v1/products/{productId}/identifiers/{identifierId}** (Admin, `products.update`) — xóa mã (M03-03, P0): `204`; **identifier phải thuộc đúng product** — ghép ID của identifier thuộc product khác → `404` (D-06, không xóa chéo); sản phẩm hoặc identifier không tồn tại → `404 PRODUCT_NOT_FOUND`; `productId`/`identifierId` sai định dạng UUID → `400 VALIDATION_ERROR`. Xóa identifier đang là `isPrimary` duy nhất của type đó thì không tự chọn primary mới — không có type nào bắt buộc phải có primary ở P0 (ERD không bắt buộc); admin chọn lại primary thủ công bằng thao tác set primary rõ ràng (D-05). Sau xóa: ghi audit `product.identifier_removed` (cùng transaction — D-04); invalidate cache sản phẩm; đồng bộ Meilisearch qua BullMQ (INT-004).
**POST /api/v1/categories** / **PATCH /api/v1/categories/{slug}** / **DELETE /api/v1/categories/{slug}** (Admin, `categories.*`) — tạo/sửa/xóa danh mục: `name` (bắt buộc, tối đa 255 ký tự — GAP-11 A), `slug` (tự sinh từ tên nếu không gửi; xem quy tắc slug dưới đây), `parentId` (null = gốc; chặn chu trình — application-level, ERD §7), `displayOrder`, `isVisible`. Tương tự cho brands (`POST/PATCH/DELETE /api/v1/brands`, `brands.*`; `logoUrl` tối đa 1024 ký tự — GAP-11 A).
- Slug (GAP-03 A): slug bỏ trống → server tự sinh từ tên + tự hậu tố `-2`, `-3`, ... khi trùng (unique constraint + retry tối đa 10 lần — hết retry → `503 SERVICE_UNAVAILABLE`, tiền lệ M03-01); slug gửi tường minh bị trùng → `409 SLUG_DUPLICATE` kèm trường `suggestedSlug` trong body lỗi (FR-019); tên không tạo được slug (không có ký tự chữ/số) → `400 VALIDATION_ERROR`. Đổi tên không đổi slug (FR-017, BR-005).
- Xóa (GAP-02 A, PD-05 RESTRICT): chặn khi còn bất kỳ tham chiếu nào — (1) sản phẩm chính (`products.category_id`), (2) sản phẩm phụ qua junction `product_categories`, (3) danh mục con (`parentId`), (4) brand làm issuer MPN (`product_identifiers.issuing_brand_id`); kiểm tra + xóa trong cùng transaction. Còn sản phẩm chính/phụ → `409 CATEGORY_HAS_PRODUCTS` / `409 BRAND_HAS_PRODUCTS` kèm số lượng; chỉ còn danh mục con → `409 CATEGORY_HAS_CHILDREN` kèm số danh mục con; admin phải chuyển dữ liệu trước. Hết tham chiếu → `204`, hard delete (GAP-12 A — không có `deletedAt`; row `url_redirects` của thực thể đã xóa được giữ nguyên làm mapping lịch sử, redirect tới đích đã xóa trả 404).
- Đổi slug đã công bố (GAP-04 A, FR-018): "đã công bố" = `isVisible = true` tại thời điểm PATCH (đang ẩn thì URL chưa từng public → không tạo redirect). Đổi slug → tự tạo/upsert row `url_redirects` 301 từ slug cũ sang slug mới; khi đổi B→C, mọi redirect đang trỏ tới B được cập nhật trỏ tới C (làm phẳng chuỗi — URL cũ nhất vẫn tới URL mới nhất, không redirect 2 lần, không loop). Va chạm redirect không bao giờ 409 thao tác đổi slug của admin (upsert thay vì ném `REDIRECT_DUPLICATE`). M03-02 chỉ tạo row tự động, không xây endpoint/UI quản lý `/redirects`.
- Hành vi public products không đổi (GAP-09 B): sản phẩm trong danh mục/thương hiệu đã ẩn vẫn hiện ở public `GET /products` / `GET /products/{id}` theo trạng thái riêng của sản phẩm (tiền lệ M03-01); chỉ trang danh mục/thương hiệu và sub-list products của nó trả 404 khi ẩn.
- Nhãn P0-PROVISIONAL/BLOCKED_BY_PD-05 ở 2 DELETE đã hết hiệu lực theo GAP-01 A — PD-05 đã quyết định từ 26/11/2026; 2 DELETE là P0.

**GET /api/v1/admin/categories** (Admin, `categories.view`) / **GET /api/v1/admin/brands** (Admin, `brands.view`) — danh sách cho admin (GAP-05 A): flat list (không cây), kể cả bản ghi đã ẩn; phân trang + `meta` theo mục 13; lọc `isVisible?` (true/false), `parentId?` (UUID — chỉ categories; null = gốc), `q?` (tìm theo tên); sắp xếp mặc định `displayOrder` ASC → `name` ASC → `id` ASC (categories) / `name` ASC → `id` ASC (brands). Response `200`: `{ data: [AdminCategorySummary], meta }` / `{ data: [BrandSummary], meta }`. Không token → `401`; thiếu quyền → `403`. Form sản phẩm dùng 2 endpoint này để lấy options danh mục/thương hiệu (thay workaround R-01 của M03-01).
- P1 ghi chú: lọc theo thông số kỹ thuật (FR-013) và quản lý thứ tự hiển thị trong danh mục (FR-014) là P1 — không có endpoint P0 cho 2 chức năng này; xem mục 20.

### 11.3 Đơn hàng (FR-052 → FR-066, FR-058, BR-003, BR-009, BR-010)

**POST /api/v1/orders** — tạo đơn hàng.
- Purpose: khách đặt hàng không cần tài khoản (FR-092), COD hoặc chuyển khoản (BR-009 — chỉ 2 phương thức ở P0; phương thức khác → `400 VALIDATION_ERROR`).
- Access: Public. Request: `{ cartToken (bắt buộc — lấy giỏ), customerName (bắt buộc), customerPhone (bắt buộc, định dạng SĐT Việt Nam), shippingAddress (bắt buộc), paymentMethod (COD | BANK_TRANSFER, bắt buộc), note (không bắt buộc), Idempotency-Key (header, bắt buộc — xem mục 15) }`.
- **BLOCKED_BY_D-08 (một phần):** các trường bắt buộc của checkout chi tiết (khách vãng lai/tài khoản, trường bắt buộc ngoài 3 trường trên, định dạng mã đơn, bước đối soát chuyển khoản, chính sách đổi/trả) do M01-04 trình Henry duyệt — 3 trường `customerName`/`customerPhone`/`shippingAddress` là khung tối thiểu theo PRD 4.8 ("nhập thông tin người nhận và địa chỉ giao hàng"); các trường bổ sung (vd: email, quận/huyện tách riêng, ghi chú giao hàng) được thêm vào contract sau khi D-08 chốt, không tự thêm trường bắt buộc mới ở đây.
- **Quy tắc giá (quan trọng — brief M01-03):** client KHÔNG được gửi giá hay tổng tiền trong request — server tính lại toàn bộ từ catalogue tại thời điểm đặt: mỗi item lấy `products.price` hiện tại; item nào bị ẩn/xóa hoặc đổi giá sau khi thêm vào giỏ → đơn KHÔNG được tạo, trả `409 CART_CHANGED` kèm danh sách item đổi giá/tình trạng để khách xác nhận lại với giá/tình trạng mới (FR-057); khách xác nhận lại (gửi lại request với `confirmPriceChange: true`) thì đơn mới được tạo với giá mới — request gửi lại phải dùng `Idempotency-Key` mới (xem mục 15). Tổng tiền đơn = tổng line total server tính.
- **Snapshot (BR-003):** tại thời điểm tạo đơn, mỗi `order_items` lưu `productNameSnapshot`, `skuSnapshot`, `unitPriceSnapshot`, `quantity`, `lineTotal`; sau này giá catalogue đổi không đổi đơn đã đặt.
- **Mã đơn (FR-058):** `orderCode` sinh ngẫu nhiên không đoán được, không liên tục (vd: 10 ký tự chữ+số ngẫu nhiên có checksum — thuật toán cụ thể do M02 chốt; yêu cầu: không phải số thứ tự, không suy ra được mã đơn khác từ một mã đơn). Mã đơn trả về trong response tạo đơn và dùng để tra cứu.
- Response `201`: `{ orderId, orderCode, status, paymentMethod, totalAmount, items: [OrderItemSnapshot], customerName, customerPhone, shippingAddress, bankTransferInfo? (chỉ khi BANK_TRANSFER — thông tin chuyển khoản + nội dung chứa mã đơn; thông tin tài khoản ngân hàng thật do Henry cung cấp khi triển khai — không có trong tài liệu này), createdAt }`.
- Sau tạo đơn: giỏ hàng được xóa (cart token hết hiệu lực cho giỏ đó); đồng bộ/không đồng bộ gì thêm ở P0 (đối soát chuyển khoản thủ công — BR-010).
- Errors: giỏ trống → `400 EMPTY_CART` (FR-056 — checkout không cho vào khi giỏ trống; ở mức API: tạo đơn với giỏ trống → lỗi, không tạo đơn); `paymentMethod` ngoài COD/BANK_TRANSFER → `400`; SĐT sai định dạng → `400`; trùng `Idempotency-Key` trong 24h → trả lại đơn đã tạo (không tạo đơn thứ hai — xem mục 15).
- DB mapping: `orders`, `order_items`; đọc `products` (giá), `product_vehicle_fitments` không dùng ở bước tạo đơn.
- PRD/SRS: FR-052 → FR-055, FR-056, FR-057, BR-003, BR-009.

**GET /api/v1/orders/lookup** — tra cứu đơn công khai.
- Purpose: khách tra cứu trạng thái đơn bằng mã đơn, không cần đăng nhập (FR-058).
- Access: Public. Query: `?code=<orderCode>` (bắt buộc).
- Response `200` (mã đúng): `{ orderCode, status, paymentMethod, totalAmount, createdAt, items: [{ productNameSnapshot, skuSnapshot, quantity, lineTotal }] (snapshot — không join catalogue), shippingAddress (đã che một phần — chỉ hiện quận/huyện + tỉnh/thành, không hiện số nhà chi tiết và không hiện SĐT đầy đủ ở P0) }` — **không lộ thông tin cá nhân đầy đủ hay chi tiết đơn của người khác**: response này chỉ chứa thông tin của chính đơn được tra cứu; không có endpoint liệt kê đơn theo SĐT/tên.
- **BLOCKED_BY_D-09:** phương thức xác minh bổ sung khi tra cứu (SĐT, OTP hay khác) do Henry quyết định — ở P0, tra cứu bằng mã đơn + rate limit; nếu D-09 chốt thêm xác minh (vd: nhập SĐT), endpoint này sẽ yêu cầu thêm param `phone` và chỉ trả chi tiết khi khớp — contract chi tiết đó thuộc M05 sau khi D-09 chốt. Hiện tại endpoint trả trạng thái + tóm tắt như trên, không trả SĐT đầy đủ hay địa chỉ chi tiết.
- Errors: mã sai/không tồn tại → `404 ORDER_NOT_FOUND` (message chung, không phân biệt "mã sai" hay "đơn không tồn tại" để tránh dò mã); tra cứu liên tiếp bất thường → `429 RATE_LIMITED` (xem mục 16); mã đơn đoán được (số thứ tự liên tục) không bao giờ khớp vì mã đơn sinh ngẫu nhiên.
- DB mapping: `orders`, `order_items` (chỉ snapshot).
- PRD/SRS: FR-058, D-09.

**GET /api/v1/orders** (Admin, `orders.view`) — danh sách đơn: query `status`, `q` (tìm theo mã đơn/tên/SĐT khách — FR-060), `from`, `to` (khoảng ngày tạo), `page`, `limit`, `sort` (`created_desc` mặc định). Response `200` danh sách `OrderSummary` (kèm `totalAmount`, `status`, `paymentMethod`, `customerName`, `customerPhone` đầy đủ — admin được xem vì có quyền `orders.view`).
**GET /api/v1/orders/{orderId}** (Admin, `orders.view`) — chi tiết đơn: đầy đủ thông tin khách, địa chỉ, từng món snapshot, phương thức thanh toán, trạng thái, lịch sử thay đổi trạng thái (FR-061, FR-066).
**PATCH /api/v1/orders/{orderId}/status** (Admin, `orders.update`) — cập nhật trạng thái: body `{ status (bắt buộc), note? }`. **P0-PROVISIONAL (PD-08):** vòng đời trạng thái chi tiết do M05 chốt theo nghiệp vụ Henry duyệt — khung P0: `PENDING` (mới đặt) → `CONFIRMED` (xác nhận) → `SHIPPING` (đang giao) → `COMPLETED` (hoàn tất), cộng `CANCELLED` (hủy) / `REFUNDED` (hoàn); chuyển sai thứ tự (vd: PENDING → COMPLETED) → `409 INVALID_STATUS_TRANSITION` (hoặc cảnh báo theo quy tắc M05 chốt — hiện tại: chặn). Mọi chuyển trạng thái ghi log (FR-066).
**POST /api/v1/orders/{orderId}/confirm-payment** (Admin, `orders.confirm`) — xác nhận đã nhận tiền (đơn BANK_TRANSFER): body `{ confirmedAt?, note? }`; đơn COD gọi endpoint này → `409 INVALID_STATUS_TRANSITION`; đơn BANK_TRANSFER chưa xác nhận tiền → không chuyển sang SHIPPING được (BR-010 — kiểm tra ở `PATCH /status`: chuyển sang SHIPPING khi chưa confirm-payment → `422 PAYMENT_NOT_CONFIRMED`).
**POST /api/v1/orders/{orderId}/cancel** (Admin, `orders.cancel`) — hủy đơn: body `{ reason (bắt buộc — text; danh mục lý do do Henry duyệt ở M05 — P0-PROVISIONAL), note? }`; đơn đã hủy không sửa được nữa (FR-064 — mọi thao tác sửa trạng thái sau hủy → `409 ORDER_CANCELLED`); đơn đã giao (SHIPPING/COMPLETED) → hủy bị chặn `409 CANNOT_CANCEL_SHIPPED_ORDER` (quy tắc cụ thể do M05 chốt — hiện tại: chặn).
**PATCH /api/v1/orders/{orderId}/shipping** (Admin, `orders.update`) — sửa thông tin giao hàng: body `{ customerName?, customerPhone?, shippingAddress?, note? }`; chỉ cho đơn chưa giao (PENDING/CONFIRMED); đơn SHIPPING/COMPLETED → `409 ORDER_ALREADY_SHIPPED` (FR-065); thay đổi ghi log (FR-066).

### 11.4 Liên hệ và bài viết public (FR-004, FR-067 → FR-074, FR-087 → FR-089)

**POST /api/v1/contact** — gửi form liên hệ.
- Purpose: khách gửi liên hệ (tên, SĐT/email, nội dung).
- Access: Public. Request: `{ name (bắt buộc), phone (bắt buộc, SĐT Việt Nam), email (không bắt buộc, đúng định dạng), subject (không bắt buộc), message (bắt buộc, 10–2000 ký tự), orderCode (không bắt buộc — liên hệ theo mã đơn) }`.
- **P0-PROVISIONAL (đích nhận):** form gửi về đâu (email hay lưu vào hệ thống) do M01-04/M05 chốt theo Henry duyệt (FR-089) — contract: endpoint nhận và validate form, trả `201` + `contactId`; việc lưu trữ/chuyển tiếp (gửi email tới địa chỉ nào, hay lưu bảng contact_messages) thuộc M05. Response `201`: `{ contactId, message: "Đã nhận liên hệ của bạn." }`. Gửi form trống → `400` từng trường; gửi thành công/thất bại → toast/popup ở frontend (không dùng `alert()` — FR-089).
- Rate limit: 5 lần/giờ/IP (chống spam form — xem mục 16).
- DB mapping: chưa có bảng contact trong ERD M01-02 (gap — xem mục 7); M02/M05 quyết định lưu trữ.

**GET /api/v1/articles** — danh sách bài viết đã xuất bản: query `categoryId?`, `page`, `limit`, `sort` (`newest` mặc định). Chỉ bài `status = PUBLISHED`; bài nháp không xuất hiện (FR-067). Response `200` danh sách `ArticleSummary` (`{ id, title, slug, excerpt, coverImageUrl, publishedAt }`).
**GET /api/v1/articles/{slug}** — chi tiết bài: `{ id, title, slug, content, category, publishedAt, seo: { title, description, canonical } }`; bài nháp → `404` ở public. FR-067, FR-068, FR-074.

### 11.5 Xe, fitment, tìm kiếm — đặc tả chi tiết (FR-021 → FR-041)

**GET /api/v1/vehicles/makes** — danh sách hãng xe: chỉ hãng `isVisible = true`; response `200` `{ data: [VehicleMake] }` (không phân trang — số hãng xe nhỏ; nếu vượt 100 hãng thì thêm phân trang ở M04). **GET /api/v1/vehicles/makes/{slug}** — chi tiết hãng (404 nếu ẩn/không tồn tại). **GET /api/v1/admin/vehicles/makes** (Admin, `vehicles.view`) — danh sách hãng xe cho admin (M04-01, Q-03): flat list kể cả hãng ẩn, phân trang + `meta` (`{ page, limit, total, totalPages }`), lọc `isVisible?`/`q?` (tìm theo tên, không phân biệt hoa thường), sắp xếp `name` ASC → `id` ASC. **429/503 (M04-01, theo mẫu brands — M03-02 GAP-10 A):** cả 6 operation makes (2 public + 3 admin mutation + 1 admin list) trả `429 RATE_LIMITED` + header `Retry-After` khi vượt rate limit (public 100 lần/phút/IP; admin `adminAuthed` 300 lần/phút/tài khoản, fail-open) và `503 SERVICE_UNAVAILABLE` + header `Retry-After` (mặc định 5 giây) khi DB/Redis lỗi tạm thời. **Nhãn P0-PROVISIONAL/BLOCKED_BY_PD-05 ở DELETE makes đã hết hiệu lực (M04-01 Pha 0):** PD-05 đã quyết định từ 26/11/2026 — DELETE là P0, RESTRICT khi còn model/application/OEM-issuer (xem §3.3 plan M04-01). **GET /api/v1/vehicles/makes/{slug}/models** — dòng xe của hãng (chỉ model `isVisible`). **GET /api/v1/vehicles/models/{slug}** — chi tiết dòng (chỉ `makeId`, KHÔNG object `make` lồng — Q-1C-02, quyết theo OpenAPI). Slug dòng xe chỉ unique trong hãng (`UNIQUE(make_id, slug)`): slug khớp đúng 1 dòng xe hiển thị thì trả dòng đó; slug khớp nhiều dòng xe hiển thị thì trả `409 SLUG_AMBIGUOUS` (không trả bừa bản ghi đầu tiên — FIX-1C-01, Q-1C-03); địa chỉ đầy đủ không mơ hồ là `GET /vehicles/{makeSlug}/{modelSlug}`. **GET /api/v1/vehicles/models/{slug}/generations** — thế hệ của dòng (kèm `yearFrom`/`yearTo`; `yearTo = null` nghĩa là còn sản xuất; slug dòng xe trùng nhiều dòng xe hiển thị cũng trả `409 SLUG_AMBIGUOUS` — FIX-1C-01, Q-1C-03). **GET /api/v1/vehicles/generations/{generationId}/variants** — phiên bản của thế hệ. **429/503 (M04-02, theo mẫu makes — Q-02/Q-03(a) ĐÃ QUYẾT):** cả 17 operation models/generations/variants (5 public + 9 admin mutation + 3 admin list) trả `429 RATE_LIMITED` + header `Retry-After` khi vượt rate limit (public 100 lần/phút/IP; admin `adminAuthed` 300 lần/phút/tài khoản, fail-open) và `503 SERVICE_UNAVAILABLE` + header `Retry-After` (mặc định 5 giây) khi DB/Redis lỗi tạm thời. **Nhãn P0-PROVISIONAL/BLOCKED_BY_PD-05 ở 3 DELETE và BLOCKED_BY_PD-06 ở 4 operation generations/variants đã hết hiệu lực (M04-02 Pha 0):** PD-05 và PD-06 đều đã quyết định từ 26/11/2026 (bằng chứng: `M02_IMPLEMENTATION_DECISIONS.md` §6 + `M03-02.md:176` + `CHANGELOG.md:150` + `PRODUCT_BACKLOG.md:248` + `PRISMA_MAPPING.md:240` — xem mục 21.2) — 7 operation là P0, DELETE RESTRICT khi còn dữ liệu liên quan (PD-05), năm 1900–2100 chỉ lưu năm (PD-06). **GET /api/v1/admin/vehicles/models** (Admin, `vehicles.view`) / **GET /api/v1/admin/vehicles/generations** / **GET /api/v1/admin/vehicles/variants** (M04-02, Q-03(a)): danh sách cho admin — flat list kể cả bản ghi đã ẩn, phân trang + `meta` (`{ page, limit, total, totalPages }`), lọc `isVisible?`/`q?` (tìm theo tên, không phân biệt hoa thường) + lọc theo cha (`makeId?` cho models, `modelId?` cho generations, `generationId?` cho variants — UUID, không bắt buộc), sắp xếp `name` ASC → `id` ASC; response `200` `{ data: [VehicleModel|VehicleGeneration|VehicleVariant], meta }`.
**Cấu hình xe — vehicle applications (M04-04):** **GET /api/v1/vehicles/applications** (public) và **GET /api/v1/admin/vehicles/applications** (Admin, `vehicles.view`) — flat list Fitment theo năm + General (`year = null`) trong cùng danh sách, không lọc riêng General/Fitment, không tham số `q`; lọc `makeId?`/`modelId?`/`generationId?`/`variantId?` (UUID) + `year?` (1900–2100), phân trang `page`/`limit` (mặc định 1/20, limit tối đa 100, clamp về khoảng hợp lệ), sắp xếp tên hãng ASC → tên dòng ASC → `year` ASC (NULL cuối) → `createdAt` ASC → `id` ASC; response `200` `{ data: [VehicleApplication], meta }` (item phẳng gồm tên/slug hãng + dòng, `generationId/generationName/variantId/variantName/year` nullable, `createdAt/updatedAt`). Public list + detail cache module `vehicles` TTL 86400 giây, invalidate sau mutation commit — counts/dữ liệu public có thể cũ trong giới hạn cache nếu invalidate thất bại. **GET /api/v1/vehicles/applications/{id}** (public) — chi tiết `VehicleApplicationDetail` = item + `fitmentCount` + `fitmentChangeLogCount` (đếm mọi bản ghi vật lý `product_vehicle_fitments`/`fitment_change_logs`, kể cả của sản phẩm đã soft-delete); `id` không phải UUID → `400 VALIDATION_ERROR` (details `field: id, code: INVALID_FORMAT`); không tồn tại → `404 VEHICLE_NOT_FOUND`. **POST /api/v1/vehicles/applications** (Admin, `vehicles.create`) — tạo Fitment: body `{ makeId, modelId, year (bắt buộc, 1900–2100), generationId?, variantId? }` (absent/null = không liên kết); năm tối thiểu của fitment là Make + Model + Year (PD-01), một năm cụ thể, không suy diễn khoảng năm (PD-03); có generation thì `year` phải thuộc `[yearFrom, yearTo]` (`yearTo = null` = còn sản xuất, không giới hạn trên — D-02), ngoài khoảng → `400`; variant phải thuộc generation/model tương ứng; parent không tồn tại → `400 VALIDATION_ERROR` details code `PARENT_NOT_FOUND` theo field. **POST /api/v1/vehicles/applications/general** (Admin, `vehicles.create`) — tạo General: body chỉ `{ makeId, modelId }`, `generationId/variantId/year` phải absent hoặc null (gửi giá trị → `400`); bản ghi `year/generationId/variantId = null`, tồn tại song song với Fitment cùng hãng + dòng (PD-02). Trùng bộ 5 cột `(make_id, model_id, generation_id, variant_id, year)` theo UNIQUE NULLS NOT DISTINCT (kể cả trùng khi các cột nullable cùng NULL) → `409 APPLICATION_DUPLICATE` (chỉ mã + message, không trả bản ghi trùng — D-09); thông tin cha thay đổi trong lúc xử lý sau một lần thử lại → `409 APPLICATION_PARENT_CHANGED`. Response tạo `201` `{ data: VehicleApplicationDetail }` (counts = 0). **PATCH /api/v1/vehicles/applications/{id}** (Admin, `vehicles.update`) — sửa một phần, chỉ gửi field thay đổi; body rỗng `{}` → `400`; không chuyển General ↔ Fitment (D-07): General giữ `year = null`, chỉ sửa `makeId/modelId`; Fitment đổi được `year` nhưng `year: null` → `400`; `generationId: null`/`variantId: null` = xóa liên kết, xóa generation kéo theo xóa variant; muốn đổi loại phải xóa rồi tạo mới; trùng cấu hình khác → `409 APPLICATION_DUPLICATE`, cha thay đổi → `409 APPLICATION_PARENT_CHANGED`; response `200` `{ data: VehicleApplicationDetail }`. **DELETE /api/v1/vehicles/applications/{id}** (Admin, `vehicles.delete`) — hard-delete, không khôi phục; còn fitment/change-log liên kết → `409 VEHICLE_HAS_CHILDREN` kèm `details[]` chỉ gồm loại count > 0 (`field: fitments`/`fitmentChangeLogs`, đếm mọi bản ghi vật lý kể cả product soft-delete), không cascade; counts trong 409 này là thẩm quyền cuối (counts public detail có thể cũ do cache); thành công → `204`. Ba mutation JSON sai `Content-Type` → `415 UNSUPPORTED_MEDIA_TYPE`. Audit: entityType `VEHICLE`, action `application.created`/`application.general_created`/`application.updated`/`application.deleted` ghi cùng transaction (D-08). **429/503 (M04-04, theo mẫu vehicles):** cả 7 operation trả `429 RATE_LIMITED` + header `Retry-After` khi vượt rate limit (public 100 lần/phút/IP; admin `adminAuthed` 300 lần/phút/tài khoản, fail-open) và `503` + header `Retry-After` (mặc định 5 giây) khi lỗi tạm thời — mutation còn có `DATABASE_DEADLOCK`/`DATABASE_LOCK_TIMEOUT`/`DATABASE_SERIALIZATION` cho xung đột khóa/giao dịch cơ sở dữ liệu (deadlock/serialization thử lại đúng 1 lần rồi mới 503, lock timeout không thử lại; client không tự retry mutation và không diễn giải các mã `DATABASE_*` thành trùng cấu hình). Không có `is_visible` cho application (D-12); gắn/bỏ gắn fitment + vòng đời change-log thuộc M04-05, tra cứu phụ tùng theo application thuộc M04-07.
**GET /api/v1/vehicles/{makeSlug}/{modelSlug}** — trang xe: `{ make, model, generations: [...], products: [ProductSummary] (phân trang, chỉ sản phẩm tương thích với model này — mọi generation/variant của model) }`; FR-023. Query thêm `generationId`/`variantId`/`year` để lọc sâu hơn theo generation/variant/năm (nullable theo ERD — Generation/Variant có thể null, PD-01: mức chi tiết tối thiểu khi nhập dữ liệu thật là Model+Year).
**GET /api/v1/vehicle-applications/{applicationId}/products** — tra cứu ngược (FR-030): toàn bộ phụ tùng tương thích với một vehicle application; phân trang; chỉ PUBLISHED.
**GET /api/v1/fitment/check** — kiểm tra tương thích: query `productId` (UUID, bắt buộc) + `vehicleApplicationId` (UUID, bắt buộc); response `200`: `{ compatible: true|false, fitmentNote: "..." | null, vehicleApplication: {...} }`; sản phẩm chưa có fitment nào → `compatible: false` kèm `fitmentNotice: "NO_FITMENT_INFO"` (FR-031). FR-029.
**GET /api/v1/fitments** — danh sách fitment: query `productId?` hoặc `vehicleApplicationId?` (ít nhất một trong hai, không có → `400`); phân trang; response `200` danh sách `{ id, productId, vehicleApplicationId, fitmentNote }`. FR-030.

**POST /api/v1/products/{productId}/fitments** (Admin, `fitments.create`) — gắn fitment: body `{ vehicleApplicationId (UUID, bắt buộc), fitmentNote? }`; trùng (product + application đã có) → `409 FITMENT_DUPLICATE` (ERD UNIQUE); vehicle application không tồn tại → `400`; ghi `fitment_change_logs` (ATTACH, FR-033). Response `201`: fitment đã tạo. **DELETE /api/v1/products/{productId}/fitments/{fitmentId}** (Admin, `fitments.delete`) — bỏ gắn: ghi log DETACH; `204`.
**POST /api/v1/vehicles/import** (Admin, `vehicles.create`) — nhập xe bằng Excel: `multipart/form-data`, field `file` (.xlsx, tối đa 10 MB); **P0-PROVISIONAL:** định dạng file do M04 chốt (FR-026) — contract khung: response `202` (xử lý bất đồng bộ qua BullMQ) `{ importId, status: "PROCESSING" }` + endpoint theo dõi `GET /api/v1/vehicles/import/{importId}` (trả `{ status, totalRows, successRows, errors: [{ row, message }] }`); lỗi từng dòng báo rõ, không nhập nửa chừng (quy tắc thống nhất do M04 chốt — FR-026/FR-032).

**GET /api/v1/vehicles/import/{importId}** (Admin, `vehicles.view`) — theo dõi tiến độ nhập xe: path `importId` (UUID, bắt buộc); response `200`: `{ data: ImportStatus }` (`status`: PROCESSING | COMPLETED | FAILED; `totalRows`, `successRows`, `errors: [{ row, message }]`); import không tồn tại → `404 IMPORT_NOT_FOUND`. **GET /api/v1/fitments/import/{importId}** (Admin, `fitments.view`) — tương tự cho fitment (FR-032), cùng schema `ImportStatus`. **POST /api/v1/fitments/import** (Admin, `fitments.create`) — tương tự cho fitment (FR-032): response `202` `{ importId, status: "PROCESSING" }` + endpoint theo dõi `GET /api/v1/fitments/import/{importId}` (cùng schema `ImportStatus`).
**GET /api/v1/fitments/change-logs** (Admin, `fitments.view`) — nhật ký fitment: query `productId?`, `changedByAdminId?`, `from?`, `to?`, phân trang; response danh sách `{ id, productId, vehicleApplicationId, action, changedByAdminId, changedAt }`. FR-033.

**GET /api/v1/search** — tìm kiếm (FR-034 → FR-041; M03-08 Stage 1, Q-01→Q-08 đã quyết — ChatGPT 02/12/2026).
- Purpose: tìm theo tên/SKU/OEM/MPN/thương hiệu, thứ tự ưu tiên ADR-010 (chi tiết: `docs/architecture/decisions/ADR-010.md`).
- Access: Public (không cần token; `x-required-permission: null`). Query: `q` (bắt buộc), `categorySlug?`, `brandSlug?`, `vehicleApplicationId?` (Q-01 — xem dưới), `sort` (`relevance` mặc định | `price_asc` | `price_desc` | `newest`), `page`, `limit`.
- **Validation (Q-07):** server trim `q` trước khi kiểm tra độ dài; `q` chỉ gồm khoảng trắng → `400 VALIDATION_ERROR`; sau trim, `q` tối thiểu 2 ký tự, tối đa 100 ký tự (quá dài → `400`). `q` chỉ gồm dấu phân cách (vd: `"--"`) không bị từ chối (không có quyết định nào yêu cầu) — nó chỉ không khớp mã nào chính xác. `vehicleApplicationId` sai định dạng UUID → `400`; `sort` ngoài enum → `400`; `categorySlug`/`brandSlug` không tồn tại → `data: []` (không 404 — lọc không có kết quả).
- **Thứ tự ưu tiên kết quả (BR-002, FR-035; Q-03):** SKU chính xác → OEM chính xác → mã nhà sản xuất → Part Number chính xác → Alternate Number chính xác → tên/thương hiệu → gần đúng; **không fuzzy mạnh với mã OEM** (FR-036 — mã OEM sai một ký tự không được trả như kết quả chính xác; có thể trả gợi ý "kiểm tra lại mã" trong `suggestions`). Meilisearch cấu hình: trường mã (`sku`, `normalizedValue` các loại) dùng exact match có trọng số cao nhất, không typo tolerance cho trường mã; trường tên/thương hiệu cho phép typo tolerance giới hạn (1 ký tự cho từ dài).
- **matchType (Q-03 — suy ra ở backend, KHÔNG dùng thứ hạng Meilisearch):** mỗi hit mang `matchType` — 1 trong 8 giá trị `SKU_EXACT` | `OEM_EXACT` | `MPN_EXACT` | `PART_NUMBER_EXACT` | `ALTERNATE_NUMBER_EXACT` | `NAME` | `BRAND` | `FUZZY`. Quy tắc suy (xác định được, kiểm thử được): chuẩn hóa `q` đã trim bằng `normalizeSearchCode` (uppercase, bỏ `[\s\-_.]`) thành `qNorm`; so `qNorm` với từng trường của hit theo đúng thứ tự ưu tiên — bằng `sku` chuẩn hóa → `SKU_EXACT`; thuộc mảng `oemCodes` → `OEM_EXACT`; thuộc `mpnCodes` → `MPN_EXACT`; thuộc `partCodes` → `PART_NUMBER_EXACT`; thuộc `alternateCodes` → `ALTERNATE_NUMBER_EXACT`. Một hit khớp nhiều loại mã → lấy loại đầu tiên theo thứ tự trên. Không khớp mã nào: tên sản phẩm (lowercase, gộp khoảng trắng) chứa `q` đã trim (lowercase, gộp khoảng trắng) → `NAME`; thương hiệu chứa → `BRAND`; còn lại → `FUZZY` (khớp gần đúng/typo hoặc chỉ khớp nhờ thứ hạng Meilisearch). Thứ hạng Meilisearch chỉ quyết định thứ tự hiển thị, không bao giờ quyết định `matchType`.
- **Lọc theo xe (Q-01 — filter cứng, FR-039):** khi có `vehicleApplicationId`, chỉ trả sản phẩm có fitment khớp chính xác với application đó (lọc theo trường `vehicleApplicationIds` trong Meilisearch index — không tra DB theo từng request). Sản phẩm không có fitment, hoặc fitment không khớp, bị loại khỏi kết quả (không còn "xếp sau"). **Ghi chú độ lệch SRS:** quyết định này thay cách đọc cũ của FR-039 ("ưu tiên sản phẩm tương thích... xếp trước") — SRS không sửa ở Stage 1 (theo tiền lệ không sửa PRD/SRS/ERD đã nghiệm thu); việc có cần sửa văn bản FR-039 hay không là câu hỏi mở gửi ChatGPT (xem brief M03-08 §11).
- Response `200`: `{ data: [ProductSummary + matchType (8 giá trị trên)], meta: { page, limit, total, totalPages }, suggestions: ["..."] }`; không có kết quả → `data: []` kèm `suggestions` (thử mã khác, tìm theo tên, liên hệ Zalo/hotline kèm mã — FR-040), không trả 404. `suggestions` có thể là mảng rỗng khi đã có kết quả.
- **Cache (Q-04, FR-041, ADR-006):** kết quả tìm kiếm cache Redis **TTL 60 giây** (giá trị cố định trong khoảng 60–300s của FR-041/ADR-006). Key có version: `seecarauto:v1:search:{sha256(canonical)}` với canonical gồm `q` đã chuẩn hóa (trim + lowercase), `categorySlug`, `brandSlug`, `vehicleApplicationId`, `sort`, `page`, `limit` (tham số vắng mặt tính là rỗng). Cập nhật sản phẩm/danh mục/thương hiệu → invalidate toàn bộ module cache `search` sau khi catalog-sync hoàn tất thành công (điểm invalidate duy nhất dùng chung, để M04 nối thêm khi fitment đổi — xem brief M03-08 §11, câu hỏi mở Q-04).
- **Rate limit (Q-05, §16):** 60 lần/phút/IP cho cả hai endpoint tìm kiếm; **Redis lỗi → fail-open** (rate limit tạm thời tắt — khác với lookup fail-closed, xem §16); vượt quá → `429 RATE_LIMITED` + header `Retry-After` (giây) + `X-RateLimit-Limit`/`X-RateLimit-Remaining`/`X-RateLimit-Reset`.
- **Lỗi dependency:** Meilisearch lỗi/timeout → `503 SERVICE_UNAVAILABLE` + header `Retry-After` (giây, mặc định 5), không fallback sang LIKE query trên PostgreSQL (§12, §17).
- DB mapping: Meilisearch index (đồng bộ từ `products` + `product_identifiers` qua BullMQ — INT-004); không truy vấn trực tiếp PostgreSQL cho full-text. Chỉ trả sản phẩm PUBLISHED + chưa soft-delete (index loại từ lúc ghi — `isIndexable`).
- PRD/SRS: FR-034 → FR-041, BR-002, NFR-003 (gợi ý < 1s — cho `/search/suggest`).

**GET /api/v1/search/suggest** — gợi ý khi gõ (FR-037; M03-08 Stage 1, Q-02/Q-07/Q-08 đã quyết — ChatGPT 02/12/2026): query `q` (bắt buộc; trim trước khi kiểm tra độ dài — `q` chỉ khoảng trắng → `400`; tối thiểu 2 ký tự sau trim, tối đa 50); response `200`: `{ data: [{ type: "PRODUCT" | "BRAND" | "CATEGORY", id, name, slug }] }` (**tối đa 8 gợi ý TỔNG CỘNG cho cả 3 loại, không phải 8 mỗi loại** — Q-08), không phân trang; < 1s (NFR-003); chọn bằng chuột/bàn phím là việc của frontend. **Nguồn dữ liệu (Q-02):** chỉ dùng Meilisearch index `products` — không tạo index brand/category mới; gợi ý `BRAND`/`CATEGORY` suy ra từ trường brand/category của các product document khớp (khử trùng lặp theo slug — mỗi brand/category chỉ xuất hiện tối đa 1 lần). **Thứ tự (Q-08 — đã chốt, ChatGPT 02/12/2026 ~16:15, FIX-01):** PRODUCT trước (theo thứ tự relevance của Meilisearch), rồi BRAND (tên ASC), rồi CATEGORY (tên ASC); lấp đầy tới 8 mục, không giới hạn riêng theo loại; không quota riêng theo loại. **Lỗi dependency (Q-02):** Meilisearch lỗi/timeout → `503 SERVICE_UNAVAILABLE` + header `Retry-After` (mặc định 5 giây), không trả `data: []` giả như thể không có gợi ý. Rate limit 60 lần/phút/IP, fail-open khi Redis lỗi (§16); vượt quá → `429 RATE_LIMITED` + header `Retry-After`.
**GET /api/v1/identifiers/lookup** — tra cứu chính xác theo mã (FR-034 → FR-036, FR-043; M03-03, P0): query `type` (bắt buộc: `SKU` | `OEM_NUMBER` | `MANUFACTURER_PART_NUMBER` | `PART_NUMBER` | `ALTERNATE_NUMBER`) + `code` (bắt buộc); server chuẩn hóa `code` (uppercase, bỏ phân cách — mục 9) rồi khớp `normalizedValue` chính xác; **không fuzzy** với mọi loại mã ở endpoint này (khác với `/search` cho phép gần đúng ở tên); response `200`: `{ data: [ProductSummary] }` (nhiều sản phẩm khi một OEM map nhiều sản phẩm — PD-03; không có kết quả → `data: []`, không 404); `type=SKU` thì tối đa 1 sản phẩm (SKU unique). Lưu ý: `type=SKU` tra `products.sku`; các type còn lại tra `product_identifiers` (BR-001 — không gộp chung thành một trường "mã"). **Visibility (D-03):** chỉ trả sản phẩm có `status=PUBLISHED` và chưa soft-delete (`deletedAt IS NULL`); không trả DRAFT, HIDDEN hoặc soft-deleted. **Validation:** thiếu/sai `type`/`code` → `400 VALIDATION_ERROR`; `code` chỉ gồm dấu phân cách hoặc chuẩn hóa thành rỗng → `400 VALIDATION_ERROR`, detail `INVALID_FORMAT` (D-02). **Rate limit (D-03):** 100 lần/phút/IP theo giới hạn public GET chung (§16); Redis lỗi → fail-closed, dùng bộ đếm trong bộ nhớ tiến trình làm fallback; vượt quá → `429 RATE_LIMITED` + header `Retry-After`; không thêm giới hạn theo mã tra cứu (API_SPEC chưa chốt ngưỡng riêng). DB/Redis lỗi tạm thời ở tầng tra cứu → `503 SERVICE_UNAVAILABLE` + header `Retry-After` (giây, mặc định 5) fail-closed.

### 11.6 Admin — Bài viết/SEO, RBAC, audit, dashboard, redirect

**POST /api/v1/articles** (Admin, `articles.create`) — tạo bài: `{ title, slug?, content, categoryId?, status: DRAFT mặc định }`; slug tự sinh từ title nếu không gửi, trùng → gợi ý khác (FR-068 — slug không đổi khi đổi tiêu đề). **PATCH /api/v1/articles/{slug}** (Admin, `articles.update`) — sửa bài; đổi `title` không đổi `slug` (FR-068). **DELETE /api/v1/articles/{slug}** (Admin, `articles.delete`) — xóa bài (soft delete hoặc hard delete — M02 chốt; bài đã xuất bản bị xóa → URL cũ trả 404 + redirect nếu có — FR-018).
**POST /api/v1/articles/{slug}/seo/generate** (Admin, `articles.update`) — Generate SEO (FR-069, FR-070):
- Lớp 1 Rule Engine (luôn chạy, không cần AI): kiểm tra độ dài title/description, tần suất từ khóa, slug chuẩn SEO → trả `warnings: [{ field, code, message }]` + đề xuất sửa.
- Lớp 2 AI Content Analysis: đề xuất SEO Title, Meta Description, Focus Keyword, Secondary Keywords, slug, Search Intent, Content Topic, FAQ, internal links — **BLOCKED_BY_D-04** (chưa chốt nhà cung cấp AI + ngân sách): khi chưa cấu hình AI, endpoint trả Lớp 1 + `aiStatus: "NOT_CONFIGURED"` và message rõ "chưa cấu hình AI" (FR-070); không gọi AI khi gõ (BR-014 — chỉ generate theo yêu cầu).
- Response `200`: `{ seo: {...}, warnings: [...], aiStatus: "OK" | "NOT_CONFIGURED", overriddenFields: [...] }`.
- **Manual override (BR-004, FR-071):** trường nào editor đã sửa tay thì Generate không bao giờ ghi đè — server lưu `manualOverrideFlags` theo từng trường; `PATCH /api/v1/articles/{slug}/seo` (Admin, `articles.update`) — sửa tay SEO: body `{ seoTitle?, metaDescription?, focusKeyword?, secondaryKeywords?, searchIntent?, clearOverride?: ["seoTitle"] }`; `clearOverride` bỏ manual override của một trường để hệ thống đề xuất lại (FR-072). Response `200`: SEO hiện tại kèm cờ override.

**GET /api/v1/roles** (Admin, `roles.view`) — danh sách vai trò (phân trang); mỗi item trả thêm `userCount` = số tài khoản đang được gán vai trò đó, kể cả tài khoản không hoạt động (M06-02 Rev 02 — schema list-item riêng `RoleListItem`, schema `Role` dùng chung không đổi). **POST /api/v1/roles** (Admin, `roles.create`) — tạo vai trò `{ name, description }`. **PATCH /api/v1/roles/{roleId}** (Admin, `roles.update`) — sửa vai trò. **DELETE /api/v1/roles/{roleId}** (Admin, `roles.delete`) — xóa vai trò; chặn khi role còn tài khoản đang gán → `409 ROLE_HAS_USERS` kèm số lượng tài khoản trong `details` (đếm mọi tài khoản có bản ghi `UserRole`, kể cả không hoạt động; kiểm tra số lượng và xóa trong cùng một transaction; không cascade xóa `user_roles` khi còn tài khoản gán — M06-02 Rev 02); chặn khi xóa vai trò có `isSuperAdmin = true` (BR-007 — nếu role đích là role Super Admin thì `403 LAST_SUPER_ADMIN_ROLE` ngay, kiểm tra **trước** `409 ROLE_HAS_USERS` theo G-04 A; không đếm tài khoản đang mang role để quyết định — role Super Admin là duy nhất theo FIX-01 nên xóa nó loại bỏ role khỏi mọi tài khoản đang mang; đếm `UserRole` chỉ phục vụ kiểm tra 409 sau đó — xem mục Bảo vệ Super Admin cuối cùng dưới đây) — mã này **chưa có hiệu lực cho tới khi M06-08 hoàn thành** (release gate — M06-02 Rev 02: DELETE và PUT matrix đã triển khai + kiểm thử đầy đủ nhưng chưa được go-live cho tới khi M06-08 xong).
**GET /api/v1/roles/{roleId}/permissions** (Admin, `roles.view`) — ma trận quyền của vai trò: `{ roleId, permissions: [{ module, action, granted }] }`, trả đủ 39 code trong catalog; code chưa được gán trả `granted: false` (M06-02 Rev 02). **PUT /api/v1/roles/{roleId}/permissions** (Admin, `roles.update`) — cập nhật toàn bộ ma trận: body `{ permissions: [{ module, action, granted }] }`; thay đổi có hiệu lực qua cache invalidation (TTL quyền 300s — BR-008); ghi audit log (FR-084); chỉ chặn khi PUT làm mất ≥1 permission đang gán trên role có `isSuperAdmin = true` (G-03(a) — bảo vệ role; PUT không làm mất quyền nào → cho qua — xem mục Bảo vệ Super Admin cuối cùng dưới đây) → `403 LAST_SUPER_ADMIN` (FR-085) — mã này **chưa có hiệu lực cho tới khi M06-08 hoàn thành** (release gate — M06-02 Rev 02, như DELETE ở trên).
**GET /api/v1/permissions** (Admin, `roles.view`) — danh sách toàn bộ permission code theo module (dùng để render ma trận checkbox — FR-080). Response `200`: `{ data: [PermissionCatalogEntry] }` — `PermissionCatalogEntry { module, action }`, **không** có trường `granted`, **không** phân trang/meta (GAP-02 phương án B, M06-03); trả toàn bộ bản ghi catalog hiện có trong DB — gồm 39 code chuẩn đã seed và code lạ nếu có (tổng số phần tử không nhất thiết luôn bằng 39 — FIX-R03-02). Không query param `page`/`limit`. Errors: không token → `401`; thiếu `roles.view` → `403`; vượt rate limit `adminAuthed` (300/min/tài khoản) → `429 RATE_LIMITED` + header `Retry-After`; Redis lỗi ở blacklist check của `JwtAuthGuard` → `503` fail-closed (M02-05); Redis lỗi ở cache quyền → fallback đọc DB theo RB-04 (không tự 503 khi DB vẫn hoạt động); DB lỗi khi xác minh quyền hoặc đọc catalog → `503 SERVICE_UNAVAILABLE` + header `Retry-After` (giây, mặc định 5) fail-closed (FIX-02 — phân biệt hai tầng Redis/DB, M06-03 Pha 1; FIX-03 Rev 01 — header khai báo theo cấu trúc OpenAPI). Không ghi audit cho thao tác đọc; không có lỗi 404/409/412 cho endpoint này.
**POST /api/v1/users/{userId}/roles** (Admin, `users.update`) — gán vai trò: body `{ roleId }`; gán mới → `201 { data: { userId, roleId } }`; gán lại role tài khoản đã có → `200` cùng body, idempotent, không ghi audit lần 2 (F-2); tài khoản không tồn tại → `404 NOT_FOUND`; role không tồn tại → `404 ROLE_NOT_FOUND` (F-1 — OpenAPI trước đây ghi `400` "Vai trò không tồn tại", đã sửa thành `404` ở M06-04 Stage 2). **DELETE /api/v1/users/{userId}/roles/{roleId}** — bỏ gán: thành công → `204` (không body); bỏ gán role tài khoản không có → `204`, idempotent, không ghi audit lần 2 (F-2); tài khoản/role không tồn tại → `404`. **GET /api/v1/users/{userId}/permissions** (Admin, `users.view`) — ngoại lệ theo tài khoản (FR-083): chỉ trả các override đang tồn tại (`{ userId, permissions: [{ module, action, granted }] }`, sắp xếp theo `module.action`); chưa có ngoại lệ → `permissions: []`, `200`; tài khoản không tồn tại → `404`; không ghi audit cho thao tác đọc. **PUT /api/v1/users/{userId}/permissions** (Admin, `users.update`) — cập nhật ngoại lệ theo tài khoản (FR-083, FR-084): body `{ permissions: [{ module, action, granted | null }] }`, `granted` **bắt buộc** trong mỗi item (`boolean | null`); ngữ nghĩa **replace** toàn bộ trạng thái override — item vắng mặt → xóa override đó, `granted: null` → xóa override đó, `permissions: []` → xóa toàn bộ; thiếu `granted` → `400 VALIDATION_ERROR` (`details: [{ field: "permissions[i].granted", code: "REQUIRED" }]`); code ngoài catalog → `400 VALIDATION_ERROR` (`details: [{ field: "permissions[i].action", code: "UNKNOWN_PERMISSION" }]`); code trùng → `400 VALIDATION_ERROR` (`details: [{ code: "DUPLICATE_PERMISSION" }]`); không yêu cầu `If-Match`/ETag (GAP-03 — last-write-wins với row lock, audit ghi rõ ai sửa sau). Cả 4 endpoint: không token → `401`; thiếu code tương ứng → `403`; vượt rate limit `adminAuthed` (300/min/tài khoản) → `429 RATE_LIMITED` + header `Retry-After`; DB/Redis lỗi tạm thời ở tầng mutation/resolve → `503 SERVICE_UNAVAILABLE` + header `Retry-After` (giây, mặc định 5) fail-closed (M06-04 Stage 2 — mô tả response `429`/`503` theo cấu trúc OpenAPI, tiền lệ M06-03 FIX-03). `DELETE` bỏ gán role và `PUT` đặt deny chưa được go-live cho tới khi M06-08 hoàn thành (release gate — GAP-05; hai mã `403 LAST_SUPER_ADMIN*` chưa có hiệu lực). Quy tắc chặn: (b) gỡ role khỏi tài khoản Super Admin đang hoạt động cuối cùng → `403 LAST_SUPER_ADMIN` (đếm active-only theo G-02 A); (d) PUT ngoại lệ chỉ chặn khi thay đổi làm giảm effective permissions của tài khoản Super Admin cuối cùng (G-03(d) — cùng ngôn ngữ với AC-05; deny mới trên quyền đang hiệu lực là một trường hợp cụ thể của sự giảm này) — deny vô nghĩa / thay đổi không làm giảm hiệu lực → cho qua (xem mục Bảo vệ Super Admin cuối cùng dưới đây).
**GET /api/v1/audit-logs** (Admin, `audit.view`) — nhật ký audit: query `actorId?`, `entityType?` (`ROLE` | `ORDER` | `FITMENT` | `PRODUCT` | `CATEGORY` | `BRAND` | `MAKE` | `VEHICLE` | `ARTICLE` | `USER` | `users`), `entityId?`, `action?` (khớp chính xác), `from?`, `to?` (ISO 8601 có timezone), phân trang; response `{ id, actorId, actorUsername, action, entityType, entityId, before, after, createdAt }` (FR-084, FR-066, FR-033); sắp xếp `createdAt` DESC, tie-breaker `id` DESC; `entityType=users` trả 4 sự kiện auth (D-09), khác với `USER`; `actorUsername` lấy từ JOIN bảng `users` (fallback an toàn nếu dữ liệu không hợp lệ, không đổi `actorId` gốc). Errors: không token → `401`; thiếu `audit.view` → `403`; query sai định dạng → `400 VALIDATION_ERROR`; vượt rate limit `adminAuthed` (300/min/tài khoản) → `429 RATE_LIMITED` + header `Retry-After`; DB/Redis lỗi → `503 SERVICE_UNAVAILABLE` + header `Retry-After` (giây, mặc định 5) fail-closed. Không ghi audit cho thao tác đọc. Múi giờ: API nhận ISO 8601 có timezone, backend lưu và so sánh theo thời điểm UTC, UI hiển thị Asia/Ho_Chi_Minh; chuỗi datetime thiếu timezone không được diễn giải ngầm là UTC (FIX-03, M06-07 Step 1). `entityType=MAKE` (M04-01, B-02): lọc 3 action `make.created`/`make.updated`/`make.deleted` của hãng xe; giá trị `MAKE` được thêm vào enum `listAuditLogs` trong OpenAPI và whitelist DTO ở Pha 1 (trước M04-01, `entityType=MAKE` trả `400` vì whitelist chỉ có 10 giá trị).

**Bảo vệ Super Admin cuối cùng — guard Last-Super-Admin (M06-08, FR-085/BR-007)** — quy tắc đã quyết ở Stage 1 (ChatGPT 01/12/2026 ~13:52, Revision 01; G-03(d) + AC-07A sửa ở Revision 02, 01/12/2026 ~14:09; isolation chốt tường minh ở Revision 03, 01/12/2026 ~14:16; Stage 1 ACCEPTED 01/12/2026 ~14:19). Triển khai ở M06-08 Step 2; tới khi M06-08 DONE, hai mã `403 LAST_SUPER_ADMIN*` chưa được code nào sinh ra (release gate M06-02 GAP-02 / M06-04 GAP-05 vẫn đóng).
- **Định nghĩa (G-01 B, FIX-01):** Super Admin được xác định bằng cột cờ `Role.isSuperAdmin` — đây là định danh duy nhất. Không bao giờ xác định bằng tên role ("Super Admin" hay bất kỳ tên nào) và không bao giờ bằng tập permission (`roles.update` + `users.update` hay bất kỳ tập quyền nào). Tối đa một role mang cờ `true` — partial unique index `ON "roles" ("is_super_admin") WHERE "is_super_admin" = true`; migration mặc định mọi role hiện có là `false`, **KHÔNG backfill theo tên** (không tự động đánh dấu một role theo tên). API role CRUD (`POST/PATCH /roles`) không cho client đặt/đổi cờ; chỉ luồng bootstrap M06-01 mới được đặt cờ (hợp đồng tích hợp — xem M06-08.md §9). Không seed role/account.
- **Điều kiện đếm (G-02 A):** chỉ đếm tài khoản **đang hoạt động** (`isActive = true`) mang role Super Admin. Tài khoản không hoạt động không được đếm — cố ý khác với `409 ROLE_HAS_USERS`, đếm mọi tài khoản có bản ghi `UserRole` kể cả không hoạt động (M06-02 GAP-03); hai lần đếm phục vụ hai mục đích khác nhau.
- **Quy tắc chặn (G-03):** (a) PUT matrix chỉ bị chặn khi làm mất ≥1 permission đang gán trên role `isSuperAdmin = true` — bảo vệ role, áp dụng nhất quán ngay cả khi nhiều tài khoản Super Admin đang hoạt động cùng mang role đó; (b) gỡ role Super Admin khỏi tài khoản Super Admin đang hoạt động cuối cùng → `403 LAST_SUPER_ADMIN`; (c) xóa role Super Admin cuối cùng → `403 LAST_SUPER_ADMIN_ROLE`, kiểm tra **trước** `409 ROLE_HAS_USERS` (G-04 A — hướng dẫn sửa của 409 là ngõ cụt vì chuyển tài khoản đi cũng là thao tác (b) bị chặn); (d) PUT ngoại lệ chỉ bị chặn khi thay đổi làm giảm effective permissions của tài khoản Super Admin cuối cùng (so sánh quyền hiệu lực trước–sau — cùng ngôn ngữ với AC-05; deny mới trên một permission đang có hiệu lực là một trường hợp cụ thể của sự giảm này, không phải định nghĩa của nó). **Không bao giờ chặn thay đổi không làm mất quyền hiệu lực** — PUT no-op, thêm quyền, deny vô nghĩa (deny trên quyền vốn không hiệu lực) đều cho qua. (e) Tự sửa quyền của chính mình theo (a)–(d) khi mình là Super Admin cuối cùng → chặn như thường (xác nhận UI không thay thế việc chặn — RB-10).
- **Thao tác bị chặn không ghi audit row (G-06 A):** nhất quán với mọi tiền lệ từ chối (400/404/409). Thao tác vượt qua guard ghi audit bình thường bằng action sẵn có.
- **Hook point cho 2 thao tác chưa có endpoint (G-05 A):** xóa tài khoản và vô hiệu hóa tài khoản (2 trong 3 thao tác Henry chốt 01/12/2026) **chưa có endpoint** — thuộc M06-01. Khi M06-01 tạo endpoint, endpoint phải gọi hàm kiểm tra dùng chung của M06-08 trong cùng transaction, trước mọi ghi, với cùng thứ tự khóa và điều kiện đếm ở trên. Tới lúc đó, khối chặn cho 2 thao tác này chưa có hiệu lực — không được tuyên bố đã chặn xóa/vô hiệu hóa tài khoản khi chưa có endpoint.
- **Khóa chung + protocol (FIX-02, FIX-REV02-02, FIX-REV03-01):** khóa row role Super Admin làm điểm serialize chung cho mọi thao tác liên quan — gồm cả `assignUserRole` (gán role Super Admin tham gia cùng khóa row role trước khi tạo row `UserRole`; gán không bị chặn, chỉ serialize) và endpoint đổi `isActive` tương lai; role thường giữ hành vi hiện tại. Thứ tự khóa duy nhất: khóa row role **TRƯỚC**, rồi mới khóa row user (nếu cần) — không bao giờ khóa ngược chiều (tránh deadlock). Mọi phép đọc dùng để quyết định (đếm, ma trận hiện tại, quyền hiệu lực hiện tại, cờ, sự tồn tại của gán) đều phát **sau** khi đã lấy đủ khóa; không đếm bằng cache, không dùng snapshot lấy trước khóa. Isolation: READ COMMITTED — chốt tường minh bằng `{ isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }` cho cả 5 transaction tham gia protocol (`replaceRolePermissions`, `replaceUserPermissions`, `assignUserRole`, `removeUserRole`, `deleteRole`); không dùng REPEATABLE READ (snapshot cũ) hay SERIALIZABLE (abort `40001`).
- **Race gán-vs-gỡ (AC-07A, FIX-REV02-01):** bất biến phải giữ — không có committed state nào có 0 Super Admin đang hoạt động do race gán-vs-gỡ; hai kết quả cuối hợp lệ tùy thứ tự lấy khóa (chỉ B còn lại, hoặc A+B cùng còn); **không** yêu cầu đếm cuối luôn = 1. Race gỡ–gỡ (AC-07): đúng một request 204, một request 403, đếm cuối = 1.
- **OpenAPI:** giữ nguyên prose (G-08 A) — không đặt tên hai mã lỗi trong mô tả 403; trường `error` trong body là discriminator. Hai mã đã có trong Error Catalog §3 (message nguyên văn) từ M01-03.

**GET /api/v1/admin/dashboard/summary** (Admin, `dashboard.view`) — tổng quan: response `{ pendingOrders, todayOrders, publishedProducts, draftProducts, publishedArticles, ordersByStatus: { PENDING: n, ... } }` — **chỉ số liệu thật** từ hệ thống (BR-013, FR-075); chưa có dữ liệu → số 0 thật kèm `empty: true` (không hiển thị số mẫu); hiển thị theo quyền: tài khoản không có `orders.view` thì `pendingOrders` bị ẩn (trả `null` + `hiddenByPermission: true`) — FR-077. Đây là 1 trong 2 ngoại lệ aggregate được phép (xem mục 3).
**GET /api/v1/redirects** (Admin, `redirects.view`) / **POST /api/v1/redirects** (Admin, `redirects.create`) / **DELETE /api/v1/redirects/{redirectId}** (Admin, `redirects.delete`) — quản lý redirect 301: `{ entityType, entityId?, oldSlug, newSlug }`; UNIQUE(entity_type, old_slug) → trùng `409 REDIRECT_DUPLICATE`. FR-018.

### 11.7 Xác thực admin — đặc tả chi tiết (FR-090, FR-091)

**POST /api/v1/auth/admin/login** — Request: `{ username (bắt buộc — chỉ username, không có cột email), password (bắt buộc, 8–128 ký tự) }`. Response `200` (envelope `{ data: ... }` theo INT-007): `{ accessToken, refreshToken, tokenType: "Bearer", expiresIn: 900 (giây — access token 15 phút), admin: { id, username, roles: [...] } }`. Sai tài khoản/mật khẩu → `401 INVALID_CREDENTIALS` (message chung, không lộ tài khoản có tồn tại — FR-090; username không tồn tại vẫn chạy verify Argon2id với dummy hash để thời gian phản hồi không lộ tài khoản có tồn tại). Sai liên tiếp 5 lần → `423 ACCOUNT_LOCKED` + `retryAfter` (900 giây — khóa 15 phút; đăng nhập đúng khi đang khóa vẫn `423`; hết thời gian khóa → đăng nhập lại được; đăng nhập đúng reset `failedLoginAttempts` về 0). Rate limit riêng: 5 lần/phút/IP + 10 lần/phút/tài khoản (xem mục 16).
**POST /api/v1/auth/admin/refresh** — Header bắt buộc `Idempotency-Key: <uuid>` (một key cho mỗi thao tác refresh; retry cùng thao tác dùng cùng key; thiếu header hoặc key không phải UUID → `400 VALIDATION_ERROR`, details field `Idempotency-Key`). Request: `{ refreshToken (bắt buộc) }`. Response `200` (envelope `{ data: ... }`): access token mới + refresh token mới (xoay vòng); refresh token cũ bị thu hồi (`revoked_reason = ROTATED`, `replaced_by_session_id` = id session mới). Cùng token + cùng key → trả lại response đã lưu của thao tác đó (không rotation thêm, không revoke-all); nếu envelope response đã hết TTL (10 giây) → `503 SERVICE_UNAVAILABLE` (response đã phát hành nhưng không khôi phục được — không phải replay). Cùng token + key khác → replay: thu hồi toàn bộ session của tài khoản + `401 TOKEN_REUSE_DETECTED`. Refresh token hết hạn, hoặc đã thu hồi vì `LOGOUT`/`LOGOUT_ALL`/`ADMIN_REVOKED` → `401 INVALID_REFRESH_TOKEN`; đã thu hồi vì `REUSE_DETECTED` → `401 TOKEN_REUSE_DETECTED`. Rate limit riêng: 30 lần/phút/IP + 10 lần/phút/tài khoản (xem mục 16).
**POST /api/v1/auth/admin/logout** — Header `Authorization: Bearer <access_token>` + body `{ refreshToken? }`; response `204`. Có `refreshToken` → chỉ thu hồi đúng session đó (`revoked_reason = LOGOUT`) + blacklist access token hiện tại; không có `refreshToken` → thu hồi toàn bộ session của tài khoản (`revoked_reason = LOGOUT_ALL`) + blacklist access token hiện tại. Access token bị blacklist tới khi hết hạn; mọi access token thuộc session đã logout đều hết hiệu lực (guard kiểm tra `sid` trỏ tới session đã thu hồi → `401 UNAUTHENTICATED`). Sau logout, refresh token cũ → `401 INVALID_REFRESH_TOKEN`. Redis lỗi khi kiểm tra blacklist → fail-closed `503 SERVICE_UNAVAILABLE` (token đã thu hồi không "sống lại" khi Redis lỗi).
**GET /api/v1/auth/admin/me** — Header `Authorization`; response `200`: `{ id, username, roles: [{ id, name }], permissions: ["products.view", ...] }` (danh sách permission đã gộp vai trò + ngoại lệ — dùng để frontend ẩn/hiện nút, FR-081).

## 12. Xử lý lỗi (Error handling)

- **Định dạng thống nhất (INT-007):** mọi lỗi trả `{ statusCode, message, error }`; lỗi validation thêm `details: [{ field, code, message }]`. Chi tiết từng lỗi (HTTP status, error code, ý nghĩa, ví dụ) xem `docs/api/API_ERROR_CATALOG.md` — tài liệu này chỉ ghi quy tắc chung.
- **Nhóm lỗi và HTTP status:**

| Nhóm | HTTP status | Ví dụ error code | Khi nào dùng |
| --- | --- | --- | --- |
| Validation | 400 | `VALIDATION_ERROR` | Input sai định dạng, thiếu trường bắt buộc, vi phạm ràng buộc nghiệp vụ kiểm tra được ngay |
| Authentication | 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED`, `INVALID_REFRESH_TOKEN` | Thiếu/sai/hết hạn token; sai tài khoản/mật khẩu |
| Authorization | 403 | `FORBIDDEN`, `LAST_SUPER_ADMIN` | Đã đăng nhập nhưng không có permission; thao tác bị chặn theo BR-007 |
| Not found | 404 | `PRODUCT_NOT_FOUND`, `ORDER_NOT_FOUND`, `CATEGORY_NOT_FOUND` | Resource không tồn tại (hoặc bị ẩn ở public — coi như không tồn tại) |
| Conflict / duplicate | 409 | `SKU_DUPLICATE`, `FITMENT_DUPLICATE`, `INVALID_STATUS_TRANSITION`, `ORDER_CANCELLED`, `CATEGORY_HAS_PRODUCTS`, `CATEGORY_HAS_CHILDREN`, `ROLE_HAS_USERS`, `CART_CHANGED` | Trùng unique, chuyển trạng thái sai thứ tự, thao tác trên đơn đã hủy/giao |
| Precondition failed | 412 | `PRECONDITION_FAILED` | Header `If-Match` (etag) không khớp — dữ liệu đã bị sửa bởi người khác (mục 15) |
| Business rule violation | 422 | `PAYMENT_NOT_CONFIRMED`, `PRODUCT_UNAVAILABLE` | Vi phạm quy tắc nghiệp vụ không thuộc 4 nhóm trên (dùng 422, không dùng 400, để phân biệt lỗi validation input với lỗi quy tắc nghiệp vụ) |
| Locked | 423 | `ACCOUNT_LOCKED` | Tài khoản admin bị khóa tạm sau nhiều lần đăng nhập sai (kèm `retryAfter`) |
| Rate limit | 429 | `RATE_LIMITED` | Vượt giới hạn tần suất (kèm header `Retry-After`) |
| Payload / media | 413 / 415 | `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE` | Body quá 1 MB; sai Content-Type |
| Internal server error | 500 | `INTERNAL_ERROR` | Lỗi server không lường trước — message chung, không lộ chi tiết nội bộ; ghi log đầy đủ server-side |
| Service unavailable | 503 | `SERVICE_UNAVAILABLE` | Dependency (DB/Redis/Meilisearch) lỗi tạm thời — kèm `Retry-After` khi biết thời gian khôi phục |

- **Quy tắc message:** tiếng Việt thân thiện; không lộ stack trace, câu SQL, tên bảng/cột, secret; không phân biệt "tài khoản không tồn tại" với "sai mật khẩu" (FR-090); không phân biệt "mã đơn sai" với "đơn không tồn tại" (FR-058).
- **404 vs 400 cho `{id}` sai định dạng:** UUID sai định dạng → `400 VALIDATION_ERROR`; UUID đúng định dạng nhưng không tồn tại → `404` (xem mục 9).
- **Mã chi tiết trong `details[]` không phải mã lỗi top-level:** `UNKNOWN_PERMISSION` / `DUPLICATE_PERMISSION` (PUT ngoại lệ theo tài khoản — M06-04) chỉ xuất hiện trong `details[]` của lỗi `400 VALIDATION_ERROR` (`{ field: "permissions[i].action", code: ... }`); trường `error` ở tầng HTTP luôn là `VALIDATION_ERROR` (tiền lệ `roles.e2e-spec.ts` — test assert mã trong `details[]`, không assert `body.error` bằng hai mã đó). Tương tự, các mã detail `REQUIRED` / `INVALID_TYPE` / `INVALID_FORMAT` / `ISARRAY` / `ISBOOLEAN` chỉ tồn tại trong `details[]`.
- **Lỗi từ dependency:** Meilisearch lỗi → `/search` và `/search/suggest` trả `503 SERVICE_UNAVAILABLE` (Q-02 — không fallback sang LIKE query trên PostgreSQL — tránh trả kết quả sai thứ tự ưu tiên ADR-010); Redis lỗi → website vẫn chạy, cache miss (NFR-004 — fallback, không lỗi 500); S3/R2 lỗi khi upload ảnh → `503` kèm message rõ.
- **Error code ổn định:** error code không đổi giữa các phiên bản minor; thêm error code mới thì ghi vào Error Catalog và CHANGELOG của API (xem mục 24).

## 13. Phân trang, lọc, sắp xếp

- **Phân trang (INT-007):** query `?page=<số trang, bắt đầu từ 1>&limit=<số item/trang>`; mặc định `page=1`, `limit=20`; `limit` tối đa 100 (vượt quá → clamp về 100, không lỗi); `page` vượt `totalPages` → trả `data: []` + `meta` đúng (không lỗi 404). Response danh sách luôn có `meta: { page, limit, total, totalPages }`.
- **Sắp xếp (INT-007):** query `?sort=<field>&order=asc|desc` hoặc `sort` dạng enum gộp (`newest`, `price_asc`, `price_desc`, `name_asc` — theo từng endpoint, xem mục 11); giá trị ngoài danh sách cho phép → `400 VALIDATION_ERROR`. Sắp xếp mặc định: danh sách sản phẩm `newest` (mới nhất trước); danh sách đơn `created_desc`; danh sách bài viết `newest`.
- **Lọc:** query param theo từng endpoint (xem mục 11); lọc kết hợp được nhiều điều kiện cùng lúc (AND — FR-008); giá trị lọc không hợp lệ (enum sai, khoảng giá ngược) → `400`.
- **Tìm kiếm trong danh sách:** param `q` ở `GET /products` chỉ tìm theo tên (đơn giản); tìm kiếm đầy đủ (mã + tên + thương hiệu, thứ tự ưu tiên ADR-010) dùng `GET /search` (xem mục 14).
- **Ổn định phân trang:** sắp xếp phải có tie-breaker ổn định (thêm `id` làm khóa phụ) để 2 trang liên tiếp không trùng/lặp item (FR-009).
- **Ngoại lệ — cây danh mục (GAP-07 A, M03-02 Step 1):** `GET /api/v1/categories` trả `{ data: [CategoryTree] }` **không có `meta`** — cây không phân trang theo thiết kế (toàn bộ cây trả trong một response). Thứ tự anh em trong cây: `displayOrder` ASC → `name` ASC → `id` ASC (tie-breaker ổn định theo quy tắc trên).
- **Ngoại lệ — danh sách hãng xe public (M04-01 Pha 0):** `GET /api/v1/vehicles/makes` trả `{ data: [VehicleMake] }` **không có `meta`** — public list không phân trang theo contract (§11.5: số hãng xe nhỏ; thêm phân trang khi vượt 100 hãng). Admin list `GET /api/v1/admin/vehicles/makes` thì CÓ phân trang + `meta` theo quy tắc chung ở trên.

## 14. Tìm kiếm (Search — Meilisearch, ADR-003/ADR-010)

- **Engine:** Meilisearch (INT-004); backend đồng bộ dữ liệu sang Meilisearch qua BullMQ khi sản phẩm/danh mục/thương hiệu thay đổi; API tìm kiếm đọc từ Meilisearch.
- **Thứ tự ưu tiên (BR-002; Q-03):** SKU chính xác → OEM chính xác → mã nhà sản xuất → Part Number chính xác → Alternate Number chính xác → tên/thương hiệu → gần đúng. Cấu hình Meilisearch: trường mã có trọng số cao nhất và **typo tolerance = 0** cho trường mã; trường tên/thương hiệu cho phép typo tolerance giới hạn (1 ký tự cho từ dài). `matchType` của mỗi hit (8 giá trị: `SKU_EXACT` | `OEM_EXACT` | `MPN_EXACT` | `PART_NUMBER_EXACT` | `ALTERNATE_NUMBER_EXACT` | `NAME` | `BRAND` | `FUZZY`) được backend suy ra từ trường khớp tốt nhất theo đúng thứ tự trên — thứ hạng Meilisearch chỉ quyết định thứ tự hiển thị, không quyết định `matchType` (xem chi tiết ở mục 11.5). Xem chi tiết ở mục 11.5 (`GET /search`, `GET /search/suggest`, `GET /identifiers/lookup`) và `docs/architecture/decisions/ADR-010.md`.
- **Cache (Q-04, FR-041):** kết quả tìm kiếm cache Redis **TTL 60 giây** (giá trị cố định trong khoảng 60–300s của FR-041); key có version gồm `q` đã chuẩn hóa + filter + sort + page + limit; cập nhật sản phẩm/danh mục/thương hiệu → invalidate toàn bộ module cache `search` sau khi catalog-sync hoàn tất thành công (ADR-006); điểm invalidate dùng chung để M04 nối thêm khi fitment đổi.
- **Không có kết quả:** trả `data: []` + `suggestions` (FR-040), không trả 404.
- **Giới hạn:** `q` tối thiểu 2 ký tự sau trim, tối đa 100 ký tự (`/search`) / 50 ký tự (`/search/suggest`); quá dài → `400`. Tìm kiếm không trả sản phẩm HIDDEN/soft delete.
- **Tìm kiếm theo xe (Q-01 — filter cứng, FR-039):** khi có `vehicleApplicationId`, chỉ trả sản phẩm có fitment khớp chính xác với xe đó — Meilisearch filter theo trường `vehicleApplicationIds` trong index (đồng bộ fitment vào index khi fitment đổi); sản phẩm không có fitment hoặc không khớp bị loại khỏi kết quả. (Độ lệch SRS: FR-039 cũ nói "ưu tiên... xếp trước" — Q-01 chốt filter cứng; SRS không sửa ở Stage 1; xem mục Requirement deviation — FR-039 trong brief M03-08 §11 — MỞ, cần Henry xác nhận trước khi phát hành.)
- **Meilisearch lỗi (Q-02):** `/search` và `/search/suggest` đều trả `503 SERVICE_UNAVAILABLE` + header `Retry-After` (mặc định 5 giây) khi Meilisearch lỗi/timeout; không fallback sang LIKE query trên PostgreSQL.

## 15. Idempotency và concurrency

- **Idempotency-Key (bắt buộc cho thao tác tạo đơn và thao tác tiền):** client gửi header `Idempotency-Key: <uuid>` khi gọi `POST /orders`, `POST /cart/items`, `POST /articles/{id}/seo/generate` (generate lại không tạo dữ liệu mới nhưng tránh gọi AI 2 lần — BR-014). Server lưu kết quả theo key trong 24h; gửi lại cùng key → trả lại đúng response lần đầu (cùng status code và body), không thực hiện lại thao tác. Key khác nhau → thao tác mới. Thiếu key ở `POST /orders` → `400 VALIDATION_ERROR` (bắt buộc vì tạo đơn là thao tác quan trọng nhất); thiếu key ở các endpoint khác → server tự sinh và xử lý như lần gọi đầu (không lỗi).
- **Retry sau `CART_CHANGED`:** giỏ đã đổi nội dung nên request gửi lại (kèm `confirmPriceChange: true`) PHẢI dùng `Idempotency-Key` mới — dùng lại key cũ sẽ trả lại đúng response lỗi 409 đã lưu theo quy tắc idempotency ở trên, không tạo đơn mới.
- **Trùng request tạo đơn:** 2 request tạo đơn từ cùng một giỏ (cùng `cartToken`, key khác nhau) → request thứ hai trả `409 DUPLICATE_ORDER` kèm `orderCode` của đơn đã tạo (không tạo đơn thứ hai, không trừ giỏ 2 lần).
- **Optimistic concurrency (cập nhật đồng thời):** `PATCH` các resource chính (products, orders status, roles permissions) hỗ trợ header `If-Match: <etag>` (etag = hash của `updatedAt` + version); etag không khớp → `412 PRECONDITION_FAILED` (client tải lại rồi sửa tiếp). Không bắt buộc ở P0 cho mọi PATCH — bắt buộc cho `PATCH /orders/{id}/status` và `PUT /roles/{id}/permissions` (2 thao tác dễ xung đột nhất); các PATCH khác: last-write-wins và ghi audit log (ghi rõ ai sửa sau).
- **Race khi đổi giá:** giá chốt tại thời điểm tạo đơn (BR-003); 2 admin đổi giá cùng lúc → last-write-wins + audit log; đơn đã tạo không bị ảnh hưởng.

## 16. Rate limiting

- **Giới hạn chung:** 100 request/phút/IP cho endpoint public (GET); 30 request/phút/IP cho endpoint public ghi (POST/PATCH/DELETE không auth). Vượt quá → `429 RATE_LIMITED` + header `Retry-After` (giây) + `X-RateLimit-Limit`/`X-RateLimit-Remaining`/`X-RateLimit-Reset`.
- **Quy ước header (FIX-04, M03-08 Stage 1 Rev 01):** header `Retry-After` bắt buộc trên response `429` và `503`; ba header `X-RateLimit-Limit`/`X-RateLimit-Remaining`/`X-RateLimit-Reset` được trả khi request bị rate-limit (tức trên response `429`) kèm giá trị tương ứng (`X-RateLimit-Reset` là thời điểm Unix, tính bằng giây, khi cửa sổ giới hạn được đặt lại); không bắt buộc ba header rate-limit trên `503` khi request không bị rate-limit. OpenAPI khai báo đúng quy ước này cho từng endpoint (search: 429 kèm cả 4 header, 503 chỉ kèm `Retry-After`); kế hoạch Swagger parity ở Step 2 assert đúng quy ước này.
- **Giới hạn riêng (nghiêm ngặt hơn):**
  - `POST /auth/admin/login`: 5 lần/phút/IP + 10 lần/phút/tài khoản (FR-091).
  - `POST /auth/admin/refresh`: 30 lần/phút/IP + 10 lần/phút/tài khoản (M02-05, D-05 — refresh token là credential nên fail-closed như login).
  - `GET /orders/lookup`: 10 lần/phút/IP + 5 lần/phút/mã đơn (FR-058 — chống dò mã đơn).
  - `GET /identifiers/lookup`: 100 lần/phút/IP — theo giới hạn public GET chung, **fail-closed** (D-03, M03-03 — xem đoạn lưu trữ counter dưới đây; không thêm giới hạn theo mã tra cứu).
  - `GET /search` và `GET /search/suggest`: 60 lần/phút/IP.
  - `POST /contact`: 5 lần/giờ/IP (chống spam form).
  - `POST /orders`: 10 lần/phút/cartToken (chống tạo đơn ồ ạt).
- **Admin đã đăng nhập:** 300 request/phút/tài khoản (cao hơn vì admin thao tác nhiều); vượt quá → `429` như trên.
- **Lưu trữ counter:** Redis (theo ADR-006); Redis lỗi → fail-open cho public GET (rate limit tạm thời tắt); fail-closed cho login/lookup — login và lookup vẫn giới hạn bằng bộ nhớ tạm của backend khi Redis lỗi, để không mở cửa dò mã/tài khoản — **và fail-closed cho contact (`POST /contact`, 5 lần/giờ/IP) + createOrder (`POST /orders`, 10 lần/phút/cartToken): quyết định đã chốt (Henry phê duyệt 27/11/2026, theo đề xuất của ChatGPT ở review M02-02 — FIX-04); hai nhóm này vẫn giới hạn bằng bộ nhớ tạm trong tiến trình khi Redis lỗi để chống spam form và tạo đơn ồ ạt; fallback bộ nhớ chỉ đúng trên một instance, không phải bảo đảm toàn hệ thống**. Fail-closed cho refresh (`POST /auth/admin/refresh`, 30 lần/phút/IP + 10 lần/phút/tài khoản — M02-05, D-05): cùng cơ chế fallback bộ nhớ trong tiến trình. **Fail-closed cho tra cứu mã (`GET /identifiers/lookup`, 100 lần/phút/IP — D-03, M03-03):** cùng cơ chế fallback bộ nhớ trong tiến trình khi Redis lỗi (không thêm giới hạn theo mã tra cứu — API_SPEC chưa chốt ngưỡng riêng). **Fail-open cho tìm kiếm (AC-08, M03-08):** `GET /search` + `GET /search/suggest` (60 lần/phút/IP) fail-open khi Redis lỗi — rate limit tạm thời tắt, request vẫn đi tiếp. Khác biệt có chủ ý so với lookup fail-closed ở trên: tìm kiếm là đọc công khai (không phải tra cứu mã nhạy cảm như lookup); kind `"search"` đã cấu hình `policy: "fail-open"` trong code từ M02-03 (`rate-limit.service.ts:68`).
- **Kiểm tra blacklist access token (M02-05, D-06):** guard xác minh chữ ký + thời hạn JWT trước, sau đó kiểm tra blacklist Redis (SHA-256 của access token) trước khi chấp nhận request; token trong blacklist → `401 UNAUTHENTICATED`; Redis lỗi khi kiểm tra blacklist → fail-closed `503 SERVICE_UNAVAILABLE` + `Retry-After` (không bỏ qua blacklist rồi chấp nhận token đã logout).

## 17. Bảo mật (Security — tóm tắt; chi tiết xem API_SECURITY.md)

- **Security headers:** mọi response kèm `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy` (cho `/api/docs`), `Referrer-Policy: no-referrer`. Chi tiết xem `docs/api/API_SECURITY.md`.
- **Input sanitization:** mọi input chuỗi được sanitize/escape (NFR-007); chống SQL Injection (parameterized query qua Prisma — M02), XSS (escape output, không trả HTML thô từ input người dùng), CSRF (SameSite cookie + CSRF token cho thao tác admin qua cookie — M02 chốt cơ chế).
- **Không lộ thông tin nhạy cảm:** response không chứa mật khẩu/hash/token/secret (NFR-006); tra cứu đơn công khai không lộ SĐT đầy đủ, địa chỉ chi tiết, đơn của người khác (FR-058); lỗi không lộ stack trace/SQL (mục 12).
- **Không lưu thông tin thẻ thanh toán** (NFR-019 — P0 chỉ COD/chuyển khoản, không có trường thẻ nào trong API).
- **Secret:** không commit secret/API key (NFR-008 — chỉ commit `.env.example`); API key Meilisearch/S3 chỉ ở biến môi trường server-side, không bao giờ trả cho client.
- **Audit:** mọi thay đổi quyền, trạng thái đơn, fitment đều ghi audit log (mục 18).
- **CORS:** chỉ cho phép origin của frontend/admin (cấu hình theo môi trường, D-01); không dùng `*` cho endpoint có auth.

## 18. Logging và audit

- **Audit log (ghi vào database, xem được qua `GET /audit-logs`):** mọi thay đổi quyền (FR-084), thay đổi trạng thái đơn (FR-066), thay đổi fitment (FR-033), thay đổi thông tin giao hàng (FR-065), tạo/sửa/xóa sản phẩm/danh mục/thương hiệu/xe (M02 mở rộng audit cho các thao tác này — ghi chú: ERD M01-02 chỉ có `fitment_change_logs` riêng; audit log chung do M02 thiết kế bảng). (M03-02 Step 1, theo GAP-08 A đã quyết: audit ghi thêm 6 action `category.created` / `category.updated` / `category.deleted` / `brand.created` / `brand.updated` / `brand.deleted` với `entityType` `CATEGORY` / `BRAND`, ghi cùng transaction với mutation — triển khai ở Step 2; `GET /audit-logs?entityType=CATEGORY|BRAND` đã chấp nhận từ M06-07.) (M03-03 Stage 1, theo D-04 đã quyết: audit ghi thêm 2 action `product.identifier_added` / `product.identifier_removed` với `entityType` `PRODUCT`, ghi cùng transaction với thao tác thêm/xóa identifier — triển khai ở Step 2, kèm mở rộng hẹp catalog action của helper (GAP-11); `GET /audit-logs?action=product.identifier_added|product.identifier_removed` khớp chính xác, read path không cần đổi.) Mỗi bản ghi: `actorId` (admin), `action`, `entityType`, `entityId`, `before`, `after` (JSON), `createdAt`. (M06-07 G-05 A Step 1: `ipAddress?` đã xóa khỏi đặc tả này — không thu thập IP, không có cột tương ứng trong schema.)
- **Application log (server-side, không qua API):** mọi request lỗi 5xx ghi log đầy đủ (request id, path, admin/user id nếu có, lỗi); request thành công ghi log ở mức info tóm tắt (không ghi body chứa thông tin cá nhân — SĐT, địa chỉ — vào log thường; khi cần debug thì log đã che).
- **Request id:** mọi response kèm header `X-Request-Id` (UUID) để truy vết log; client gửi lại `X-Request-Id` khi báo lỗi.
**Quy tắc chung:** không endpoint nào trong tài liệu này đưa phương án giả định (PROVISIONAL) vào OpenAPI như contract đã chốt — các endpoint PROVISIONAL trong `openapi.yaml` được đánh dấu `x-status: provisional` và `x-blocked-by: PD-XX/D-XX`; Test 2 kiểm tra không có PD Pending nào bị đánh dấu Approved (mục 23).

- **Không log:** mật khẩu, token, refresh token, SĐT đầy đủ, địa chỉ đầy đủ, nội dung chuyển khoản — các trường này bị che (`***`) nếu xuất hiện trong log.

## 19. Ma trận kịch bản (Scenario matrix — tóm tắt; chi tiết xem API_SCENARIOS.md)

`docs/api/API_SCENARIOS.md` đặc tả đầy đủ tối thiểu 15 kịch bản (Test 3, mục 23). Bảng dưới là ma trận tóm tắt — mỗi kịch bản map tới endpoint, kết quả kỳ vọng và FR liên quan:

| # | Kịch bản | Endpoint | Kết quả kỳ vọng | FR |
| --- | --- | --- | --- | --- |
| S-01 | Tìm phụ tùng theo hãng xe (chọn hãng → dòng → đời → danh sách) | `GET /vehicles/makes`, `/models`, `/generations`, `GET /vehicles/{make}/{model}` | Mỗi cấp chỉ hiện con của cấp cha; danh sách đúng xe | FR-021 → FR-025 |
| S-02 | Tìm phụ tùng theo loại (danh mục) + lọc kết hợp | `GET /categories/{slug}/products` | Kết quả thỏa tất cả điều kiện lọc | FR-007, FR-008 |
| S-03 | Tra cứu OEM chính xác | `GET /identifiers/lookup?type=OEM_NUMBER` | Trả đúng sản phẩm; OEM sai 1 ký tự → không trả như kết quả chính xác | FR-035, FR-036 |
| S-04 | Xem chi tiết + fitment | `GET /products/{id}`, `GET /products/{id}/fitments` | Đủ 4 loại mã có nhãn riêng; đủ danh sách xe | FR-042 → FR-044, FR-028 |
| S-05 | Fitment không tìm thấy (sản phẩm chưa có fitment) | `GET /products/{id}/fitments`, `GET /fitment/check` | `fitmentNotice: NO_FITMENT_INFO`, không đoán xe | FR-031 |
| S-06 | Sản phẩm không còn khả dụng (ẩn/xóa, hết hàng) | `GET /products/{id}`, `POST /cart/items` | Public: 404 thân thiện; giỏ: cảnh báo, checkout chặn | FR-048, FR-057 |
| S-07 | Đặt hàng hợp lệ (COD) | `POST /orders` | `201`, snapshot đúng, mã đơn không đoán được, giỏ xóa | FR-052 → FR-055 |
| S-08 | Đặt hàng không hợp lệ (giỏ trống, thiếu trường, sai phương thức) | `POST /orders` | `400` từng trường; giỏ trống → `400 EMPTY_CART` | FR-052, FR-053, FR-056 |
| S-09 | Đặt hàng trùng (gửi lại cùng Idempotency-Key / cùng giỏ) | `POST /orders` | Trả lại đơn đã tạo, không tạo đơn thứ hai | Mục 15 |
| S-10 | Admin cập nhật sản phẩm (đổi giá) | `PATCH /products/{id}` | Giá mới sau TTL; đơn đã đặt giữ giá cũ | FR-047, BR-003 |
| S-11 | Admin không đủ quyền | `POST /products` bằng tài khoản thiếu `products.create` | `403 FORBIDDEN` dù frontend đã ẩn nút | FR-086, BR-006 |
| S-12 | Thao tác đơn hàng (xác nhận, chuyển trạng thái, hủy) | `PATCH /orders/{id}/status`, `confirm-payment`, `cancel` | Đúng vòng đời; sai thứ tự → `409`; hủy ghi lý do + log | FR-062 → FR-066 |
| S-13 | Tra cứu đơn công khai (mã đúng / mã sai / dò mã) | `GET /orders/lookup` | Mã đúng → trạng thái; mã sai → 404 chung; dò liên tiếp → 429 | FR-058 |
| S-14 | Trường hợp biên từ Pending Decisions (OEM map nhiều sản phẩm; fitment ở mức Model+Year khi chưa có Generation) | `GET /identifiers/lookup`, `GET /vehicle-applications/{id}/products` | Trả đúng nhiều sản phẩm cho 1 OEM (PD-03); fitment Model+Year hoạt động khi Generation null (PD-01) | PD-01, PD-03 |
| S-15 | Phân trang biên (page vượt totalPages; limit > 100) | `GET /products?page=999&limit=500` | `data: []` + meta đúng; limit clamp 100, không lỗi | Mục 13, FR-009 |
| S-16 | Tra cứu chéo khách hàng (khách A tra đơn khách B) | `GET /orders/lookup` | Không có cách nào liệt kê đơn theo SĐT/tên; chỉ tra được khi biết đúng mã đơn | FR-058 |
| S-17 | Ranh giới quyền admin (đổi quyền xong mất quyền ngay) | `PUT /roles/{id}/permissions` rồi gọi API bị bỏ quyền | Mất quyền sau cache invalidate (TTL 300s) + audit log | FR-081, FR-084 |

## 20. Bảng truy vết (Traceability) — API ↔ PRD/SRS ↔ ERD

Mỗi endpoint P0 map tới FR (SRS), BR/INT/NFR liên quan và bảng ERD. P1 chỉ liệt kê catalogue, không map chi tiết.

| Nhóm API | Endpoint (đại diện) | FR (SRS) | BR / INT / NFR | Bảng ERD |
| --- | --- | --- | --- | --- |
| Homepage (ghép từ API có sẵn, không có endpoint riêng) | `GET /categories`, `GET /brands`, `GET /products?sort=newest`, `GET /articles` | FR-001 → FR-006 | NFR-001, NFR-011, NFR-012 | `categories`, `brands`, `products`, articles (M02) |
| Catalogue | `GET /products`, `GET /categories/{slug}/products`, `GET /brands/{slug}/products` | FR-007 → FR-012 | NFR-002, NFR-004, NFR-005 | `products`, `categories`, `brands`, `product_images`, `product_vehicle_fitments` |
| Category & Brand (admin) | `POST/PATCH/DELETE /categories`, `/brands`, `GET /admin/categories`, `GET /admin/brands` | FR-015 → FR-020 | BR-005 | `categories`, `brands`, `url_redirects` |
| Vehicle (admin + public) | `GET /vehicles/**`, `POST/PATCH/DELETE /vehicles/**`, `POST /vehicles/import`, `GET /vehicles/import/{importId}` | FR-021 → FR-026 | — | `vehicle_makes`, `vehicle_models`, `vehicle_generations`, `vehicle_variants`, `vehicle_applications` |
| Fitment | `GET /products/{id}/fitments`, `GET /fitment/check`, `POST/DELETE /products/{id}/fitments`, `GET /fitments/change-logs`, `POST /fitments/import`, `GET /fitments/import/{importId}` | FR-027 → FR-033 | BR-011 | `product_vehicle_fitments`, `vehicle_applications`, `fitment_change_logs` |
| Search | `GET /search`, `GET /search/suggest`, `GET /identifiers/lookup` | FR-034 → FR-041 | BR-002, NFR-003, INT-004 | `products`, `product_identifiers` (qua Meilisearch) |
| Product Detail | `GET /products/{productId}` | FR-042 → FR-049 | BR-001, BR-012, NFR-009, NFR-010 | `products`, `product_identifiers`, `product_images`, `product_specifications`, `product_vehicle_fitments` |
| Cart / Checkout | `GET/POST/PATCH/DELETE /cart`, `POST /orders` | FR-050 → FR-057 | BR-003, BR-009, D-08 | `orders`, `order_items`, `products` (giỏ: M02) |
| Order lookup (public) | `GET /orders/lookup` | FR-058 | D-09 | `orders`, `order_items` |
| Order Management (admin) | `GET /orders`, `PATCH /orders/{id}/status`, `confirm-payment`, `cancel`, `shipping` | FR-060 → FR-066 | BR-010, PD-08 | `orders`, `order_items` |
| CMS / SEO | `GET /articles`, `POST/PATCH/DELETE /articles`, `seo/generate`, `seo` (PATCH) | FR-067 → FR-074 | BR-004, BR-014, D-04 | articles (M01-05/M02) |
| Admin Dashboard | `GET /admin/dashboard/summary` | FR-075 → FR-078 | BR-013 | `orders`, `products`, articles |
| Dynamic RBAC | `GET/POST/PATCH/DELETE /roles`, `PUT /roles/{id}/permissions`, `/users/{id}/roles`, `/users/{id}/permissions`, `GET /audit-logs` | FR-080 → FR-086 | BR-006, BR-007, BR-008, NFR-007 | roles/permissions/users/audit (M01-05/M02) |
| Liên hệ | `POST /contact` | FR-088, FR-089 | — | contact (M01-04/M05) |
| Auth admin | `POST /auth/admin/login`, `refresh`, `logout`, `GET /auth/admin/me` | FR-090, FR-091 | NFR-006 | users (M02) |
| Redirect | `GET/POST/DELETE /redirects` | FR-018 | BR-005 | `url_redirects` |
| P1 — Customer | `POST /auth/customer/register`, `POST /auth/customer/login`, `GET /account/orders` (catalogue — xem mục 22) | FR-093, FR-094 | — | customers (P1) |
| P1 — Inventory | `PATCH /products/{id}/inventory` (catalogue — xem mục 22) | (AC-19 — chưa có FR riêng) | BR-012 | inventory (P1, M05) |
| P1 — Promotion/Wholesale/Analytics | xem mục 22 | FR-059, FR-079 | — | promotion/wholesale/analytics (P1) |

**Bao phủ FR P0:** mọi FR P0 (FR-001 → FR-092, trừ FR-013/FR-014 là P1) đều có ít nhất một endpoint map tới — kiểm chứng bằng script Test 2 (mục 23): script đối chiếu danh sách FR trong SRS với bảng truy vết này và báo FR P0 nào chưa được map.

## 21. Pending Decisions — ảnh hưởng tới API

### 21.1 Quyết định nghiệp vụ PRD (D-01 → D-09) — chủ sở hữu Henry

| # | Quyết định | Ảnh hưởng tới API |
| --- | --- | --- |
| D-01 | Tên miền chính thức | Base URL production; không hard-code domain (mục 4); không ảnh hưởng contract |
| D-02 | Nguồn dữ liệu phụ tùng | Không ảnh hưởng contract API (chỉ ảnh hưởng dữ liệu thật ở M03) |
| D-03 | Nguồn dữ liệu fitment | Không ảnh hưởng contract API (chỉ ảnh hưởng dữ liệu thật ở M04) |
| D-04 | Nhà cung cấp AI cho AI SEO + ngân sách | `POST /articles/{id}/seo/generate` — Lớp 2 BLOCKED_BY_D-04 (mục 11.6); Lớp 1 vẫn chạy |
| D-05 | Backend hosting (Railway/Render/VPS) | Không ảnh hưởng contract; ảnh hưởng deploy M02 |
| D-06 | Nhà cung cấp S3/R2 | URL ảnh tuyệt đối theo cấu hình (INT-005); không ảnh hưởng contract |
| D-07 | Font (Inter tự host hay font hệ thống) | Không ảnh hưởng API |
| D-08 | Quy trình checkout chi tiết | `POST /orders` — BLOCKED_BY_D-08 ở mức trường bắt buộc chi tiết (mục 11.3); khung tối thiểu đã chốt |
| D-09 | Phương thức xác minh bổ sung khi tra cứu đơn công khai | `GET /orders/lookup` — BLOCKED_BY_D-09 ở mức xác minh bổ sung (mục 11.3); hiện tại chỉ mã đơn + rate limit |

### 21.2 Quyết định thiết kế ERD (PD-01 → PD-09) — chủ sở hữu Henry

| # | Quyết định | Ảnh hưởng tới API | Thiết kế dự kiến trong tài liệu này (PROVISIONAL) |
| --- | --- | --- | --- |
| PD-01 | Mức chi tiết fitment tối thiểu khi nhập dữ liệu thật | `GET /vehicles/{make}/{model}`, `GET /vehicle-applications/{id}/products`, `GET /fitment/check` | Khuyến nghị: tối thiểu Model+Year; API chấp nhận Generation/Variant null (đã thiết kế như vậy); nếu Henry chốt mức cao hơn, endpoint lọc theo generation/variant đã có sẵn |
| PD-02 | Một hay nhiều SKU nội bộ cho một sản phẩm | `POST /products`, `GET /identifiers/lookup?type=SKU` | Đã quyết 26/11/2026: một SKU (hiện tại: `products.sku` UNIQUE, không `product_variants`). M03-03 Stage 1 (D-01): SKU lưu dạng chuẩn hóa — chuẩn hóa tại service bằng `normalizeSearchCode` dùng chung; `type=SKU` tra `products.sku` (tối đa 1 sản phẩm); preflight collision bắt buộc trước khi hoàn tất chuẩn hóa SKU (FIX-M03-03-01). |
| PD-03 | Một OEM number map nhiều sản phẩm | `GET /identifiers/lookup?type=OEM_NUMBER` | Đã quyết 26/11/2026: cho phép (một OEM có thể map nhiều sản phẩm — không unique toàn cục cho OEM). M03-03 Stage 1 (D-08): lookup trả array nhiều sản phẩm; MPN trùng chỉ theo cặp `normalizedValue` + `issuingBrandId`, không biến thành unique toàn cục. |
| PD-04 | Manufacturer vs Brand là issuer riêng biệt | `POST /products/{id}/identifiers`, `GET /identifiers/lookup` | Đã quyết 26/11/2026: hai FK riêng (hiện tại: `issuingMakeId` + `issuingBrandId` theo ma trận FIX-01). M03-03 Stage 1: ma trận issuer giữ nguyên; POST identifiers tái dùng cùng validation; marker BLOCKED_BY_PD-04 ở POST identifiers đã gỡ (PD đã quyết). |
| PD-05 | Quy tắc xóa Product/Vehicle/Category có dữ liệu liên quan | `DELETE /products/{id}`, `/categories/{id}`, `/brands/{id}`, `/vehicles/**` | Đã quyết 26/11/2026: RESTRICT + soft delete/hide (chặn xóa khi còn liên quan, trả `409`). Category/Brand (M03-02 Step 1, GAP-01/GAP-02/GAP-12 A): DELETE là P0 với semantics RESTRICT — chặn trên đủ 4 loại tham chiếu, hard delete chỉ sau khi kiểm tra RESTRICT đã qua, không cascade xóa dữ liệu nghiệp vụ, không có body `{ force: true }`. |
| PD-06 | Độ chi tiết năm (1900–2100, chỉ năm không tháng) | `POST /vehicles/generations`, `GET /vehicles/**` | Đã quyết 26/11/2026: năm hợp lệ 1900–2100; P0 chỉ lưu năm, không lưu tháng sản xuất. Giữ khoảng năm generation và năm cụ thể application theo ERD (hiện tại: `yearFrom`/`yearTo` SMALLINT, CHECK 1900–2100). Bằng chứng: `M02_IMPLEMENTATION_DECISIONS.md` §6 (nội dung quyết định) + `M03-02.md:176` + `CHANGELOG.md:150` + `PRODUCT_BACKLOG.md:248` + `PRISMA_MAPPING.md:240` (trạng thái DECIDED). M04-02 Pha 0 (FIX-06 Rev 03): gỡ 4 nhãn provisional generations/variants + sửa 2 ghi chú "PD-06 (PENDING)" lỗi thời ở SITEMAP/WIREFRAMES (ghi nhầm câu hỏi fitment của PD-01 thành PD-06). Câu hỏi fitment tối thiểu thuộc PD-01 (`M01-02.md:169`), vẫn pending. |
| PD-07 | Trường thông số kỹ thuật có cấu trúc hay key/value | `GET /products/{id}` (specifications), lọc theo thông số (P1) | Khuyến nghị: key/value đủ cho P1 (hiện tại: `specifications: [{ specKey, specValue }]`); nếu chốt trường có cấu trúc, response specifications đổi dạng — contract sẽ sửa ở milestone P1 |
| PD-08 | Vòng đời trạng thái đơn (tên trạng thái cuối) | `PATCH /orders/{id}/status`, `GET /orders`, `GET /admin/dashboard/summary` | Khung P0 đã chốt (PENDING → CONFIRMED → SHIPPING → COMPLETED + CANCELLED/REFUNDED); tên cuối do M05 chốt — endpoint đã thiết kế để đổi enum mà không đổi path |
| PD-09 | Trường nguồn/xác minh fitment (`source`, `verification_status`) | `POST /products/{id}/fitments`, `GET /products/{id}/fitments` | Khuyến nghị: không có ở P0 (hiện tại: không có 2 field này trong request/response); nếu chốt thêm, thêm field không bắt buộc vào 2 endpoint trên |

**Quy tắc chung:** không endpoint nào trong tài liệu này đưa phương án giả định (PROVISIONAL) vào OpenAPI như contract đã chốt — các endpoint PROVISIONAL trong `openapi.yaml` được đánh dấu `x-status: provisional` và `x-blocked-by: PD-XX/D-XX`; Test 2 kiểm tra không có PD Pending nào bị đánh dấu Approved (mục 23).

## 22. Mở rộng P1/P2 (không phải contract P0)

Các endpoint dưới đây chỉ ở mức catalogue (path + mục đích + FR mapping) để thiết kế P0 không chặn đường mở rộng (NFR-020). Full schema (request/response/validation/errors) thuộc milestone của module đó; không triển khai ở bản đầu.

### 22.1 P1 — Customer (FR-093, FR-094)

| Method + Path | Mục đích | FR |
| --- | --- | --- |
| `POST /api/v1/auth/customer/register` | Khách đăng ký tài khoản | FR-093 |
| `POST /api/v1/auth/customer/login` | Khách đăng nhập (JWT riêng, phân biệt với admin) | FR-093 |
| `POST /api/v1/auth/customer/logout` | Khách đăng xuất | FR-093 |
| `GET /api/v1/account` | Thông tin tài khoản khách + địa chỉ đã lưu | FR-093 |
| `GET /api/v1/account/addresses` | Danh sách địa chỉ giao hàng đã lưu | FR-093 |
| `POST /api/v1/account/addresses` | Thêm địa chỉ giao hàng | FR-093 |
| `GET /api/v1/account/orders` | Danh sách đơn của tài khoản đó (chỉ đơn của mình) | FR-094 |
| `GET /api/v1/account/orders/{orderId}` | Chi tiết một đơn của tài khoản đó | FR-094 |

### 22.2 P1 — Inventory, Promotion, Wholesale, Analytics, tích hợp (FR-059, FR-079, FR-013/FR-014, AC-19)

| Method + Path | Mục đích | FR |
| --- | --- | --- |
| `PATCH /api/v1/products/{productId}/inventory` | Cập nhật số lượng tồn kho (P1 — không có trường số lượng ở P0, BR-012) | AC-19 |
| `GET /api/v1/products?spec_<key>=<value>` | Lọc theo thông số kỹ thuật (P1) | FR-013 |
| `PUT /api/v1/categories/{slug}/products/order` | Admin đổi thứ tự hiển thị sản phẩm trong danh mục (P1) | FR-014 |
| `POST /api/v1/orders` (mở rộng) | Thêm phương thức VNPay/MoMo, mã giảm giá (P1 — không đổi path, thêm `paymentMethod` enum + `promoCode`) | FR-059 |
| `GET /api/v1/admin/analytics/revenue` | Biểu đồ doanh thu theo khoảng thời gian (P1) | FR-079 |
| `GET /api/v1/admin/analytics/best-sellers` | Sản phẩm bán chạy (P1) | FR-079 |
| `POST /api/v1/webhooks/payment/{provider}` | Webhook thanh toán VNPay/MoMo (P1 — INT-006) | FR-059, INT-006 |
| `POST /api/v1/webhooks/shipping/{provider}` | Webhook vận chuyển GHN/GHTK/Viettel Post (P1 — INT-006) | INT-006 |

### 22.3 P2 — Warranty, ERP (tương lai)

- Warranty: `GET /api/v1/products/{id}/warranty`, `POST /api/v1/warranty-claims` — chỉ ghi hướng mở rộng, không đặc tả.
- ERP: đồng bộ sản phẩm/đơn/tồn kho qua API riêng (`/api/v1/erp/...`) — chỉ ghi hướng mở rộng, không đặc tả.
- Không biến tính năng P2 thành yêu cầu bắt buộc P1 (cảnh báo brief M01-03).

## 23. Kiểm thử và xác minh (Test plan — thực hiện trước khi báo cáo)

Tài liệu này là tài liệu thiết kế — kiểm thử ở đây là kiểm thử **thiết kế/hợp đồng API**, không phải backend thật (chưa có backend). 5 test theo brief M01-03:

| Test | Cách làm | Pass khi |
| --- | --- | --- |
| Test 1 — OpenAPI validation | `npx @redocly/cli lint docs/api/openapi.yaml` (ghi rõ phiên bản) + parse bằng Python `yaml.safe_load` (kiểm tra OpenAPI 3.1.x, `$ref` hợp lệ, operationId duy nhất, schema đầy đủ, security schemes, HTTP status code hợp lệ) | Lint exit 0, không lỗi parse, không `$ref` gãy, operationId duy nhất |
| Test 2 — Cross-document consistency | Script Python `/tmp/m0103_check.py`: (a) mọi endpoint trong API_SPEC §10 có trong `openapi.yaml` và ngược lại; (b) mọi schema trong OpenAPI có field khớp Data Dictionary (tên bảng/cột tồn tại trong ERD); (c) mọi Requirement ID (FR/BR/INT/NFR) trong bảng truy vết mục 20 tồn tại trong PRD/SRS; (d) không endpoint nào tham chiếu entity không tồn tại trong ERD; (e) không PD Pending nào bị đánh dấu Approved (kiểm tra chuỗi `BLOCKED_BY_PD`/`PROVISIONAL` còn nguyên); (f) không có dữ liệu thật bị tự tạo (quét ví dụ: mọi ví dụ đều ghi "ví dụ minh họa" hoặc dùng giá trị rõ ràng là giả); (g) mọi FR P0 đều được map ít nhất một endpoint | Script báo ALL CHECKS PASS + số endpoint/schema/mapping đếm được |
| Test 3 — Scenario walkthrough | Đối chiếu từng kịch bản S-01 → S-17 trong `docs/api/API_SCENARIOS.md` với endpoint + error tương ứng trong API_SPEC và OpenAPI (kiểm tra bằng tay theo checklist trong file Scenarios, ghi kết quả từng kịch bản PASS/FAIL) | ≥ 15 kịch bản PASS, không kịch bản nào thiếu endpoint/error tương ứng |
| Test 4 — Repository integrity | `git diff --check`, `git status` (chỉ file được phép), `git diff --stat`, secret scan (grep `ghp_`, `github_pat_`, `sk-` trên file đã đổi) | diff --check sạch, secret scan không match, không có file Prisma schema/migration, không sửa tài liệu nguồn đã nghiệm thu (PRD/SRS/ERD/Data Dictionary/.mmd) |
| Test 5 — OpenAPI preview | Render bằng Redocly `build-docs` (ghi công cụ/phiên bản/kết quả thực tế): `npx @redocly/cli build-docs docs/api/openapi.yaml -o /tmp/m0103-openapi-preview.html`, mở HTML kiểm tra không lỗi parse, không thiếu endpoint, schema và authentication hiển thị đúng, examples đọc được | Preview render thành công, đủ endpoint, không lỗi; không báo PASS nếu chỉ nhìn file YAML |

**Kết quả thực tế (26/11/2026, bản đầu — IN_REVIEW):**
- **Test 1:** Redocly CLI 2.83.0 `lint` exit 0, 0 errors, 4 warnings — tất cả đã disposition: (1) `servers/0/url` trỏ localhost — chấp nhận, đây là dev server thật (ADR-003, backend port 3002); (2–4) `operation-4xx-response` cho `GET /categories`, `GET /brands`, `GET /vehicles/makes` — chấp nhận, 3 endpoint không tham số nên không thể trả 4xx (2 GET khác có thể 400 — `GET /cart`, `GET /articles` — đã bổ sung response 400). Strict parse Python (loader từ chối duplicate key — `yaml.safe_load` thường lặng lẽ ghi đè key trùng, đã từng che một lỗi) PASS: OpenAPI 3.1.0, 68 paths, 96 operations, 37 schemas, 96 operationId duy nhất, 16 mã HTTP (200, 201, 202, 204, 400, 401, 403, 404, 409, 412, 413, 415, 422, 423, 429, 503).
- **Test 2:** script `/tmp/m0103_check.py` — ALL CHECKS PASS (96 endpoint §10 khớp 96 operation OpenAPI; 61 admin + 35 public; 41 $ref đều resolve; 121 requirement ID trong §20 đều tồn tại trong PRD/SRS; 9/9 PD được tham chiếu, không PD nào bị tự quyết; 176 field schema đối chiếu Data Dictionary — 29 field API-only đã review: nested object, tên hiển thị join, aggregate, bảng M02; 88/88 FR P0 đều được map). Không có dữ liệu thật bị tự tạo: không xuất hiện domain `seecarauto.com` (D-01 chưa chốt) trong tài liệu API; ví dụ dùng giá trị dạng thật minh họa (Aisin, Toyota, mã OEM dạng 16100-0Y010) theo quy ước "ví dụ minh họa" ở đầu tài liệu — không phải catalogue/giá/tồn kho thật của SeeCar Auto.
- **Test 3:** 17/17 kịch bản S-01 → S-17 PASS (23 endpoint tham chiếu đều có trong OpenAPI; mã lỗi đều có trong Error Catalog). Hai lỗi thiết kế phát hiện qua walkthrough đã sửa ngay trong bản đầu: bổ sung `GET /vehicles/import/{importId}` + `GET /fitments/import/{importId}` (theo dõi import bất đồng bộ) và sửa `x-required-permission` của logout/me từ null thành `*`.
- **Test 4:** `git diff --check` sạch; chỉ thêm file mới (`docs/api/`, `tasks/M01-03.md`) + cập nhật Handbook; không Prisma schema/migration; không sửa PRD/SRS/ERD/Data Dictionary/.mmd; secret scan (grep `ghp_`, `github_pat_`, `sk-`) không match.
- **Test 5:** Redocly `build-docs` (2.83.0) render thành công `/tmp/m0103-openapi-preview.html` (428 KiB, 882ms); kiểm tra HTML: 96/96 operationId hiển thị, title "SeeCar Auto API", AdminAuth scheme hiển thị.

**Lưu ý honest về Test 5:** Redocly `build-docs` render tĩnh không cần trình duyệt — nếu môi trường không chạy được (mạng/proxy), fallback là kiểm tra bằng `redocly lint` + đọc YAML trực tiếp và ghi rõ phương pháp thực tế đã dùng; không báo cáo preview PASS khi chưa render thật.

**Kết quả thực tế (26/11/2026, Revision 02 — IN_REVIEW):**
- **Test 1:** Redocly CLI 2.83.0 `lint` exit 0, 0 errors, 4 warnings — cùng 4 warnings như bản đầu (1 `no-server-example.com` cho URL localhost + 3 `operation-4xx-response` cho GET /categories, GET /brands, GET /vehicles/makes), đã disposition như trước. Strict parse Python (loader từ chối duplicate key) PASS: OpenAPI 3.1.0, 68 paths, 96 operations, 37 schemas, 96 operationId duy nhất, 30 operation P0-PROVISIONAL (66 P0), 16 mã HTTP như cũ (200, 201, 202, 204, 400, 401, 403, 404, 409, 412, 413, 415, 422, 423, 429, 503).
- **Test 2:** script `/tmp/m0103_check2.py` (viết lại vì file kiểm tra cũ ở /tmp đã mất; thêm 2 nhóm kiểm tra mới theo yêu cầu review: nhất quán HTTP status của error code và đánh dấu provisional cho PD) — ALL CHECKS PASS: 96 endpoint §10 khớp 96 operation OpenAPI (66 P0 + 30 P0-PROVISIONAL, trạng thái §10 khớp x-status OpenAPI); 14 endpoint phụ thuộc PD-02/03/04/05/06 đã đánh dấu provisional ở cả §10 và OpenAPI (kèm x-blocked-by); If-Match required: true ở cả 2 operation; Error Catalog 44 mã lỗi duy nhất, 11 nhóm, mọi `NNN CODE` trong API_SPEC/Scenarios khớp status trong Catalog; 37 $ref schema đều resolve; 97 requirement ID §20 tồn tại trong PRD/SRS; 9/9 PD tham chiếu, không PD nào bị tự quyết; 135 field schema đối chiếu Data Dictionary — 84 field API-only đã review (envelope, phân trang, auth, SEO, aggregate dashboard, tên hiển thị join, cart state, bank transfer, audit, tree); 88/88 FR P0 map, 6/6 FR P1 liệt kê ở §22. Script phát hiện thêm 1 lỗi thật ngoài danh sách ChatGPT giao: API_SPEC mục 11.6 ghi `409 LAST_SUPER_ADMIN` / `409 LAST_SUPER_ADMIN_ROLE`, trong khi Error Catalog và mục 12 ghi 403 — đã sửa về 403.
- **Test 3:** 17/17 kịch bản S-01 → S-17 PASS (23 endpoint tham chiếu đều có trong OpenAPI; mã lỗi đều có trong Error Catalog). Kịch bản đã sửa ở Revision 02: S-03, S-14 (ghi rõ OEM nhiều-sản-phẩm là thiết kế dự kiến, chưa được Henry duyệt), S-12 (PAYMENT_NOT_CONFIRMED 409 → 422).
- **Test 4:** `git diff --check` sạch; chỉ sửa 8 file cho phép (4 file docs/api + 4 file Handbook); không Prisma schema/migration; không sửa PRD/SRS/ERD/Data Dictionary/.mmd; secret scan (grep `ghp_`, `github_pat_`, `sk-`) không match.
- **Test 5:** Redocly `build-docs` (2.83.0) render thành công `/tmp/m0103-openapi-preview.html` (430 KiB, 428ms); kiểm tra HTML: 96/96 operationId hiển thị, title "SeeCar Auto API", AdminAuth scheme hiển thị.

**Kết quả thực tế (02/12/2026, M03-02 — Step 4, HEAD `ceecc63`, Step 4 verification commit SHA trong git log):**
- **OpenAPI hiện tại:** 100 operations / 72 paths (tăng đúng 2 so với base M06-08 DONE `e9e1605`: 98 operations — 2 endpoint admin list mới `GET /admin/categories` + `GET /admin/brands`); `x-status: provisional` còn 26 (base 28 — đã gỡ 2 nhãn ở 2 DELETE categories/brands theo GAP-01 A; các nhãn `x-blocked-by` còn lại thuộc các PD khác/phạm vi task khác, không thuộc M03-02); Error Catalog 47 mã lỗi.
- **Full battery serial trên DB test sạch (02/12/2026, reset DB trước battery):** backend unit 37 suites / 361 passed; enforcement e2e 66/66; products e2e 37/37; regression e2e (users/roles/rbac/permissions) 156/156; swagger e2e 18/18; categories-brands e2e 47/47; full e2e 18 suites / 504 passed; admin Vitest 36 files / 326 tests; typecheck/lint/build exit 0 cả backend lẫn admin; `prisma validate` exit 0. Full e2e: jest in summary 18/504 rồi treo ở BullMQ teardown leak đã biết (K-4) — kill bằng đúng PID sau khi summary in; KHÔNG phải exit-0 run và KHÔNG phải lỗi test. Log: `~/workspace/m0302-s4-*.log`.
- **Crosscheck** `~/workspace/seecar/m03-02/step2-crosscheck.py` (mở rộng ở Step 4 cho toàn bộ 16 AC + 12 GAP + FIX-M03-02-01→04 + FIX-BE-01): **179/179 PASS, 0 mismatch** (chạy lại sau commit Step 4).
- **Live checks AC-14/AC-15 (02/12/2026, backend thật trên test DB + Redis/Meilisearch thật):** `GET /audit-logs?entityType=CATEGORY` trả về row `category.created` thật (và `BRAND` tương ứng); đổi tên danh mục/thương hiệu qua API → Meilisearch document của sản phẩm liên quan cập nhật `categoryName`/`brandName` thật — enqueue và processor đều hoạt động, không chỉ enqueue. Log: `~/workspace/m0302-s4-ac14-live.log`, `~/workspace/m0302-s4-ac15-live.log`.
- **Finding F-01 (chưa sửa, để ChatGPT quyết):** RESTRICT khi xóa danh mục/thương hiệu vẫn đếm cả sản phẩm đã soft-delete — UNION trong `deleteCategory`/`deleteBrand` không lọc `products.deleted_at IS NULL`, trong khi product DELETE là soft delete và không có endpoint hard-delete product; hệ quả là một danh mục/thương hiệu từng có sản phẩm sẽ không bao giờ xóa được qua API. Không có test e2e nào bao phủ trường hợp này; GAP-02 đã quyết không đề cập sản phẩm đã xóa mềm.
- **Kết quả thực tế (02/12/2026, M03-02 — ĐÓNG TASK, brief-record commit SHA trong git log):**
- **Step 4 ACCEPTED (ChatGPT 02/12/2026 ~13:00–13:06):** M03-02 → DONE. Steps 0–3 đã ACCEPTED (Step 0 Rev 01 `b9c1feb`, Step 1 `af2fde5`, Step 2 Rev 01 `33695c2`, Step 3 `ceecc63`); Step 4 verification commit `1d4a01f` (docs-only, brief-record flips + §23 reconciliation).
- **Quyết định F-01 (ChatGPT 02/12/2026 ~13:00–13:06) — KHÔNG sửa code:** giữ nguyên hành vi RESTRICT hiện tại khi xóa danh mục/thương hiệu: soft-delete sản phẩm KHÔNG giải phóng tham chiếu category/brand; DELETE category/brand vẫn bị RESTRICT khi còn bất kỳ tham chiếu vật lý nào, kể cả từ sản phẩm đã soft-delete (UNION trong `deleteCategory`/`deleteBrand` đếm mọi product row, không lọc `products.deleted_at IS NULL`); category/brand đã từng được sử dụng thì ẩn bằng `isVisible=false`; chỉ hard-delete category/brand khi toàn bộ tham chiếu đã thực sự được xử lý; không bổ sung hard-delete product vào M03-02. Finding gốc đã xác minh live ở Step 4 (xem khối trên): sau khi API-delete sản phẩm duy nhất, DELETE category/brand vẫn 409; chỉ sau khi hard-delete row product qua Prisma mới trả 204.
- **Tổng sau khi đóng M03-02:** 27/0/61/1 = 89 (recount strict regex trên các row PRODUCT_BACKLOG.md, script `~/workspace/m0302-close-recount.py`).
- **Chưa kiểm chứng (không claim PASS):** Docker runtime/CI, performance/load, real-device mobile, background-tab countdown, live 403 trên list call, 429/503 riêng cho Brands, `/redirects` endpoints/UI, public `/parts` + `/brands`. Full e2e 504/504 theo summary nhưng process không exit 0 do BullMQ teardown (K-4, đã biết — không phải test failure, không ghi là exit 0).
- **Ranh giới với lịch sử:** các khối kết quả 26/11/2026 ở trên giữ nguyên làm hồ sơ lịch sử M01-03; khối Step 4 ở trên giữ nguyên làm hồ sơ kiểm chứng; khối này chỉ ghi quyết định đóng task F-01 + Step 4 ACCEPTED, không ghi đè lịch sử như thể các phép thử cũ đã chạy lại.
- **Ranh giới với lịch sử:** các khối kết quả 26/11/2026 ở trên giữ nguyên làm hồ sơ lịch sử M01-03; khối này chỉ ghi bằng chứng mới của M03-02 (02/12/2026), không ghi đè lịch sử như thể các phép thử cũ đã chạy lại.

## 24. Ghi chú triển khai, ngoài phạm vi và lịch sử sửa đổi

### 24.1 Ghi chú cho M02 (triển khai)

1. **Thứ tự triển khai gợi ý (không bắt buộc):** auth admin → catalogue public (products/categories/brands/vehicles) → search + identifiers lookup → fitment → cart → orders → admin CRUD → articles/SEO → RBAC → dashboard/redirects. Lý do: catalogue là nền cho mọi luồng khác.
2. **Swagger `/api/docs` (INT-003):** phục vụ từ `docs/api/openapi.yaml` — M02 giữ file này đồng bộ với code thật (code-first hay spec-first do M02 chốt; nếu code-first thì regenerate YAML từ code và đối chiếu lại với tài liệu này trước khi coi là xong).
3. **Cache (ADR-006, NFR-004/NFR-005):** key namespace `seecarauto:<module>:<entity>:<id>`; TTL theo SRS NFR-005 (danh mục 3600, thương hiệu 21600, thông tin sản phẩm 900, danh sách sản phẩm 300–900, hãng xe/dòng xe 86400, kết quả tìm kiếm 60–300, SEO metadata 3600, cấu hình website 3600, quyền người dùng 300, tồn kho 30–60); invalidate khi admin cập nhật; chống cache stampede; fallback khi Redis lỗi; không cache thông tin nhạy cảm.
4. **Meilisearch index:** đồng bộ qua BullMQ khi sản phẩm/danh mục/thương hiệu/fitment thay đổi (INT-004); index chứa: tên, slug, SKU, normalizedValue các loại mã, brand, category, danh sách vehicleApplicationId (để lọc theo xe).
5. **Mã đơn:** thuật toán sinh `orderCode` do M02 chốt (yêu cầu: không đoán được, không liên tục, có checksum để phát hiện gõ sai — xem mục 11.3).
6. **Giỏ hàng:** M02 quyết định bảng lưu trữ (xem mục 11.1); nếu chọn Redis thì TTL 30 ngày; Redis lỗi → 503, không trả giỏ rỗng giả (quyết định Henry phê duyệt 27/11/2026 — FIX-04).
7. **Ngưỡng chưa chốt (do M02/M03/M05 đo và chốt, không bịa số ở đây):** ngưỡng khóa tài khoản admin sau đăng nhập sai (FR-091); ngưỡng mili-giây API danh sách/tìm kiếm (NFR-002); số lượng cụ thể cho rate limit có thể điều chỉnh theo đo thực tế (mục 16 là giá trị khởi điểm).
8. **Docker/CI:** N/A cho task chỉ tài liệu — không claim runtime verification (brief M01-03, mục 9 báo cáo). `docker compose up` vẫn UNVERIFIED trên máy dev của Muse (xem DOCKER_STANDARDS mục 5).

### 24.2 Ngoài phạm vi (nhắc lại từ mục 1.3)

Không triển khai backend/frontend thật; không Prisma schema/migration; không thay đổi PostgreSQL; không seed data; không sửa PRD/SRS/ERD đã nghiệm thu; không tự chốt D-01 → D-09 / PD-01 → PD-09.

### 24.3 Lịch sử sửa đổi (Revision history)

| Ngày | Phiên bản | Thay đổi |
| --- | --- | --- |
| 26/11/2026 | 0.1 (IN_REVIEW) | Bản đầu M01-03: API_SPEC.md 24 mục (96 endpoint: 80 P0 + 16 P0-PROVISIONAL), openapi.yaml (OpenAPI 3.1.0, 68 paths, 96 operations), Error Catalog, Scenarios S-01 → S-17, Security, Task Brief M01-03 — đã báo cáo ChatGPT review ngày 26/11/2026 (chat mới của project) |
| 26/11/2026 | 0.2 (IN_REVIEW) | Revision 02 theo review ChatGPT 26/11/2026 ~14:38 (11/15 PASS; FAIL AC-10, AC-13, AC-14, AC-15): đồng bộ HTTP status — PAYMENT_NOT_CONFIRMED 409 → 422, PRODUCT_UNAVAILABLE 409 → 422, PRECONDITION_FAILED chuyển sang nhóm 412, ACCOUNT_LOCKED chuyển sang nhóm 423, bỏ dòng mập mờ 400/409 của INVALID_STATUS_TRANSITION, SKU_DUPLICATE/CART_CHANGED chuyển sang nhóm Conflict 409 (Error Catalog nay 11 nhóm, 44 mã lỗi); If-Match bắt buộc ở PATCH /orders/{id}/status và PUT /roles/{id}/permissions; đánh dấu P0-PROVISIONAL cho 14 endpoint phụ thuộc PD-02/03/04/05/06 (tổng 30 P0-PROVISIONAL, 66 P0); S-03/S-14 ghi rõ OEM nhiều-sản-phẩm là thiết kế dự kiến; CURRENT_STATE cập nhật (M01-03 IN_REVIEW, M01-04 chưa bắt đầu). |
| 28/11/2026 | 0.3 (IN_REVIEW) | Bổ sung mã lỗi `409 ROLE_NAME_DUPLICATE` (Error Catalog §5) theo quyết định RB-03 của M02-06 Revision 02 (ChatGPT 28/11/2026): tên role trùng khi `POST /roles` / `PATCH /roles/{roleId}` → 409. Cùng quyết định: userId không tồn tại → `404 NOT_FOUND` (đã có trong Catalog, không thêm mã mới); permission code không hợp lệ → `400 VALIDATION_ERROR`, chi tiết `UNKNOWN_PERMISSION`. Error Catalog nay 11 nhóm, 45 mã lỗi. |
| 28/11/2026 | 0.4 (IN_REVIEW) | Thay đổi contract theo quyết định M06-02 Revision 02 (ChatGPT 28/11/2026): bổ sung mã lỗi `409 ROLE_HAS_USERS` (Error Catalog §5) — xóa role đang được gán thì chặn, trả số lượng tài khoản trong `details` (đếm cả tài khoản không hoạt động); bổ sung `userCount` vào response `GET /roles` (schema list-item riêng `RoleListItem`, schema `Role` không đổi); `GET /roles/{roleId}/permissions` trả đủ 39 code, code chưa gán `granted: false`; `DELETE /roles/{roleId}` và `PUT /roles/{roleId}/permissions` chưa go-live cho tới khi M06-08 hoàn thành (release gate — hai mã `403 LAST_SUPER_ADMIN*` chưa có hiệu lực). Không thêm query param `sort`/`q` cho `GET /roles` — chỉ triển khai đúng contract đã có. Error Catalog nay 11 nhóm, 46 mã lỗi. |
| 29/11/2026 | 0.5 (IN_REVIEW) | Thay đổi contract theo quyết định M06-03 Stage 1 (ChatGPT 29/11/2026 — GAP-02 phương án B + FIX-03, kế hoạch Pha 1 Rev 02 ACCEPTED): `GET /permissions` dùng schema mới `PermissionCatalogEntry { module, action }` (không trường `granted`, không phân trang/meta; schema `PermissionEntry` giữ nguyên cho ma trận của một role); bổ sung mô tả response `429 RATE_LIMITED` (+ header `Retry-After`) và `503 SERVICE_UNAVAILABLE` cho `GET /permissions` (OpenAPI + API_SPEC §10.8/§11.6); response trả toàn bộ bản ghi catalog hiện có trong DB — 39 code chuẩn + code lạ nếu có (FIX-R03-02). Không thêm mã lỗi mới; Error Catalog giữ 11 nhóm, 46 mã lỗi. |
| 29/11/2026 | 0.6 (IN_REVIEW) | Thay đổi contract theo quyết định M06-04 Stage 1 (ChatGPT 29/11/2026 — Stage 1 Rev 02 ACCEPTED: F-1, F-2, GAP-03; kế hoạch Stage 2 Pha 1 Rev 03 ACCEPTED): `POST /users/{userId}/roles` — role không tồn tại → `404 ROLE_NOT_FOUND` (OpenAPI trước đây ghi `400` "Vai trò không tồn tại" — đã sửa thành `404`, gộp mô tả với `404` tài khoản không tồn tại vì một operation không thể có hai key `404`); gán lại role đã có → `200` (idempotent, không audit lần 2 — F-2); `PUT /users/{userId}/permissions` — item `required` gồm `granted` (`boolean \| null`, bắt buộc — GAP-03); bổ sung mô tả response `429 RATE_LIMITED` (+ structured `headers.Retry-After`) và `503 SERVICE_UNAVAILABLE` cho cả 4 endpoint M06-04 (OpenAPI + API_SPEC §11.6); API_SPEC §12 ghi chú: `UNKNOWN_PERMISSION` / `DUPLICATE_PERMISSION` chỉ là mã chi tiết trong `details[]`, không phải mã lỗi top-level. Không thêm mã lỗi mới; Error Catalog giữ 11 nhóm, 46 mã lỗi. |
| 30/11/2026 | 0.7 (IN_REVIEW) | Step 3 (M06-05): admin Products theo D-1 — 5 operation /admin/products*, bỏ 3 operation admin cũ dưới /products, AdminProductSummary + draftCount, P0-PROVISIONAL → P0 cho POST/DELETE products |
| 30/11/2026 | 0.7 (IN_REVIEW) | Step 3 Commit 3A (M06-05): backfill contract F-1/F-2 — public GET detail (ProductIdentifier đầy đủ, DRAFT/HIDDEN/soft delete → 404), slug/publishedAt/identifiers-POST/PATCH-sku-400 theo implementation đã ACCEPTED |
| 01/12/2026 | 0.8 (IN_REVIEW) | Step 1 (M03-02): docs fixes theo 12 GAP đã quyết (Stage 1 ACCEPTED 01/12/2026): gỡ nhãn P0-PROVISIONAL/BLOCKED_BY_PD-05 ở 2 DELETE categories/brands (§10.6, §11.2, OpenAPI; PD-05 đã quyết 26/11/2026); §11.2 ghi đủ phạm vi chặn xóa 4 loại tham chiếu (GAP-02 A), quy tắc slug auto-suffix/409 + `suggestedSlug` (GAP-03 A), định nghĩa "đã công bố" + làm phẳng redirect (GAP-04 A), admin list `GET /admin/categories` + `/admin/brands` (GAP-05 A), quy tắc cây/sort/cha ẩn (GAP-07 A); §13 ngoại lệ `meta` cho cây; §18 audit +6 action category/brand (GAP-08 A); OpenAPI: `BrandSummary` thêm `logoUrl`/`description`/`isVisible` (GAP-06 A), schema mới `AdminCategorySummary`, 429/503 + `Retry-After` cho 12 endpoint categories/brands (GAP-10 A), `name` MaxLength 255 / `logoUrl` MaxLength 1024 (GAP-11 A), trường `suggestedSlug` trong schema `Error`; Error Catalog thêm `CATEGORY_HAS_CHILDREN` (kèm số lượng) + số lượng trong `BRAND_HAS_PRODUCTS` (Error Catalog nay 11 nhóm, 47 mã lỗi); RBAC_MATRIX ghi chú admin list dùng `categories.view`/`brands.view`. Không đổi hành vi public products (GAP-09 B); không migration mới. |
| 02/12/2026 | 0.9 (IN_REVIEW) | Stage 1 (M03-03): docs fixes theo 8 quyết định D-01→D-08 (ChatGPT 02/12/2026 ~14:25, Step 0 ACCEPTED): gỡ nhãn P0-PROVISIONAL/BLOCKED_BY_PD-02/03/04 ở `GET /identifiers/lookup` + `POST /products/{id}/identifiers` (§10.3, §10.6, §11.2, §11.5, OpenAPI; PD-02/03/04 đã quyết 26/11/2026); §9 chuẩn hóa SKU khi ghi bằng `normalizeSearchCode` + preflight collision bắt buộc (D-01, FIX-M03-03-01) + từ chối mã chỉ gồm dấu phân cách với detail `INVALID_FORMAT` (D-02); §11.2 đặc tả đầy đủ POST/DELETE identifiers (MPN clash, primary demotion trong transaction, audit 2 action mới, không xóa chéo product — D-04/D-05/D-06/D-08); §11.5 lookup: chỉ PUBLISHED + chưa soft-delete, không fuzzy, rate limit 100/min/IP fail-closed (D-03); §16 lookup vào nhóm fail-closed; §18 audit +2 action `product.identifier_added` / `product.identifier_removed` (GAP-11 — helper catalog đóng, Step 2 mở rộng hẹp); §21.2 PD-02/03/04 ghi "Đã quyết" + hệ quả M03-03; OpenAPI: 429 cho lookup, 429/503 + `Retry-After` cho POST/DELETE identifiers, hoàn thiện request/response/status 3 endpoint; Error Catalog thêm §13 liệt kê detail code trong `details[]` (D-07 — 47 mã top-level không đổi); brief M03-03.md mới. Không sửa code/schema/migration/test; không đổi PRD/SRS/ERD. |
| 02/12/2026 | 0.10 (IN_REVIEW) | Stage 1 (M03-08): docs fixes theo 8 quyết định Q-01→Q-08 (ChatGPT 02/12/2026 ~16:07, Stage 0 ACCEPTED không revision): §11.5 `GET /search` — validation trim trước khi kiểm tra độ dài, `q` chỉ khoảng trắng → 400, tối thiểu 2 ký tự sau trim, tối đa 100; matchType 8 giá trị + quy tắc suy ở backend (Q-03 — không dùng thứ hạng Meilisearch), vehicle filter cứng theo `vehicleApplicationId` (Q-01 — chỉ trả sản phẩm có fitment khớp chính xác; độ lệch SRS FR-039 ghi nhận trong brief M03-08 §11, SRS không sửa ở Stage 1); cache key có version + TTL 60 giây cố định + invalidate toàn bộ module `search` sau catalog-sync thành công (Q-04); rate limit 60 lần/phút/IP, fail-open khi Redis lỗi (AC-08 — khác với lookup fail-closed); Meilisearch lỗi → 503 + `Retry-After`. §11.5 `GET /search/suggest` — nguồn duy nhất index `products`, BRAND/CATEGORY suy ra từ product document khớp, khử trùng lặp theo slug, tối đa 8 gợi ý TỔNG CỘNG (Q-08 — thứ tự đã chốt ở Revision 01, ChatGPT 02/12/2026 ~16:15, FIX-01: PRODUCT → BRAND (tên ASC) → CATEGORY (tên ASC), không quota riêng theo loại), Meilisearch lỗi → 503 (Q-02, không trả `[]` giả); §14 thứ tự ưu tiên 8 bậc + cache + vehicle filter + Meilisearch lỗi cho cả 2 endpoint; §16 search vào nhóm fail-open; §12 Meilisearch lỗi → 503 cho cả 2 endpoint; OpenAPI: matchType +2 giá trị (`PART_NUMBER_EXACT`, `ALTERNATE_NUMBER_EXACT`), 429/503 + header `Retry-After` cho cả 2 endpoint, thêm 503 cho `/search/suggest`; ADR-010 độc lập mới (`docs/architecture/decisions/ADR-010.md`) + tham chiếu trong ARCHITECTURE_DECISIONS.md (Q-06); Error Catalog không đổi (không cần mã mới); tracking không đổi (M03-08 vẫn BACKLOG). Không sửa code/schema/migration/test; không đổi PRD/SRS/ERD. |
