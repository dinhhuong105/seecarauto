# Trang xe công khai — PUBLIC_VEHICLES (M04-07, 14/12/2026)

SeeCar Auto — Phụ tùng ô tô Chính Hãng - Giá Tốt. SĐT/Zalo: 0886706338.

## Routes
- `/vehicles` — danh mục hãng xe. `/vehicles/[make]` — dòng xe của hãng.
- `/vehicles/[make]/[model]?year=&applicationId=` — chọn cấu hình + phụ tùng tương thích. URL ưu tiên hơn session; `applicationId` phải thuộc đúng hãng/dòng/năm, sai/ẩn/đã xóa → chọn lại, không lấy cấu hình đầu tiên.
- Slug hãng/dòng sai hoặc ẩn → HTTP 404 thật. Lỗi API hiển thị lỗi + thử lại, không biến thành danh sách rỗng.

## Selector
Home/Header dùng chung một trạng thái, nhớ trong session, xóa lựa chọn được. Cascade hãng → dòng → Năm xe, tải hết trang lựa chọn, chống race. Nhiều cấu hình cùng năm: khách chọn thêm cấu hình, không tự chọn. Chưa chọn cấu hình: không gọi API phụ tùng, không gộp mọi năm. General chỉ khi khách chủ động chọn.

## Danh sách phụ tùng
Exact + General cùng make/model từ backend, dedupe cấp Product. Lọc category/brand, sort, pagination phía server. Hết hàng vẫn hiện kèm nhãn. Rỗng: "Chưa tìm thấy phụ tùng phù hợp", danh mục đang cập nhật, liên hệ Zalo 0886706338 — không khẳng định xe không có phụ tùng tương thích (dữ liệu phụ tùng thật hiện chưa nhập).

## Năm xe
Nhãn "Năm xe": có thể là năm đời xe (NHTSA model-year) hoặc năm lưu hành tại Việt Nam (quyết định Henry 13/12/2026). Không nhãn nguồn cho khách, nguồn năm không phải bằng chứng tương thích. Chưa chắc cấu hình → liên hệ SeeCar Auto.

## SEO
Canonical không query; URL có query (year/applicationId/filter) `noindex`, canonical về trang dòng xe. Trang model `noindex, follow` mặc định (nội dung mỏng, GAP-M07-SEO-01 OPEN — chưa cơ chế chọn model có sản phẩm). `/vehicles` + trang hãng index. Sitemap 60 URL: `/` + `/vehicles` + 58 hãng, không model/query. Robots chỉ chặn `/search`.
