# Elevated — Smart Aquarium Frontend

Giao diện web giám sát và điều khiển bể cá thông minh Elevated, xây dựng với React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query v5, Recharts và Firebase Auth.

## 1. Cài đặt

```bash
cd frontend
npm ci
```

## 2. Biến môi trường

Sao chép `.env.example` thành `.env` (không commit `.env` lên Git):

```bash
cp .env.example .env
```

Các biến chính:

- `VITE_APP_MODE`: `mock` | `emulator` | `live` (build production tự động khóa về `live`)
- `VITE_API_BASE_URL`: URL cơ sở của Backend API (mặc định `http://localhost:3000/api/v1`)
- `VITE_DEFAULT_TANK_ID`: Mã bể mặc định (ví dụ `tank-01`)
- `VITE_CONFIGURED_TANKS`: Danh sách mã bể phân tách bằng dấu phẩy (ví dụ `tank-01,tank-02`)
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`: Cấu hình public client của Firebase Web SDK
- `VITE_FIREBASE_AUTH_EMULATOR_HOST`: URL Auth Emulator khi chạy `emulator` (mặc định `http://127.0.0.1:9099`)
- `VITE_ENABLE_GOOGLE_SIGN_IN`: `true` | `false` (chỉ bật khi đã cấu hình Google provider trên Firebase)

## 3. Các chế độ chạy

### Chế độ Mock (`VITE_APP_MODE=mock`)

Chạy độc lập với dữ liệu mô phỏng xác định (deterministic fixtures), không cần backend hay ESP32 thật. Giao diện hiển thị biểu ngữ `Chế độ dữ liệu mô phỏng — không kết nối thiết bị thật` và cho phép chọn kịch bản tại `/settings`.

```bash
VITE_APP_MODE=mock npm run dev
```

### Chế độ Emulator (`VITE_APP_MODE=emulator`)

Kết nối với Firebase Auth Emulator (`127.0.0.1:9099`) và Backend API cục bộ (`http://localhost:3000/api/v1`).

```bash
VITE_APP_MODE=emulator npm run dev
```

### Chế độ Live (`VITE_APP_MODE=live`)

Kết nối Firebase Authentication thật và Backend API thật. Đảm bảo đã điền đầy đủ `VITE_FIREBASE_*` và `VITE_API_BASE_URL`.

```bash
VITE_APP_MODE=live npm run dev
```

## 4. Kết nối Backend & Giới hạn tích hợp đã biết

Frontend giao tiếp với Backend qua `/api/v1/tanks/{tank_id}/*` và đính kèm `Authorization: Bearer <FIREBASE_ID_TOKEN>`:

- `GET /latest`: Polling mỗi 15 giây (`device_online` cửa sổ 45s, `is_stale` cửa sổ 30s).
- `GET /readings`: Dữ liệu lịch sử phân trang theo `received_at` tăng dần; biểu đồ dùng `connectNulls={false}` để giữ nguyên khoảng trống khi cảm biến lỗi/thiếu.
- `GET /alerts`: Cảnh báo lưu trên backend (kết hợp cùng cảnh báo suy diễn từ telemetry hiện tại).
- `POST /feed-commands`, `GET /feed-commands/{command_id}`, `GET /feed-commands`: Điều khiển cho ăn thủ công kèm `idempotency_key`, polling trạng thái mỗi 2 giây.
- `GET /feeding-schedule`, `PUT /feeding-schedule`: Quản lý lịch cho ăn theo múi giờ `Asia/Ho_Chi_Minh`.

**Giới hạn hiện tại của Backend:**

- Backend chưa có endpoint khám phá danh sách bể (`GET /api/v1/tanks`), nên danh sách bể được cấu hình qua `VITE_CONFIGURED_TANKS` hoặc thêm thủ công tại `/settings`.
- Ngưỡng tham chiếu (mặc định `24–28 °C` và `6.5–7.5 pH`) là cấu hình hiển thị cục bộ trên trình duyệt (`localStorage`), không thay đổi ngưỡng an toàn phần cứng trên ESP32.

## 5. Kiểm thử & Build Production

```bash
npm run typecheck      # Kiểm tra kiểu TypeScript
npm run lint           # Kiểm tra ESLint
npm test               # Chạy unit & component tests (Vitest + RTL)
npm run test:e2e       # Chạy end-to-end tests (Playwright)
npm run build          # Build bản production vào dist/
```
