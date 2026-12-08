# Smart Aquarium — interface contracts (v1)

Áp dụng cho hệ thống đo nhiệt độ nước, pH và cho cá ăn qua website. Kiến trúc mục tiêu: cảm biến → ESP32 → Wi‑Fi → backend → website; website gửi yêu cầu cho ăn tới backend rồi tới ESP32. ESP32 quyết định và điều khiển servo tại thiết bị. Các giá trị phần cứng và ngưỡng sinh học vẫn cần xác nhận trước khi chạy trên bể thật.

## Quy ước chung

- Mọi JSON dùng UTF-8, tên trường `snake_case`, thời gian UTC theo ISO 8601 (`2026-12-03T07:00:00Z`), ID là chuỗi duy nhất. API có tiền tố `/api/v1`.
- `device_id` xác định ESP32; `tank_id` xác định bể. Backend ánh xạ thiết bị với bể và kiểm tra quyền truy cập. ESP32 xác thực với backend bằng credential riêng của thiết bị; người dùng xác thực với website/backend. Không đặt credential trong firmware công khai hay JSON telemetry.
- Backend lưu `received_at` do server tạo; `measured_at` chỉ đáng tin khi đồng hồ ESP32 đã đồng bộ. Nếu chưa đồng bộ, gửi `uptime_ms`, đặt `measured_at: null`; backend không suy diễn thời gian đo chính xác từ đồng hồ thiết bị. Backend cho phép sai lệch đồng hồ tương lai tối đa **60 giây** (`measured_at - received_at <= 60s`), từ chối nếu vượt quá (`400 INVALID_READING`), và không dùng `measured_at` tương lai để kéo dài độ tươi dữ liệu (`is_stale` vẫn tính không quá `received_at`).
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
| **Trạng thái** | Backend tạo `pending`; ESP32 phản hồi `accepted`, `blocked`, `completed`, `failed`, `expired` hoặc `duplicate`; kèm `reason` khi cần. Backend lưu tiến trình để website hiển thị. |
| **Ý nghĩa xác nhận** | `accepted` chỉ có nghĩa ESP32 đã nhận để xử lý. `completed` nghĩa chu trình servo hoàn tất, không xác nhận thức ăn thực sự đã rơi. |
| **Chống chạy trùng** | ESP32 ghi bền `command_id` và trạng thái trước khi chạy servo, giữ ít nhất 24 giờ; mỗi ID thực hiện tối đa một chu trình kể cả sau reset. Trạng thái không chắc chắn sau reset được báo `failed`, không tự chạy lại. |
| **Hết hạn và mất kết nối** | ESP32 không chạy lệnh hết hạn; khi kết nối lại không phát lại lệnh đã hết hạn. |
| **Điều kiện an toàn** | ESP32 đọc cảm biến nhiệt độ tại chỗ ngay trước khi chạy servo; mẫu hợp lệ, tuổi ≤ 2 giây và trong 24–28 °C (bao gồm hai đầu). Không đạt thì trả `blocked`, không phát xung servo. |
| **Giới hạn cho ăn** | Cách ít nhất 5 phút giữa hai lần bắt đầu chạy servo trên cùng bể; nếu quá gần, trả `blocked` với `reason: "feed_cooldown"`. |
| **Thông số cần đo trên thiết bị** | Khẩu phần, thời gian mở servo và góc đóng/mở được đo với bộ cấp thức ăn thực tế trước khi chạy trên bể thật. |

`POST /api/v1/tanks/{tank_id}/feed-commands` (người dùng → backend):

```json
{"idempotency_key":"click-8f43","source":"manual"}
```

Backend tạo lệnh và trả `202` cùng `command_id`, `status: "pending"`. Lịch cho ăn tạo lệnh với `source: "schedule"` và một `idempotency_key` duy nhất cho mỗi lần chạy lịch. ESP32 gọi `GET /api/v1/devices/{device_id}/feed-commands/pending` qua HTTPS mỗi **2 giây**; backend chỉ trả lệnh chưa hết hạn của đúng thiết bị. Lệnh có dạng:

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

ESP32 gửi sự kiện qua `POST /api/v1/devices/{device_id}/feed-commands/{command_id}/events` với `event_id` duy nhất, `status: accepted | blocked | completed | failed | expired | duplicate`, `reason` (ví dụ `temp_stale`, `temp_out_of_range`, `sensor_invalid`, `servo_error`, `feed_cooldown`) và `reported_at` (UTC nếu đồng bộ giờ, nếu không là `null`) cùng `uptime_ms`. Backend gắn `received_at`; gửi lại cùng `(command_id, event_id)` không tạo thêm sự kiện. `accepted` là đã nhận để xử lý; `completed` nghĩa là đã hoàn tất chu trình điều khiển servo, **không chứng minh thức ăn đã rơi**. Backend lưu tiến trình và website hiển thị trạng thái cuối cùng.

ESP32 chỉ thực hiện mỗi `command_id` tối đa một chu trình; ghi bền ID và quyết định trước khi phát xung servo, giữ ít nhất 24 giờ. Nếu reset trong lúc đang chạy và không xác định được servo đã hoàn tất hay chưa, báo `failed` với `reason: "reset_during_feed"` và không chạy lại. Lệnh hết hạn, sai thiết bị/bể, hoặc thiếu xác thực không được thực thi. Mỗi sự kiện lịch chỉ ra một quyết định; sự kiện bị chặn được bỏ qua, không tự chạy bù khi nhiệt độ hồi phục. Khi mất mạng, không phát lại lệnh đã hết hạn.

**Safety gate từ Lab 04:** ESP32 đọc nhiệt độ ngay trước khi thực hiện, độc lập với chu kỳ gửi telemetry 15 giây. Chỉ cho ăn nếu mẫu hợp lệ, tuổi mẫu ≤ 2 giây và **24–28 °C (bao gồm hai đầu)**. Nếu không đạt, không phát xung servo, ghi `blocked` và hiển thị `FEED BLOCKED` trên LCD trong 1 giây. Khoảng 24–28 °C là giả định của nhóm, chưa phải ngưỡng phù hợp cho mọi loài cá; cần xác nhận với loài cá cụ thể trước khi chạy thật.

## Contract 3 — Web Interface (website ↔ backend)

**Người thống nhất:** Quân và Minh. Website gọi API bằng phiên đăng nhập; backend chỉ trả bể mà người dùng có quyền xem/điều khiển. Không cho trình duyệt gọi ESP32 trực tiếp.

| API | Kết quả chính |
| --- | --- |
| `GET /api/v1/tanks/{tank_id}/latest` | `temperature`, `ph` với `status` và `is_stale` riêng; `device_online` |
| `GET /api/v1/tanks/{tank_id}/readings?from=...&to=...&limit=...&cursor=...` | Dữ liệu lịch sử có phân trang, theo `received_at` tăng dần rồi `message_id` |
| `POST /api/v1/tanks/{tank_id}/feed-commands` | Tạo một yêu cầu cho ăn; dùng `idempotency_key` để tránh nhấp lặp |
| `GET /api/v1/tanks/{tank_id}/feed-commands/{command_id}` | Trạng thái và lý do bị chặn/thất bại |
| `GET /api/v1/tanks/{tank_id}/feed-commands` | Lịch sử các lệnh cho ăn của bể (phân trang) |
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
| Lịch cho ăn | Backend lưu và kích hoạt lịch, kể cả khi website đóng. Website tạo/sửa/tắt lịch qua API. Mỗi `(schedule_id, local_date, HH:mm)` tạo tối đa một command; các giờ trùng trong cùng lịch được loại bỏ. |
| Lỗi và mất kết nối | Hiển thị `offline`, lỗi cảm biến, lỗi tải dữ liệu và thời điểm dữ liệu gần nhất. Dữ liệu cũ phải gắn nhãn `Dữ liệu cũ`, không trình bày như số đo hiện tại. |

Với mẫu lỗi, website hiển thị `Không có dữ liệu hợp lệ`; với mẫu cũ hiển thị `Dữ liệu cũ` và thời điểm đo/nhận gần nhất. Backend cung cấp `is_stale` và `device_online` để giao diện hiển thị nhất quán. Nếu backend hoặc thiết bị offline, thao tác cho ăn/lịch không được báo thành công nếu chưa có xác nhận tương ứng.

### Response mẫu và quy tắc thời gian

`device_online` là `true` nếu backend nhận telemetry của thiết bị trong **45 giây** gần nhất. `is_stale` tính riêng mỗi chỉ số: `true` nếu hơn **30 giây** kể từ mẫu hợp lệ gần nhất. Khi `measured_at` đã đồng bộ, dùng thời điểm đo để tính tuổi; dữ liệu gửi bù không trở thành số đo hiện tại. Khi `measured_at: null`, dùng `received_at` làm mốc hiển thị **ước lượng**, trả `time_unverified: true` và không coi thứ tự nhận là thứ tự đo chính xác.

`GET /latest` (`200`; mỗi chỉ số hiển thị trạng thái mẫu nhận gần nhất, `is_stale` dựa trên lần có mẫu hợp lệ gần nhất; mẫu lỗi có `value: null`):

```json
{
  "tank_id": "tank-01", "device_online": true,
  "temperature": {"value": 26.2, "unit": "degC", "status": "ok", "is_stale": false, "measured_at": "2026-12-03T07:00:00Z", "received_at": "2026-12-03T07:00:01Z", "time_unverified": false},
  "ph": {"value": null, "unit": "pH", "status": "error", "is_stale": true, "measured_at": null, "received_at": "2026-12-03T07:00:01Z", "time_unverified": true}
}
```

`GET /readings` (`200`; `next_cursor: null` khi hết trang):

```json
{"items":[{"device_id":"dev-01","message_id":"dev-01-1042","measured_at":"2026-12-03T07:00:00Z","received_at":"2026-12-03T07:00:01Z","temperature":{"value":26.2,"status":"ok"},"ph":{"value":null,"status":"error"}}],"next_cursor":null}
```

`GET /feed-commands/{command_id}` (`200`; `pending` là trạng thái backend, các trạng thái còn lại là báo cáo từ ESP32):

```json
{"command_id":"feed-00042","status":"blocked","reason":"feed_cooldown","created_at":"2026-12-03T07:00:00Z","reported_at":"2026-12-03T07:00:02Z","received_at":"2026-12-03T07:00:03Z"}
```

`GET /feeding-schedule` và body `PUT /feeding-schedule` cùng cấu trúc; `days_of_week` dùng 1 = thứ Hai đến 7 = Chủ nhật, `times` dùng giờ địa phương `HH:mm`:

```json
{"schedule_id":"sched-01","enabled":true,"timezone":"Asia/Ho_Chi_Minh","days_of_week":[1,2,3,4,5,6,7],"times":["08:00","18:00"]}
```

Lỗi API có cùng cấu trúc (ví dụ `400`; `401`, `403`, `404`, `409` dùng HTTP status tương ứng):

```json
{"error":{"code":"INVALID_SCHEDULE","message":"Giờ cho ăn không hợp lệ","details":{"times":"Dùng HH:mm"}}}
```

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
| Khoảng tổng hợp | Chia thời gian UTC thành các khoảng **1 phút** `[đầu phút, đầu phút kế tiếp)`. Mỗi chỉ số lưu `valid_count`, `error_count`, `missing_count`, `avg`, `min`, `max` riêng; không có mẫu hợp lệ thì ba giá trị thống kê là `null`. Mẫu chưa đồng bộ giờ hoặc gửi bù không được âm thầm gán vào phút đo hiện tại; phân loại riêng để kiểm tra trước khi tổng hợp theo thời gian đo. |
| Múi giờ báo cáo | Lưu thời gian chuẩn UTC; báo cáo và hiển thị theo `Asia/Ho_Chi_Minh`. |
| Thời gian lưu | Lưu readings và feed events chi tiết trong **12 tháng**, sau đó xóa dữ liệu chi tiết. Có thể giữ thống kê tổng hợp theo ngày để xem xu hướng lâu dài. |
| Xuất và truy cập | Backend cung cấp dữ liệu qua API có phân quyền theo bể (`/analytics/aggregates`, `/analytics/readings`, `/analytics/feed-events`); hỗ trợ xuất JSON và CSV khi cần phân tích. |

Ngưỡng ±0.1 pH là tiêu chí chất lượng dữ liệu của dự án; cần được đối chiếu với độ chính xác thực tế của đầu dò và quy trình hiệu chuẩn.
