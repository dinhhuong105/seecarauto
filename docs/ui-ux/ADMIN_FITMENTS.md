# Admin — Xe tương thích (Fitments)

Tài liệu hướng dẫn mục **"Xe tương thích"** trong trang chi tiết sản phẩm của Admin (M04-05 Step 4, hành vi đã triển khai 13/12/2026; Step 5 tài liệu IN_REVIEW). API contract: `docs/api/API_SPEC.md` §10.7 + §11.5 (6 operation fitment admin). Mã lỗi: `docs/api/API_ERROR_CATALOG.md`. Quyền: `docs/ui-ux/RBAC_MATRIX.md` chú thích 7.

> Nguồn dữ liệu xe **không phải bằng chứng** xác nhận phụ tùng tương thích. Admin chịu trách nhiệm lựa chọn cấu hình phù hợp và chỉ gắn khi đã có căn cứ xác nhận phụ tùng phù hợp.

## 1. Khái niệm

- **Liên kết fitment** là quan hệ một sản phẩm ↔ một **cấu hình xe** (`vehicle_applications`: hãng + dòng + thế hệ/phiên bản tùy chọn + năm), kèm ghi chú gắn kết tùy chọn. Mỗi cặp sản phẩm–cấu hình chỉ có tối đa một liên kết.
- **Cấu hình theo năm:** năm cụ thể của hãng + dòng (thế hệ/phiên bản tùy chọn). Mỗi tổ hợp là một cấu hình riêng — giao diện hiển thị thế hệ/phiên bản khi có và **không gộp các cấu hình theo năm**.
- **Cấu hình chung (General):** chỉ hãng + dòng, không giới hạn năm. Gắn General nghĩa là tuyên bố phụ tùng phù hợp với **mọi năm** của dòng xe đó — phạm vi rộng hơn nhiều so với gắn từng năm, vì vậy hệ thống yêu cầu xác nhận riêng (mục 5).
- Không có thao tác sửa liên kết/ghi chú: muốn đổi ghi chú hoặc cấu hình thì gỡ liên kết rồi gắn lại.

## 2. Vào màn hình và quyền

- Mở **Sản phẩm → chi tiết một sản phẩm**, mục **"Xe tương thích"** ở cuối trang, kèm mục **"Lịch sử gắn/gỡ"** ngay dưới.
- Quyền theo PD-M05-05 (catalog vẫn 39 permission; 4 code `fitments.*` đã seed **không** được dùng cho các thao tác này):
  - Xem danh sách đã gắn + lịch sử: `products.view`.
  - Gắn (đơn/hàng loạt) và gỡ: `products.update`.
- Không có `products.update`: danh sách/lịch sử vẫn xem được (nếu có `products.view`), nút **"Gỡ"** và khối **"Thêm cấu hình xe"** bị ẩn, màn hình báo tài khoản không có quyền gắn/gỡ. Giao diện chỉ ẩn nút — backend kiểm tra lại mọi request, quyền bị thu hồi giữa phiên sẽ nhận `403` từ server.
- Cấp riêng `fitments.view/create/update/delete` **không** cấp quyền xem/gắn/gỡ fitment.

## 3. Danh sách đã gắn

- Bảng hiển thị: **Hãng / Dòng**, **Cấu hình / Năm xe** (thế hệ/phiên bản khi có; General hiển thị "Cấu hình chung"), **Nguồn năm xe** (mục 8), **Ghi chú** ("—" khi không có), **Thao tác** (nút "Gỡ" khi có quyền).
- Phân trang cố định **20 liên kết/trang**, hiển thị tổng số liên kết và trang hiện tại; nút "Trang trước"/"Trang sau".
- Chưa gắn cấu hình nào: màn hình báo "Chưa gắn cấu hình xe nào." Tải lỗi: hiển thị message của server kèm nút **"Thử lại"** — lỗi tải không bao giờ hiển thị thành danh sách rỗng.

## 4. Chọn cấu hình và gắn hàng loạt

1. Bấm **"Chọn cấu hình xe để gắn"** để mở bộ chọn cascade hãng → dòng (→ thế hệ/phiên bản khi dữ liệu có). Chọn hãng mới chọn được dòng; đổi hãng/dòng nạp lại danh sách cấu hình của dòng đó.
2. Cấu hình của dòng đã chọn hiển thị thành hai nhóm: **"Cấu hình chung — mọi năm"** (nếu có) và **"Năm xe"** (danh sách cuộn). Đánh dấu checkbox từng cấu hình cần gắn; lựa chọn được **giữ nguyên khi đổi cascade** sang hãng/dòng khác để gắn nhiều dòng xe trong một lần.
3. Chọn tối đa **500 cấu hình mỗi lần gắn**. Đã chọn đủ 500 mà chọn thêm, màn hình cảnh báo "Chỉ chọn tối đa 500 cấu hình mỗi lần gắn." và giữ nguyên lựa chọn hiện tại; bỏ chọn một cấu hình thì chọn thêm được. Danh sách đã chọn hiển thị kèm số lượng `đã chọn/500` và nút **"Xóa lựa chọn"**.
4. Nhập **ghi chú gắn kết** tùy chọn (tối đa 2.000 ký tự, có bộ đếm ký tự) — cùng một ghi chú áp dụng cho mọi liên kết tạo trong lần gắn này.
5. Bấm **"Gắn N cấu hình đã chọn"**. Kết quả báo rõ số cấu hình mới gắn, số yêu cầu, số duy nhất và số bỏ qua vì đã gắn trước đó; nếu tất cả đã gắn trước đó, màn hình báo không có liên kết mới. Danh sách + lịch sử tự tải lại từ server sau khi gắn.

Lưu ý khi chọn:

- Nhãn **"(đã gắn)"** cạnh một cấu hình trong bộ chọn chỉ dựa trên **trang danh sách đã gắn đang hiển thị** (20 liên kết/trang): cấu hình đã gắn nhưng nằm ở trang khác sẽ không có nhãn này. Đây chỉ là gợi ý hiển thị — **backend là thẩm quyền cuối**: cấu hình đã gắn gửi lên sẽ được đếm vào số bỏ qua (`skipped`), không tạo liên kết trùng và không ghi lịch sử/audit giả.
- Bộ chọn **không hiển thị nguồn năm xe** (mục 8): nhãn trường là "Năm xe" kèm cảnh báo hai ngữ nghĩa năm. Không suy đoán nguồn của một năm cụ thể tại bước lựa chọn.
- Dòng xe chưa có cấu hình nào trong danh mục: màn hình báo rõ thay vì hiển thị danh sách trống khó hiểu.

## 5. Cấu hình chung (General) — cảnh báo và xác nhận

- Khi lựa chọn có cấu hình chung, khối cảnh báo xuất hiện: cấu hình chung không giới hạn năm xe, chỉ gắn khi có căn cứ xác nhận phụ tùng phù hợp với phạm vi tương thích này.
- Phải đánh dấu ô **"Tôi xác nhận gắn cấu hình chung cho mọi năm của dòng xe đã chọn"** mới bấm gắn được. Xác nhận gắn với đúng tập cấu hình chung đang chọn: thay đổi lựa chọn cấu hình chung (thêm/bớt) thì phải xác nhận lại.
- Backend kiểm tra lại độc lập: gắn General mà thiếu xác nhận sẽ bị từ chối `400` (detail `GENERAL_CONFIRMATION_REQUIRED`) và không gắn gì cả — kể cả khi gọi API trực tiếp ngoài giao diện.
- Sau khi gắn, nếu sản phẩm đồng thời có liên kết General và liên kết theo năm của cùng một dòng xe, màn hình hiển thị lưu ý chồng lấn. Đây là **cảnh báo, không phải lỗi**: cả hai liên kết đều được giữ nguyên, hệ thống không tự gỡ liên kết nào — admin tự quyết định có gỡ bớt hay không.

## 6. Gỡ liên kết

- Bấm **"Gỡ"** ở dòng liên kết → hộp thoại xác nhận nêu rõ cấu hình sắp gỡ. Gỡ chỉ xóa liên kết, **không xóa sản phẩm hoặc cấu hình xe**; lịch sử vẫn giữ dòng "Gỡ" kèm người thực hiện và thời điểm.
- Nếu liên kết đã được gỡ trước đó (ví dụ người khác gỡ cùng lúc), màn hình báo liên kết đã được gỡ trước đó và tải lại danh sách thay vì báo lỗi khó hiểu.
- Gỡ thất bại vì lý do khác: message của server hiển thị trong hộp thoại, liên kết vẫn nguyên.

## 7. Lịch sử gắn/gỡ

- Mục **"Lịch sử gắn/gỡ"** hiển thị dữ liệu từ server (không suy ra từ thao tác trên trình duyệt): **Hành động** (Gắn/Gỡ), **Cấu hình xe**, **Nguồn năm xe**, **Người thực hiện**, **Thời điểm**, mới nhất trước, phân trang 20 dòng/trang kèm tổng số bản ghi.
- Mỗi lần gắn hàng loạt ghi một dòng "Gắn" cho từng liên kết mới; cấu hình bỏ qua vì đã gắn trước đó không sinh dòng lịch sử.
- Chưa có lịch sử: màn hình báo "Chưa có lịch sử gắn/gỡ nào." Tải lỗi có nút "Thử lại".

## 8. Nguồn năm xe (provenance) — 5 nhãn

Cột **"Nguồn năm xe"** trong danh sách đã gắn và lịch sử hiển thị một trong 5 nhãn do backend trả về; giao diện không tự suy ra nguồn:

| Nhãn hiển thị | Ý nghĩa |
| --- | --- |
| NHTSA — Mỹ (năm đời xe) | Năm là **năm đời xe (model-year)** từ dữ liệu NHTSA |
| Việt Nam (năm lưu hành) | Năm là **năm lưu hành tại Việt Nam** (quyết định Henry 13/12/2026) |
| Hai nguồn (năm đời xe + năm lưu hành) | Cả hai nguồn cùng có năm này cho dòng xe |
| Cấu hình chung (không giới hạn năm) | Cấu hình General, không có năm |
| Chưa xác định nguồn | Không đủ căn cứ gán nguồn — ví dụ cấu hình do admin tạo/sửa, có thế hệ/phiên bản, hoặc ngoài dữ liệu nguồn đã đối chiếu |

- Hai ngữ nghĩa năm **khác nhau**: năm đời xe và năm lưu hành không tự động bằng nhau. Khi đối chiếu với thông tin tương thích của nhà sản xuất/nhà cung cấp, phải để ý nhãn nguồn của cấu hình đã gắn.
- **Bộ chọn cấu hình chưa có nhãn nguồn** (giới hạn đã biết, S4-FIX-08): tại bước lựa chọn chỉ thấy "Năm xe" kèm cảnh báo hai ngữ nghĩa; nhãn nguồn chỉ xem được sau khi đã gắn (danh sách/lịch sử). Chỉ gắn cấu hình khi đã có căn cứ xác nhận phụ tùng phù hợp, không dựa vào việc năm "trông quen".
- Nhãn "Chưa xác định nguồn" không có nghĩa cấu hình sai — chỉ có nghĩa hệ thống không gán được nguồn một cách tin cậy và không đoán thay admin.
- Nguồn dữ liệu xe không phải bằng chứng tương thích (xem cảnh báo đầu tài liệu).

## 9. Sản phẩm đã xóa mềm — GAP-M05-UI-01 (OPEN, phương án A)

- Backend vẫn hỗ trợ đọc danh sách fitment + lịch sử của sản phẩm đã soft-delete (`200`), và component danh sách/lịch sử có chế độ chỉ xem (không gắn/gỡ) cho trường hợp đó.
- **Nhưng hiện tại admin không vào được mục này với sản phẩm đã xóa mềm:** trang chi tiết sản phẩm trả 404/không mở được cho sản phẩm soft-delete, nên không có đường giao diện để xem danh sách/lịch sử của sản phẩm đã xóa mềm. Đây là **GAP-M05-UI-01 — OPEN, phương án A** (chấp nhận giới hạn, không sửa giao diện/backend trong M04-05 Step 5); không được hiểu component chỉ xem là giao diện đã hỗ trợ xem lịch sử sản phẩm xóa mềm.
- Gắn/gỡ cho sản phẩm đã soft-delete bị backend từ chối `404 PRODUCT_NOT_FOUND` kể cả gọi API trực tiếp.
- Hard-delete sản phẩm (khi được phép) xóa luôn fitment + lịch sử gắn/gỡ của sản phẩm đó; lịch sử chỉ append ở tầng API, không bất biến vĩnh viễn.

## 10. Lỗi thường gặp và cách xử lý

- **Message lỗi từ server hiển thị nguyên văn** (tiếng Việt), kèm chi tiết từng trường khi có; lựa chọn + ghi chú được giữ nguyên để sửa. Thao tác gắn/gỡ **không tự gửi lại** khi lỗi.
- Vượt giới hạn tần suất (`429`): nút gắn bị khóa kèm đếm ngược số giây server yêu cầu chờ; chờ hết rồi mới gửi lại.
- Lỗi tạm thời (`503`, xung đột khóa/giao dịch): chờ một lúc rồi thử lại thủ công; không diễn giải thành "đã gắn trùng".
- Thao tác đã được server ghi nhận nhưng chưa tải lại được danh sách: màn hình báo rõ và yêu cầu bấm "Thử lại" để kiểm tra **trước khi gửi lại**, tránh gắn/gỡ trùng do tưởng thao tác chưa thành công.
- Mất kết nối giữa chừng khi gửi: danh sách/lịch sử được tải lại để đối chiếu trạng thái thật trên server trước khi quyết định gửi lại.

## 11. Giới hạn đã biết (không tự suy diễn vượt quá)

- GAP-M05-UI-01 OPEN phương án A: không xem được fitment/lịch sử của sản phẩm đã xóa mềm qua giao diện (mục 9).
- Bộ chọn cấu hình không có nhãn nguồn năm xe (mục 8).
- Nhãn "(đã gắn)" chỉ theo trang danh sách đang hiển thị; số bỏ qua (`skipped`) của backend mới là kết quả cuối (mục 4).
- Một lần gắn tối đa 500 cấu hình, một ghi chú chung cho cả lần gắn; không sửa ghi chú của liên kết đã có (gỡ + gắn lại).
- Import fitment hàng loạt bằng Excel (FR-032) chưa triển khai — hiện chỉ gắn qua mục "Xe tương thích" này.
