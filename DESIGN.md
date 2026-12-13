# Thiết kế Web Supervisor

Lịch tuần là điểm vào. Supervisor quét lịch, thấy hồ sơ cần duyệt và mở ngay đúng công việc. Mỗi màn ưu tiên một hành động nghiệp vụ hoặc thông tin cần quyết định, sau đó mới đến ngữ cảnh và mã tra cứu.

## Giao diện chung

- Dùng nền ngà sáng `#FAF7F2`, bề mặt trắng `#FFFFFF`, viền `#E7DFD5`, chữ chính `#292524`. Cam ấm `#EA580C` dành cho điểm nhấn. Nút có chữ trắng dùng nền `#C2410C` và hover `#9A3412`. Mục đang chọn dùng `#FFF7ED`, viền `#FED7AA` và chữ `#9A3412`. Kiểm độ tương phản AA trên phần tử hiển thị cuối.
- Dùng Be Vietnam Pro cho chữ giao diện, IBM Plex Mono cho giờ, lý trình, số liệu và định danh. Cả hai font được phục vụ cùng ứng dụng và có subset tiếng Việt. Dùng `--rg-font-ui`, `--rg-font-data` và chữ số `tabular-nums`. Kích thước tham chiếu desktop 28 px cho đầu trang, 20 px cho tiêu đề khu vực, 14–16 px cho thông tin, 12–13 px cho ngữ cảnh phụ. Khoảng cách dựa trên bội số 4 px, thẻ ít tầng bóng.
- **Chuẩn khung làm việc desktop 24 inch (`1920×1000` và `1536×864`) bên cạnh `1440×900` và `390×844`:** Khung nội dung thống nhất `max-width: 1560px` (không bóp hẹp lệch trái một trang đơn lẻ như `900px`, không kéo giãn thẻ 1 cột rộng > 1.200 px gây khoảng cách quét mắt xa giữa tiêu đề và badge trạng thái). Năm màn danh sách nghiệp vụ (*Hồ sơ sửa chữa, Nghĩa vụ, Phản ánh, Nhân sự, Thiết bị bay*) dùng **`DataTable`** (lọc, tìm kiếm, sắp xếp, mật độ hàng 52–56 px) trên desktop và tự chuyển thành thẻ sạch trên mobile.
- Cột điều hướng gồm **5 nhóm tách bạch**: **Điều hành & Phê duyệt** (*Trung tâm Nghiệm thu*, *Xử lý cấp bách & An toàn*, *Lịch giám sát*, *Tiếp nhận phản ánh*), **Bản đồ & Hiện trường** (*Tuyến & Bản đồ 180°*, *Phạm vi tuyến*, *Nhiệm vụ khảo sát*, *Hồ sơ sửa chữa*), **Trí tuệ nhân tạo (AI)** (*Phân tích & Video AI*, *Kiểm tra Models AI*), **Dự án & Nguồn lực** (*Hồ sơ dự án*, *Vòng đời & Đóng dự án*, *Điều phối ngoại tuyến*, *Nhân sự*, *Thiết bị bay*) và **Báo cáo & Kiểm toán** (*Báo cáo & Xuất hồ sơ*, *Nhật ký hoạt động*, *Quản trị & Phong tỏa*). Một nhóm mở trong sidebar thường; khi thu gọn hiển thị tooltip và flyout nhanh.
- Header chứa **Bộ chọn dự án dạng thẻ (Card Dropdown)** có tìm kiếm nhanh, làm nổi bật **Mã dự án**, **Tên đầy đủ** và **Kỳ bảo hành** (từ `projects/overviews`), nút **`? Hướng dẫn`** mở ngăn hướng dẫn vận hành Supervisor A–Z & cách tháo gỡ trạng thái khóa, **Chuông thông báo dạng Popover**, tên người dùng và nút đăng xuất. Mọi thao tác bị khóa (do điều kiện BE hoặc chế độ `--read-only`) luôn hiển thị kèm khối **`LockHint`** giải thích rõ lý do và hướng dẫn bước xử lý tiếp theo thay vì ẩn nút.
- Đăng nhập dùng ảnh drone thật tràn sát mép trái ở desktop và biểu mẫu căn giữa bên phải với thông báo kiểm tra bằng tiếng Việt (không làm nhảy tiêu đề khi báo lỗi). Mobile đặt biểu mẫu trước.
- Định dạng ngày giờ thống nhất toàn ứng dụng: `dd/MM/yyyy HH:mm` (giờ Việt Nam). Thẻ và hàng bảng ưu tiên **nội dung nghiệp vụ và trạng thái (kèm bước tiếp theo) → ngữ cảnh quyết định (hạn nộp, lý trình, người phụ trách) → mã tra cứu**. Ẩn chip mã khỏi tiêu đề thẻ danh sách (đặt ở cột Mã của bảng hoặc màn chi tiết); dùng `#1764` hoặc `72f8…0101` khi danh sách có UUID trùng 4 ký tự đầu, luôn giữ tooltip và nút sao chép đầy đủ. Không hiển thị chuỗi enum/mã kỹ thuật thô (`EXECUTION_EXPIRED`, `Chưa có diễn giải cho mã này`, `HTTP 404` lặp) ra giao diện chính.

## Bố cục theo công việc

| Màn | Điểm nhìn đầu tiên | Hành vi cần giữ |
| --- | --- | --- |
| Lịch | Dãy ngày sạch (không dấu `-` trống), hôm nay nổi rõ, **Hạn nộp** (tô màu theo mức khẩn) & **Mã nhiệm vụ** nổi bật, Cần duyệt có số lượng và đích đi | Desktop lưới tuần và cột việc. Mobile hiển thị dải bảy ngày ở chế độ tuần, đánh dấu hôm nay và ngày có hoạt động. Lịch danh sách chỉ hiện các nhóm ngày có hoạt động. Màu sự kiện phân biệt trạng thái; badge nêu rõ ai làm bước tiếp theo. Chọn mục mở route của nhiệm vụ hoặc hồ sơ, đặt focus vào đầu nội dung. |
| Nhiệm vụ | Tên, trạng thái, **Hạn nộp nổi bật**, mã nhiệm vụ và người bay | Thẻ lượt nộp có thời gian, phạm vi, tình trạng và nút **Xem video & phân tích AI** (đi thẳng vào trình xem nếu chỉ có 1 lượt sẵn sàng). |
| Lượt phân tích | Trạng thái tiếp nhận, phạm vi, chất lượng nguồn và mốc cơ sở (`baseline-selections`) | Danh sách lượt có trạng thái và lý do nếu BE cấp. Đọc chất lượng nguồn theo phạm vi lượt nộp, đọc GPS theo lượt và mốc hình. |
| Xem video và AI | Workspace `100vh` trên 24 inch: Player 16:9 + Timeline Scrubber có chấm mốc lỗi + Danh sách phát hiện sắp xếp **tăng dần theo thời gian video** | Prefetch `timestampMs` có giới hạn đồng thời để sắp xếp theo dòng thời gian video; mỗi dòng hiện mốc `mm:ss` và `% tin cậy`, có lọc loại lỗi/độ tin cậy. Thanh điều khiển 1 hàng (`← Lỗi trước · n/N · Lỗi sau →`, bật/tắt bbox, tốc độ phát, dừng tại phát hiện, chuyển **Video ↔ Bản đồ GIS**, toàn màn hình). Thanh metadata + GPS + thumbnail nhỏ gọn ngay dưới player (bỏ khung ảnh lặp cỡ lớn). Hỗ trợ phím tắt `←/→/Space` và Lightbox có zoom/pan + chuyển lỗi. |
| Phản ánh | Bảng lọc danh sách (desktop) / thẻ (mobile); chi tiết 2 cột với ảnh gọn và **Bản đồ đối chiếu GPS ảnh ↔ tim tuyến ứng viên** | Cột ứng viên (sticky) định dạng khoảng cách `m`/`km`, gắn nhãn rõ từng mã, gom cảnh báo trùng lặp. Mobile xem ảnh trước, sau đó chọn ứng viên hoặc mở bản đồ. |
| Tuyến và đoạn | Bản đồ **MapLibre Vector** (`100vh`, chuyển **Vệ tinh**) và **Góc nhìn tuyến 180°** (khóa cung xoay `-90°` ↔ `+90°` thay vì 360°) cùng danh sách đoạn không bị cắt | Viền theo hình học BE, fill trong suốt; nhấp vào tuyến hoặc đoạn mở góc nhìn 180° nghiêng 3D dọc tuyến với thanh kéo góc, đảo chiều và nút Toàn tuyến về 2D. Thước đoạn màu gọn, tổng chiều dài và danh sách đoạn giãn theo chiều cao màn hình đồng bộ hai chiều. |
| Phạm vi tuyến | Hạng mục theo dõi theo đoạn, Hồ sơ bàn giao và Nguồn đối chiếu song song 2 cột | Lý trình, loại khiếm khuyết, căn cứ bàn giao và bảo hành rõ. Tách dữ liệu hợp lệ, thiếu và chờ xác nhận. |
| Hồ sơ sửa chữa | Bảng **gom theo Gói sửa chữa** có lọc, tiêu đề loại khiếm khuyết & lý trình, nút **Xuất PDF gói** | Chi tiết đặt trạng thái, bước tiếp theo, ảnh đo đạc và **So sánh Trước/Sau (`Song song` ↔ `Vuốt trượt Slider`)** cạnh quyết định; modal ảnh có zoom và trở về đúng focus. Mobile giữ route chi tiết riêng. |
| Thông tin dự án | Bố cục 2 cột (65%/35%) trên khung chuẩn: tên đầy đủ 1 dòng, thông tin công trình, PM chính, bảo hành và PDF | Không trùng lặp Mã dự án / PM chính. Tạo dự án dùng form riêng. |
| Vòng đời | **Stepper ngang 4 bước** (Thi công → Bảo hành → Tiếp nhận phản ánh → Đóng vận hành) | Bên dưới đặt Điều kiện & nghĩa vụ song song Lịch sử vòng đời (2 cột). Hành động gắn vào hồ sơ đủ điều kiện, ghi lịch sử. |
| Nghĩa vụ | Bảng ưu tiên nhóm **Quá hạn** lên đầu, **Sắp đến hạn**, thu gọn **Đã hoàn tất** | Lọc theo trạng thái, bỏ nút chi tiết thời hạn khi không có dữ liệu gia hạn mới. |
| Báo cáo | Thanh lọc 1 hàng (`vi-VN`, chọn nhanh kỳ, lọc Tuyến/Đoạn) + **4 KPI chính** (bấm thẻ đối chiếu, bỏ nút thừa) | Ba tab: **Phân bố theo tuyến** (Bản đồ + Bảng đoạn + chỉ số phụ), **Đối chiếu & Lịch sử dự án** (bảng full-width), và **Tệp đã xuất PDF** theo dõi tiến độ. |
| Nhân sự | Bảng 5 cột (desktop) / thẻ (mobile), nút *Hồ sơ của tôi* cùng hàng tiêu đề, mã `72f8…0101` khi trùng tiền tố | Danh bạ công ty và thành viên dự án có lọc vai trò và tìm theo tên. Drawer mở chi tiết và trả focus khi đóng. |
| Thiết bị bay | Bảng 5 cột có tìm theo số hiệu và lọc trạng thái | Bấm xem mở **drawer chi tiết** bên phải (không nhân bản thẻ), tách thao tác đăng ký/sửa. |
| Quản trị hệ thống | Hai tab rõ ràng: **Danh mục khiếm khuyết TCVN** và **Lưu giữ & Phong tỏa pháp lý** | Tách khỏi trang Báo cáo, đặt trong nhóm *Nguồn lực & Hệ thống*; ô tra cứu mã tệp độ rộng vừa phải (`max-width: 420px`). |

## Trạng thái và chuyển động

Skeleton giữ kích thước nội dung. Khi rỗng, nêu điều kiện lọc hoặc bước tiếp theo có thật. Lỗi có hành động thử lại hoặc đăng nhập lại đúng nguyên nhân. Lỗi ảnh, PDF hoặc nền bản đồ giữ các thao tác khác trong màn. Desktop và mobile đều cho Tab tới điều khiển, Enter kích hoạt, Escape đóng lớp phủ và trả focus.

GSAP cho chuyển ngữ cảnh như mở drawer và nhấn mạnh phát hiện vừa chọn, khoảng 140–200 ms. Dùng CSS cho hover/focus. Ưu tiên transform và opacity, dùng `useGSAP` theo scope, dọn listener/tween khi rời màn. Dùng `prefers-reduced-motion` và giữ focus, điểm cuộn, hành động chính ổn định khi tắt hiệu ứng.

## Khung làm việc PM Web

- Thiết kế và nghiệm thu PM Web trên Chrome ở **1280×800, zoom 100%**. Tính lưới theo chiều rộng vùng nội dung sau sidebar và lề. KPI, bộ lọc và nhóm nút tự xuống hàng khi thiếu chỗ. Giữ số liệu, trạng thái và hạn đủ lớn để nhìn lướt. Giữ cuộn ngang trong vùng bảng nếu các cột cần thêm chỗ.
- Dùng thành phần và token của SUP. Dùng tab cho nội dung ngang cấp trong cùng công việc và dùng bộ lọc cho trạng thái. Với Khảo sát, **Nhiệm vụ khảo sát** và **Kế hoạch khảo sát** là hai tab. Với Báo cáo, **Tổng hợp**, **Đối chiếu** và **Tệp đã xuất** là các tab.
- Kiểm theo thứ tự làm đúng → làm đủ → làm đẹp. Đo mép phải của nội dung và chụp ảnh sau khi đổi tab, lọc và mở chi tiết. Khi quay lại từ hồ sơ, kiểm dự án, bộ lọc, vị trí đọc và focus. Ghi rõ ca dùng API thật hoặc mô phỏng.

## Quy tắc giữ ngữ cảnh khi xử lý

- Hiển thị hành động tại tài nguyên chịu tác động. Đưa tên, trạng thái và bước tiếp theo lên đầu khi mở chi tiết từ lịch hoặc thông báo. Ở màn hẹp, mở hồ sơ trong route riêng và giữ thao tác chính gần đầu nội dung.
- Với Case, nhân sự, sửa chữa và báo cáo, dùng nút hoặc liên kết có đích nhận biết được bằng bàn phím. Hộp ảnh dùng ảnh thật của nguồn, phóng to, thoát bằng Escape và trả focus. Trả lời lỗi cạnh phần vừa thao tác.
- Dùng viền tuyến trong suốt theo geometry MapLibre. Khi lớp nền bản đồ gặp lỗi, giữ phần hình học và điều hướng lý trình. Gắn điểm ảnh phát hiện vào GPS thiết bị bay theo nguồn khi có. Bản đồ ảnh phủ mặt đường cần dữ liệu ảnh đã nắn và phạm vi địa lý xác định.
- Khi sửa thiết kế SUP, lưu ảnh Product Design ở cả 1920 × 1000 (24 inch), 1440 × 900 và 390 × 844, xem trực tiếp trạng thái có hồ sơ và trạng thái rỗng. Chạy test hành vi cùng các ca keyboard, media, tải lỗi và responsive liên quan. [Bằng chứng nghiệm thu](UI_UX_AUDIT.md)
