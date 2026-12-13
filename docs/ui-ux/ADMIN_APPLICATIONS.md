# Admin — Cấu hình xe (Vehicle Applications)

Tài liệu hướng dẫn màn hình quản trị cấu hình xe (M04-04 Step 4, hành vi đã nghiệm thu 12/12/2026). API contract: `docs/api/API_SPEC.md` §11.5 + `docs/api/openapi.yaml` (7 operation applications). Mã lỗi: `docs/api/API_ERROR_CATALOG.md`.

## 1. Khái niệm

Một **cấu hình xe** (`vehicle_applications`) là tổ hợp hãng + dòng + thế hệ (tùy chọn) + phiên bản (tùy chọn) + năm. Có hai loại, không chuyển đổi qua lại được:

- **Fitment (cấu hình theo năm):** bắt buộc hãng + dòng + một năm cụ thể (1900–2100). Thế hệ/phiên bản tùy chọn; phiên bản chỉ chọn được khi đã chọn thế hệ. Có thế hệ thì năm phải nằm trong khoảng sản xuất của thế hệ (`yearTo` trống = còn sản xuất, không giới hạn năm trên).
- **General (cấu hình chung):** chỉ hãng + dòng, không năm/thế hệ/phiên bản (`year = null`), hiển thị badge **"Chung"**. General tồn tại song song với các Fitment theo năm của cùng hãng + dòng — không phải Fitment thiếu dữ liệu.

Mỗi tổ hợp 5 thành phần (hãng, dòng, thế hệ, phiên bản, năm) là duy nhất; tạo trùng bị server từ chối `409 APPLICATION_DUPLICATE`.

## 2. Vào màn hình và quyền

- Sidebar nhóm **"Xe & Fitment" → "Cấu hình xe"** (`/vehicles/applications`), cần quyền `vehicles.view` để thấy menu và xem danh sách.
- Quyền theo từng thao tác (ẩn nút khi không có quyền, backend vẫn kiểm tra lại — quyền bị thu hồi giữa phiên sẽ nhận `403 FORBIDDEN` từ server):
  - Xem danh sách/chi tiết: `vehicles.view`
  - Tạo (cả hai loại): `vehicles.create`
  - Sửa: `vehicles.update`
  - Xóa: `vehicles.delete`
- Không có `vehicles.view`: màn hình báo không có quyền và không gọi API danh sách.

## 3. Danh sách, lọc, phân trang

- Bảng hiển thị hãng, dòng, thế hệ, phiên bản, năm (General hiển thị badge "Chung" thay cho năm). Không có bộ lọc riêng General/Fitment.
- Lọc cascade 4 cấp hãng → dòng → thế hệ → phiên bản + năm: chọn cấp trên mới chọn được cấp dưới; đổi/xóa cấp trên tự đặt lại các cấp dưới. Bấm **Áp dụng** để lọc, **Đặt lại** để xóa bộ lọc.
- Phân trang cố định **20 dòng/trang** (không đổi được page size).
- Danh sách tùy chọn cascade được nạp đầy đủ; nếu một cấp vượt 1.000 tùy chọn, màn hình dừng và báo lỗi thay vì hiển thị thiếu.

## 4. Tạo cấu hình

Hai nút tạo độc lập, loại được khóa ngay khi mở form (không đổi loại trong form):

- **"Thêm cấu hình theo năm"** (Fitment): chọn hãng, dòng, năm bắt buộc; thế hệ/phiên bản tùy chọn. Năm ngoài khoảng thế hệ đã chọn bị cảnh báo/chặn (vd: "Năm 2020 nằm ngoài khoảng thế hệ 2023–nay.").
- **"Thêm cấu hình chung"** (General): chỉ chọn hãng + dòng; form không có trường năm/thế hệ/phiên bản.

Lỗi từ server hiển thị nguyên văn message tiếng Việt của server (vd: trùng cấu hình "Cấu hình xe này đã tồn tại."), form giữ nguyên dữ liệu đã nhập để sửa. Mutation không tự động gửi lại; vượt rate limit (`429`) thì chờ theo thời gian server báo rồi mới gửi lại được.

## 5. Chi tiết

Mở chi tiết một cấu hình xem đầy đủ hãng/dòng/thế hệ/phiên bản/năm kèm hai số đếm:

- **"Số bản ghi liên kết fitment"** — số phụ tùng đang gắn tương thích.
- **"Số bản ghi lịch sử thay đổi fitment"** — số nhật ký thay đổi liên quan.

Hai số đếm lấy qua public detail có cache tối đa 24 giờ nên có thể cũ hơn thực tế; số đếm trong hộp thoại xóa / lỗi `409` khi xóa mới là số cuối cùng. Tải counts thất bại không hiển thị thành 0.

## 6. Sửa cấu hình

- **General:** chỉ sửa được hãng + dòng. Không thêm năm/thế hệ/phiên bản.
- **Fitment:** sửa được hãng/dòng/thế hệ/phiên bản/năm; không xóa được năm.
- Xóa thế hệ (để trống) kéo theo xóa phiên bản; xóa phiên bản giữ nguyên thế hệ.
- Không chuyển đổi General ↔ Fitment: muốn đổi loại phải **xóa cấu hình rồi tạo mới** đúng loại.
- Chỉ các trường thay đổi mới được gửi; không thay đổi gì thì không gửi yêu cầu sửa.
- Nếu dữ liệu đã thay đổi bởi người khác trong lúc sửa (`409 APPLICATION_PARENT_CHANGED`), màn hình báo đọc lại trạng thái mới nhất, không tự gửi lại.

## 7. Xóa cấu hình

- Xóa là **hard-delete, không khôi phục được**. Hộp thoại xác nhận hiển thị hai số đếm liên kết trước khi xóa; nếu tải counts thất bại vẫn xóa được kèm cảnh báo.
- Còn phụ tùng tương thích hoặc nhật ký thay đổi liên quan → server chặn `409 VEHICLE_HAS_CHILDREN`, màn hình hiển thị nguyên văn chi tiết số lượng từng loại của server. Phải xử lý các liên kết đó trước (gắn/bỏ gắn fitment thuộc phạm vi M04-05).
- Xóa thành công cấu hình biến mất khỏi danh sách; nếu tải lại danh sách thất bại sau khi xóa thành công, màn hình báo riêng trạng thái này (không báo xóa thất bại).

## 8. Hành vi lỗi chung

- Message lỗi nghiệp vụ hiển thị **nguyên văn của server**, không viết lại.
- Không tự động retry mutation (tạo/sửa/xóa) khi lỗi mạng/409/503 — người dùng quyết định thử lại.
- Draft form được khôi phục một lần khi mở lại sau sự cố; không khôi phục vô hạn.
- `503` (hệ thống bận/xung đột khóa dữ liệu): chờ rồi thử lại thủ công; không diễn giải thành trùng cấu hình.
