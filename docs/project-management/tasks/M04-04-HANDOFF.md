# M04-04 HANDOFF — Vehicle Applications (`vehicle_applications`)

- Ngày lập: 13/12/2026 (Step 6 — Final Acceptance & Handoff). Plan Step 6 Rev 01 được ChatGPT ACCEPT WITH CONDITIONS 12/12/2026 ~21:19 VN (FIX-S6-01…03); Henry xác nhận Q6-01…Q6-06 + đồng ý triển khai 13/12/2026 06:52 VN.
- Trạng thái hiện tại: **DONE (Henry xác nhận đóng 13/12/2026 ~07:04 VN; commit gộp Steps 2–6 `9f73838` đã push branch `feature/M03-02-categories-brands`, chưa merge, không chạm `main`/PR #3)**. Step 6 ACCEPT WITH CONDITIONS (ChatGPT 13/12/2026 ~07:00 VN); điều kiện đóng §9 đã đủ và Henry đã xác nhận đóng.
- Brief + trạng thái task: `tasks/M04-04.md`. Evidence gốc (plan/report/log từng Step, ngoài repo): `~/workspace/seecar/m04-04/`. Tài liệu contract đã chốt Step 5 trong repo là nguồn chính thức — handoff này tóm tắt quyết định + trỏ tới, không chép lại contract.

## 1. Tóm tắt task

M04-04 xây dựng `vehicle_applications` — bảng cấu hình xe đích của fitment (Make/Model bắt buộc; Generation/Variant/Year tùy chọn) — full-stack: DB/migration, Prisma, backend CRUD API, Admin CRUD UI, authorization/validation, tests, API documentation, crosschecks, Redocly, regression, handoff (PD-05).

Quyết định sản phẩm đã khóa (Henry đồng ý 09/12/2026 ~19:55 VN; nguồn: `tasks/M04-04.md` §1, `~/workspace/seecar/m04-04/step1-report.md`):

- **PD-01:** minimum new fitment = Make + Model + Year; generation/variant optional.
- **PD-02:** `year` nullable ở DB cho cấu hình chung (General) Make + Model; tạo fitment mới qua API/Admin bắt buộc có Year.
- **PD-03:** Year là một model year duy nhất, không range, không suy diễn.
- **PD-04:** `UNIQUE NULLS NOT DISTINCT` trên 5 cột `(make_id, model_id, generation_id, variant_id, year)` qua migration (U2).
- **PD-05:** full-stack scope như trên.

Phạm vi: Step 1 Discovery, Step 2 Database, Step 3 Backend API, Step 4 Admin UI, Step 5 Documentation & Formal Regression, Step 6 Final Acceptance & Handoff. Không thuộc phạm vi: M04-03 variants/engines (deferred, cần re-scope — variants đã làm ở M04-02, engines chưa có schema/FR); M04-05 attach/detach + fitment change log (FR-027/FR-033); M04-07 products-by-application/compatibility + vehicle selector (FR-023/024/025); seed dữ liệu hãng/dòng xe thật (Q-11 — của Henry); PR #3; sửa `main`.

### Verdict từng Step (nguyên trạng, FIX-S6-01)

| Step | Nội dung | Verdict | Thời điểm | Nguồn |
|---|---|---|---|---|
| 1 | Discovery & Audit | ACCEPTED | 09/12/2026 ~20:54 VN | `step1-report.md` |
| 2 | Database (migration U2, Prisma, DB tests) | ACCEPTED | 10/12/2026 ~13:49 VN | `step2-report.md`, `step2-review-notes.md` |
| 3 | Backend API (7 endpoints, lock protocol, audit, cache) | ACCEPTED | 11/12/2026 ~23:02 VN | `step3-report.md`, `step3-review-notes.md` |
| 4 | Admin UI (`/vehicles/applications`, Q4-01…07) | ACCEPT WITH CONDITIONS | 12/12/2026 ~09:16 VN | `step4-report.md`, `step4-review-notes.md` |
| 5 | Documentation & Formal Regression (FIX-S5-01…12) | ACCEPT WITH CONDITIONS | 12/12/2026 ~21:08 VN | `step5-report.md`, `step5-review-notes.md` |
| 6 | Final Acceptance & Handoff | Đang nghiệm thu hồ sơ này | 13/12/2026 | `step6-plan.md`, `step6-review-notes.md` |

Step 4/Step 5 là ACCEPT WITH CONDITIONS — không được diễn đạt thành ACCEPTED tuyệt đối. AC-15 là ACCEPT WITH CONDITIONS — không rút gọn thành PASS.

### AC-01…AC-15 trạng thái cuối

| AC | Nội dung | Trạng thái cuối | Nguồn nghiệm thu | Ghi chú / giới hạn |
|---|---|---|---|---|
| AC-01 | Schema đúng ERD | PASS | Step 2 + Step 5 crosscheck X-24…X-29 | GAP-1d-01 OPEN riêng (§7) |
| AC-02 | Migration PostgreSQL thật | PASS | Step 2 | Migration safety dữ liệu thật NOT VERIFIED |
| AC-03 | Make+Model required | PASS | Step 2/3 | — |
| AC-04 | Nullable PD-02 | PASS | Step 2/3 | General = `year IS NULL` |
| AC-05 | Minimum fitment PD-01 | PASS | Step 3 API + Step 4 UI | — |
| AC-06 | U2 NULLS NOT DISTINCT | PASS | Step 2; đồng bộ 5 tài liệu Step 5 | Đúng 5 cột |
| AC-07 | Referential integrity + FK Restrict | PASS phần đã nghiệm thu | Step 2/3 | Attach/detach NOT VERIFIED → M04-05 |
| AC-08 | Create API | PASS | Step 3 (+ UI Step 4) | Fitment + General |
| AC-09 | Read detail/list/pagination | PASS kèm giới hạn | Step 3 | Cache counts TTL 86400 có thể cũ |
| AC-10 | Update API | PASS | Step 3 | D-07 không chuyển loại |
| AC-11 | Delete FK Restrict + authorization | PASS phần đã nghiệm thu | Step 3; 409 kiểm chứng thật Step 4 | Attach/detach → M04-05 |
| AC-12 | Admin CRUD UI validation | PASS | Step 4 + guide Step 5 | — |
| AC-13 | Permissions khớp catalog | PASS | Step 3/4/5 | Catalog 39, tripwire 19/19, allowlist 37 |
| AC-14 | Documentation/crosscheck/Redocly | PASS | Step 5 | Crosscheck 95/95, Redocly exit 0 |
| AC-15 | Regression M04-01/M04-02 không vỡ | **ACCEPT WITH CONDITIONS** | Step 5 battery R-01…R-12 | Assertions PASS toàn bộ; điều kiện: K-4 teardown INCOMPLETE (e2e exit thật 1) + lint toàn repo FAIL 19 lỗi cũ, fingerprint identical, 0 lỗi mới |

## 2. Kiến trúc + schema

Bảng `vehicle_applications`: `make_id`/`model_id` bắt buộc; `generation_id`/`variant_id`/`year` nullable. General (cấu hình chung) nhận diện bằng `year IS NULL`, không có cột `kind` (D-05). Không có `is_visible` (D-12).

- **U2:** unique index `vehicle_applications_unique_config` trên đúng 5 cột `(make_id, model_id, generation_id, variant_id, year)` với `NULLS NOT DISTINCT` (D-01/PD-04) — trùng kể cả khi các cột nullable là NULL bị chặn ở DB; General và Fitment cùng Make+Model cùng tồn tại được.
- **FK:** 4 FK tới makes/models/generations/variants, `ON UPDATE CASCADE` / `ON DELETE RESTRICT`. Xóa application bị chặn khi còn `product_vehicle_fitments` hoặc `fitment_change_logs` tham chiếu (đếm mọi physical row, kể cả product soft-delete).
- **CHECK:** `year` 1900–2100; variant bắt buộc có generation.
- **Migration:** `backend/prisma/migrations/20261210060752_m0404_vehicle_applications_unique/migration.sql`, SHA-256 `fcc2bfa1a8f312e91fe0c884bb0302584ba7e4f095eb74b4ec38181a6dc1b6b1` (đo lại Step 6, khớp gate Step 2). PostgreSQL 16.16 đã dùng (cần ≥ 15 cho `NULLS NOT DISTINCT`).
- **GAP-1d-01 OPEN:** Prisma drift hai nguồn — (a) U2 raw SQL không được Prisma biểu diễn bằng `@@unique`; (b) `DEFAULT CURRENT_TIMESTAMP` trên `updated_at` của 15 bảng không được biểu diễn bằng `@updatedAt`. Guardrail bắt buộc cho mọi migration tương lai: `--create-only` + review tay + cắt drift trước khi áp; **không bao giờ** truyền `DATABASE_URL` thật làm `--shadow-database-url` (Prisma dùng chính DB đó làm shadow và xóa sạch dữ liệu). Đóng GAP-1d-01 là task riêng, không thuộc M04-04.
- Tài liệu schema chính thức: `docs/database/ERD.md` (§3.2/§4.12/I-18), `docs/database/DATA_DICTIONARY.md`, `docs/database/PRISMA_MAPPING.md` (§5.3) — đã đồng bộ UNIQUE 5 cột ở Step 5.

Quyết định D-01…D-13 (nguồn: `step3-plan-rev03.md` ACCEPTED, `step3-report.md`): D-01 U2 như trên; D-02 Year phải nằm trong `[year_from, year_to]` của generation khi cả hai có mặt (`year_to = NULL` = còn sản xuất), ngoài range → 400 (Henry xác nhận 09/12/2026 ~21:16 VN); D-03 permission `vehicles.*` (§5); D-04/D-05 endpoints (§3); D-06 Fitment POST bắt buộc makeId+modelId+year; D-07 PATCH không chuyển General↔Fitment, Fitment không xóa Year, body rỗng → 400; D-08 audit (§3); D-09 trùng → 409 `APPLICATION_DUPLICATE`; D-10 products-by-application → M04-07, change-log lifecycle → M04-05; D-11 PD-05 chính thức; D-12 không `is_visible`; D-13 admin list filter/sort/pagination (§3).

## 3. API contract

Nguồn chính thức (đã chốt Step 5, không chép lại tại đây): `docs/api/openapi.yaml` (4 paths / 7 operations applications, operationId tổng 111), `docs/api/API_SPEC.md` §10.2/§10.7/§11.5, `docs/api/API_ERROR_CATALOG.md`.

| Operation | Permission |
|---|---|
| `GET /vehicles/applications` (public) | không cần quyền admin (`x-required-permission: null`) |
| `GET /vehicles/applications/{id}` (public, detail + 2 counts) | không cần quyền admin |
| `GET /admin/vehicles/applications` | `vehicles.view` |
| `POST /vehicles/applications` (Fitment, makeId+modelId+year) | `vehicles.create` |
| `POST /vehicles/applications/general` (General, makeId+modelId) | `vehicles.create` |
| `PATCH /vehicles/applications/{id}` (D-07) | `vehicles.update` |
| `DELETE /vehicles/applications/{id}` (hard-delete) | `vehicles.delete` |

Điểm cần nhớ cho task sau: response phẳng `{id, makeId, makeName, makeSlug, modelId, modelName, modelSlug, generationId|null, generationName|null, variantId|null, variantName|null, year|null, createdAt, updatedAt}`, detail cộng `fitmentCount` + `fitmentChangeLogCount`; envelope `{data}` / `{data, meta{page,limit,total,totalPages}}`; admin list filter `makeId/modelId/generationId/variantId/year`, page/limit mặc định 1/20 tối đa 100, sort make name → model name → year NULL cuối → createdAt → id; không có `q`. Error contract: 400 `VALIDATION_ERROR` kèm `details[{field,code,message}]` (gồm `PARENT_NOT_FOUND` từng field), 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `VEHICLE_NOT_FOUND`, 409 `APPLICATION_DUPLICATE`/`APPLICATION_PARENT_CHANGED`/`VEHICLE_HAS_CHILDREN` (kèm `details[]` counts), 415 `UNSUPPORTED_MEDIA_TYPE`, 429 `RATE_LIMITED` (`retryAfter` + header `Retry-After`), 503 `DATABASE_DEADLOCK`/`DATABASE_LOCK_TIMEOUT`/`DATABASE_SERIALIZATION`/`SERVICE_UNAVAILABLE`; detail codes trong Error Catalog §13. Message tiếng Việt từ server là chuẩn — UI/docs không viết lại. Audit entityType `VEHICLE`, action `application.created`/`application.general_created`/`application.updated`/`application.deleted`, cùng transaction (D-08). Cache module `vehicles` TTL 86400, invalidate sau commit — counts trong detail có thể cũ tới hết TTL (giới hạn AC-09). Rate limit public 100/phút/IP, admin 300/phút. Concurrency: duplicate pre-check `IS NOT DISTINCT FROM` 5 cột dưới parent lock là cơ chế chính; lock order makes → models → generations → variants → applications → fitments → change logs; deadlock/serialization retry đúng một lần rồi 503. Chi tiết: `step3-report.md`.

## 4. Admin UI

Route `/vehicles/applications`, nav "Cấu hình xe" trong nhóm "Xe & Fitment" (sau Hãng xe, trước Fitment), gated `vehicles.view`. Hướng dẫn chính thức: `docs/ui-ux/ADMIN_APPLICATIONS.md` (Step 5); navigation/sitemap/RBAC: `docs/ui-ux/ADMIN_NAVIGATION.md`, `ADMIN_SITEMAP.md`, `RBAC_MATRIX.md`.

Q4-01…Q4-07 (Henry xác nhận 12/12/2026 08:35 VN; nguồn `step4-plan-rev02.md` ACCEPT WITH CONDITIONS, `step4-report.md`): Q4-01 nav/route/quyền + hai nút "Thêm cấu hình theo năm"/"Thêm cấu hình chung"; Q4-02 cascade load đủ trang `limit=100` lặp theo `totalPages`, >1000 option một cấp thì dừng/báo cáo; Q4-03 detail counts qua public detail (cache TTL 86400), không admin detail endpoint; Q4-04 không filter riêng General/Fitment, badge "Chung"/năm; Q4-05 pagination cố định 20; Q4-06 hai nút tạo riêng, loại khóa khi mở; Q4-07 edit General chỉ make/model. Hành vi chính: PATCH diff-only không gửi `{}`, xóa Generation gửi cả generation+variant null, counts chỉ load khi mở Xem/Delete và lỗi load không coi là 0, 409 `details[]` hiện nguyên văn nhãn "Số bản ghi liên kết fitment", lỗi server nguyên văn không auto-retry, 429 khóa gửi lại theo `retryAfter`.

## 5. Permission

Chỉ dùng catalog sẵn có: `vehicles.view/create/update/delete` (D-03); catalog giữ nguyên **39** permission, không tạo `fitments.*`/`applications.*`. Tripwire `backend/src/rbac/guard-coverage.spec.ts`: handlers 74, `APPROVED_PUBLIC_ALLOWLIST` **37** (Step 5 thêm 2 public GET applications, Q5-02 Henry duyệt), `PENDING_STEP5_OPERATIONS` đã xóa; tripwire 19/19.

## 6. Bằng chứng nghiệm thu

Số liệu trích từ report đã ACCEPT; subset không cộng trùng vào tổng.

- **Step 2** (`step2-report.md`): constraint e2e 47/47 chạy hai lần; migration deploy dev+test exit 0 (7 migrations). Caveat: DB trống/fixture.
- **Step 3** (`step3-report.md`): unit 659/659 (58 suites) exit 0; e2e full 748/748 assertions (24 suites) nhưng Jest không tự thoát (K-4), SIGTERM sau summary, exit thật 1; applications + concurrency e2e 70/70 (subset của e2e full); tripwire 19/19 (subset của unit); lint toàn repo FAIL 19 lỗi cũ.
- **Step 4** (`step4-report.md`): admin Vitest 787/787 (60 files) exit 0; typecheck/lint/build exit 0; CDP rerun trên artifact cuối **18 CHECK PASS lines** exit 0, gồm delete 409 `VEHICLE_HAS_CHILDREN` kiểm chứng thật bằng fixture hợp lệ và backend 403 khi thu hồi quyền giữa phiên.
- **Step 5** (`step5-report.md`, battery R-01…R-12 trên một môi trường, 12/12/2026): R-01 unit 659/659 exit 0; R-02 e2e 748/748 assertions, teardown INCOMPLETE (K-4), exit thật 1; R-03 applications 70/70 exit 0 (subset R-02); R-04 tripwire 19/19 exit 0 (subset R-01); R-05 admin Vitest 787/787 exit 0; R-06 typecheck backend+admin exit 0/0; R-07 lint admin + tripwire file exit 0, lint toàn repo FAIL đúng 19 lỗi cũ `backend/test/prisma-constraints.e2e-spec.ts`, fingerprint identical baseline, 0 lỗi mới, exit 1; R-08 build backend+admin exit 0; R-09 crosscheck docs 95/95 exit 0; R-10 Redocly 0 errors, 1 warning có sẵn, exit 0; R-11 Prisma validate + migrate status 7/7 dev/test + permissions 39/39; R-12 CDP không chạy theo Q5-04 (N/A có lý do, dựa evidence Step 4 đã ACCEPT).
- **Step 6** (13/12/2026): không chạy lại battery (Q6-03); chỉ kiểm tra toàn vẹn hồ sơ (git/manifest/grep/crosscheck tài liệu) — kết quả trong `~/workspace/seecar/m04-04/step6-report.md` + `logs/m0404-step6-*.log`.
- Lưu ý: verdict ChatGPT dựa trên báo cáo/log Muse cung cấp, ChatGPT không tự chạy lại trên VM.

## 7. Giới hạn mở + dependency (nguyên trạng, FIX-S6-02)

Đóng phạm vi M04-04 không đồng nghĩa các mục dưới đã giải quyết.

| Hạng mục | Trạng thái | Task / điều kiện xử lý sau |
|---|---|---|
| K-4 Jest e2e teardown leak (BullMQ), exit thật 1 | OPEN | Task riêng nếu Henry duyệt; không phải assertion failure |
| Lint toàn repo 19 lỗi prettier cũ (`backend/test/prisma-constraints.e2e-spec.ts`, Step 2) | FAIL, 0 lỗi mới | Task riêng nếu Henry duyệt; không sửa mỹ thuật hồi tố trong M04-04 |
| GAP-1d-01 Prisma drift (U2 raw SQL + 15 `updated_at` defaults) | OPEN | Task riêng; guardrail §2 áp dụng ngay cho mọi migration |
| Real-data migration safety (U2 mới chạy DB trống/fixture) | NOT VERIFIED | Chạy preflight duplicate trên DB đích có dữ liệu thật trước khi áp |
| Q-11 nguồn dữ liệu hãng/dòng xe thật | Đang triển khai riêng | Henry quyết lấy dữ liệu thật nạp DB 13/12/2026; chưa xong tại thời điểm đóng M04-04 |
| Implicit FK lock graph | NOT VERIFIED | Kiểm chứng khi có task concurrency riêng |
| Cache invalidate-failure | NOT VERIFIED | Kiểm chứng khi có task riêng |
| Attach/detach `product_vehicle_fitments` + fitment change log lifecycle (FR-027/FR-033) | Ngoài phạm vi M04-04 | M04-05 (dependency M03-01, M04-04; gate PD-09) |
| Products-by-application/compatibility + vehicle selector (FR-023/024/025) | Ngoài phạm vi M04-04 | M04-07 |
| M04-03 variants/engines | Deferred | Re-scope riêng (variants đã ở M04-02; engines chưa có schema/FR) |
| Docker runtime / CI / production | NOT VERIFIED | Container không chạy được trên VM Muse (compose-validate only); kiểm chứng trên máy Henry/CI khi có điều kiện |

Dependency thứ tự đề xuất (Q6-06 — chỉ đề xuất, Henry/PM giao task): M04-05 trước (mở khóa M04-06 import, M04-08 display, M03-10 reverse lookup đều phụ thuộc M04-05), rồi M04-07; M04-03 chỉ sau re-scope; task riêng K-4/lint/GAP-1d-01 theo ưu tiên Henry chọn (GAP-1d-01 nên trước migration tiếp theo bất kỳ). Không tự mở task nào từ handoff này.

## 8. Git bàn giao

Đo tại Step 6, 13/12/2026 (log `logs/m0404-step6-baseline.log`, manifest `step6-baseline-manifest.txt` ngoài repo):

- Branch `feature/M03-02-categories-brands`, HEAD `acd5ebae7eee047a37cc33c30054afe89d533f63`.
- Trước Step 6: working tree **44 dòng chưa commit** (20 modified + 24 untracked, 0 deleted), đối chiếu từng đường dẫn identical với `step5-git-status-final.txt`; manifest SHA 45 file expanded: 33/35 file baseline Step 5 không đổi, đúng 2 file đổi trong Step 5 (`guard-coverage.spec.ts` Q5-02, `tasks/M04-04.md` Q5-01); migration U2 SHA khớp §2.
- Phân loại theo Step: Step 2 — `backend/prisma/schema.prisma` (comment), `backend/test/prisma-constraints.e2e-spec.ts`, migration U2 (untracked); Step 3 — backend applications controller/service/mapper/dto + specs, concurrency/applications e2e, `vehicles.errors.ts`, `vehicles.module.ts`, audit service + spec, guard-coverage spec; Step 4 — admin applications page + 5 component + specs, `vehicles-api.ts` + spec, `AdminShell.tsx` + spec; Step 5 — 9 docs modified (`docs/api/` ×3, `docs/database/` ×3, `docs/ui-ux/` ×3), `docs/ui-ux/ADMIN_APPLICATIONS.md` mới, `tasks/M04-04.md` (untracked từ trước, cập nhật nội dung), tripwire 2 chỗ. Step 6 chỉ thêm/sửa `docs/project-management/` (handoff này + 6 file quản lý).
- Tại thời điểm soạn handoff (trước đóng): chưa commit/push/merge, không chạm `main`/PR #3. Sau đó Henry chọn phương án 1 (§8): commit gộp Steps 2–6 `9f73838` đã push branch `feature/M03-02-categories-brands` 13/12/2026, chưa merge, không chạm `main`/PR #3.

### Phương án commit/push/PR trình Henry (Q6-05 — chỉ trình, không thực hiện)

1. **Một commit gộp Steps 2–6 trên branch hiện tại, push branch, PR riêng sau:** nhanh, ít thao tác; nhược điểm diff lớn (DB+API+UI+docs), review khó tách theo Step, lẫn với lịch sử dài của branch `feature/M03-02-categories-brands`.
2. **Tách commit theo Step (2/3/4/5/6) trên branch hiện tại:** lịch sử rõ, revert từng phần được; nhược điểm phải tách file cẩn thận (một số file bị sửa ở nhiều Step như `guard-coverage.spec.ts`, `tasks/M04-04.md` — tách theo nội dung cần staging từng phần), tốn thời gian kiểm chứng lại từng commit.
3. **Branch riêng cho M04-04 từ HEAD hiện tại rồi commit/push/PR:** cô lập khỏi branch dài, PR review sạch; nhược điểm branch hiện tại và branch mới dễ lệch nhau nếu công việc khác tiếp tục trên branch cũ, cần quyết định branch nào là chính.
4. **Chưa commit, giữ working tree:** không rủi ro tích hợp sai; nhược điểm rủi ro mất mát toàn bộ Steps 2–6 nếu VM/máy sự cố, task sau (M04-05) phải làm trên working tree chưa commit.

PR #3 đang OPEN/paused, không thuộc phạm vi Step 6 — xử lý ra sao là quyết định riêng của Henry cùng lúc với phương án trên.

## 9. Điều kiện đóng + việc còn lại của Henry

Điều kiện đóng M04-04 (§3.3 plan Step 6, Q6-04 Henry đã xác nhận nguyên tắc 13/12/2026): chỉ ghi DONE khi đủ (a) ChatGPT ACCEPT (hoặc ACCEPT WITH CONDITIONS) hồ sơ handoff + housekeeping Step 6; (b) Henry xác nhận đóng task; (c) giới hạn mở §7 đã ghi nguyên trạng trong handoff + docs quản lý kèm task/điều kiện xử lý; (d) quyết định commit/push/PR của Henry đã rõ. AC-15 ACCEPT WITH CONDITIONS không chặn đóng nếu (a)–(d) đủ, nhưng điều kiện K-4/lint phải nằm trong hồ sơ đóng (đã ghi §6/§7). Điều kiện (a)–(d) đã đủ 13/12/2026: Step 6 ACCEPT WITH CONDITIONS, Henry xác nhận đóng ~07:04 VN, giới hạn mở ghi nguyên trạng, commit gộp `9f73838` đã push — M04-04 ghi **DONE**.

Việc Henry đã quyết 13/12/2026: phương án commit 1 (§8, đã thực hiện), xác nhận đóng M04-04, Q-11 lấy dữ liệu thật nạp DB (đang triển khai riêng). Còn chờ Henry: PR #3/merge; (3) có mở task riêng K-4/lint/GAP-1d-01 không, thứ tự ưu tiên; (4) task tiếp theo M04-05 hay M04-07 hay M04-03 re-scope; (5) xác nhận đóng M04-04 sau verdict Step 6 của ChatGPT.
