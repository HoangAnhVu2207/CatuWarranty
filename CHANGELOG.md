# Nhật ký thay đổi

## Kết nối Ubuntu · 13/12/2026

- Bản Web trên `main` dùng proxy cùng origin để kết nối backend Ubuntu. Các bài kiểm thử đăng nhập PM và SUP đọc tài khoản từ hồ sơ kiểm thử bên ngoài repo.

## pm-all-web-apis-complete · 08/12/2026

- **Hoàn phủ toàn bộ các API Web (PM & SUP) theo Swagger live 348 operation của BE `3c919858` (loại trừ đúng nhóm Mobile/Android/Crew/Operator/Reporter/Internal):**
  - **Allowlist proxy (`tools/supervisor-capabilities.mjs`, `src/live/core/preview.ts`, `tools/supervisor-server.test.mjs`):** Mở đầy đủ 5 capability mới (`manageFieldTasks`, `manageDefectsAndCandidates`, `managePmCases`, `manageRepairOperations`, `manageAiAndMembers`) cùng các route hình học/vòng đời/ngoại tuyến/khảo sát PM; giữ chặn nghiêm các route ngoài Web (`12/12` proxy test PASS).
  - **Wave 1 — Nhiệm vụ hiện trường & Khiếm khuyết (`FieldTaskActions.tsx`, `PmDefectsPage.tsx`):** Gắn đủ 7 lệnh Nhiệm vụ hiện trường (`create`, `assign`, `reassign`, `cancel`, `reviews`, `location-impact-decisions`, `evidence-reuse`, giữ trạng thái form khi xung đột 412) và màn mới `#/pm/projects/:projectId/defects` (Khiếm khuyết + Đánh giá/Xác minh/Công bố/Thu hồi + Ứng viên & Quyết định nguồn).
  - **Wave 2 — Sửa chữa PM nâng cao (`PmRepairAdvancedPanels.tsx`, `PmRepairWorkspace.tsx`, `repairs.api.ts`):** Gắn đủ 23 endpoint nâng cao (Chính sách sửa chữa, Kế hoạch gói & hạng mục, Xác nhận/Đính chính FastTrack, Hủy/Chuyển đổi Normal/Rà soát lại, Giám sát cảnh báo FastTrack `GET/PUT/DELETE`, Nghĩa vụ & Biện pháp an toàn tạm thời + Gỡ bỏ) theo cơ chế nạp lười theo tab.
  - **Wave 3 — Phản ánh PM ghi (`CasePmActions.tsx`, `CasesPanel.tsx`):** Gắn `report-links`, `report-splits`, `conclusions`, `publications` và xác nhận vị trí đối chiếu `GET/POST matching-location` kèm replay + giữ form khi xung đột `409`/`412`.
  - **Wave 4 — Hình học mở rộng & Yêu cầu khảo sát (`PmAlignmentExtensions.tsx`, `SurveyRequestCreate.tsx`):** Gắn `crs-profiles`, `route-systems`, `road-sections`/`versions`, `pavement-plans`, `pavement-layouts/as-built`, `geometry-map-publications` (+ `layers`), `geometry-location-impacts` (+ `decisions`) và `survey-requests`.
  - **Wave 5 — Điều phối, Nghiên cứu AI, Lưu giữ, Thống kê, Hồ sơ PM & Ngoại tuyến PM (`PmCoordinationPage.tsx`, `PmAiResearchPage.tsx`, `PmRetentionPage.tsx`, `PmReports.tsx`, `PmOfflinePage.tsx`, `Profile.tsx`):** Gắn đủ `members`, `clocks`, `receiving-requests`, `lifecycle` PM, `baseline-selections`, `telemetry-revisions`, `processing-jobs`, `validation-runs`, `ai-mock-runs`, `labels` (+ `revisions`/`review`), `retention`, `defect-statistics`, `offline` PM writes/lookups và `#/pm/profile` hiển thị đúng vai trò Quản lý dự án.
  - **Nghiệm thu toàn diện:** `60/60` test PM mô phỏng/hợp đồng PASS (`17` mới + `43` cũ), `25/25` hồi quy SUP PASS, `12/12` proxy unit test PASS, và kiểm chứng LIVE trực tiếp trên Docker BE `https://localhost:18443` qua `http://127.0.0.1:4177` (15/15 màn PM đạt 0 lỗi 5xx, 0 pageerror, đạt trọn vẹn 5 mục DOM Gate).

## pm-complete-and-sup-regression · 08/12/2026

- **Hoàn thiện đầy đủ toàn bộ luồng PM Web & hồi quy Supervisor theo BE `3c919858` (nghiệm thu `1920×1080` & `1280×800`, 100% zoom):**
  - **Khảo sát & GPS (`SurveyDatasetReview.tsx`, `SurveyDetail.tsx`, `SurveyPlanComplete.tsx`):** Sửa lỗi polling không cập nhật UI sau đánh giá GPS, thêm `AbortController` + chặn overlap và khóa `min-block-size` tránh giật bố cục cho đủ 6 trạng thái GPS; bổ sung form yêu cầu bổ sung gắn đúng bộ dữ liệu (`POST /survey-tasks/{taskId}/supplements`) và form hoàn tất kế hoạch khảo sát (`POST /survey-plans/{planId}/complete`, mở allowlist `completeSurveyPlan` trong `tools/supervisor-capabilities.mjs`).
  - **Hiện trường (`ObservationGrants.tsx`, `FieldObservations.tsx`, `observationGrants.api.ts`):** Bổ sung cột **Đoạn tuyến** và định dạng **Phạm vi mốc km** (`Km 0+010 – Km 0+100`), banner chỉ đọc khi thiếu quyền, và trình xem ảnh hiện trường có nút thử lại khi ảnh ký sẵn hết hạn.
  - **Sửa chữa thường 9 bước & Khiếu nại trễ (`PmRepairWorkspace.tsx`, `PmRepairFlowPanels.tsx`, `repairs.api.ts`):** Hoàn thiện thanh bước bàn giao 6 giai đoạn (PM/SUP/Đội thi công), form giao việc `POST .../assign`, form duyệt kết quả `POST .../tasks/{taskId}/attempts/reviews`, so sánh ảnh trước/sau (`BeforeAfterSlider` + `EvidenceDialog`), lịch sử tiếng Việt theo yêu cầu, giữ trạng thái form khi gặp xung đột `409`/`412`, và bộ lọc/tìm kiếm lưu trên URL.
  - **Điều phối ngoại tuyến, Phản ánh & Thông báo PM (`PmOfflinePage.tsx`, `PmNotificationsInbox.tsx`, `pmNotifications.api.ts`, `PmWorkspace.tsx`, `PmProjectDetail.tsx`):** Thêm màn `#/pm/projects/:projectId/offline` (3 tab Thiết bị / Gói dữ liệu / Quyền bàn giao + thông báo quyền Supervisor), gắn màn **Phản ánh** (`CasesPanel`), mở hộp thư thông báo đầy đủ `#/pm/notifications` định tuyến đủ nguồn (khảo sát, hiện trường, sửa chữa, tim tuyến, phản ánh, dự án), và thanh điều hướng nhanh các khu vực trong trang Chi tiết dự án.
  - **Sửa lỗi trọng tâm màn Đăng nhập (`SupervisorLogin.tsx`):** Gắn `tabIndex={-1}` lên `Alert` trạng thái để giữ focus ổn định sau luồng bắt buộc đổi mật khẩu.

## sup-gap-excess-complete ? 05/12/2026

- **Ho?n t?t ??i so?t & n?ng c?p to?n di?n Web Supervisor theo chu?n `FE_Drone_Web` (`T37?T43`, [SPEC ??i so?t](docs/SPEC-GAP-EXCESS-SUP.md)):**
  - **T37 (Video AI Live Overlay):** V? tr?c ti?p t?t c? bounding box + nh?n l?i & `%` khi video ?ang ch?y/d?ng qua `requestVideoFrameCallback`, n?t b?t/t?t `Nh?n l?i`, ch?p khung h?nh PNG v? ??ng b? GPS drone realtime.
  - **T38 (MapLibre Nadir 90? & Pavement):** M?c ??nh g?c nh?n t? tr?n xu?ng 90? (`pitch: 0`), s?a l?i HUD ?? thumbnail, n?ng GeoJSON `maxzoom: 24, tolerance: 0`, tim tuy?n 2 l?p (`route-halo` + n?t ??t v?ng), l?p **T?m & Khe b? t?ng**, thanh **Live Cursor** t?a ?? + l? tr?nh, n?t **Xem tr??c quy?t ??nh (`POST .../preview`)** v? fallback nh?p theo ?o?n.
  - **T39 (Dashboard, Profile & Qu?n m?t kh?u):** ??t `#/dashboard` l?m m?n m?c ??nh sau ??ng nh?p, b? sung trang `#/profile` s?a h? s?/S?T/??i m?t kh?u, lu?ng **Qu?n m?t kh?u**, gi? ri?ng m?c `Ki?m tra Models AI` (`#/ai-models`) tr?n sidebar.
  - **T39b (Proxy Allowlist):** M? allowlist cho to?n b? API ghi m?i trong `tools/supervisor-capabilities.mjs` (9/9 unit test PASS).
  - **T40 (?i?u ph?i ph?n ?nh):** T?ch h?p l?p **M?ng tuy?n c?ng ty (`GET /company/road-map`)**, nh?nh **Ngo?i ph?m vi c?ng ty (`OUTSIDE_COMPANY_SCOPE`)**, v? xem nhanh khi?m khuy?t li?n k?t (`GET P/defects/{id}`).
  - **T41 (Ph? duy?t h?ng lo?t & Ngo?i tuy?n):** Ph? duy?t h?ng lo?t ph??ng ?n s?a ch?a `AwaitingApproval` k?m b?o c?o k?t qu? t?ng m?c; hi?n th? k? ho?ch g?i & ??i ph? tr?ch; th?m form chu?n b? g?i ngo?i tuy?n & ??ng k? t?p minh ch?ng.
  - **T42 (Nh?n s?, Th?ng k? & Th?ng b?o):** S?a ??n v? c?ng t?c & S?T nh?n s?, tab **Li?n h? d? ?n**, form ch?t th?ng k? khi?m khuy?t theo ?o?n tuy?n, v? xem chi ti?t **Bi?n ph?p an to?n t?m th?i** + **B?n t?m t?t tu?n** trong Th?ng b?o.

## arc-ui-sync · 05/12/2026

- **Đồng bộ giao diện toàn dự án theo Arc UI (`@uiarc` — 100% component Free / MIT):**
  - Khởi tạo [components.json](components.json) đăng ký registry `@uiarc`, cài `arc-foundation` + `arc-motion-tokens` cùng 25+ component Free vào `src/components/arc/` (CSS Modules + CSS Variables, `data-accent="orange"`).
  - Bổ sung chuyển đổi **Light / Dark mode** (`data-theme="dark"`) bằng Arc UI `ThemeSwitch` ngay trên Topbar ([Workspace.tsx](src/live/shell/Workspace/Workspace.tsx), [theme.ts](src/live/core/theme.ts)) cùng `ToastStackProvider` + `Tooltip`.
  - Đồng bộ toàn bộ lớp dùng chung (`src/live/shared/*` & `src/live/shell/*`): `ShortId` → `CopyButton`, `StatusPill` / `DeadlinePill` → `Badge`, `ReadOnlyBanner` / `LockHint` → `Alert`, `TabBar` → `Tabs`, `SearchInput` → `SearchField`, `KpiCard` → `AnimatedCounter`, `ResourceState` → `Skeleton` + `EmptyState` + `Alert`, `BeforeAfterSlider` → `ImageCompare` + `SegmentedControl`, `AppUserGuide` → `Drawer`, `SupervisorLogin` → `Input` + `PasswordField` + `Button` + `Alert`.
  - Nâng cấp các màn nghiệp vụ bằng component chuyên biệt đúng chuẩn `When to use`: `SegmentedControl` cho *Lịch giám sát*, *Phản ánh*, *Nhật ký hoạt động*; `ChipGroup` cho bộ lọc trạng thái AI ở *Phân tích & Video AI*; `Gauge` theo ngưỡng cho độ ổn định AI ở *Kiểm tra Models AI*; `Button` chuẩn ưu tiên hành động ở *Báo cáo* và toàn app.

## ui-v4-supervisor-complete · 05/12/2026

- **View 180° bề mặt đường từ ảnh AI cắt trên mọi bản đồ MapLibre (`RouteMap`, `RoadSurface180Viewer`, `surface-frames.api.ts`):** Tổng hợp khung hình AI cắt (`GET /files/{frameFileId}/content`) gắn tọa độ GPS từ telemetry bay drone (`GET P/ai-videos/{workId}/telemetry`), chiếu điểm ảnh dọc tim tuyến trên MapLibre; khi nhấp tuyến/điểm ảnh hoặc bấm **Góc nhìn 180°** sẽ mở trình xem bề mặt đường 180° có góc lia `-90° → +90°`, zoom `1×–3×`, bật/tắt khung khoanh AI, băng ảnh lướt dọc tuyến và nút mở video gốc khi đoạn chưa có ảnh AI cắt.
- **Tổ chức lại Sidebar thành 5 nhóm mạch lạc (tách riêng nhóm Trí tuệ nhân tạo):** *Điều hành & Phê duyệt* · *Bản đồ & Hiện trường* · *Trí tuệ nhân tạo (AI)* (gồm đúng 2 mục không chồng chéo: **Phân tích & Video AI** và **Kiểm tra Models AI**) · *Dự án & Nguồn lực* · *Báo cáo & Kiểm toán*. Giữ toàn bộ route cũ làm alias tương thích ngược.
- **Bổ sung đầy đủ các màn nghiệp vụ Supervisor (100% API thật BE, 0 mock):**
  - **Trung tâm Nghiệm thu (`Approvals.tsx`):** 5 tab có badge đếm (*Tim tuyến · Phương án sửa chữa · Nghiệm thu sửa chữa · Thi công & Đóng dự án · Chuyển giao nghĩa vụ*) kèm **Checklist 4 điều kiện đóng dự án** và ký duyệt trực tiếp.
  - **Xử lý cấp bách & An toàn (`UrgentSafety.tsx`):** 3 tab (*Fast Track + Eligibility + Giám sát cảnh báo*, *An toàn tạm thời*, *Yêu cầu tiếp nhận `receiving-requests` ack/appointment & Quá hạn SLA*).
  - **Điều phối ngoại tuyến (`OfflineCoordination.tsx`):** 3 tab (*Quyền bàn giao `offline/grants` cấp & thu hồi*, *Gói dữ liệu `offline/packages`*, *Thiết bị ngoại tuyến `offline/devices`*).
  - **Nhóm AI (`AiHub.tsx` & `ModelValidation.tsx`):** Luồng **Phân tích & Video AI** xuyên suốt 1 chạm và **Kiểm tra Models AI** đọc chỉ số thật **MAE / RMSE / Bias / Mẫu đạt / Mẫu loại** từ `GET P/reports/items?metric=validationMetrics`, `processing-jobs` và `ai-mock-runs`.
  - **Nhật ký hoạt động (`ActivityLog.tsx`):** Màn độc lập từ `GET P/reports/timeline` có lọc thời gian, loại đối tượng, tìm kiếm và liên kết hồ sơ nguồn.
  - **Quản trị & Phong tỏa (`SystemAdmin.tsx` & `ReportAncillary.tsx`):** Tách **Phong tỏa pháp lý (Legal Hold)** lên tab cấp 1 trực diện cùng *Lưu giữ & Đánh giá tệp* và *Danh mục khiếm khuyết TCVN*.
- **Mở đủ 20 capability ghi + `LockHint` + `AppUserGuide`:** Bật toàn bộ 20 capability ghi (thêm `manageOffline`, `manageUrgentDuties`, `manageNotificationSupervisor`) trên Docker & Ubuntu (giữ tùy chọn `--read-only` cho kiểm thử chỉ đọc); bổ sung component `LockHint` hiển thị rõ lý do + hướng dẫn tháo gỡ thay vì ẩn nút ở `DroneRegistry`, `LifecycleActions`, `Cases`, `ReportAncillary`, `Approvals`, `UrgentSafety`, `ModelValidation`; tích hợp ngăn **`? Hướng dẫn`** ngay trên Topbar.
- **Tối ưu UI/UX màn hình laptop (`1366×768` / `1440×900`) trên toàn bộ 18 màn hình:** Loại bỏ kế thừa `overflow-wrap: anywhere` gây gãy chữ giữa giờ (`11:1\n0`) và mã (`#8e\na6`) trên `Agenda`; ẩn nút `↓ Đến Cần duyệt` thừa ở desktop; bỏ báo đỏ `QUÁ HẠN` sai cho nhiệm vụ đã nộp (`SUBMITTED`) ở cả `Agenda` và `Nhiệm vụ khảo sát`; đưa 5 tab `Trung tâm Nghiệm thu` về 1 hàng và tránh nạp MapLibre khi tuyến chỉ có hình học minh họa; khắc phục cắt cạnh phải bảng `Phân tích & Video AI`, `Kiểm tra Models AI`; cố định nút hành động `PageHeader` góc phải; căn trái tiêu đề `Hồ sơ dự án` và chuẩn hóa 1 dòng cho bảng `Thiết bị bay` / `Nhân sự` / `Nhật ký hoạt động`.

## ui-v3-24inch · 05/12/2026

- Tối ưu toàn diện UI/UX cho màn hình desktop 24 inch (`1920×1000`, `1536×864`) đồng thời giữ tương thích `1440×900` và mobile `390×844`.
- **Header & Điều hướng:** Nâng cấp bộ chọn dự án thành Card Dropdown (`ProjectPicker`) đọc `GET /projects/overviews?ids=…` (hiển thị mã dự án nổi bật, tên đầy đủ, kỳ bảo hành, số lỗi mở, ô tìm kiếm), bổ sung Popover thông báo (`NotificationBell`) có `Đánh dấu tất cả đã đọc` (`POST /notifications/read-batch`), tách màn **Quản trị hệ thống** (`#/:projectId/system`) ra khỏi Báo cáo và thêm flyout khi thu gọn sidebar.
- **Lịch giám sát (`Agenda`) & Nhiệm vụ (`Task`):** Làm nổi bật thẻ **Hạn nộp** (`DeadlinePill` theo mức Quá hạn / Sắp hạn / Còn hạn), nhãn mã nhiệm vụ (`Mã #xxxx`), mã màu trạng thái trên lịch tuần và làm rõ trạng thái `Đã nộp · Chờ PM`.
- **Video khảo sát & AI (`Analysis`):** Tổ chức lại không gian 2 cột khớp `100vh`; prefetch song song để **sắp xếp danh sách phát hiện AI tăng dần theo `timestampMs`** (`00:01` → cuối video); bổ sung Timeline Scrubber có chấm mốc lỗi theo độ tin cậy, bật/tắt khung AI, tốc độ phát (`0.5x–2x`), dừng tại lỗi, chế độ `Video & Khung AI` ↔ `Bản đồ GIS`, phím tắt `←`/`→` và lightbox zoom/pan (`100–400%`).
- **Báo cáo dự án (`Operations` & `ReportDetails`):** Tái thiết kế hoàn toàn thành 3 tầng: thanh lọc 1 hàng kèm chọn nhanh (`7 ngày` / `30 ngày` / `Toàn kỳ`), 4 thẻ KPI chính bấm trực tiếp để đối chiếu, 3 tab toàn chiều rộng (*Đối chiếu & Lịch sử dự án*, *Phân bố theo tuyến & Chỉ số phụ* có bản đồ tuyến, *Tệp đã xuất*) và bảng dòng thời gian 4 cột toàn chiều rộng.
- **Bản đồ (`RouteMap` & `Geometry`), Hồ sơ dự án (`Project`), Phạm vi tuyến (`Coverage`), Vòng đời (`Lifecycle`):** Chuyển nền bản đồ sang **MapLibre GL Vector** (`OpenFreeMap Liberty`, bỏ raster OpenStreetMap) kèm chuyển nền **Vệ tinh**; khi nhấp vào tuyến đường hoặc đoạn tuyến tự động mở **Góc nhìn tuyến 180°** (nghiêng 3D dọc tuyến, khóa góc xoay trong cung 180° từ `-90°` đến `+90°`, có thanh kéo góc, đảo chiều và quay về Toàn tuyến 2D); giữ thước đoạn và hiển thị đầy đủ bộ đoạn không cắt cụt; bố cục 2 cột trên desktop và thanh tiến trình 4 bước ngang cho vòng đời dự án.
- **Sửa chữa (`Repairs`), Phản ánh (`Cases`), Nghĩa vụ (`Duties`), Nhân sự (`Personnel`), Thiết bị bay (`DroneRegistry`):** Chuyển sang `DataTable` có tìm kiếm/lọc/sắp xếp (tự động dạng thẻ ở `< 780px`), thêm bộ so sánh ảnh `Trước / Sau sửa chữa` (`Vuốt trượt` ↔ `Song song`) và xuất PDF theo gói, thêm bản đồ đối chiếu GPS ảnh phản ánh, khử trùng tiền tố UUID (`#72f8…0101`) và mở ngăn kéo (`Drawer`) cho Thiết bị bay.
- Chuẩn hóa định dạng ngày giờ `dd/MM/yyyy HH:mm`, khoảng cách `m`/`km`, dung lượng `MB`/`GB`, thông báo lỗi tiếng Việt thân thiện và bổ sung suite kiểm thử 24 inch (`tests/desktop-24inch.spec.ts`).

## sup-workflow-20261205 · 05/12/2026

- Hoàn thiện luồng tạo dự án, tim tuyến, khảo sát, AI/GPS, đo đạc và xác nhận sửa chữa Normal trên Docker và hồ sơ demo Ubuntu.
- Bổ sung lịch theo dự án, thông báo theo scope, phản ánh có nguồn ảnh, MapLibre theo bộ đoạn, theo dõi Fast Track, quản trị dự án, người dùng, thiết bị, báo cáo và hồ sơ lưu giữ.
- Tách lệnh chạy lại AI khỏi tạo lại bản xem. Thêm đọc nghĩa vụ an toàn tạm thời, màn đổi mật khẩu bắt buộc trên Docker và kiểm hai ảnh Crew trong hồ sơ sửa chữa mới.
- Sửa ngày hiệu lực đổi PM chính theo ngày UTC của BE, bố cục thông tin công trình với địa bàn dài trên mobile và thông báo khi bản xem thiếu cấu hình âm thanh.
- Thêm kiểm thử Playwright nhanh và chế độ Chrome trình diễn. Tách profile Docker và Ubuntu, ma trận API theo màn, kết quả Product Design và tài liệu bàn giao.

## ui-v2 · 05/12/2026

- Cải tiến lịch, điều hướng, trạng thái và cách đọc hồ sơ của 13 màn Supervisor.
- Bổ sung điểm vào Nhiệm vụ khảo sát và Nhân sự, giữ vị trí khi đối chiếu phát hiện AI và hiển thị toàn bộ ảnh minh chứng có khung khoanh.
- Lưu bản kiểm thử tại [báo cáo UI/UX](UI_UX_AUDIT.md).

## ui-v1 · 05/12/2026

- Lưu mã Web Supervisor trước đợt cải tiến để mở lại khi cần.
