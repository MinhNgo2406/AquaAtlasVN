# AquaAtlas Vietnam

A Vietnamese guide to freshwater aquariums. Compare up to three species, check whether they can share a tank, and track water conditions over time.

**React · Material UI · Node.js · PostgreSQL**

<img src="docs/preview.png" width="100%" alt="AquaAtlas Vietnam home page with tank finder">

## How tank compatibility works

The [catalog logic](frontend/src/utils/catalog.js) checks the fish already in a tank when assessing a new addition. The [test cases](frontend/test/catalog.test.js) show how it handles conflicting requirements and missing information.

Run `docker compose up --build` from the project root, then open [localhost:8080](http://localhost:8080). You can run the catalog checks separately with `node --test frontend/test/catalog.test.js`.

## Hướng dẫn tiếng Việt

Cẩm nang cá cảnh nước ngọt bằng tiếng Việt, từ chọn cá và dựng bể đến chăm sóc hằng ngày.

- Tra cứu 45 hồ sơ cá theo tên thường gọi, tên khoa học và thông số bể. Có gợi ý theo dung tích và bảng so sánh tối đa ba loài.
- Theo dõi checklist dựng bể, tra dấu hiệu bất thường và tìm cửa hàng theo khu vực hoặc nhóm hàng.
- Tạo tài khoản để lưu cá yêu thích, quản lý bể, lập lịch chăm sóc và ghi chỉ số nước.
- Quản trị viên cập nhật hồ sơ cá, ảnh, video, danh bạ cửa hàng và xử lý báo cáo nội dung.

### Chạy local

Cài và mở Docker Desktop, rồi chạy từ thư mục gốc:

```bash
docker compose up --build
```

Mở [http://localhost:8080](http://localhost:8080). Tài khoản quản trị để chạy thử local là `admin` / `aqua-demo`. Dùng `docker compose down` để dừng và giữ dữ liệu. Tùy chọn `-v` xóa volume của cơ sở dữ liệu.

### Triển khai

Dùng `compose.production.yaml` trên máy chủ Docker. Trỏ tên miền về máy chủ và mở cổng 80, 443 để Caddy cấp HTTPS. Sao chép `.env.example` thành `.env`, điền `PUBLIC_DOMAIN`, đổi `ADMIN_USERNAME` và đặt mật khẩu riêng cho PostgreSQL và admin. Không đưa `.env` lên Git.

```bash
docker compose --env-file .env -f compose.production.yaml config --quiet
docker compose --env-file .env -f compose.production.yaml up -d --build
```

Để bật **Quên mật khẩu**, cấu hình `RESEND_API_KEY` và `RESET_EMAIL_FROM` với miền gửi đã xác minh trên [Resend](https://resend.com/docs/dashboard/domains/introduction). Sao lưu định kỳ cả PostgreSQL bằng `scripts/backup-production.sh` và volume lưu ảnh, video.

### Mã nguồn và kiểm tra

- `frontend/` dùng React, Vite và Material UI.
- `backend/` dùng Node.js và PostgreSQL. Migration nằm trong `backend/db/migrations/`.
- Nguồn tham khảo, ngày đối chiếu và ghi công ảnh nằm trên từng hồ sơ.

```bash
node --test frontend/test/catalog.test.js
node scripts/smoke-test.mjs
```

Smoke test cần website đang chạy. Đặt `BASE_URL` để kiểm tra địa chỉ khác localhost.
