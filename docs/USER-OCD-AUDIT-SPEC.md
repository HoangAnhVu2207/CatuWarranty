# Audit trải nghiệm người dùng khó tính

## Vai trò người dùng

Người dùng giám sát mở Chrome, làm việc với dữ liệu thật và dữ liệu thiếu. Họ để ý từng điểm lệch, không chấp nhận trạng thái mơ hồ, nút không làm gì, lỗi kỹ thuật lộ ra ngoài, hoặc mất ngữ cảnh sau F5, Back, đổi dự án và đổi tab.

## Checklist nghiệm thu

### Trước khi thao tác

- [ ] Màn hình mở đúng URL, đúng dự án, đúng hồ sơ nguồn.
- [ ] Tên dự án, mã dự án, trạng thái, hạn bảo hành và cảnh báo quan trọng nằm trong vùng nhìn đầu tiên.
- [ ] Không có layout shift sau khi API trả dữ liệu.
- [ ] Không có thanh cuộn ngang ngoài ý muốn ở 1280×800, 1440×900 và 390×844.
- [ ] Không có chữ Việt bị cắt dấu, đè nhau hoặc bị truncate mất nghĩa.
- [ ] Các cột số, km, thời gian dùng nhịp chữ ổn định và dễ quét.
- [ ] Nút chính đủ tương phản, cùng chiều cao, cùng bán kính và cùng khoảng đệm.
- [ ] Nhãn hiển thị là tiếng Việt dễ hiểu. Không để UUID, snake_case, HTTP 4xx/5xx hoặc mã nội bộ lộ trên giao diện.

### Trong khi thao tác

- [ ] Mỗi nút có một tác dụng rõ, không có hai lối vào cho cùng một hành động.
- [ ] Bấm lọc, đổi tab, mở popover, mở drawer, mở chi tiết và đổi dự án đều giữ đúng ngữ cảnh.
- [ ] F5 giữ URL, tab, bộ lọc, từ khóa, đoạn tuyến, lượt phân tích và phạm vi hồ sơ.
- [ ] Back quay về đúng màn hình trước đó, không trả về màn hình mặc định sai.
- [ ] Nút đang bận bị khóa có thông báo đang xử lý, không nhảy số 0 giả.
- [ ] Lỗi API có thông báo người dùng hiểu và nút thử lại đúng vùng.
- [ ] Không đủ quyền chuyển sang chỉ đọc hoặc ẩn thao tác bị khóa. Không để người dùng bấm rồi nhận 403.
- [ ] Dữ liệu rỗng nói rõ phạm vi rỗng và cách tiếp tục.
- [ ] Dữ liệu dài vẫn giữ trục, không đẩy nút ra ngoài hoặc làm vỡ bảng.
- [ ] Dữ liệu thiếu liên kết vẫn có đường quay lại hồ sơ nguồn.

### Sau thao tác

- [ ] Thông báo thành công có nội dung cụ thể, không chỉ nói “đã cập nhật”.
- [ ] Trạng thái thay đổi phản ánh ngay trên màn hình hoặc có nút tải lại rõ ràng.
- [ ] Focus quay về nút vừa thao tác sau khi đóng dialog hoặc drawer.
- [ ] Console không có lỗi mới. Network không có request sai URL hoặc lặp vô hạn.
- [ ] Mỗi màn hình có ảnh chụp sau thao tác thật ở 1280×800 và 1440×900.

## Phạm vi đã kiểm tra

- Điều hướng, sidebar thu gọn, QuickJump, ProjectPicker và đăng xuất.
- Tổng quan đa dự án ở dạng danh sách và thẻ.
- Lịch giám sát, lọc ngày, việc hôm nay, quá hạn, cần duyệt và quay lại từ chi tiết.
- Trung tâm nghiệm thu, lịch sử quyết định, lọc loại quyết định và link nguồn.
- Cấp bách, phản ánh, phạm vi dự án và quyền xem.
- Tuyến, phạm vi bảo hành, đoạn đang chọn và góc nhìn 180 độ.
- Khảo sát, lượt nộp video, phân tích AI, kiểm định và nhật ký kỹ thuật.
- Hồ sơ sửa chữa, nhóm trạng thái, ngoại lệ và hồ sơ nguồn.
- Hồ sơ dự án, vòng đời, bảo hành, tạo dự án và PDF bàn giao.
- Điều phối ngoại tuyến, thiết bị, gói dữ liệu và quyền bàn giao.
- Nhân sự, thiết bị bay và tài khoản cá nhân.
- Báo cáo, đối chiếu, tệp đã xuất và link sang nhật ký.
- Danh mục khiếm khuyết, phong tỏa pháp lý và lưu giữ tệp.

## Kết quả chạy hiện tại

- Bộ kiểm tra mục tiêu Chặng 1–4: 64/64 đạt ở 1280px và 1440px.
- Build TypeScript/Vite đạt.
- `git diff --check` sạch.
- Audit `ux-audit.spec.ts`: 2 đạt, 6 chưa đạt.
- Full suite cấu hình hiện tại: các ca Chặng 1–4 đạt. Một số ca cũ phụ thuộc fixture phân tích, lịch và dataset không tồn tại trong phiên dữ liệu hiện tại.

## Findings cần làm rõ với Antigravity

### F1 · Hành động lịch không hiện trong dữ liệu thực tế

Một số ca lịch không tìm thấy nút “Đến Cần duyệt” hoặc hai link “Kế hoạch bay”. Cần xác định đây là dữ liệu Docker thiếu hay UI đang ẩn hành động khi danh sách rỗng.

Tiêu chí đạt:

- Khi có dữ liệu, hành động xuất hiện đúng vùng và mở đúng URL.
- Khi không có dữ liệu, có empty state nói rõ phạm vi và không để test hoặc người dùng chờ vô hạn.
- Không sinh nút giả chỉ để làm test pass.

### F2 · Đường vào phân tích AI không có lượt hợp lệ

Các ca khảo sát và phân tích không tìm thấy “Lượt phân tích video” hoặc “Xem lượt phân tích”. Cần đối chiếu API nhiệm vụ, submission, run và dataset để tạo fixture kiểm soát hoặc xử lý empty state.

Tiêu chí đạt:

- Nhiệm vụ có clip mở đúng màn lượt nộp.
- Lượt nộp có run mở đúng màn phân tích.
- Không có clip hoặc run thì hiển thị trạng thái rỗng và link quay lại hồ sơ nguồn.
- Không tự chọn nhầm run của nhiệm vụ khác.

### F3 · Vùng lỗi bị lồng `role=alert`

Audit phát hiện vùng ngoài và vùng nội dung cùng có `role=alert`. Điều này gây đọc lặp với screen reader và làm locator mơ hồ.

Tiêu chí đạt:

- Mỗi lỗi nghiệp vụ có đúng một vùng `role=alert`.
- Vùng ngoài chỉ là container không có role hoặc dùng `aria-live` phù hợp.
- Nút “Thử tải lại” nằm trong cùng vùng thông báo và không bị lặp.

### F4 · Dữ liệu dài hạn và UUID trong bộ chọn dự án

Một số ca cũ chờ combobox dự án có UUID nhưng màn hình hiện không có combobox ở route đó. Cần thống nhất route nào có ProjectPicker và route nào đã cố định dự án.

Tiêu chí đạt:

- Màn có đổi dự án phải có một ProjectPicker duy nhất.
- Màn hồ sơ sâu phải giữ project context mà không tạo thêm bộ chọn trùng.
- Mã dài hiển thị đầy đủ ở tooltip hoặc chi tiết, không cắt mất nghĩa.

## Phương án đề xuất cho Antigravity

1. Đọc API response thật trước khi sửa UI. Ghi rõ endpoint, status, fixture và lý do dữ liệu thiếu.
2. Tạo một bộ fixture tối thiểu cho lịch, khảo sát, submission, run và dataset. Fixture phải tách project, task và run bằng ID khác nhau.
3. Sửa một lỗi UI theo từng finding, thêm test ở 1280×800 và 1440×900, chụp ảnh sau click.
4. Chạy lại finding riêng, sau đó chạy hồi quy Chặng 1–4.
5. Chỉ mở finding tiếp theo khi finding trước có bằng chứng đạt.

## Cổng review trước khi giao task

Antigravity phải gửi plan gồm các file dự kiến sửa, API/fixture dùng, trạng thái dữ liệu được kiểm tra, screenshot dự kiến và lệnh verify. Plan chỉ được triển khai sau khi review xác nhận không có hardcode fixture vào production, không có selector phụ thuộc chữ lỗi, không thay đổi route công khai ngoài spec và không làm mất dữ liệu đang có.
