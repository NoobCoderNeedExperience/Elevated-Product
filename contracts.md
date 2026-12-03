# Smart Aquarium — interface contracts (draft v1)

Áp dụng cho hệ thống đo nhiệt độ nước, pH và cho cá ăn qua website. Kiến trúc mục tiêu: cảm biến → ESP32 → Wi‑Fi → backend → website; website gửi yêu cầu cho ăn tới backend rồi tới ESP32. ESP32 quyết định và điều khiển servo tại thiết bị. Tài liệu này là đề xuất để Quân thống nhất với Hùng, Khoa, Hằng và Minh; các giá trị phần cứng và ngưỡng sinh học cần xác nhận trước khi triển khai.

## Quy ước chung

- Mọi JSON dùng UTF-8, tên trường `snake_case`, thời gian UTC theo ISO 8601 (`2026-12-03T07:00:00Z`), ID là chuỗi duy nhất. API có tiền tố `/api/v1`.
- `device_id` xác định ESP32; `tank_id` xác định bể. Backend ánh xạ thiết bị với bể và kiểm tra quyền truy cập. ESP32 xác thực với backend bằng credential riêng của thiết bị; người dùng xác thực với website/backend. Không đặt credential trong firmware công khai hay JSON telemetry.
- Backend lưu `received_at` do server tạo; `measured_at` chỉ đáng tin khi đồng hồ ESP32 đã đồng bộ. Nếu chưa đồng bộ, gửi `uptime_ms`, đặt `measured_at: null`; backend không suy diễn thời gian đo chính xác từ đồng hồ thiết bị.
- Mỗi bản tin có `schema_version: 1`. Giá trị thiếu/không hợp lệ là `null` kèm `status`, không dùng `0` làm giá trị thay thế. HTTP qua TLS; ESP32 chỉ chấp nhận lệnh từ backend đã xác thực.

## Contract 1 — Sensor Data (ESP32 ↔ backend)

**Người thống nhất:** Quân, Hùng và Khoa; Hằng kiểm tra phần chất lượng dữ liệu.

| Hạng mục | Quy ước |
| --- | --- |
| Luồng dữ liệu | Cảm biến nhiệt độ và pH → ESP32 (áp dụng hiệu chuẩn pH) → backend |
| Tần suất gửi | Một bản tin mỗi **15 giây** |
| Trạng thái cảm biến | Mỗi cảm biến có trạng thái riêng; lỗi ở cảm biến này không làm mất số đo hợp lệ của cảm biến kia |

`POST /api/v1/devices/{device_id}/readings`:

```json
{
  "schema_version": 1,
  "message_id": "dev-01-1042",
  "device_id": "dev-01",
  "tank_id": "tank-01",
  "uptime_ms": 1042000,
  "measured_at": "2026-12-03T07:00:00Z",
  "temperature": {"value": 26.2, "unit": "degC", "status": "ok", "error_code": null},
  "ph": {"value": null, "unit": "pH", "status": "error", "error_code": "READ_TIMEOUT", "calibration_id": "ph-cal-01"}
}
```

**Quy ước trạng thái và giá trị**

| `status` | Ý nghĩa | `value` | `error_code` |
| --- | --- | --- | --- |
| `ok` | Đọc và kiểm tra số đo thành công | Số hữu hạn | `null` |
| `error` | Cảm biến có nhưng đọc hoặc kiểm tra thất bại | `null` | Mã lỗi cụ thể, ví dụ `READ_TIMEOUT`, `OUT_OF_RANGE`, `SENSOR_DISCONNECTED` |
| `missing` | Cảm biến không được lắp hoặc chưa cấu hình | `null` | `SENSOR_NOT_CONFIGURED` (nếu áp dụng) |

Không dùng `0` để thay cho dữ liệu thiếu/lỗi. pH không có đơn vị vật lý; `unit: "pH"` chỉ là nhãn hiển thị.

**Quy ước API và đồng bộ**

| Tình huống | Quy tắc |
| --- | --- |
| Bản tin mới hợp lệ | Backend trả `201` |
| Gửi lại bản tin giống hệt | Dùng cùng `(device_id, message_id)`; backend trả `200` |
| Cùng ID nhưng nội dung khác | Backend từ chối với `409` |
| Sai schema hoặc không có quyền | Backend trả `400`, `401` hoặc `403` tương ứng |
| Thời điểm nhận | Backend tự gắn `received_at`, không sửa dữ liệu đo gốc |
| Mất mạng và gửi bù | ESP32 gửi lại cùng `message_id`; dữ liệu hiển thị theo thời điểm đo, không coi là số đo hiện tại |

**Điều kiện tích hợp:**

| Cần xác nhận | Ghi chú |
| --- | --- |
| Phần cứng | Model cảm biến, chân ESP32 và mức điện áp ADC |
| Hiệu chuẩn pH | Công thức chuyển đổi và dung dịch hiệu chuẩn |
| Phát hiện lỗi | Cách nhận biết đầu dò lỗi/ngắt kết nối |
| Timestamp | Đồng bộ giờ; luôn gửi `measured_at` hoặc `uptime_ms` cùng trạng thái của từng cảm biến |

## Contract 2 — Device Command (backend ↔ ESP32)

**Người thống nhất:** Quân và Hùng; Khoa kiểm tra đường truyền và cấp nguồn servo. Website chỉ tạo yêu cầu; backend kiểm tra quyền, lưu lệnh và chuyển tới thiết bị. ESP32 là nơi quyết định cuối cùng dựa trên cảm biến và trạng thái thực tế.

### Tóm tắt các quy ước

| Hạng mục | Quy ước cần đảm bảo |
| --- | --- |
| **Định danh lệnh** | Mỗi lệnh có `command_id` duy nhất. Yêu cầu từ website có `idempotency_key` để tránh tạo lệnh trùng khi người dùng bấm nhiều lần hoặc gửi lại yêu cầu. |
| **Loại và nguồn lệnh** | Dùng `type: "feed_once"`; `source` cho biết lệnh đến từ `manual` hay `schedule`. |
| **Thông tin lệnh** | Lệnh chứa `device_id`, `tank_id`, `created_at` và `expires_at` để xác định thiết bị, bể và thời hạn thực hiện. |
| **Trạng thái** | ESP32 phản hồi `accepted`, `blocked`, `completed`, `failed`, `expired` hoặc `duplicate`; kèm `reason` khi cần. Backend lưu tiến trình để website hiển thị. |
| **Ý nghĩa xác nhận** | `accepted` chỉ có nghĩa ESP32 đã nhận để xử lý. `completed` nghĩa chu trình servo hoàn tất, không xác nhận thức ăn thực sự đã rơi. |
| **Chống chạy trùng** | ESP32 thực hiện tối đa một chu trình cho mỗi `command_id`, kể cả khi nhận lại lệnh hoặc khởi động lại; cần thống nhất cách lưu ID bền vững. |
| **Hết hạn và mất kết nối** | ESP32 không chạy lệnh hết hạn; khi kết nối lại không phát lại lệnh đã hết hạn. |
| **Điều kiện an toàn** | Trước khi chạy servo, kiểm tra mẫu nhiệt độ hợp lệ, không cũ quá 2 giây và nằm trong khoảng 24–28 °C (bao gồm hai đầu). Không đạt thì trả `blocked`, không phát xung servo. |
| **Thông số cần chốt** | Khẩu phần, thời gian servo, góc đóng/mở, giới hạn tần suất cho ăn, hành vi sau reset và giao thức truyền lệnh HTTPS polling hay MQTT over TLS. |

`POST /api/v1/tanks/{tank_id}/feed-commands` (người dùng → backend):

```json
{"idempotency_key":"click-8f43","source":"manual"}
```

Backend tạo lệnh và trả `202` cùng `command_id`, `status: "pending"`. Lịch cho ăn tạo lệnh với `source: "schedule"` và một `idempotency_key` duy nhất cho mỗi lần chạy lịch. Lệnh chuyển tới ESP32 (qua kênh HTTPS polling hoặc MQTT over TLS, chọn một cách trước khi code):

```json
{
  "schema_version": 1,
  "command_id": "feed-00042",
  "device_id": "dev-01",
  "tank_id": "tank-01",
  "type": "feed_once",
  "source": "manual",
  "created_at": "2026-12-03T07:00:00Z",
  "expires_at": "2026-12-03T07:00:10Z"
}
```

ESP32 phản hồi theo `command_id` với `status: accepted | blocked | completed | failed | expired | duplicate`, `reason` (ví dụ `temp_stale`, `temp_out_of_range`, `sensor_invalid`, `servo_error`) và `reported_at`/`uptime_ms`. `accepted` là đã nhận để xử lý; `completed` nghĩa là đã hoàn tất chu trình điều khiển servo, **không chứng minh thức ăn đã rơi**. Backend lưu tiến trình và website hiển thị trạng thái cuối cùng.

ESP32 chỉ thực hiện mỗi `command_id` tối đa một chu trình; lưu ID đã xử lý đủ lâu để chịu được gửi lại và khởi động lại (cơ chế lưu bền cần thống nhất). Lệnh hết hạn, sai thiết bị/bể, hoặc thiếu xác thực không được thực thi. Mỗi sự kiện lịch chỉ ra một quyết định; sự kiện bị chặn được bỏ qua, không tự chạy bù khi nhiệt độ hồi phục. Khi mất mạng, không phát lại lệnh đã hết hạn.

**Safety gate đề xuất từ Lab 04:** chỉ cho ăn nếu mẫu nhiệt độ hợp lệ, tuổi mẫu ≤ 2 giây và **24–28 °C (bao gồm hai đầu)**. Nếu không đạt, không phát xung servo, ghi `blocked` và hiển thị `FEED BLOCKED` trên LCD trong 1 giây. Khoảng 24–28 °C là giả định của nhóm, chưa phải ngưỡng phù hợp cho mọi loài cá. Cần xác nhận khẩu phần, thời gian servo, góc đóng/mở, giới hạn tần suất cho ăn và hành vi sau reset trước khi chạy thật.

## Contract 3 — Web Interface (website ↔ backend)

**Người thống nhất:** Quân và Minh. Website gọi API bằng phiên đăng nhập; backend chỉ trả bể mà người dùng có quyền xem/điều khiển. Không cho trình duyệt gọi ESP32 trực tiếp.

| API | Kết quả chính |
| --- | --- |
| `GET /api/v1/tanks/{tank_id}/latest` | `temperature`, `ph`, `measured_at`, `received_at`, `status`, `is_stale`, `device_online` |
| `GET /api/v1/tanks/{tank_id}/readings?from=...&to=...&limit=...` | Dữ liệu lịch sử có phân trang, theo thời gian tăng dần hoặc thứ tự khai báo rõ trong response |
| `POST /api/v1/tanks/{tank_id}/feed-commands` | Tạo một yêu cầu cho ăn; dùng `idempotency_key` để tránh nhấp lặp |
| `GET /api/v1/tanks/{tank_id}/feed-commands/{command_id}` | Trạng thái và lý do bị chặn/thất bại |
| `GET /api/v1/tanks/{tank_id}/feeding-schedule` | Lịch hiện hành, múi giờ, trạng thái bật/tắt |
| `PUT /api/v1/tanks/{tank_id}/feeding-schedule` | Cập nhật lịch sau khi backend kiểm tra quyền và dữ liệu |

### Quy ước giao diện và hành vi

| Hạng mục | Quy ước đã chốt |
| --- | --- |
| Đọc dữ liệu mới nhất | Website lấy nhiệt độ, pH, thời điểm đo/nhận, trạng thái cảm biến và thiết bị từ backend; không gọi ESP32 trực tiếp. |
| Tần suất cập nhật | Website polling endpoint `latest` mỗi **15 giây**, đồng bộ với tần suất gửi dữ liệu ở Contract 1. |
| Gửi lệnh cho ăn | Gửi `idempotency_key` duy nhất cho mỗi thao tác, cùng `source: "manual"`; backend kiểm tra quyền và dữ liệu, chống tạo lệnh trùng. |
| Trạng thái lệnh | Hiển thị `pending` rồi trạng thái ESP32 phản hồi: `accepted`, `blocked`, `completed`, `failed`, `expired` hoặc `duplicate`; kèm thời điểm và `reason` nếu có. `202` chỉ xác nhận backend đã nhận yêu cầu. |
| Lịch sử | Hiển thị biểu đồ nhiệt độ, pH và lịch sử cho ăn; cho phép lọc khoảng thời gian và phân trang dữ liệu. |
| Lịch cho ăn | Backend lưu và kích hoạt lịch, kể cả khi website đóng. Website tạo/sửa/tắt lịch qua API; mỗi sự kiện lịch tạo tối đa một command. Lịch ghi múi giờ IANA, ví dụ `Asia/Ho_Chi_Minh`. |
| Lỗi và mất kết nối | Hiển thị `offline`, lỗi cảm biến, lỗi tải dữ liệu và thời điểm dữ liệu gần nhất. Dữ liệu cũ phải gắn nhãn `Dữ liệu cũ`, không trình bày như số đo hiện tại. |

Với mẫu lỗi, website hiển thị `Không có dữ liệu hợp lệ`; với mẫu cũ hiển thị `Dữ liệu cũ` và thời điểm đo/nhận gần nhất. Backend cung cấp `is_stale` và `device_online` để giao diện hiển thị nhất quán. Nếu backend hoặc thiết bị offline, thao tác cho ăn/lịch không được báo thành công nếu chưa có xác nhận tương ứng.

## Contract 4 — Data Analytics (backend ↔ Hằng)

**Người thống nhất:** Quân và Hằng. Phân tích đọc lịch sử đo và sự kiện cho ăn từ backend, không sửa bản ghi cảm biến gốc.

| Dataset | Trường tối thiểu | Quy tắc |
| --- | --- | --- |
| `readings` | `tank_id`, `device_id`, `message_id`, `measured_at`, `received_at`, `uptime_ms`, `temperature_value`, `temperature_status`, `ph_value`, `ph_status`, `calibration_id` | °C và pH; `null` khi lỗi; giữ cả thời điểm đo và nhận. |
| `feed_events` | `tank_id`, `command_id`, `source`, `created_at`, `expires_at`, `final_status`, `reason`, `reported_at` | Phân biệt yêu cầu, chu trình servo hoàn tất và thức ăn thực sự rơi (chưa đo). |

Khóa duy nhất tương ứng `(device_id, message_id)` và `command_id`. Không nội suy dữ liệu thiếu mà không gắn cờ; loại `invalid`, `missing`, `stale`, `uncalibrated` khỏi thống kê số đo hợp lệ nhưng giữ trong đánh giá chất lượng. Dữ liệu gửi bù hoặc thiếu đồng bộ giờ phải được gắn cờ và không âm thầm sắp như thời gian đo chính xác.

### Quy ước chất lượng, tổng hợp và lưu trữ

| Hạng mục | Quy ước đã chốt |
| --- | --- |
| `stale` | Một chỉ số nhiệt độ hoặc pH được đánh dấu `stale` nếu không có mẫu hợp lệ mới trong **30 giây** (bỏ lỡ hai chu kỳ gửi 15 giây). Đánh dấu riêng từng chỉ số. Giữ mẫu cũ trong lịch sử, nhưng không dùng làm số đo hiện tại hoặc trong thống kê số đo hợp lệ. |
| Hiệu chuẩn pH | Sai lệch tối đa cho phép là **±0.1 pH** so với dung dịch chuẩn tại lần hiệu chuẩn. Nếu vượt ngưỡng, gắn cờ `uncalibrated` và loại số đo pH khỏi thống kê hợp lệ cho đến khi hiệu chuẩn lại. |
| Khoảng tổng hợp | Tổng hợp số đo theo từng khoảng **1 phút**. |
| Múi giờ báo cáo | Lưu thời gian chuẩn UTC; báo cáo và hiển thị theo `Asia/Ho_Chi_Minh`. |
| Thời gian lưu | Lưu readings và feed events chi tiết trong **12 tháng**, sau đó xóa dữ liệu chi tiết. Có thể giữ thống kê tổng hợp theo ngày để xem xu hướng lâu dài. |
| Xuất và truy cập | Backend cung cấp dữ liệu qua API có phân quyền theo bể; hỗ trợ xuất CSV khi cần phân tích. |

Ngưỡng ±0.1 pH là tiêu chí chất lượng dữ liệu của dự án; cần được đối chiếu với độ chính xác thực tế của đầu dò và quy trình hiệu chuẩn.
