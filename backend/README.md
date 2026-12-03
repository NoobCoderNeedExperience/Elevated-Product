# Backend API — Smart Aquarium

## Chạy local

1. Tạo `backend/.env` từ `.env.example` và cập nhật đường dẫn credential Firebase trong máy.
2. Đặt service account JSON trong `backend/secrets/`. Không commit tệp này.
3. Đặt `DEVICE_API_KEY` thành chuỗi bí mật riêng; cấu hình cùng giá trị trên ESP32, không gửi qua chat.
4. Từ thư mục `backend`, chạy `npm run dev` (hoặc `npm start`).
5. Mở `http://localhost:3000/health`; kết quả mong đợi là `{"status":"ok"}`.

## API hiện có

- `GET /health` — kiểm tra tiến trình.
- `POST /api/v1/devices/:device_id/readings` — nhận telemetry. Gửi `Authorization: Bearer <DEVICE_API_KEY>`. `DEVICE_ID` và `TANK_ID` trong `.env` giới hạn thiết bị được phép.
- `GET /api/v1/tanks/:tank_id/latest` — cần Firebase ID token trong Bearer token và membership `tank_members/{tank_id}/{uid}: true`.

Backend lưu readings tại `tanks/{tank_id}/readings/{message_id}` và latest tại `tanks/{tank_id}/latest`, khớp với Firebase Rules của repo. Khi một giá trị sensor là `null`, RTDB không lưu trường value; API diễn giải giá trị vắng mặt thành `null`.

Chưa triển khai các API lịch sử, lệnh cho ăn, cập nhật lịch và xử lý lịch tự động. Chưa triển khai TLS/deployment; không dùng endpoint local cho điều khiển thiết bị ngoài mạng phát triển.
