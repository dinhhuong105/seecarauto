# M04-05 HANDOFF — Attach/Detach Fitment + Change Log (DONE — Henry xác nhận đóng 14/12/2026; Step 6 ACCEPT WITH CONDITIONS)

Trạng thái: **DONE (Henry xác nhận đóng 14/12/2026; commit gộp Steps 2–6 `f2e2535` đã push branch `feature/M03-02-categories-brands`, chưa merge, không chạm `main`/PR #3)**
(Step 6 ACCEPT WITH CONDITIONS, ChatGPT 13/12/2026).
Branch `feature/M03-02-categories-brands`, base HEAD
`5d288ddc38bbfb9b9b925f6626fc769b89f96d25` (M04-04 DONE).
Hồ sơ làm việc: `~/workspace/seecar/m04-05/` (plan/checklist/
evidence/logs từng Step). Brief: `tasks/M04-05.md`.

## 1. Verdict Step 1–6 (giữ nguyên, không nâng cấp)

| Step | Nội dung | Verdict PM |
| --- | --- | --- |
| 1 | Discovery + Plan Rev02 (C01–C06) | ACCEPT WITH CONDITIONS |
| 2 | Database & Environment, fixture test DB | ACCEPTED |
| 3 | Backend API 6 operation + audit FITMENT | ACCEPT WITH CONDITIONS (nghiệm thu cuối; GAP-M05-AUDIT-01 CLOSED) |
| 4 | Admin UI "Xe tương thích" + S4-RPT-FIX-04 | ACCEPT WITH CONDITIONS (GAP-M05-UI-01 OPEN phương án A) |
| 5 | Documentation / Formal Regression | ACCEPT theo báo cáo / ACCEPT WITH CONDITIONS; tổng thể **ACCEPT WITH CONDITIONS** |
| 6 | Final Acceptance & Handoff (file này) | ACCEPT WITH CONDITIONS |

Quyết định Henry: PD-M05-01…06 + triển khai liên tục (13/12/2026);
hai ngữ nghĩa year Q-11/Q-12 giữ nguyên (NHTSA = model-year,
VN = năm lưu hành). Công cụ gắn phụ tùng ≠ dữ liệu tương thích
kinh doanh thật đã xác minh/nhập đầy đủ.

## 2. Traceability AC-01…12 (plan-rev02 ↔ FR-027/FR-033)

| AC | Nội dung | Evidence | Trạng thái/giới hạn |
| --- | --- | --- | --- |
| AC-01 | Attach đơn + note, trùng 409, 404 đúng contract | Step 3 e2e 19/19, unit 673/673 | PASS |
| AC-02 | Bulk ≤500 đầu vào, atomic, skipped, dedupe counts | Step 3 e2e + concurrency điều phối lock thật | PASS; payload UI submit đủ 500 ID chưa evidence trực tiếp |
| AC-03 | Detach xóa fitment, 404 không log giả | Step 3 e2e detach‖detach 1×200/1×404, 1 log | PASS |
| AC-04 | Change log + audit cùng transaction, admin từ auth | Rollback audit/log fail count 0; audit 8/37 | PASS; append-only tầng API, hard-delete product cascade lịch sử |
| AC-05 | List theo product + application, pagination | Step 3 e2e hai chiều | PASS; hiển thị khách là M04-07, chưa làm |
| AC-06 | Change log theo product, mới nhất trước | Step 3/4 history pagination | PASS qua API; UI soft-delete xem mục 4 |
| AC-07 | Permission PD-M05-05, 401/403, tripwire | Tripwire 80/37/39 pending 0 (Step 5) | PASS |
| AC-08 | FK Restrict M04-04 + attach‖DELETE concurrency | Step 3 concurrency pg_stat_activity/pg_blocking_pids | PASS phạm vi đã kiểm; implicit FK lock graph NOT VERIFIED |
| AC-09 | Admin UI cascade/bulk/General/detach/log | Vitest 802/802, CDP artifact cuối 11/11 | PASS có giới hạn mục 4 |
| AC-10 | Nhãn nguồn year (kế hoạch 4 → thực tế 5 trạng thái) | Provenance tests ID+tuple+updatedAt | PASS có giới hạn mục 6 |
| AC-11 | Docs OpenAPI/API_SPEC/Error/RBAC/guide | Crosscheck 26/26, Redocly 0 errors 1 warning cũ | PASS |
| AC-12 | Regression + cache counts; K-4/lint/GAP-1d-01 OPEN | Battery R-01…11 mục 5 | ACCEPT WITH CONDITIONS (K-4 exit 124, lint FAIL 19 cũ) |

## 3. Kiến trúc và API

- 6 operation admin (prefix `/api/v1`): POST
  `admin/products/{productId}/fitments` 201; POST `.../fitments/bulk`
  200 `{requested,unique,attached,skipped,fitments,warnings}`;
  DELETE `.../fitments/{vehicleApplicationId}` 200; GET list theo
  product; GET `admin/vehicles/applications/{applicationId}/fitments`;
  GET `.../fitment-change-logs`. Quyền `products.update` (gắn/gỡ),
  `products.view` (đọc); catalog 39, không quyền mới.
- Bulk: tối đa 500 ID đầu vào trước dedupe, một transaction
  atomic, ID không tồn tại rollback toàn lô liệt kê mọi ID lỗi,
  đã gắn = `skipped` không sửa note/không log giả. General
  (`year=null`) bắt buộc `confirmGeneral` kiểm ở backend trên bản
  ghi đã khóa; overlap General + theo năm chỉ cảnh báo
  `GENERAL_YEAR_OVERLAP`, giữ cả hai.
- Transaction READ COMMITTED, khóa products → applications (UUID
  tăng dần) → fitments → change_logs → audit_logs, kiểm trạng thái
  sau khóa; fitment + change log + audit cùng commit/rollback.
  Audit `FITMENT` + `fitment.attached/detached/bulk_attached`
  (8 entity type/37 action), entityId đơn = fitment, bulk = product.
- Provenance `yearSource` 5 trạng thái NHTSA/VN/NHTSA_VN/GENERAL/
  UNKNOWN, snapshot ID + tuple + `updatedAt` (4.304 cấu hình:
  NHTSA 3.352/VN 757/cả hai 195 tại thời điểm snapshot).
- Cache: invalidate vehicles/products + catalog-sync enqueue sau
  commit, mỗi cơ chế tối đa 3 lần tổng cộng, thất bại không
  rollback; counts 0→1→0, changeLogCount 0→1→2 đã kiểm qua API.
  Không cam kết stale tối đa 24 giờ (TTL 86.400s chỉ là cấu hình).
- Schema không đổi, không migration mới (7/7); U2 SHA-256
  `fcc2bfa1a8f312e91fe0c884bb0302584ba7e4f095eb74b4ec38181a6dc1b6b1`.

## 4. Admin UI

Mục "Xe tương thích" trong chi tiết sản phẩm: danh sách đã gắn
20/trang + nhãn nguồn 5 trạng thái, cascade hãng → dòng chọn
nhiều cấu hình (giữ selection qua đổi cascade/trang, chặn 501),
gắn hàng loạt + ghi chú, General cảnh báo + xác nhận riêng gắn
với tập đã chọn, gỡ có hộp thoại, lịch sử gắn/gỡ từ server.
Vitest 802/802 (62 files), CDP artifact cuối 11/11 desktop 1280 +
mobile 390. Giới hạn: selector không nhãn nguồn (chỉ "Năm xe" +
cảnh báo hai ngữ nghĩa, S4-FIX-08); "(đã gắn)" chỉ theo trang
hiện tại, `skipped` backend là thẩm quyền cuối;
**GAP-M05-UI-01 OPEN phương án A** — trang chi tiết sản phẩm
soft-delete trả 404 nên không xem fitment/lịch sử qua giao diện
(backend list/history vẫn hỗ trợ, mutation 404).

## 5. Formal regression Step 5 (R-01…11, exit thật)

R-01 unit 673/673 exit 0; R-02 full E2E 767/767 assertions
26/26 suites, **K-4 teardown INCOMPLETE exit 124** (timeout
1500s); R-03 fitments+concurrency 19/19 exit 0; R-04 tripwire
20/20 (80 handlers/37 public/39 catalog/pending 0); R-05 admin
802/802 exit 0; R-06 typecheck 0/0; R-07 lint file sửa 0, toàn
repo **FAIL đúng 19 lỗi cũ** (prettier, một file, 0 mới);
R-08 build 0/0; R-09 crosscheck 26/26 exit 0 (lần đầu 25/26
exit 1 giữ hồ sơ); R-10 Redocly 0 errors, 1 warning cũ;
R-11 prisma validate/migrate 7/7, permissions 39/39.
VM thay giữa Step 5 trước battery; toàn bộ R-01…11 chạy sau
dựng lại trên working tree cuối, dev khôi phục 58/690/4.304.

## 6. Giới hạn/GAP mang sang + dependency

GAP-M05-AUDIT-01 CLOSED; GAP-M05-UI-01 OPEN-A; K-4 OPEN
(exit 124); lint repo FAIL 19 cũ; GAP-1d-01 OPEN; implicit FK
lock graph NOT VERIFIED; real-data migration safety NOT
VERIFIED; provenance UNKNOWN khi UUID không khớp snapshot
(hiện tại sau khôi phục DB) + raw SQL không bump `updated_at`;
selector không nguồn; "(đã gắn)" theo trang; payload UI 500 ID
chưa evidence trực tiếp; hai ngữ nghĩa year giữ quyết định
Henry; dữ liệu tương thích thật chưa xác minh; Docker/CI/
production NOT VERIFIED. Dependency tiếp theo (không tự mở):
M04-07 hiển thị/tra cứu khách, M04-06 import Excel, M04-03
re-scope, housekeeping lệch M04-01/M04-02, merge/PR #3.

## 7. Git handoff (trước housekeeping Step 6: 21 mục)

11 modified + 10 untracked (thư mục `backend/src/fitments/`
mở rộng 9 file → 28 đường dẫn). SHA-256 rút gọn 12 ký tự;
manifest đầy đủ 21 file Step 3/4 trong
`~/workspace/seecar/m04-05/step5-execution-checklist.md`
(20/21 nguyên, guard-coverage đổi đúng ngoại lệ tripwire).

```text
M  admin/src/app/(admin)/products/[id]/page.tsx 92dbd503b58f
M  backend/src/app.module.ts b45abf4f622c
M  backend/src/rbac/audit.service.spec.ts e6c01f757468
M  backend/src/rbac/audit.service.ts 7ce6974077e8
M  backend/src/rbac/guard-coverage.spec.ts 05246e3a340a
M  docs/api/API_ERROR_CATALOG.md cb851f7f11d4
M  docs/api/API_SPEC.md 099bac37e789
M  docs/api/openapi.yaml 5514bd8f2a10
M  docs/database/DATA_DICTIONARY.md 36ef05910c54
M  docs/database/ERD.md c6e9b12e426b
M  docs/ui-ux/RBAC_MATRIX.md bfc2ac09c763
?? admin/src/components/products/FitmentHistory.tsx d0e31791c5b8
?? admin/src/components/products/ProductFitments.spec.tsx d5f098477780
?? admin/src/components/products/ProductFitments.tsx ed44302e1ffe
?? admin/src/lib/fitments-api.spec.ts c20ab515421c
?? admin/src/lib/fitments-api.ts eebf386ea012
?? backend/src/fitments/ (9 file: dto 6de1979cd31c, controller
   a046f795b4e7, errors c578e10538f7, mapper e21d3644f332,
   module 9f62e1c9c990, service.spec 2f9f4f7b607e,
   service ea952a66e45e, provenance-data f8bc4ece2a52,
   provenance 7a81af4533fd)
?? backend/test/fitments-concurrency.e2e-spec.ts 2047ee85d27a
?? backend/test/fitments.e2e-spec.ts 9f302647985c
?? docs/project-management/tasks/M04-05.md (brief, Step 6 cập nhật)
?? docs/ui-ux/ADMIN_FITMENTS.md 973c9faa4f56
```

Phương án commit trình Henry — Henry đã chọn phương án 1 ngày
14/12/2026, commit gộp `f2e2535` đã push branch
`feature/M03-02-categories-brands` (chưa merge, không chạm
`main`/PR #3); các phương án đã trình:
1. **Khuyến nghị: một commit gộp Steps 2–6** + push branch hiện
   tại (tiền lệ M04-04 Henry đã chọn); merge `main`/PR #3 riêng.
2. Tách commit backend/UI/docs — lịch sử rõ hơn, nhiều thao tác.
3. Chưa commit — giữ working tree, rủi ro khi VM thay/remote lệch.

## 8. Housekeeping Step 6 + điều kiện đóng

Chỉ sửa 6 file quản lý (`tasks/M04-05.md`, CHANGELOG,
CURRENT_STATE, TASK_BOARD, PRODUCT_BACKLOG, SPRINT_PLAN) + tạo
file handoff này; không sửa backend/UI/schema/migration/test/
tài liệu kỹ thuật Step 5, không đồng bộ hàng loạt task khác.
DONE: Henry xác nhận đóng 14/12/2026, commit gộp `f2e2535` đã
push branch `feature/M03-02-categories-brands` (verdict Step 6
ACCEPT WITH CONDITIONS 13/12/2026); chưa merge, không chạm
`main`/PR #3.
