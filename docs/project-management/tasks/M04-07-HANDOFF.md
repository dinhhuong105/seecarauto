# M04-07 HANDOFF — Public Vehicle Pages (Step 6, 14/12/2026)

Trạng thái: **ACCEPTED — chờ Henry quyết commit/push/đóng task** (Step 6
Final Acceptance & Handoff **ACCEPT WITH CONDITIONS**, ChatGPT PM
14/12/2026; toàn bộ Steps 1–6 hoàn tất nghiệm thu). **Chưa DONE, chưa
commit/push/merge, không
chạm `main`/PR #3.** Base HEAD `4c8ff27a3402ab309fe500b8ebc105a1852c61e7`
(M04-05 DONE), branch `feature/M03-02-categories-brands`.
Henry duyệt PD-M07-01…06 theo khuyến nghị + triển khai liên tục 14/12/2026:
full scope catalogue/hãng/dòng/selector; năm `?year=` (+`applicationId` khi
chọn cấu hình cụ thể); filter category+brand+sort+pagination; General hiện
mọi năm cùng dòng dedupe; hết hàng hiện kèm nhãn; home selector thật +
header, nhớ session.

## Verdict từng step (giữ nguyên, S6-C01)

| Step | Nội dung | Verdict PM |
|---|---|---|
| 1 | Discovery + Plan Rev02 FIX-M0407-01…08 | ACCEPT WITH CONDITIONS |
| 2 | Environment/data khôi phục 58/690/4.304 | ACCEPT WITH CONDITIONS (bảng Step 6 ghi ACCEPTED) |
| 3 | Backend products-by-application | ACCEPT WITH CONDITIONS — nghiệm thu cuối sau evidence E01…04 |
| 4 | Frontend routes/selector/SEO | ACCEPT WITH CONDITIONS — nghiệm thu cuối, FIX-SEO-01/02 ACCEPTED |
| 5 | Docs + Formal Regression R-01…12 | ACCEPT WITH CONDITIONS (docs ACCEPT theo báo cáo; regression ACCEPT WITH CONDITIONS) |
| 6 | Handoff này | ACCEPT WITH CONDITIONS (ChatGPT PM 14/12/2026) — S6-C01…08 PASS theo báo cáo, S5-DEVIATION-01 ACCEPT |

## Đã triển khai

- Backend `GET /api/v1/vehicle-applications/{id}/products` public:
  exact + General cùng make/model, dedupe cấp Product trước pagination,
  không mở rộng năm/generation/variant khác; chỉ PUBLISHED chưa xóa mềm,
  hết hàng hiện; application/parent (make/model/generation/variant) ẩn →
  404 `VEHICLE_NOT_FOUND`, UUID sai 400; filter
  categorySlug/brandSlug/sort/page/limit; cache `products:` TTL 300s,
  invalidation sau commit retry 3 tổng, failure không rollback/không cam
  kết stale tối đa. Tripwire **81 handlers / 37 public allowlist /
  39 catalog / 117 operationIds**.
- Frontend `/vehicles`, `/vehicles/[make]`,
  `/vehicles/[make]/[model]?year=&applicationId=`; selector Home/Header
  state chung session (URL ưu tiên session, applicationId chết → chọn lại,
  nhiều cấu hình cùng năm không tự chọn, chưa chọn không gọi products/
  không gộp, General chủ động chọn); cascade race-guard + tải hết trang;
  filter/sort/pagination server; empty/lỗi phân biệt + Zalo **0886706338**;
  nhãn "Năm xe" + cảnh báo hai ngữ nghĩa, không hiện `isVisible`.
- SEO: canonical không query, URL query noindex, trang model
  `noindex,follow` mặc định (mỏng), `/vehicles` + hãng index, sitemap
  **60 URL** (`/`+`/vehicles`+58 hãng, 0 model/query), robots chỉ chặn
  `/search`. BUILD_ID artifact cuối Step 4: **`AfgPQzOp0rF6rzokCJv-z`**
  (CDP SEO 10/10 trên artifact này; CDP dev 9/9 + fixture TEST 8/8 thuộc
  artifact trước FIX-SEO, không gộp thành một lần kiểm thử; Step 5 rebuild
  frontend BUILD_ID khác do docs-only, code không đổi).
- Docs: OpenAPI params + 400/404/429/503, API_SPEC §11.5, Error Catalog,
  RBAC_MATRIX, guide `docs/ui-ux/PUBLIC_VEHICLES.md`, brief `M04-07.md`.

## AC-01…12 traceability (S6-C02)

| AC | FR | Evidence | Kết quả |
|---|---|---|---|
| AC-01 cascade chỉ con của cha, phân biệt gen/variant | FR-024 | Vitest selector + CDP cascade Toyota→Vios→2023 | PASS theo evidence |
| AC-02 exact+General dedupe trước pagination | FR-023 | e2e E01 Product ID thật, overlap/total/biên trang | PASS |
| AC-03 ẩn/không tồn tại 404, rỗng 200 empty | FR-023 | e2e E02 từng cấp parent + CDP empty | PASS |
| AC-04 chỉ PUBLISHED chưa xóa, giá/kho thật | FR-023 | e2e draft/hidden/deleted loại, hết hàng hiện; fixture CDP giá thật | PASS |
| AC-05 gắn/gỡ phản ánh sau invalidate, failure giới hạn stale | FR-027 khách | e2e E03 mutation service thật + stale→fresh | PASS có giới hạn ghi rõ |
| AC-06 session nhớ/đổi/xóa, storage lỗi không crash | FR-025 | Vitest provider + CDP chip/reload (hard-filter search = M04-09, ngoài phạm vi) | PASS trong phạm vi đã chốt |
| AC-07 URL English `?year=`+applicationId, canonical | FR-023 | Vitest + CDP reload/canonical | PASS |
| AC-08 "Năm xe" hai ngữ nghĩa, không nhãn nguồn | FR-023/024 | Vitest text + CDP | PASS |
| AC-09 empty Zalo 0886706338, lỗi tách empty | FR-023 | CDP dev/fixture; lỗi 500/429/mạng Vitest (503 riêng NOT VERIFIED) | PASS có giới hạn |
| AC-10 SEO metadata/canonical/sitemap/robots | FR-023 | live check + CDP SEO 10/10, sitemap 60 | PASS có GAP-SEO-01 |
| AC-11 filter/sort/pagination | FR-023 | e2e filter/sort + Vitest/CDP filter | PASS |
| AC-12 regression + tripwire, fixture không lọt dev | — | Step 5 R-01…12 (dưới) | ACCEPT WITH CONDITIONS (K-4/lint19) |

## Formal regression Step 5 (số thật)

Unit **673/673**; full e2e **775/775, 27/27 suites, exit 124 K-4 teardown
INCOMPLETE** (assertions PASS, không cộng trùng targeted); targeted M04-07
**8/8**; admin **802/802** (62 files); frontend **481/481** (31 files);
typecheck/build 3 app exit 0; lint repo **FAIL đúng 19 lỗi cũ, 0 mới**;
crosscheck 0 mismatch; Redocly 0 errors 1 warning cũ; migrate 7/7,
permissions 39/39 dev+test; tripwire 81/37/39/117.

## S5-DEVIATION-01 — Prettier ngoài docs-only (S6-C03)

Step 5 khóa docs-only nhưng đã chạy Prettier trên
`backend/test/application-products.e2e-spec.ts` (file mới Step 3, 26 lỗi
format) — ghi nhận là ngoại lệ, không mô tả Step 5 hoàn toàn docs-only.
Evidence formatting-only: lint trước sửa **45 errors, toàn bộ rule
`prettier/prettier`** (26 ở file này + 19 cũ ở
`backend/test/prisma-constraints.e2e-spec.ts`); sau sửa còn đúng **19 cũ**
(fingerprint: prisma-constraints dòng 651, 684, 712, 721, 722, 732, 733,
794, 834, 849, 875, 876, 883, 884, 891, 897, 916, 931, 952 — tất cả
prettier/prettier). SHA-256 file trước `63d8ed844b5c7651c6d2b6df24c0083f05d781c1644fca9e68211673b980dd51`
(manifest Step 5 baseline) → sau
`b5a8aba55332cf296957cf767e2eaa6a8c42a3ec6a4ed89eff1644c6f2fb715b`.
Thứ tự (UTC 14/12, timestamp log): targeted 8/8 12:26 → lint 45 lỗi
12:30:27 → Prettier (mtime file 12:30:34) → lint 19 cũ 12:31:08 → builds/
typecheck → full e2e log xong 12:37:52 (775/775 exit 124) → targeted rerun
sau Prettier 12:51:51 **8/8 exit 0**. Số test không đổi (8), không đổi
logic/assertion/fixture theo bằng chứng rule-only ở trên; không rollback,
không chạy lại full e2e theo chỉ thị PM nếu formatting-only được xác nhận.

## Git / manifest / integrity (S6-C04)

Git working tree trước Step 6: **31 mục** (25 Step 3/4 + 6 docs Step 5);
Step 6 chỉ thêm/sửa `docs/project-management/` (handoff mới + brief +
CHANGELOG/CURRENT_STATE/TASK_BOARD/PRODUCT_BACKLOG/SPRINT_PLAN).
Manifest SHA-256 từng file thay đổi/untracked (48 file khi mở thư mục):
hồ sơ ngoài repo `~/workspace/seecar/m04-07/logs/step6-manifest.txt`,
baseline Step 5 `logs/step5-manifest-before.txt`. Schema/migration diff
**0 dòng**; U2 migration SHA-256
`fcc2bfa1a8f312e91fe0c884bb0302584ba7e4f095eb74b4ec38181a6dc1b6b1` nguyên;
schema.prisma `34049f4025920953ee287ba19fe446d1af1463c94c92368dcd7b2977504f988b`.
Không harness/token/fixture trong diff; fixture TEST đã cleanup, dev
products/fitments thật **0/0**.

## GAP / giới hạn bảo lưu (S6-C05)

| Hạng mục | Trạng thái |
|---|---|
| GAP-M07-VISIBILITY-01 (category/brand ẩn parity public list, brand lộ isVisible trong API, frontend không hiện) | OPEN — giữ parity |
| GAP-M07-SEO-01 (chưa cơ chế model-có-sản-phẩm cho sitemap/index chọn lọc) | OPEN |
| GAP applications list/detail cũ không kiểm isVisible | OPEN — task riêng, không sửa M04-07 |
| GAP-M05-UI-01 | OPEN (phương án A) |
| GAP-M05-AUDIT-01 | CLOSED |
| K-4 Jest teardown | OPEN — exit 124 |
| Lint 19 lỗi cũ | FAIL pre-existing |
| GAP-1d-01 (Prisma drift U2/@updatedAt) | OPEN |
| Implicit FK lock graph | NOT VERIFIED |
| Real-data migration safety | NOT VERIFIED |
| HTTP 503 frontend riêng biệt | NOT VERIFIED (cùng nhánh 5xx đã test 500) |
| Provenance UNKNOWN sau khôi phục DB | Giới hạn đã biết |
| Hai ngữ nghĩa year (NHTSA model-year / VN lưu hành, Henry Q-12) | Giữ nguyên |
| 78 model không năm; Vios 2023–2024 | Giới hạn dữ liệu |
| Dữ liệu phụ tùng/fitment kinh doanh thật | **0/0 — chưa xác minh tương thích**; empty không đồng nghĩa không có phụ tùng |
| M04-06 Excel | Ngoài phạm vi |

## Đề xuất commit (S6-C07 — Henry quyết riêng)

Khuyến nghị PM + tiền lệ M04-04/M04-05: **một commit gộp toàn bộ M04-07**
(backend + frontend + docs + handoff), push branch
`feature/M03-02-categories-brands`, verify ls-remote; closure docs commit
nhỏ sau khi Henry xác nhận DONE. Không merge, không chạm `main`/PR #3.
Chưa thực hiện — PM đã nghiệm thu Step 6 ACCEPT WITH CONDITIONS
14/12/2026; chờ Henry quyết commit gộp/push/đóng (DONE chỉ khi Henry
xác nhận).
