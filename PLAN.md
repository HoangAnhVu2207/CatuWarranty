# Kế hoạch triển khai RoadGuard Web Supervisor

> Khi thực thi, dùng Superpowers Executing Plans và đi theo thứ tự T01–T18 trong checklist. Mỗi task có ca kiểm và điều kiện chuyển bước.

**Mục tiêu** Hoàn tất luồng tạo dự án đến xác nhận sửa chữa Normal trên Docker, lặp lại trên dự án demo Ubuntu, rồi nghiệm thu các chức năng Supervisor còn lại theo ma trận.

**Kiến trúc** Tiếp tục trên WebHoangHai từ `ui-v2`. Web Supervisor thao tác qua WebSession và proxy cùng origin. Studio cung cấp dữ liệu thử bằng phiên riêng của PM, Operator, Crew và Reporter. Quyền, trạng thái và version của tài nguyên được xác thực ở BE.

**Nền tảng** React, Vite, TypeScript, SCSS, MapLibre GL JS, GSAP và Playwright theo lockfile của repo.

**Đặc tả** [SPEC.md](SPEC.md) · [DESIGN.md](DESIGN.md) · [CLARIFY.md](CLARIFY.md#đề-xuất-cho-bước-tiếp-theo-từ-ui-v2) · [Ma trận API](docs/API-SUP.md) · [Checklist chi tiết](TASKS.md) · [Product Design Audit](UI_UX_AUDIT.md)

## Mốc hiện tại

- Nhánh `codex/sup-workflow` bắt đầu từ `ui-v2` (`fed5896` trên `main`). `rollback/ui-v1` giữ mốc `6dae17e`. [Mốc khôi phục](SPEC.md#hai-mốc-để-quay-lại-bằng-github-desktop)
- Lượt audit 35/35 Playwright là mốc `ui-v2`. Bản bàn giao chạy clip mới đến `Confirmed`, đối chiếu Case có ảnh và tuyến ứng viên, vẽ bộ đoạn WGS84 thật. Kết quả và mức kiểm chứng của từng task nằm trong checklist. [Bằng chứng audit](UI_UX_AUDIT.md) · [Checklist](TASKS.md)
- Docker dùng Web Sup `127.0.0.1:4177` hoặc `https://localhost:8743` với `docker --https`, Studio `https://localhost:8744` và BE `https://localhost:38443`. Ubuntu dùng preview `localhost:4178` hoặc `https://localhost:8743` với `ubuntu --demo` khi cổng 8743 còn trống. SHA BE/AI Ubuntu đang chạy chưa xác minh qua host. [Ma trận và nguồn](docs/API-SUP.md#nguồn-contract)
- Luồng chính dùng `1123-doan-02-01.mp4`, khoảng 44 giây, 44 cue GPS nhúng. Đối chiếu offline 44 tọa độ với `1123.centerline-smoothed.geojson` cho khoảng cách đến tim tuyến có trung vị 0,8 m và lớn nhất 7,4 m. Dùng PDF bàn giao demo Kênh Đông cùng GeoJSON, kiểm phạm vi đoạn theo kết quả BE công bố. Ba phần DJI hiện có dài 65,065 / 65,065 / 61,436 giây. Bài kiểm toàn bộ DJI với giới hạn 60 giây dùng bốn phần và kiểm GPS tại điểm cắt. [Bộ clip](E:/RoadGuardTestsTemp/studio-sup-fixtures) · [Tuyến và PDF](E:/RoadGuard-AI-LocalTest/RoadGuard-FE-FT95/assets)

## Trình tự triển khai

| Chặng | Task | Kết quả để chuyển chặng |
| --- | --- | --- |
| 1 · Luồng chính trên Docker | T01–T06 | Sup tạo dự án và duyệt tim tuyến. Operator nộp clip mới, AI trả ảnh và GPS. Crew đo và sửa, Sup đọc lại hạng mục `Confirmed` cùng lịch sử. |
| 2 · Thao tác trên Web Sup | T07–T08 | Từ lịch hoặc thông báo mở đúng hồ sơ. Màn xem AI và sửa chữa dùng được ở 1440 px và 390 px, kể cả khi tải lại hoặc đổi dự án. |
| 3 · Đối chiếu Ubuntu | T09–T10 | Preview dùng cấu hình theo môi trường. Một dự án demo qua PDF, tim tuyến, clip, AI/GPS và hai quyết định Normal với bằng chứng GET. |
| 4 · Hoàn tất phạm vi và bàn giao | T11–T18 | Có ca kiểm cho 13 màn, các thao tác Supervisor đã xác định trong ma trận và hướng dẫn để FE tự chạy lại. |

## Ràng buộc khi thực thi

- Kiểm method, route, DTO, role, trạng thái và version theo ma trận và nguồn BE trước khi nối lệnh. Mỗi lệnh mới kiểm allowlist của profile chạy và quyền ở BE. Các operation `VERIFY_SCOPE_BEFORE_UI` cần đối chiếu controller, guard và kết quả runtime trước khi có nút trong Web Sup. PM thẩm định AI/Report, giao việc và xét minh chứng bằng phiên riêng.
- Tái sử dụng adapter dưới `src/live`, giữ component `.tsx` và `.scss` liền kề. Khi sửa UI, dùng `design-taste-frontend` và hướng dẫn GSAP React/Performance đã ghi trong quy tắc repo. Bố cục cam ấm `#EA580C` / `#C2410C`, nền `#FAF7F2`, viền `#E7DFD5`, lịch tuần ở đầu và sidebar bốn nhóm. Giữ MapLibre và player tải theo màn, GSAP theo phạm vi component và chế độ giảm chuyển động. [Thiết kế](DESIGN.md) · [Quy tắc repo](AGENTS.md)
- Trước phần sửa hành vi, tái hiện bằng ca Playwright tập trung. Sau task, chạy lại ca đó, các ca liên quan và `npm run build` nếu có sửa TS/SCSS. Rà một lượt theo SPEC và ma trận API, một lượt theo tiêu chí Product Design của task trên trình duyệt. [Tiêu chí từng task](TASKS.md)
- Mỗi lệnh ghi kiểm WebSession, CSRF, version và idempotency theo contract, sau đó GET đọc lại. Mỗi kịch bản thật ghi thời điểm, FE/BE/AI đã xác minh, vai trò, ID tài nguyên và kết quả. Lưu hồ sơ chạy, tài khoản và video thử trong thư mục fixture riêng của máy.
- Với Ubuntu, dùng phạm vi demo được giao, mở đúng nhóm lệnh cần chạy và kiểm origin thật. Quy trình vận hành áp dụng nếu phát sinh thay đổi release, dữ liệu hoặc cấu hình host. [Quy tắc vận hành](C:/Users/HoangAnhVu/.codex/worktrees/3ded/RoadGuardSystem/deploy/server/SERVER-RULES.md)

## Lộ trình cải tiến UI/UX Supervisor đã duyệt

Mốc giao diện trước thay đổi là `2d28a59` trên `feat/shadcn-ui-redesign`. Thứ tự dưới đây áp dụng cho gói cải tiến UI/UX. Antigravity triển khai từng chặng theo thứ tự. Codex review độc lập và giao chặng kế tiếp khi đạt. Xem [spec Chặng 2–4](docs/CHANG-2-4-ANTIGRAVITY.md).

| Chặng | Phương án đã duyệt | Mốc nghiệm thu |
| --- | --- | --- |
| 1 · Dashboard, Khẩn cấp và Lịch | `01A · 02A · 03B · 04A · 05A` | Danh sách dự án ưu tiên chiều rộng, hoạt động gần đây theo sau và lối tắt nằm trong menu từng dự án. Dashboard phân biệt đang tải, thiếu số liệu và số 0. Khẩn cấp tách Chờ tiếp nhận và Quá hạn. Lịch đặt số hồ sơ thật ở Cần duyệt. Dashboard khôi phục từ khóa, bộ lọc và kiểu xem qua URL khi Back hoặc tải lại. Kiểm từng màn ở 1280×800 và 1440×900. |
| 2 · Hướng tổng thể A | `06A · 07A · 08A` | Đã chốt hướng. Bắt đầu khi Codex nghiệm thu Chặng 1. |
| 3 | `09B · 10A · 11B · 12(B+A) · 13(B+A) · 14B · 15B` | `11B` ưu tiên mốc km và trạng thái. `14B` mở thẳng lượt mới nhất hoặc lượt duy nhất. `15B` Việt hóa nhãn kết quả. |
| 4 | `16B · 17B · 18A · 19B · 20B` | `16B` ghim hạn bảo hành ở đầu trang. `19B` đặt tên nút theo hồ sơ nguồn. `20B` dùng tiếng Việt làm chính, hiển thị đối chiếu song ngữ và ghi rõ đối tượng bị phong tỏa. |

Các chặng dùng chung điều hướng theo ID của dự án và hồ sơ, lớp truy cập API hiện có và trạng thái tải, rỗng, lỗi của từng nguồn dữ liệu. Số đếm tương ứng với danh sách do máy chủ xác nhận. Giữ tên tiếng Việt ở lớp hiển thị và giữ nguyên mã nghiệp vụ trong trao đổi với API. Mỗi lượt giao việc chỉ gồm một chặng.

## Nghiệm thu

Mỗi task có mục **Nghiệm thu** tham chiếu tiêu chí P0–P2 của Product Design Audit. Với màn chạm tới, chụp trạng thái trước và sau ở 1440 × 900 và 390 × 844, kiểm thao tác được nêu trong task và trạng thái tải, rỗng, lỗi có liên quan. Task nền tảng ghi bằng chứng build, phiên hoặc API cùng màn dùng kết quả. [Product Design Audit](UI_UX_AUDIT.md)

Để đánh dấu task đạt, lưu tên ca Playwright, kết quả thực chạy, môi trường, ID và kết quả GET sau lệnh ghi. Ca bị bỏ qua hoặc thiếu fixture vẫn chờ nghiệm thu. Sửa sai lệch trong phạm vi rồi kiểm lại trước khi chuyển bước phụ thuộc. Kết quả 35/35 là mốc của `ui-v2`. T18 dùng kết quả mới của cả 18 task để rà hồi quy và cập nhật bảng Before vs. After.

| Hạng mục | Bằng chứng cần có |
| --- | --- |
| Phiên và lịch | Supervisor đăng nhập, mở lịch đúng dự án và giờ Việt Nam. Thử phiên hết hạn, quyền sai, chuyển tuần, nút Hôm nay, Back và thông báo dẫn đúng hồ sơ. Đọc occurrence và trạng thái theo dữ liệu BE. |
| PDF và tuyến | Browser dùng URL S3 hợp lệ, đọc ETag, complete và GET `VERIFIED`. GET dự án mở đúng PDF. Duyệt/trả tim tuyến theo version, đọc lại trạng thái. MapLibre hiện đúng `routeVersionId` và `segmentSetId`. |
| Nộp clip và AI | Ghi project, task, video, dataset, work, job, attempt và thời gian upload/xử lý. Ca có GPS kiểm mốc đầu, giữa, cuối và biên cue, ảnh/khung khớp với phát hiện. Kiểm Range `206`, preview lỗi và ca thiếu GPS. |
| Normal | Đọc lại `AwaitingApproval` → `ReadyToAssign` → `Reviewed` → `Confirmed` tại các điểm quyết định tương ứng. Kiểm lịch sử, minh chứng đo đạc, trước/sau, phiên khác thấy trạng thái mới và không ghi thêm lịch sử khi replay cùng lệnh theo contract. |
| Phản ánh và mở rộng | Case có ảnh, GPS theo từng nguồn và lịch sử định tuyến. Kiểm phạm vi tuyến với WGS84 thật, Fast Track, yêu cầu chỉnh, dự án, vòng đời, báo cáo, nhân sự và drone theo vai trò được xác nhận. |
| Giao diện | Rà 13 màn trên Chrome ở 1440 × 900 và 390 × 844. Đối chiếu lịch với bản tham chiếu `4176/#/calendar`. Kiểm tràn ngang, lỗi console, Tab/focus, mở ảnh, retry và trạng thái tải/rỗng/lỗi. Phân cấp thị giác, dễ thao tác, bố cục đáp ứng, trạng thái và tương tác cần đạt riêng từng tiêu chí ≥ 9/10. Chỉ ghi chức năng 10/10 khi có bằng chứng cho từng thao tác trong phạm vi. Tối đa bốn vòng hiệu chỉnh theo rubric đã duyệt. [Audit mốc](UI_UX_AUDIT.md) |

## Lệnh chạy

Từ thư mục WebHoangHai, dùng Node.js 24. Suite mock dùng cổng 4176 theo cấu hình hiện tại. Kiểm preview đang phục vụ build cần test trước khi dùng lại cổng này.

```powershell
npm ci
npm run build
npm run test:fast
```

Khi Docker và Studio đã sẵn sàng, mở preview Docker theo README. Chạy bộ đọc và điều hướng trước khi tạo dữ liệu. [Khởi động Docker](README.md#chạy-với-roadguard-docker)

```powershell
$env:RG_SUP_ENV = 'docker'
npx playwright test -c playwright.supervisor.config.ts supervisor.spec.ts login-visual.spec.ts ux-audit.spec.ts
```

Sau khi hoàn thiện bộ fixture và runner tại T02–T06, chạy luồng thật ở chế độ headless. Dùng `-Demo` để mở Chrome có độ trễ 350 ms. Hai lần chạy mới tạo hai dự án thử. Dùng `-ResumeProject` và `-ResumeDataset` của runner để tiếp tục sau khi đã nộp clip, theo điều kiện của T06. [Runner](tools/run-docker-flow.ps1)

```powershell
$env:RG_LOCAL_PDF = 'E:/RoadGuard-AI-LocalTest/RoadGuard-FE-FT95/assets/handover-demo/RG-DEMO-KENH-DONG-handover-DEMO.pdf'
$env:RG_LOCAL_ROUTE = 'E:/RoadGuard-AI-LocalTest/RoadGuard-FE-FT95/assets/routes/1123.centerline-smoothed.geojson'
$env:RG_LOCAL_VIDEO = 'E:/RoadGuardTestsTemp/studio-sup-fixtures/1123-doan-02-01.mp4'
.\tools\run-docker-flow.ps1
```

T09 bổ sung cấu hình demo và test Ubuntu. Đối chiếu health, revision và WebSession trên preview `4178`, sau đó chạy kịch bản T10 với đúng origin và dữ liệu demo. Khi quay lại bản FE cũ, chọn `rollback/ui-v1` trong GitHub Desktop rồi build lại. [Cách chọn phiên bản](README.md#chọn-phiên-bản-bằng-github-desktop)
