# Ma trận RBAC — SeeCar Auto

## 1. Nguyên tắc

- **Phân quyền động (ADR-005):** ma trận vai trò × module × hành động với checkbox; tạo/sửa/xóa vai trò; gán vai trò cho tài khoản; thay đổi quyền có hiệu lực qua cache invalidation (TTL quyền 300 giây — ADR-006); audit log mọi thay đổi quyền.
- **Vai trò chỉ là ví dụ minh họa, không phải danh sách cố định** (PRD mục 3): vai trò thật do Super Admin tạo/sửa trong hệ thống. Ma trận này trình bày cấu trúc quyền và 5 vai trò ví dụ suy ra từ mô tả PRD — không tự chốt danh sách vai trò.
- **Permission code chỉ lấy từ API spec:** mọi code trong ma trận đều xuất hiện trong API_SPEC §6 hoặc `x-required-permission` trong OpenAPI. Không tự tạo permission code, không suy diễn quyền khi chưa có căn cứ.
- **Frontend chỉ ẩn, backend luôn kiểm tra** (ADR-005, FR-086): gọi trực tiếp API không có quyền → 403 dù giao diện đã ẩn nút.

## 2. Ma trận module × hành động

Hành động theo FR-080: View / Create / Update / Delete / Export / Cancel / Manage. Mỗi ô ghi permission code (hoặc "—" khi API không có permission cho hành động đó) và endpoint dùng quyền đó.

| Module | View | Create | Update | Delete | Export | Cancel | Manage | Endpoint chính |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | `dashboard.view` | — | — | — | — | — | — | `GET /admin/dashboard/summary` |
| Sản phẩm (products) | `products.view`¹ | `products.create` | `products.update` | `products.delete` | —² | — | — | `GET /products` (public) + `GET/POST /admin/products`, `GET/PATCH/DELETE /admin/products/{productId}` |
| Danh mục (categories) | `categories.view`¹ | `categories.create` | `categories.update` | `categories.delete` | —² | — | — | `GET/POST /categories`, `PATCH/DELETE /categories/{slug}`, `GET /admin/categories` (admin-only, `categories.view`) |
| Thương hiệu (brands) | `brands.view`¹ | `brands.create` | `brands.update` | `brands.delete` | —² | — | — | `GET/POST /brands`, `PATCH/DELETE /brands/{slug}`, `GET /admin/brands` (admin-only, `brands.view`) |
| Hãng xe (vehicles) | `vehicles.view`¹ | `vehicles.create` | `vehicles.update` | `vehicles.delete` | —² | — | — | `GET/POST /vehicles/makes`, `GET /admin/vehicles/makes` (admin-only, `vehicles.view`), `POST /vehicles/models\|generations\|variants`, `PATCH/DELETE …/{slug\|id}`, `GET /admin/vehicles/models`, `GET /admin/vehicles/generations`, `GET /admin/vehicles/variants` (admin-only, `vehicles.view` — M04-02 Step 1b, Q-03(a)), `GET /admin/vehicles/applications` (admin-only, `vehicles.view`), `POST /vehicles/applications` + `POST /vehicles/applications/general` (`vehicles.create`), `PATCH /vehicles/applications/{id}` (`vehicles.update`), `DELETE /vehicles/applications/{id}` (`vehicles.delete`) — M04-04; public `GET /vehicles/applications` + `GET /vehicles/applications/{id}` không cần permission |
| Fitment (fitments) | `fitments.view`⁷ | `fitments.create`⁷ | `fitments.update`⁷ | `fitments.delete`⁷ | —² | — | — | 6 operation admin M04-05 dùng `products.view`/`products.update` (chú thích 7): `GET /admin/products/{productId}/fitments`, `GET /admin/vehicles/applications/{applicationId}/fitments`, `GET /admin/products/{productId}/fitment-change-logs` (`products.view`); `POST /admin/products/{productId}/fitments`, `POST /admin/products/{productId}/fitments/bulk`, `DELETE /admin/products/{productId}/fitments/{vehicleApplicationId}` (`products.update`); `GET /fitments` (public, planned tra cứu); import Excel planned (FR-032, chưa triển khai) |
| Đơn hàng (orders) | `orders.view` | —⁴ | `orders.update` | —⁴ | —² | `orders.cancel` | `orders.confirm`⁵ | `GET /orders`, `GET /orders/{orderId}`, `PATCH /orders/{orderId}/status|shipping`, `POST /orders/{orderId}/confirm-payment`, `POST /orders/{orderId}/cancel` |
| Bài viết (articles) | `articles.view`¹ | `articles.create` | `articles.update` | `articles.delete` | —² | — | — | `GET/POST /articles`, `PATCH/DELETE /articles/{slug}`, `PATCH /articles/{slug}/seo`, `POST /articles/{slug}/seo/generate` |
| Redirects | `redirects.view` | `redirects.create` | —³ | `redirects.delete` | —² | — | — | `GET/POST /redirects`, `DELETE /redirects/{redirectId}` |
| Vai trò (roles) | `roles.view` | `roles.create` | `roles.update` | `roles.delete` | —² | — | — | `GET/POST /roles`, `PATCH/DELETE /roles/{roleId}`, `GET/PUT /roles/{roleId}/permissions`, `GET /permissions` |
| Tài khoản (users) | `users.view` | —⁶ | `users.update` | —⁶ | —² | — | — | `GET/PUT /users/{userId}/permissions`, `POST /users/{userId}/roles`, `DELETE /users/{userId}/roles/{roleId}` |
| Audit log (audit) | `audit.view` | — | — | — | —² | — | — | `GET /audit-logs` |
| Auth (admin) | `*` (đã đăng nhập) | — | — | — | — | — | — | `GET /auth/admin/me`, `POST /auth/admin/logout` |

Chú thích:

1. **View là quyền hiển thị màn hình, không phải quyền gọi `GET`:** API dùng merged-path — các `GET` danh sách/chi tiết (sản phẩm, danh mục, thương hiệu, hãng xe, bài viết) là public (`x-required-permission: null`) để website khách hàng đọc — trừ `GET /admin/products` và `GET /admin/products/{productId}` (admin-only, guard `products.view`) và `GET /admin/categories` / `GET /admin/brands` (admin-only, guard `categories.view` / `brands.view` — M03-02 Step 1, GAP-05 A) và `GET /admin/vehicles/makes` (admin-only, guard `vehicles.view` — M04-01 Step 1, Q-03) và `GET /admin/vehicles/models|generations|variants` (admin-only, guard `vehicles.view` — M04-02 Step 1b, Q-03(a)) và `GET /admin/vehicles/applications` (admin-only, guard `vehicles.view` — M04-04; hai public GET applications là public) và 3 GET fitments admin (admin-only, guard `products.view` — M04-05, chú thích 7). Quyền `*.view` của module dùng để quyết định hiển thị màn hình/sidebar trong admin (FR-077) và để gọi các endpoint admin-only của module (ví dụ: `GET /admin/products/{productId}/fitment-change-logs` cần `products.view`, `GET /orders` cần `orders.view`).
2. **Export chưa có endpoint:** FR-080 liệt kê hành động Export trong ma trận, nhưng không endpoint P0 nào dùng permission export. Ô Export để "—" trong toàn bộ ma trận — M02/M03 chốt khi có tính năng xuất dữ liệu (không tự tạo `*.export`).
3. **Không có permission Update (chỉ Redirects):** module Redirects không có `redirects.update` trong API — sửa redirect = xóa + tạo mới. Riêng Fitment: `fitments.update` **có** trong catalog 39 đã seed nhưng không operation M04-05 nào dùng (chú thích 7) và không có operation sửa fitment/ghi chú — sửa fitment = gỡ + gắn lại bằng `products.update`. Ma trận ghi đúng thực tế API, không tự thêm.
4. **Đơn hàng không có Create/Delete:** đơn hàng do khách tạo qua website (`POST /orders` public); admin không tạo đơn, không xóa đơn — chỉ xem/cập nhật trạng thái/xác nhận chuyển khoản/hủy (FR-060 → FR-066).
5. **Manage của đơn hàng = `orders.confirm`:** xác nhận đã nhận chuyển khoản (`POST /orders/{orderId}/confirm-payment`) là hành động Manage riêng của module đơn hàng (FR-063).
6. **Tài khoản không có Create/Delete:** API không có endpoint tạo/xóa tài khoản admin (xem §5). Tạo tài khoản ngoài bootstrap Super Admin do M02 chốt endpoint.
7. **Fitment dùng quyền products (PD-M05-05, M04-05):** catalog vẫn đúng **39 permission**, gồm 4 code `fitments.view/create/update/delete` đã seed từ trước và giữ nguyên trong catalog/ma trận — nhưng cả 6 operation fitment admin đã triển khai đều kiểm tra `products.view` (3 GET: danh sách theo sản phẩm, danh sách theo cấu hình xe, nhật ký gắn/gỡ) hoặc `products.update` (gắn đơn, gắn bulk, gỡ), **không** kiểm tra `fitments.*`. Hệ quả thực tế: cấp riêng `fitments.*` không cấp quyền xem/gắn/gỡ fitment; muốn vận hành fitment phải cấp `products.view`/`products.update` tương ứng. Import fitment Excel (FR-032) vẫn planned/chưa triển khai, chưa chốt permission khi triển khai.

## 3. Vai trò ví dụ (suy ra từ mô tả PRD — KHÔNG phải danh sách cố định)

| Vai trò ví dụ | Mô tả (PRD) | Permission có (suy ra từ mô tả) |
| --- | --- | --- |
| Super Admin | Toàn quyền; quản lý vai trò và phân quyền, quản lý tài khoản admin | Tất cả permission trong ma trận (mục 2) |
| Product Manager | Quản lý sản phẩm/danh mục/thương hiệu/xe/fitment | `dashboard.view`, `products.*`, `categories.*`, `brands.*`, `vehicles.*`, `fitments.*` (trừ Export — chưa có; lưu ý vận hành fitment thực tế cần `products.view`/`products.update` — chú thích 7) |
| Order Staff | Xử lý đơn hàng, xem khách hàng | `dashboard.view`, `orders.view`, `orders.update`, `orders.confirm`, `orders.cancel` |
| Content Editor | Bài viết, SEO | `dashboard.view`, `articles.view`, `articles.create`, `articles.update`, `articles.delete`, `redirects.view`, `redirects.create`, `redirects.delete` |
| Viewer | Chỉ xem báo cáo/dashboard, không sửa | `dashboard.view` + các `*.view` mà Super Admin gán thêm (mặc định: chỉ `dashboard.view`) |

- Bảng trên là ví dụ minh họa cách đọc mô tả PRD thành tập quyền — Super Admin tạo/sửa/gán vai trò thật trong hệ thống (`/roles`, `/users/<id>`); không có vai trò nào bị hard-code.
- **Tên "Super Admin" trong bảng trên chỉ là tên của một vai trò ví dụ — không phải định danh lúc chạy.** Vai trò Super Admin được xác định bằng cột cờ `Role.isSuperAdmin` (G-01 B, M06-08 — xem §5): một role có tên "Super Admin" nhưng cờ `false` thì KHÔNG được bảo vệ, và không được định nghĩa Super Admin bằng tập permission. Tối đa một role mang cờ `true` (partial unique index — FIX-01).
- Tài khoản mới (ngoài bootstrap Super Admin) chưa có cách tạo qua API (xem §5) — gán vai trò chỉ áp dụng cho tài khoản đã tồn tại.

## 4. Ngoại lệ theo tài khoản (`user_permissions`)

- FR-083: Super Admin gán ngoại lệ cho 1 tài khoản — chỉ tài khoản đó đổi quyền, các tài khoản cùng vai trò không đổi. Hạn chế dùng giai đoạn đầu (ADR-005).
- Endpoint: `GET /users/{userId}/permissions` (`users.view`), `PUT /users/{userId}/permissions` (`users.update`).
- Hiển thị trong màn hình `/users/<id>`: danh sách permission override của tài khoản (thêm/bớt so với vai trò), ghi rõ nguồn (vai trò hay ngoại lệ) khi kiểm tra quyền.

## 5. Quy tắc chặn và audit

Quy tắc dưới đây đã quyết ở M06-08 Stage 1 (ChatGPT 01/12/2026 ~13:52, Revision 01; G-03(d) + AC-07A sửa ở Revision 02, 01/12/2026 ~14:09; isolation chốt tường minh ở Revision 03, 01/12/2026 ~14:16; Stage 1 ACCEPTED 01/12/2026 ~14:19). Triển khai ở M06-08 Step 2; tới khi M06-08 DONE, hai mã `403 LAST_SUPER_ADMIN*` chưa được code nào sinh ra (release gate M06-02 GAP-02 / M06-04 GAP-05 vẫn đóng). Chi tiết đầy đủ: M06-08.md §5 + API_SPEC §11.6 (mục Bảo vệ Super Admin cuối cùng).

| Quy tắc | Nguồn | Hành vi |
| --- | --- | --- |
| Không cho tài khoản Super Admin cuối cùng tự khóa mình / mất quyền quản trị | FR-085, BR-007 | Hệ thống chặn thao tác + thông báo rõ; không có ngoại lệ |
| Định nghĩa Super Admin — cột cờ duy nhất | G-01 B, FIX-01 (M06-08) | Role Super Admin được xác định bằng cột cờ `Role.isSuperAdmin` — định danh duy nhất. Không xác định bằng tên role, không xác định bằng tập permission. Tối đa một role mang cờ `true` (partial unique index `WHERE isSuperAdmin = true`); migration mặc định `false`, **không backfill theo tên**; API role CRUD không cho client đặt/đổi cờ; chỉ luồng bootstrap M06-01 mới đặt cờ |
| Điều kiện đếm — chỉ tài khoản đang hoạt động | G-02 A (M06-08) | Chỉ đếm tài khoản `isActive = true` mang role Super Admin. Cố ý khác với `409 ROLE_HAS_USERS` (đếm mọi tài khoản kể cả không hoạt động) |
| (a) PUT matrix — bảo vệ role | G-03(a) (M06-08) | Chỉ chặn khi PUT làm mất ≥1 permission đang gán trên role `isSuperAdmin = true` (so sánh ma trận trước–sau). PUT không làm mất quyền nào → cho qua |
| (d) PUT ngoại lệ — đếm Super Admin cuối cùng | G-03(d), AC-05 (M06-08) | Chỉ chặn khi thay đổi làm giảm effective permissions của tài khoản Super Admin cuối cùng (so sánh quyền hiệu lực trước–sau); deny mới trên một permission đang có hiệu lực là một trường hợp cụ thể của sự giảm này, không phải định nghĩa của nó. Deny vô nghĩa / thay đổi không làm giảm hiệu lực → cho qua |
| Không bao giờ chặn thay đổi không làm mất quyền hiệu lực | G-03 (M06-08) | PUT no-op, thêm quyền, deny trên quyền vốn không hiệu lực đều cho qua |
| (b) Gỡ role khỏi Super Admin cuối cùng | G-02 A (M06-08) | `DELETE /users/{userId}/roles/{roleId}` → `403 LAST_SUPER_ADMIN` khi tài khoản đích là Super Admin đang hoạt động cuối cùng |
| (c) Xóa role Super Admin cuối cùng — 403 trước 409 | G-04 A (M06-08) | `DELETE /roles/{roleId}` → `403 LAST_SUPER_ADMIN_ROLE`, kiểm tra **trước** `409 ROLE_HAS_USERS` |
| (e) Tự sửa quyền của chính mình | PRD §6.7, RB-10 | Yêu cầu xác nhận + ghi audit log; xác nhận không thay thế việc chặn — Super Admin cuối cùng tự sửa theo (a)–(d) vẫn bị chặn như thường |
| Thao tác bị chặn không ghi audit row | G-06 A (M06-08) | Nhất quán với mọi tiền lệ từ chối (400/404/409). Thao tác vượt qua guard ghi audit bình thường bằng action sẵn có |
| Hook point cho xóa/vô hiệu hóa tài khoản | G-05 A (M06-08) | Hai thao tác này **chưa có endpoint** (thuộc M06-01). Khi M06-01 tạo endpoint, endpoint phải gọi hàm kiểm tra dùng chung của M06-08 trong cùng transaction, trước mọi ghi. Tới lúc đó khối chặn cho 2 thao tác này chưa có hiệu lực |
| Khóa chung + protocol | FIX-02, FIX-REV02-02, FIX-REV03-01 (M06-08) | Khóa row role Super Admin làm điểm serialize chung — gồm cả `assignUserRole` (gán không bị chặn, chỉ serialize); thứ tự khóa duy nhất role → user; mọi phép đọc dùng để quyết định phát sau khi lấy đủ khóa; isolation READ COMMITTED chốt tường minh bằng `isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted`; không cache, không REPEATABLE READ/SERIALIZABLE |
| Race gán-vs-gỡ — bất biến | AC-07A, FIX-REV02-01 (M06-08) | Không có committed state nào có 0 Super Admin đang hoạt động; hai kết quả cuối hợp lệ (chỉ B còn lại, hoặc A+B cùng còn); **không** yêu cầu đếm cuối luôn = 1. Race gỡ–gỡ (AC-07): 1×204 + 1×403 + đếm cuối = 1 |
| Mọi thay đổi quyền được ghi audit log | FR-084 | Ghi đủ: ai, khi nào, vai trò nào, quyền nào đổi (trước–sau) |
| Quyền có hiệu lực sau cache invalidate | FR-081 | TTL quyền 300 giây (ADR-006); bỏ quyền → tài khoản mất nút ngay sau invalidate + API trả lỗi quyền |
| Frontend chỉ ẩn nút, backend kiểm tra mọi request | FR-086, NFR-007 | Gọi trực tiếp API không quyền → 403 |
| Audit fitment (M04-05) | FR-033, PD-M05-05 | Catalog ghi audit hiện hành: **8 entity type** (`ROLE`/`USER`/`PRODUCT`/`CATEGORY`/`BRAND`/`MAKE`/`VEHICLE`/`FITMENT`), **37 action**; fitment ghi `fitment.attached`/`fitment.detached` (`entityId` = id fitment) và `fitment.bulk_attached` (một dòng khi bulk gắn được ≥1, `entityId` = id sản phẩm), `entityType: FITMENT`, cùng transaction với thay đổi fitment + change log; skipped/trùng/rollback không ghi audit giả. Catalog permission vẫn 39; 6 operation fitment dùng `products.view`/`products.update` (chú thích 7) |

## 6. Gap (ghi rõ, không tự lấp)

| Gap | Ảnh hưởng | Quyết định bởi |
| --- | --- | --- |
| Không có bảng `users` / `roles` / `permissions` / `user_permissions` / audit trong ERD M01-02 | Ma trận thiết kế theo API spec; bảng dữ liệu do M02 chốt (ERD §11 đã ghi rõ) | M02 (RBAC nền tảng) |
| Không có endpoint `GET /users`, `POST /users`, `GET /users/{userId}` | Màn hình `/users` + `/users/<id>` là PROVISIONAL (thiết kế cấu trúc, chờ endpoint); chưa có cách tạo tài khoản admin ngoài bootstrap | M02 |
| Không có endpoint đổi mật khẩu admin | Menu header "Đổi mật khẩu" chỉ là vị trí đề xuất | M02 |
| Export chưa có permission/endpoint tương ứng | Ô Export = "—" toàn ma trận; không tự tạo `*.export` | M02/M03 |
| Manage không phải permission code độc lập trong API hiện tại | Cột Manage ánh xạ theo từng module: đơn hàng → `orders.confirm` (`POST /orders/{orderId}/confirm-payment`); các module khác không có hành động Manage | Đã chốt trong API hiện tại (M01-03) |
| Catalog 39 gồm `fitments.view/create/update/delete` đã seed nhưng 6 operation fitment M04-05 dùng `products.view`/`products.update` (PD-M05-05), không operation nào kiểm tra `fitments.*` | Ma trận giữ 4 code trong catalog (chú thích 7) và ghi rõ quyền thực tế của từng operation; cấp riêng `fitments.*` không vận hành được fitment | Đã chốt PD-M05-05 (M04-05); import Excel planned chưa chốt permission |
| 3 code `*.view` (categories/brands/articles) chỉ có trong bảng module API_SPEC §6, không xuất hiện trong `x-required-permission` của OpenAPI (các `GET` tương ứng là public) | Các code này là quyền hiển thị màn hình theo §6, không phải quyền gọi endpoint — ma trận và sitemap ghi rõ nguồn | Đã chốt trong API_SPEC §6 (M01-03) |
| Không có endpoint admin xem liên hệ | Không có module quản lý liên hệ trong admin | M01-04/M05 (đích đến form liên hệ) |

## 7. Truy vết ma trận → API

- Mọi permission code trong ma trận mục 2 xuất hiện trong `docs/api/openapi.yaml` (`x-required-permission`) — kiểm tra bằng script đối chiếu (Task Brief M01-05 §9.6); ngoại lệ đã ghi rõ: 4 code `fitments.*` thuộc catalog 39 đã seed nhưng không operation M04-05 nào dùng (chú thích 7), và các code `*.view` hiển thị màn hình ở chú thích 1.
- Mọi endpoint trong cột cuối tồn tại trong API_SPEC §10 — kiểm tra bằng script đối chiếu.
- Module trong ma trận = module trong API_SPEC §6 (bảng permission module) — khớp 1:1 (dashboard, products, categories, brands, vehicles, fitments, orders, articles, redirects, roles, users, audit, auth).

## 8. Lịch sử revision

| Phiên bản | Ngày | Nội dung |
| --- | --- | --- |
| v0.1 (bản đầu) | 26/11/2026 | Bản đầu M01-05: ma trận 13 module × 7 hành động, 5 vai trò ví dụ, quy tắc chặn/audit, gap. Trạng thái IN_REVIEW, chờ ChatGPT review. |
| v0.2 | 30/11/2026 | Step 3 (M06-05) theo D-1: dòng Sản phẩm chuyển 5 operation admin sang `/admin/products*` (public `GET /products` giữ nguyên); chú thích 1 thêm ngoại lệ `GET /admin/products` và `GET /admin/products/{productId}` (admin-only, guard `products.view`); gap `*.view` thu hẹp 4 → 3 code (`products.view` nay xuất hiện trong `x-required-permission`). Trạng thái IN_REVIEW, chờ ChatGPT review. |
| v0.3 | 01/12/2026 | Step 1 (M06-08) theo quyết định Stage 1 đã ACCEPTED (Revision 03): §5 viết lại theo G-01→G-08 đã quyết — định nghĩa bằng cột cờ `isSuperAdmin` (G-01 B, FIX-01), đếm active-only (G-02 A), quy tắc chặn (a)/(d) theo G-03, 403 trước 409 (G-04 A), hook point xóa/vô hiệu hóa (G-05 A), không ghi audit khi bị chặn (G-06 A), khóa chung + protocol (FIX-02, FIX-REV02-02, FIX-REV03-01), bất biến race AC-07A (FIX-REV02-01); §3 thêm ghi chú tên "Super Admin" chỉ là tên vai trò ví dụ, không phải định danh lúc chạy. Trạng thái IN_REVIEW, chờ ChatGPT review Step 1. |
| v0.4 | 01/12/2026 | Step 1 (M03-02) theo GAP-05 A đã quyết (Stage 1 ACCEPTED 01/12/2026): §2 thêm `GET /admin/categories` (admin-only, `categories.view`) và `GET /admin/brands` (admin-only, `brands.view`) vào cột endpoint chính của 2 module; chú thích 1 bổ sung 2 endpoint admin-only này. Không đổi ma trận quyền (8 code `categories.*`/`brands.*` đã có). Trạng thái IN_REVIEW, chờ ChatGPT review Step 1. |
| v0.5 | 13/12/2026 | Step 5 (M04-05, phần tài liệu): dòng Fitment viết lại — catalog 39 giữ nguyên gồm `fitments.view/create/update/delete` đã seed, nhưng 6 operation fitment admin dùng `products.view`/`products.update` (PD-M05-05, chú thích 7 mới); chú thích 1 bổ sung 3 GET fitments admin-only (`products.view`) và sửa ví dụ nhật ký; chú thích 3 thu hẹp phạm vi "không có Update" còn Redirects (fitment sửa = gỡ + gắn lại); §5 thêm hàng audit fitment (8 entity type/37 action, `fitment.*`, `entityId` đơn = fitment/bulk = sản phẩm); §6 gap `fitments.update` cập nhật theo PD-M05-05. Trạng thái IN_REVIEW, chờ PM nghiệm thu Step 5. |

> M04-07 (14/12/2026): `GET /vehicle-applications/{applicationId}/products` public, không permission mới; catalog giữ 39, public allowlist 37, handlers 81, operationIds 117.
