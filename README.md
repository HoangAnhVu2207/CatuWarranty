# WebHoangHai

Web RoadGuard Supervisor dùng React, Vite, TypeScript, SCSS, MapLibre và GSAP. Điểm vào sau đăng nhập là **Lịch giám sát** với danh sách **Cần duyệt**.

| Mốc FE | Nhánh | Tag |
| --- | --- | --- |
| Bản nghiệp vụ Supervisor | codex/sup-workflow | sup-workflow-20261205 |
| Bản cải tiến giao diện ban đầu | main | ui-v2 |
| Bản giao diện trước cải tiến | rollback/ui-v1 | ui-v1 |

## Chọn phiên bản bằng GitHub Desktop

1. Thêm repo D:\WebHoangHai vào GitHub Desktop và lưu phần đang chỉnh bằng commit hoặc stash.
2. Chọn **Current branch**, rồi chọn nhánh theo bảng.
3. Chạy lại npm run build và mở preview sau khi đổi nhánh. Đối chiếu tag khi cần đúng bản cố định.

## Chạy giao diện mẫu

Dùng Node.js 24 và npm. Chạy trong thư mục WebHoangHai.

~~~powershell
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4180 --strictPort
~~~

[Mở giao diện mẫu](http://127.0.0.1:4180/sample.html). Trên Vercel, mở `/preview` để xem giao diện mẫu và `/` để đăng nhập RoadGuard.

## Chạy với RoadGuard Docker

Khởi động stack RoadGuard Docker. Đặt RG_SUP_DOCKER_CA trỏ đến chứng chỉ CA của Docker nếu đường dẫn trên máy khác mặc định trong supervisor-server.mjs. Chạy bằng tài khoản Supervisor của Docker.

~~~powershell
npm run build
node tools/supervisor-server.mjs docker
~~~

[Mở Web Supervisor Docker](http://127.0.0.1:4177/) · [Mở Studio Docker](https://localhost:8744/)

Để mở bản Docker tại [địa chỉ HTTPS dành cho nghiệm thu](https://localhost:8743/), chạy `node tools/supervisor-server.mjs docker --https`. Docker HTTPS và Ubuntu demo dùng chung cổng 8743. Dừng tiến trình preview đang dùng cổng đó trước khi đổi môi trường. Kiểm tra trường `environment` tại `/api/preview-config` sau khi khởi động.

Mở Studio Docker từ PowerShell khác.

~~~powershell
Set-Location 'D:/RoadGuard-AI-LocalTest/roadguard-studio-portable'
$env:RG_STUDIO_TARGET = 'docker'
$env:RG_STUDIO_PORT = '8744'
.\start-studio.cmd
~~~

## Chạy với API Ubuntu

Chế độ Ubuntu đọc dùng WebSession. Chế độ demo HTTPS mở tạo dự án với PDF, quyết định tim tuyến và hai quyết định Normal trong luồng đã nghiệm thu. Dùng đúng chứng chỉ và Origin đã đăng ký cho môi trường demo.

~~~powershell
node tools/supervisor-server.mjs ubuntu
node tools/supervisor-server.mjs ubuntu --demo
~~~

[Mở Ubuntu đọc](http://localhost:4178/) · [Mở Ubuntu demo](https://localhost:8743/) · [Mở Studio Ubuntu](https://localhost:8745/)

Mở Studio Ubuntu từ PowerShell khác.

~~~powershell
Set-Location 'D:/RoadGuard-AI-LocalTest/roadguard-studio-portable'
$env:RG_STUDIO_TARGET = 'ubuntu'
$env:RG_STUDIO_PORT = '8745'
$env:RG_STUDIO_USE_TRUSTED_DEV_CERT = '1'
.\start-studio.cmd
~~~

## Tài liệu của bản hiện tại

- [Bàn giao FE và hướng dẫn chạy Playwright](docs/FE-HANDOFF.md)
- [Đặc tả](SPEC.md)
- [Thiết kế](DESIGN.md)
- [Ma trận API Supervisor](docs/API-SUP.md)
- [Product Design Audit](UI_UX_AUDIT.md)
- [Checklist triển khai và đối chiếu bằng chứng](TASKS.md)
- [Nhật ký thay đổi](CHANGELOG.md)
