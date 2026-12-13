# RoadGuard Web — Giao việc tổng hợp cho Antigravity

## 1. Mục tiêu

Tiếp tục hoàn thiện toàn bộ RoadGuard Web trong repo `D:\WebHoangHai`, không tạo repo mới. Hoàn thiện tất cả luồng SUP và PM mà API hiện tại hỗ trợ, kiểm thử đầy đủ, sau đó chuẩn bị deploy.

Antigravity tự chịu trách nhiệm toàn bộ việc triển khai, kiểm thử và review. Chỉ deploy sau khi người dùng duyệt báo cáo nghiệm thu cuối.

## Quyết định về quyền thực hiện

- Codex không chỉnh code.
- Codex không review.
- Codex không duyệt spec, plan hoặc task.
- Codex không quyết định thay Antigravity.
- Antigravity tự rà hiện trạng, tự làm rõ, tự lập kế hoạch, tự chia task, tự triển khai, tự kiểm thử, tự sửa lỗi và tự lập báo cáo.
- Khi có điểm chưa rõ, Antigravity tự chọn phương án phù hợp nhất dựa trên API, quyền, dữ liệu và giao diện SUP hiện có.
- Chỉ người dùng quyết định việc deploy cuối cùng.

## 2. Mốc tham chiếu

- FE repo: `D:\WebHoangHai`
- BE checkout: `C:\Users\HoangAnhVu\.codex\worktrees\roadguard-fe-integration\RoadGuardSystem`
- BE commit: `3c919858395fbb21dc3efb99500420d37b9c314e`
- BE local API: `https://localhost:18443`
- Mốc Chrome nghiệm thu PM hiện tại: `1280x800`, zoom 100%, đo theo chiều rộng còn lại sau sidebar.
- Dùng nhánh `feature/roadguard-ui-performance` để đối chiếu API, quyền và chuyển trạng thái nghiệp vụ.

Nếu BE hoặc Docker chưa chạy, ghi rõ phần bị chặn. Không tự ý restart Docker, thay đổi volume hoặc dữ liệu dùng chung.

## 3. Nguyên tắc làm việc

- Giữ nguyên các thay đổi hiện có. Rà `git status` và diff trước khi sửa.
- Không reset, clean hoặc ghi đè thay đổi không thuộc phạm vi.
- Mỗi file dùng chung chỉ có một người sửa tại một thời điểm.
- Tái sử dụng component và token hiện có của SUP.
- Không mở rộng framework, không nâng phiên bản package và không refactor ngoài phạm vi.
- Phân biệt rõ bằng chứng API thật với fixture hoặc mô phỏng.
- Không báo hoàn thành chỉ dựa trên phản hồi `SUCCESS` của CLI. Phải kiểm tra diff, build, test và thao tác thật.

## 4. Quy trình bắt buộc cho từng nhóm việc

1. Rà hiện trạng.
2. Làm rõ spec và các điểm còn thiếu.
3. Trình bày phương án xử lý.
4. Lập plan.
5. Chia task con theo nhóm có thể nghiệm thu từ đầu đến cuối.
6. Tự kiểm tra spec, plan và danh sách task trước khi triển khai.
7. Triển khai từng task.
8. Báo file đã sửa, API đã dùng và kết quả kiểm thử.
9. Tự review độc lập sau từng task bằng thao tác thật và bằng chứng kiểm thử.
10. Chỉ chuyển task tiếp theo khi task hiện tại đạt đủ Làm đúng, Làm đủ và Làm đẹp.

Nếu Antigravity CLI timeout hoặc hết hạn mức, ghi mã lỗi và tiếp tục trực tiếp khi có thể.

## 5. Luồng PM cần hoàn thiện

Rà và hoàn thiện toàn bộ các màn hình, route và bàn giao sau:

- PM Dashboard hoặc Tổng quan.
- Danh sách dự án.
- Chi tiết dự án.
- Survey.
- Kế hoạch khảo sát.
- Phân công nhiệm vụ khảo sát.
- Xem xét bộ dữ liệu và GPS.
- Reports.
- Hiện trường.
- Lỗi phát sinh.
- Quyền xử lý nhanh.
- Sửa chữa thường.
- Hồ sơ khai báo muộn.
- Thông báo và mở hồ sơ theo nguồn.
- Offline hoặc các route PM hiện có khác.
- Bàn giao PM ↔ SUP ↔ Crew.

Trước khi chỉnh menu hoặc tab, xác định cho từng màn:

- Việc PM cần hoàn thành.
- API và quyền.
- Thông tin cần thấy ngay.
- Trạng thái cần nổi bật.
- Hành động chính.
- Hành động phụ.
- Bước tiếp theo.
- Nội dung thuộc cùng màn hình.
- Nội dung nên là tab.
- Nội dung nên là bộ lọc.
- URL và state cần giữ khi Back hoặc F5.

Chỉ dùng tab cho nội dung ngang cấp trong cùng ngữ cảnh. Các trạng thái như `Chờ bổ sung` và `Quá hạn` dùng bộ lọc.

## 6. Component và chuẩn giao diện

Tái sử dụng khi phù hợp:

- `TabBar`
- `PageHeader`
- `ProjectPicker`
- `SearchInput`
- `DataTable`
- `KpiCard`
- `StatusPill`
- `ResourceState`
- `RouteMap`
- `MediaPreviewCard`

Đồng bộ với SUP về màu cam đất, typography, line-height, spacing, badge, trạng thái và motion.

KPI, số liệu, hạn và trạng thái quan trọng phải đủ lớn để nhìn lướt. Nhãn trạng thái và nút ngắn phải nằm trọn một dòng khi đủ chỗ. Khi thiếu chiều rộng, cho cả nhóm nút hoặc cả badge xuống hàng. Không cắt chữ, mất dấu, chồng chữ hoặc làm trang tràn ngang. Nếu bảng cần cuộn ngang, chỉ cuộn trong vùng bảng.

Không gây giật khi đổi tab, lọc, mở chi tiết hoặc nhận dữ liệu. Giữ focus, vị trí đọc và tôn trọng `prefers-reduced-motion`.

## 7. Yêu cầu API-first

Trước khi code từng nhóm, lập bảng gồm:

- Endpoint và HTTP method.
- Nghiệp vụ và đối tượng dữ liệu.
- Vai trò và quyền.
- Request body và response.
- Trạng thái đầu vào và đầu ra.
- API trước và sau trong cùng luồng.
- CSRF.
- `Idempotency-Key`.
- `If-Match`, ETag hoặc version.
- Retry khi mất phản hồi.
- Xử lý 400, 401, 403, 404, 409, 412 và 428.
- Dữ liệu thật, dữ liệu rỗng và dữ liệu cần mô phỏng.

Không để UUID, enum thô, `snake_case`, HTTP code hoặc lỗi backend xuất hiện trực tiếp trên giao diện.

## 8. Luồng GPS trong Survey

- Đọc trường `videoGpsChecks`.
- Ghép chính xác theo `videoFileId`.
- Hiển thị các trạng thái `PENDING`, `PASSED`, `SUPPLEMENT_REQUIRED`, `SYSTEM_RETRY`, `SYSTEM_ERROR` và trạng thái trung tính khi chưa có bản ghi.
- Polling không gây layout shift hoặc nhảy cuộn.
- Dừng polling khi trạng thái kết thúc.
- Khi cần bay bổ sung, dùng `POST /api/v1/survey-tasks/{taskId}/supplements`.
- Gửi đúng CSRF, `Idempotency-Key`, `If-Match` và phạm vi dataset.

## 9. Quyền xử lý nhanh

Điểm vào:

`Dự án → Hiện trường → Chi tiết nhiệm vụ → Quyền xử lý nhanh`

Hoàn thiện:

- Xem quyền hiện tại.
- Cấp quyền.
- Thu hồi quyền.
- Hiển thị đội, đoạn tuyến, phạm vi mốc km và thời hạn.
- Dùng ETag hoặc version.
- Retry giữ nguyên key, body và version.
- Xử lý 409 và 412.
- Kiểm tra quyền PM và trạng thái chỉ đọc khi thiếu quyền.

Endpoint chính:

- `field-inspection-tasks/{taskId}/observation-grants`
- Endpoint `revoke` tương ứng.

## 10. Lỗi phát sinh

Điểm vào:

`Dự án → Hiện trường → Lỗi phát sinh`

Hoàn thiện:

- Mặc định lọc `Chờ PM xem xét`.
- Phân trang theo cursor BE.
- Danh sách và chi tiết.
- Vị trí, mức độ, ảnh riêng tư, lý do chuyển duyệt và lịch sử.
- Yêu cầu bổ sung.
- Ghi nhận lỗi mới.
- Liên kết lỗi đã có.
- Từ chối.
- Mở hồ sơ từ thông báo.
- Đối chiếu bằng `defects/{defectId}/sources`.

Khi thiếu quyền, ẩn hành động hoặc chuyển sang chỉ đọc.

## 11. Sửa chữa thường

Hoàn thiện theo thứ tự:

1. Tạo gói sửa chữa.
2. Tạo hạng mục `NORMAL`.
3. Phân công.
4. Xem chi tiết nhiệm vụ.
5. Theo dõi trạng thái.
6. Xem kết quả.
7. PM xem xét.
8. Bàn giao SUP hoặc Crew.
9. Xem lịch sử và media.

Kiểm tra quyền PM/SUP, `Idempotency-Key`, `If-Match`, ETag, retry, bấm lặp, mất phản hồi, xung đột phiên bản và trạng thái `Chờ duyệt phương án`.

## 12. Hồ sơ khai báo muộn

Điểm vào:

`Dự án → Sửa chữa → Hạng mục → Chi tiết nhiệm vụ → Hồ sơ khai báo muộn`

Hiển thị rõ:

- Giờ Crew khai báo.
- Giờ máy chủ nhận.
- Cửa sổ quyền gốc.
- Giải trình.
- Ảnh sau sửa.
- Lần nộp đang xét.
- Lịch sử.
- Trạng thái chính thức của workflow.

Khi PM chọn `ACCEPT_RESULT`:

- Tự ghi nhận đủ ba xác nhận theo hợp đồng.
- Hiển thị `ACCEPTED_RESULT_ONLY` ở hồ sơ ngoại lệ.
- Không thay thế trạng thái sửa chữa chính thức.
- Xác minh endpoint và migration `20261207025648_RepairLateClaims` trước khi gọi API thật.

## 13. Tiêu chí review từng task

### Làm đúng

- Đúng luồng nghiệp vụ.
- Đúng API, body, header và quyền.
- Đúng trạng thái sau thao tác.

### Làm đủ

Kiểm tra trạng thái tải, rỗng, dữ liệu dài, lỗi API, thiếu quyền, Back, F5, project, filter, tab, vị trí đọc, bấm lặp, mất phản hồi, retry và xung đột version.

### Làm đẹp

Kiểm tra trên Chrome `1280x800`, zoom 100%, theo chiều rộng còn lại sau sidebar:

- Chữ và số quan trọng đủ lớn.
- Không mất dấu, cắt chữ, chồng chữ hoặc tràn ngang.
- Không nhảy layout hoặc giật cuộn.
- Bảng cuộn trong vùng bảng.
- Mép phải nội dung không bị cắt.
- Focus và reduced motion hoạt động đúng.

## 14. Kiểm thử bắt buộc

Sau mỗi nhóm:

- Chạy build.
- Chạy typecheck.
- Chạy test liên quan.
- Kiểm Console.
- Kiểm Network.
- Chụp ảnh sau thao tác thật.
- Kiểm mép phải và `scrollWidth <= clientWidth`.
- Kiểm Back và F5.
- Ghi rõ API thật hay fixture/mô phỏng.

Nếu BE chưa hoạt động, không đánh dấu API thật đã nghiệm thu. Dùng fixture để kiểm tra UI và ghi rõ phần chờ BE.

## 15. Hồi quy SUP

Nếu sửa component dùng chung, kiểm lại các luồng SUP bị ảnh hưởng, đặc biệt:

- Dashboard.
- Hình học.
- Báo cáo.
- Survey.
- Route map.
- Bảng, KPI, trạng thái và điều hướng.

Kiểm tra chữ, số, màu, animation, Back/F5, tràn ngang và Console/Network.

## 16. Báo cáo cuối

Gửi bảng:

| Nhóm | Màn hình | Làm đúng | Làm đủ | Làm đẹp | API thật / mô phỏng | Build/typecheck | Console/Network | Trạng thái |
|---|---|---|---|---|---|---|---|---|

Báo cáo riêng:

- Phần Antigravity đã tự review.
- API thật đã kiểm chứng.
- Fixture hoặc mô phỏng đã dùng.
- Phần còn thiếu API, quyền hoặc dữ liệu.
- Lỗi còn chặn do BE hoặc Docker.
- Ảnh kiểm thử.
- SHA FE và BE.
- Điều kiện còn lại trước deploy.

Không deploy trước khi Antigravity hoàn tất toàn bộ kiểm thử, lập báo cáo đầy đủ và người dùng duyệt triển khai.
