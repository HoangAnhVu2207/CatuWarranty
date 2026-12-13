# RoadGuard Supervisor · Kế hoạch triển khai Chặng 2–4

**Mục tiêu.** Giữ lối vào theo dự án của phương án A, rút ngắn thao tác tìm và xử lý hồ sơ, rồi hoàn thiện tra cứu và quản trị theo các lựa chọn chủ dự án đã duyệt.

**Phạm vi kỹ thuật.** React, TypeScript và SCSS trong `D:/WebHoangHai`. Dùng shell, router, component và hợp đồng API đang có. Giữ tương thích URL cũ, cache theo đúng dự án và quyền hiện hành. Mỗi lần giao chỉ thực thi chặng được Codex chỉ định. Codex độc lập review và gửi lỗi lại cho Antigravity, rồi giao chặng kế tiếp khi đạt. Chỉ sửa local FE và các ca kiểm liên quan.

**Nguồn quyết định.** Roadmap 01–20 và gói người dùng chốt trong chat. Các bổ sung được duyệt ưu tiên hơn mô tả ban đầu của từng lựa chọn. Dùng `PLAN.md`, `AGENTS.md`, `DESIGN.md` và `docs/CHANG-1-ANTIGRAVITY.md` cho cách chạy, cấp quyền và dữ liệu.

## Chặng 2 · Điều hướng theo dự án

| Task | Hành vi cần triển khai | Chứng minh sau khi bấm |
|---|---|---|
| 06A · Thanh trên | Ở màn có ngữ cảnh dự án, ưu tiên tên dự án. Mã và kỳ bảo hành nằm trong danh sách của bộ chọn. Dùng icon tìm nhanh có nhãn tiếng Việt và giữ Ctrl+K. Dashboard giữ trạng thái ẩn bộ chọn. | Mở bộ chọn, đổi sang dự án tên dài và kiểm URL, tiêu đề, đúng mã và kỳ bảo hành. Mở, đóng tìm nhanh bằng chuột và bàn phím. Kiểm sidebar mở/đóng và lịch sử Back. |
| 07A · Lối vào dự án | Tên dự án là lối vào hồ sơ ở Danh sách và Thẻ. Giữ menu phụ cho các đích nghiệp vụ khác. Tạo dự án đặt tại Tổng quan nếu có quyền. Giữ URL tạo dự án cho các lối vào đã được lưu. | Bấm tên ở cả hai kiểu xem, bấm Back và F5 với bộ lọc đang có. Kiểm còn một lối vào hồ sơ và một lối tạo dự án, kiểm vai trò/preview thiếu quyền. |
| 08A · Lịch giám sát | Ưu tiên Việc hôm nay, Quá hạn và Cần duyệt trong vùng nhìn đầu. Lịch tháng mở từ Chọn ngày, giữ Tuần/Danh sách, ngày/tuần và các loại lịch đã chọn. Số đếm trong đúng phạm vi dự án từ API và trạng thái tải/rỗng/lỗi riêng. | Bấm Chọn ngày, chuyển ngày, Hôm nay, Quá hạn, Cần duyệt, các kiểu lịch và sự kiện. Mở hồ sơ rồi Back, xác nhận trở về đúng tuần và ngữ cảnh. |

**Mã cần đối chiếu.** `Workspace.tsx`, `ProjectPicker.tsx`, `QuickJump.tsx`, `SupervisorNav.tsx`, `Dashboard.tsx`, `Agenda.tsx` và SCSS của các màn này. Mở đầu kiểm ca Chặng 1 có liên quan. Cập nhật các kỳ vọng đã được thay thế bởi 07A hoặc 08A dựa trên yêu cầu cụ thể và giữ các ca bao phủ hồi quy khác.

## Chặng 3 · Luồng xử lý hồ sơ

| Task | Hành vi cần triển khai | Chứng minh sau khi bấm |
|---|---|---|
| 09B · Nghiệm thu | Mặc định vào Chờ tôi xử lý. Lọc theo loại hồ sơ từ các nguồn hiện hành. Lịch sử dành cho quyết định đã xử lý. Mỗi bản ghi có một lối mở đúng hồ sơ. | Bấm từng loại có dữ liệu, mở hồ sơ thật rồi Back/F5. Phân biệt hàng đợi rỗng và lỗi một nguồn. Giữ link cũ theo từng loại. |
| 10A · Phản ánh và Thông báo | Ghi rõ hai phạm vi Trong dự án và Chưa gán dự án. Khay chuông xem nhanh, màn Thông báo tra cứu đầy đủ và phân biệt đã đọc. | Mở tab, danh sách và hồ sơ thật, kiểm không trộn phạm vi khi đổi dự án. Bấm khay chuông, trang đầy đủ, đã đọc và đích hồ sơ. |
| 11B · Tuyến | Vào một màn Tuyến với hai tab Bản đồ và Phạm vi bảo hành. Ưu tiên mốc km, trạng thái và nguồn đối chiếu. Giữ đoạn đang chọn giữa hai tab khi có cùng tham chiếu. Giữ đường vào từ URL cũ. | Bấm một đoạn có lý trình, đổi tab và Back, F5. Kiểm trường hợp phạm vi chưa xác nhận hoặc thiếu geometry và sự tương thích hồi quy ID mặt đường. |
| 12B+A · Khảo sát | Ưu tiên Chờ bổ sung và gần đến hạn dựa vào thời hạn thật, giữ đủ danh sách có thể tìm. Một lối vào nhiệm vụ, thứ tự tên, trạng thái và hạn nộp. Hạn hiện một lần trong chi tiết. | Mở mục ưu tiên và nhiệm vụ thường. Đối chiếu thời hạn, danh tính hồ sơ, ảnh và đường dẫn bản nộp. Kiểm trạng thái không có hạn và không đủ dữ liệu. |
| 13B+A · Sửa chữa | Gom việc theo Chờ phân công, Cần kiểm tra, Đã hoàn tất dựa vào trạng thái BE. Tên từ loại khiếm khuyết và vị trí khi có. Một lối vào hồ sơ. Hiện bước tiếp theo và người phụ trách khi dữ liệu cung cấp. | Mở hồ sơ của mỗi nhóm có dữ liệu. Kiểm tên và trạng thái, nút theo vai trò và luồng đủ quyền. Không đánh đồng ngoại lệ hoặc đang thi công với đã hoàn tất. |
| 14B · Video AI | Một trang xem video và phát hiện. Từ hồ sơ nộp, mở thẳng lượt mới nhất hoặc duy nhất. Có bộ chọn lượt ở trình phát khi nhiều lượt. Dùng thời điểm của nguồn, giữ ID lượt đã chỉ định khi mở thẳng link. | Mở từ nhiệm vụ có 1 và nhiều lượt, đổi lượt trong trình phát và kiểm URL. Giữ dataset, thumbnail, phát hiện, GPS và quyền của đúng lượt. Kiểm cả khi không có lượt hoặc video lỗi. |
| 15B · Kiểm định AI | Tách Kết quả kiểm định và Nhật ký kỹ thuật. Tiếng Việt làm rõ kết quả và độ lệch. MAE, RMSE và mã lượt còn tra được trong phần kỹ thuật theo quyền. | Đổi hai chế độ, mở kết quả, kiểm trạng thái chưa chạy và lỗi. Người chỉ đọc không được mời tạo lượt. |

**Mã cần đối chiếu.** `Approvals`, `Cases`, `Inbox`, `NotificationBell`, `Geometry`, `Coverage`, `Task`, `Repairs`, `AiHub`, `Analysis`, `ModelValidation`, `Workspace` và `core/navigation.ts`. Với bộ đếm từ nhiều nguồn, kiểm mỗi nguồn thiếu dữ liệu riêng và ưu tiên link có ID nghiệp vụ chính xác.

## Chặng 4 · Tra cứu và quản trị

| Task | Hành vi cần triển khai | Chứng minh sau khi bấm |
|---|---|---|
| 16B · Hồ sơ dự án | Có Thông tin, Bàn giao & bảo hành, Vòng đời. Hạn bảo hành ghim ngay vùng đầu và nhất quán khi đổi tab. Giữ link Vòng đời cũ. Form tạo dự án chia nhóm dữ liệu, ghi loại tệp và giới hạn thực tại ô tải. | Chuyển qua từng tab, kiểm hạn còn hiệu lực, hết hạn và thiếu ngày. Mở từ link cũ và Back. Kiểm form chọn PDF và thông báo lỗi mà không tác động hồ sơ dùng chung. |
| 17B · Ngoại tuyến | Hiện tiến trình Đăng ký thiết bị → Xuất gói → Cấp quyền. Mỗi bước có trạng thái và việc tiếp theo theo dữ liệu thật. Giữ ba lối tra cứu. | Bấm từng bước và tab. Kiểm thiếu thiết bị, gói có sẵn, chưa cấp hoặc đã thu hồi quyền và hành động theo vai trò. |
| 18A · Nhân sự, thiết bị và tài khoản | Ưu tiên tên, vai trò, liên hệ hoặc sê-ri và trạng thái. Chuyển lối mở hồ sơ của mình vào Tài khoản. Việt hóa vai trò và giữ mã phục vụ tra cứu trong chi tiết. | Mở Nhân sự, Thiết bị và Tài khoản. Lọc, mở dòng, đóng chi tiết, kiểm giữ ngữ cảnh và trường dài. |
| 19B · Báo cáo và Nhật ký | Báo cáo có Tổng hợp, Đối chiếu, Tệp đã xuất. Đối chiếu nối sang Nhật ký theo chỉ số và ngày đang xem. Nút dùng tên cụ thể theo loại nguồn như Mở nhiệm vụ, Mở hồ sơ sửa chữa. | Đổi khoảng ngày và chỉ số, bấm mở nhật ký và nguồn, Back/F5, kiểm file đang tạo, sẵn sàng, hết hạn. Dùng URL tải chuẩn và quyền hiện hành. |
| 20B · Danh mục và phong tỏa | Tách Danh mục khiếm khuyết khỏi Phong tỏa và lưu giữ. Danh mục ưu tiên tiếng Việt và có đối chiếu song ngữ theo dữ liệu được công nhận. Form xác nhận phong tỏa ghi rõ loại và đối tượng đang tác động, căn cứ và quyền. | Bấm đổi phần và đối chiếu ngôn ngữ. Mở form theo phép, xác nhận đối tượng vẫn đúng khi đổi phạm vi và kiểm quyền chỉ đọc. Dùng fixture cô lập cho hành động ghi có ảnh hưởng lưu trữ nếu môi trường cho phép. |

**Mã cần đối chiếu.** `Project`, `Operations`, `CreateProject`, `OfflineCoordination`, `Personnel`, `DroneRegistry`, `Profile`, `ActivityLog`, `SystemAdmin` và `ReportAncillary`. Dùng nhãn có căn cứ từ nguồn và giữ nguyên quyền, trạng thái, phương thức ghi và API đã được chấp nhận.

## Quy trình giao và nghiệm thu từng chặng

1. Lập danh sách file và ma trận điều khiển theo ID duyệt. Ghi hiện trạng, nguồn và tái hiện lỗi trước khi sửa. Các bước UI mới dùng component và token đang có.
2. Chạy build và kiểm diff. Playwright trên trình duyệt thật nối Docker ở `1280×800` và `1440×900`. Bấm mỗi nút đã sửa, xác nhận thay đổi UI, URL, API và chụp ảnh hậu thao tác. Kiểm 5 điều kiện DOM của `AGENTS.md` và mở ảnh kiểm bằng mắt.
3. Kiểm dữ liệu tải, rỗng, dài, API lỗi và thiếu quyền. Kiểm F5, Back, tab, sidebar, popover và drawer khi có liên quan. Dùng fixture Docker thật và ghi rõ ca mô phỏng có chủ định. Với thao tác ghi, dùng mẫu cô lập và đọc lại kết quả.
4. Bàn giao cho Codex với kết quả pass/fail/skip, bảng từng màn và nút, link ảnh, hiện trạng Console/Network, danh sách file và phần chưa xác minh. Codex review diff, bấm lại trên trình duyệt và trả lỗi về cùng chặng trước khi chuyển tiếp.
