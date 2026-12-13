# PM Slice 1 — Tạo gói sửa chữa và đề xuất hạng mục NORMAL

## Mục tiêu

Cho phép PM tạo một gói sửa chữa từ khiếm khuyết đang mở hoặc đã xác minh, sau đó đề xuất hạng mục sửa chữa thường cho nghĩa vụ `FORMAL_REPAIR` trong gói. Luồng hiển thị trạng thái chờ Giám sát viên duyệt và giữ ngữ cảnh dự án.

## Phạm vi

- Route PM hiện tại `#/pm/projects/{projectId}/repairs` và chi tiết gói/hạng mục được mở rộng.
- `POST /api/v1/projects/{projectId}/repair-packages` tạo gói.
- `POST /api/v1/projects/{projectId}/repair-packages/{packageId}/items` đề xuất `mode: NORMAL`.
- Chỉ PM được ghi. Supervisor duyệt ở luồng khác.
- Không triển khai Fast Track, lỗi phát sinh, hồ sơ khai báo muộn, phân công hoặc duyệt Supervisor trong slice này.

## Hợp đồng dữ liệu

Tạo gói gửi `defectId`, `defectVersion`, một nghĩa vụ bắt buộc và `reason`, đồng thời gửi `If-Match` bằng đúng phiên bản khiếm khuyết. Nghĩa vụ gửi `kind: FORMAL_REPAIR`, `mandatory`, `scope` và `reason`. Phạm vi gồm `physicalRoadId`, `routeVersionId`, mốc đầu/cuối và độ lệch tính theo mét. Mã bộ đoạn, mặt cắt và tấm có thể để trống.

Đề xuất gửi `obligationId`, `mode: NORMAL`, `repairPlan`, `checklistVersion`, `reason`. Response gói trả `unresolvedMandatoryObligationIds` để chọn nghĩa vụ chưa được xử lý. Response item trả `id`, `obligationId`, `state`, `version` và các identity cần cho đọc lại.

Hai lệnh dùng `writeJson` để gửi CSRF, `Idempotency-Key` và strong `If-Match`. Bấm lặp chỉ phát một yêu cầu. Khi mất phản hồi, lần gửi lại giữ key, body và phiên bản. Xung đột dùng GET danh sách gói và hạng mục để đọc phiên bản mới và loại nghĩa vụ đã có hạng mục. Hai GET này không trả danh sách nghĩa vụ chưa xử lý của một gói bất kỳ.

Proxy preview và Vercel dùng quyền `produceRepairs` cho đúng hai route POST của slice. Khi môi trường chỉ đọc, PM vẫn xem danh sách và chi tiết, còn giao diện ẩn biểu mẫu ghi. BE kiểm tra phiên đăng nhập, CSRF và quyền của PM trong dự án.

## Bằng chứng đối chiếu BE

- `CURRENT_VERIFIED` tại `c5f8ca9e`. Cả hai POST yêu cầu PM có quyền hiện hành trong dự án. SUP duyệt bằng lệnh riêng. Tạo gói dùng phiên bản của khiếm khuyết trong body và `If-Match`. Đề xuất dùng phiên bản gói. Hai lệnh trả 201 và ETag. Đề xuất NORMAL chuyển sang `AwaitingApproval`.
- `CURRENT_VERIFIED` từ SQL cô lập và test HTTP. Repository tạo nghĩa vụ từ lỗi mở/đã xác minh của dự án đang hoạt động, kiểm tra tuyến khớp và ghi đúng kế hoạch NORMAL. HTTP kiểm tra precondition và CSRF đăng nhập cookie.
- `CURRENT_VERIFIED` từ DTO và validator. Bộ đoạn và mặt cắt có thể để trống. Khi có bộ đoạn, bộ đoạn phải được công bố cho đúng phiên bản tuyến. GET danh sách hạng mục có mã nghĩa vụ, dùng để loại nghĩa vụ đã có đề xuất sau xung đột.
- `CURRENT_VERIFIED` FE đọc khiếm khuyết của dự án, đối chiếu tuyến qua gói công việc và cho chọn bộ đoạn đã công bố hoặc phạm vi theo tuyến. Nếu phiên bản của khiếm khuyết không khớp phiên bản hiện hành trong gói công việc, form giải thích và khóa gửi.

## Trải nghiệm và trạng thái

- Từ danh sách sửa chữa, PM mở form tạo gói. Form có nhóm thông tin khiếm khuyết, phạm vi nghĩa vụ và lý do.
- Sau khi tạo gói, hiển thị số nghĩa vụ chờ đề xuất và mở biểu mẫu NORMAL ngay. Lưu mã gói và nghĩa vụ theo tài khoản và dự án trong cùng tab. Sau F5, luôn đọc lại phiên bản từ BE trước khi mở bước đề xuất.
- Form đề xuất nằm trong ngữ cảnh gói, chỉ cho chọn nghĩa vụ chưa được dùng, giữ `repairPlan`, `checklistVersion` và lý do khi submit thất bại.
- Loading, rỗng, dữ liệu dài, lỗi API, thiếu quyền và conflict đều có ResourceState/message phù hợp.
- Thành công đọc lại gói/hạng mục và hiển thị trạng thái `Chờ duyệt phương án`.
- Back/F5 giữ dự án và đọc lại danh sách. Ở 1280×800, biểu mẫu và nhóm điều khiển tự xuống hàng. Cuộn ngang chỉ nằm trong vùng bảng.

## Tiêu chí nghiệm thu

1. PM tạo gói hợp lệ và đọc lại package thật hoặc fixture được ghi rõ.
2. PM đề xuất NORMAL hợp lệ, state là `AwaitingApproval`, có ETag mới và đọc lại item.
3. `403`, `409`, `428`, mất phản hồi/retry cùng key-body và bấm lặp được kiểm.
4. Conflict tải dữ liệu mới mà không xóa giá trị form.
5. Chrome 1280×800 zoom 100%, ảnh sau mở form, submit, conflict/retry, Back/F5. Không tràn ngang hoặc cắt chữ ở mép phải.

## Kết quả kiểm tra

- Chrome 1280×800, DPR 1, qua proxy FE với Web Cookie và SQL cô lập. Hai POST thật trả 201 + ETag. Đề xuất lưu `AwaitingApproval` trong SQL và đọc lại được sau Back/F5. Cả hai POST trả 428 khi PM thiếu điều kiện phiên bản/idempotency và 403 khi dùng tài khoản SUP.
- Chrome với dữ liệu mô phỏng kiểm riêng trạng thái tải, rỗng, dữ liệu dài, lỗi và thử lại, môi trường chỉ đọc, xung đột, bấm lặp, mất phản hồi và giữ nội dung form. Lượt API thật có một yêu cầu favicon 404 có sẵn, các yêu cầu nghiệp vụ của luồng thành công đều qua.
- Môi trường Docker dùng chung đã được kiểm đọc bằng PM. Dữ liệu ghi dùng bộ hồ sơ riêng trong SQL cô lập. Bằng chứng ở `test-results/pm-slice1-real-isolated.json`, `test-results/pm-slice1-chrome-isolated.trx` và các ảnh `pm-slice1-real-isolated-*.png`.
