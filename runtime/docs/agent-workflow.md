# Quy trình làm việc của agent

Tài liệu này mô tả các bước agent thực hiện khi làm việc trên task và review của kz-suv. Quyền hạn, vai trò và quy tắc chấp nhận nằm trong [HC_OCHESTRATOR.md](../../HC_OCHESTRATOR.md) và [kế hoạch orchestration](../../docs/plans/brief-orchestration.md). Tài liệu này không cấp capability, không bật flag, và không chứng minh client hoặc deployment hoạt động.

## Trạng thái triển khai

| Thành phần | Trạng thái | Ghi chú |
| --- | --- | --- |
| `kz-suv audit-mcp` (stdio) | Có trong source | Phục vụ các tool audit bên dưới |
| `get_task_evidence`, `trace_incident`, `compare_cohorts`, `review_instruction_impact` | Có trong source | Có trong `tools/list` của server |
| `get_task_evidence_details` | Có trong source | Đã có schema và handler; chưa có smoke test end-to-end qua client |
| `/kz-suv-continue` (OMP extension) | Có trong source; cần cờ | Chỉ chạy khi daemon có `KZ_SUV_OMP_CONTINUATION=1` và principal operator |
| Cấu hình MCP trong client cụ thể | Chưa kiểm chứng | Repo không cung cấp cấu hình client đã test |
| Client nạp `CLAUDE.md` / `AGENTS.md` | Chưa quan sát | Xem mục 11 |
| Deployment live, restart daemon đang chạy | Chưa kiểm chứng | Cần bước riêng; xem mục 9 |

Trạng thái "có trong source" không có nghĩa là đã chạy trên deployment hoặc đã được accept. Xem [kz31-evidence.md](../../docs/discovery/kz31-evidence.md) trước khi dựa vào capability.

## 1. Thiết lập (một lần cho mỗi máy)

Thiết lập tách khỏi các bước theo từng task.

1. Node.js 24.15.0 và npm. Trong `runtime/`: `npm ci`, sau đó `npm run build`.
2. Chọn data directory. Mặc định là `~/.local/share/kz-suv`; dùng `--data-dir <path>` trên mọi lệnh CLI hoặc đặt `KZ_SUV_DATA_DIR`. Không để hai daemon dùng chung một data directory.
3. Trước khi start, operator tự provision credential `<data-dir>/runtime/policy.operator.json`: regular file do UID hiện tại sở hữu, mode `0600`, JSON gồm `principal` và `token` (32 byte ngẫu nhiên, mã hóa lowercase hex, 64 ký tự). Không có credential mặc định; setup không tự sinh. Sau đó khởi động daemon bằng `npm start` (hoặc `node dist/cli.js start`). Trạng thái `ready` chỉ có nghĩa là process đã chạy; không xác nhận Core/provider dispatch hay workflow recovery.
4. Kiểm tra bằng `npm run status` và `npm run logs -- --lines 50`. Dừng bằng `npm stop` khi xong.
5. Tùy chọn: `npm install -g .` trong `runtime/` để có lệnh `kz-suv`.
6. Tùy chọn, sau bước 5: `kz-suv setup --scope project|global` để merge hướng dẫn agent (xem [runtime CLI](runtime-cli.md) và README). Block có preflight mỗi task và Gate A/B/C tự chứa; policy chi tiết lấy từ repository đích, không giả định file policy tồn tại cạnh instruction global. Chạy lại setup để nâng cấp block cũ chưa bị sửa; nếu installation đã thay đổi, uninstall có kiểm tra trước rồi setup lại. Setup không chạy tự động khi cài package, không cấp authority và không tạo runtime enforcement.

Nếu gặp lock hoặc socket cũ: không xóa. Xác minh chủ cũ đã dừng và bạn sở hữu data directory, rồi làm theo [runtime-cli.md](runtime-cli.md).

## 2. Cấu hình MCP stdio cho tool audit

Server audit là MCP stdio chỉ đọc, được khởi chạy bởi CLI:

```
kz-suv audit-mcp --data-dir <data-dir>
```

Hoặc khi chưa cài global: `node <repo>/runtime/dist/cli.js audit-mcp --data-dir <data-dir>`.

Entry gợi ý, do `kz-suv setup` in ra (data directory là đường dẫn tuyệt đối đang hiệu lực; mặc định `~/.local/share/kz-suv`, ví dụ dưới đây dùng đường dẫn cụ thể):

```json
{
  "kz-suv-audit": {
    "type": "stdio",
    "command": "kz-suv",
    "args": ["audit-mcp", "--data-dir", "/Users/nvt/.local/share/kz-suv"]
  }
}
```

Quy tắc cho mục cấu hình client:

- Chỉ đưa vào config: lệnh, tham số và data directory. Không đưa operator token, IPC token hoặc nội dung `policy.operator.json` vào config MCP, khối environment, prompt hay file trong repo.
- Server đọc credential operator và origin web từ data directory tại thời điểm gọi. Nếu daemon không chạy, lời gọi tool trả lỗi chung "Audit query unavailable".
- Cú pháp JSON cụ thể cho stdio server phụ thuộc client; xem tài liệu của client đó. Repo này không cung cấp cấu hình client đã kiểm chứng.

## 3. Preflight (chỉ đọc, mỗi task)

Trước mọi thao tác theo task:

1. Xác nhận repo root và thư mục `runtime/` đúng với phần được giao.
2. Xác nhận data directory đang dùng và chạy `npm run status` (hoặc `kz-suv status --data-dir <path>`). Ghi lại trạng thái lifecycle, không ghi nhận dispatch.
3. Kiểm tra guard capability và flag theo mục 4. Ghi rõ điều gì không có thay vì giả định.
4. Đọc task record trong `tasks/` và revision đang làm. Nếu chưa rõ revision, báo như vậy.

Không in token, đường dẫn socket lộ thông tin riêng tư, hoặc telemetry thô.

## 4. Guard capability và flag

### Delegation và provision

Grant của Human cho phép child assignments bao gồm launch/reuse và điều phối trong giới hạn đã ghi nhận; không yêu cầu Human hoặc Operator launch từng Peer lại. Trong repo kz-suv, dùng `herdr-app` theo policy SLP: xác minh session/target và capability, chuẩn bị worktree riêng, launch/reuse, gửi brief một lần và thu ACK. Thiếu operator trên một route IPC tùy chọn không tự chặn route `herdr-app` đã được cấp quyền độc lập. Nếu task bắt buộc provision qua gateway, không đổi route để né kiểm tra quyền.

`task.provision` tạo task mới rồi đăng ký coordinator; không dùng lại ID intake/task đã tồn tại làm ID provision mới. Duplicate task ID bị từ chối atomically. Không yêu cầu intake có sẵn chuyển sang `verified` trước khi provision. Kết quả provision/delivery chưa rõ phải được đối chiếu receipt và identity trước khi thử lại; receipt không thay thế ACK của Peer.

- Continuation qua OMP extension (`/kz-suv-continue`) chỉ được admit khi daemon khởi động với `KZ_SUV_OMP_CONTINUATION=1` **và** request đến từ principal operator. Thiếu một trong hai, gateway trả `CONTINUATION_DISABLED_OR_FORBIDDEN`. Agent không tự đặt flag này; đây là quyết định deployment của Human/Lead.
- Biến môi trường `KZ16_NATIVE_SOCKET` khiến OMP extension bỏ qua lệnh audited.
- Check pass trên code không bật flag nào. Đổi flag hoặc restart daemon đang chạy cần phân công rõ ràng.
- Capability ghi là blocked hoặc partial trong [kz31-evidence.md](../../docs/discovery/kz31-evidence.md) được coi là blocked cho task đó; nêu rõ trong báo cáo.

## 5. Evidence của task và drill-down

Evidence đọc qua tool audit MCP. Dùng tool tóm tắt trước, rồi tool chi tiết cho từng mục. Actor phải là author đã xác minh của contract hiện hành hoặc thành viên đang active trong room của task; operator credential không tự cấp quyền đọc mọi task. Intake OMP chưa xác minh author nên cần membership hợp lệ. Không tự tạo membership chỉ để vượt kiểm tra quyền.

- `get_task_evidence(task_id, revision?)`: tóm tắt task và coverage.
- `get_task_evidence_details(task_id, revision?, limit?, cursor?, reference?)`: đọc từng trang bị chặn. Hợp đồng:
  - `limit`: số nguyên từ 1 đến 128; mặc định 128.
  - `cursor`: chuỗi opaque, tối đa 128 ký tự. Ràng buộc với actor, task, revision, reference và limit; trỏ tới snapshot bất biến có giới hạn. Hết hạn, bị loại bỏ, hoặc daemon restart thì cursor không còn dùng được.
  - `reference`: chọn một mục trong task. Đây là bộ chọn, không phải capability token; server vẫn kiểm tra quyền.
  - Mỗi trang kiểm tra lại quyền truy cập và revision.
  - Response có `version`, `task`, `revision`, `total`, `items`, `hasMore` và `cursor`. Nếu snapshot bị cắt, response nói rõ điều đó.
  - Cursor sai hoặc hết hạn, task hoặc revision không truy cập được: trả lỗi chung của tool. Không có mã lỗi RPC riêng.
- `trace_incident(incident_id)`, `compare_cohorts(filters, baseline)`, `review_instruction_impact(id, version, filters)`: dùng cho câu hỏi về incident, cohort và tác động của instruction. Mỗi cohort tối đa 100 task ID.

Báo gap kèm lý do. Dùng các loại: dữ liệu thiếu, chưa xuất, thiếu attribution, hoặc bằng chứng không đủ để kết luận. Không ghi "không có" cho điều chưa quan sát.

Nếu intake cũ chưa có membership, tool trả `Task evidence unavailable`; không có exception operator-wide. Cần Lead xác nhận task/contract và cấp assignment hoặc room membership qua luồng quản trị được phép trước khi reviewer đọc evidence. Không sửa SQLite hoặc dùng reference để vượt gate. Báo cáo lịch sử đã thu thập trước thay đổi authority vẫn chỉ là assessment, không phải quyền truy cập mới.

## 6. Chuỗi task, revision, execution, candidate

Giữ các identity này tách biệt. Không suy ra identity này từ timestamp hay tên của identity khác.

1. **Task**: intake/task ID (ví dụ `KZ-OMP-…`). Yêu cầu và phạm vi.
2. **Revision**: phiên bản brief hoặc instruction mà công việc được đo theo. Evidence ghi dưới revision cũ vẫn thuộc revision đó sau khi revise.
3. **Execution**: một lượt đã được admit trong một revision. Observation, provenance và usage chỉ gắn với execution ID khi có admission. Task cũ không được chuyển thành execution đã admit.
4. **Candidate / artifact**: kết quả của execution (diff, file, tài liệu, output). Gắn với execution và criterion mục tiêu.
5. **Check**: lần kiểm chứng trên candidate. Ghi lệnh chính xác, kết quả, và việc check có chạy trên candidate hiện tại không.
6. **Review**: Peer review độc lập hoặc Lead acceptance. Tự khai của agent không phải review độc lập. Supervisor chỉ đạo không thay thế Peer review.
7. **Human**: chấp nhận cuối cùng và quyết định dành riêng. Agent không ghi nhận approval của Human khi chưa nhận được.

Candidate và check đã cũ (sau revise hoặc supersede) được báo là stale, không phải pass. Continuation bị revoke không tự nó là bằng chứng dừng.

## 7. Continuation (`/kz-suv-continue`)

OMP extension cung cấp `/kz-suv-continue` để chạy một lượt có audit. Tham số là đối tượng JSON:

- Bắt buộc: `taskId`, `revision`, `evidence`, `prompt` (chuỗi không rỗng).
- Chỉ khi resume: `sourceSession` và `sourceEpoch`. Phải cùng có mặt hoặc cùng vắng mặt.
- Không truyền source: session hiện tại phải đã có observed epoch từ telemetry trước đó. Nếu không, extension từ chối với `Observed source session required`.

Trước khi chạy, kiểm tra: session đang idle, không có message chờ, telemetry trước đã flush (extension từ chối khi còn pending), và guard flag ở mục 4 đã thỏa. Không gửi lại lượt có kết quả không chắc chắn; đối chiếu trước.

Phiên OMP tương tác cũng ghi metadata quan sát được (load instruction file, tool call) dưới intake task qua kênh operator. Chỉ báo instruction file là đã load khi có quan sát load đó.

## 8. Ranh giới thực thi

- Không chạy điều khiển provider live, fault injection, cài service, hay hành động phá hủy/bên ngoài trừ khi phân công nêu rõ và Human đã phê duyệt.
- Không commit, push hay đổi credential trừ khi phân công yêu cầu.
- Không restart daemon đang chạy như tác dụng phụ của thay đổi docs hay code.
- Chỉ chạy check có phạm vi: test cho code đã đổi và caller trực tiếp. Build đầy đủ hay full suite cần yêu cầu rõ ràng.

## 9. Lưu ý khi restart và deploy

- Thay đổi code cho audit metadata hoặc OMP extension chưa có hiệu lực cho đến khi build lại runtime, restart daemon, và restart các phiên OMP đang chạy để nạp extension mới. Xác minh từng bước; không giả định đã xảy ra.
- Restart daemon làm mất snapshot cursor của audit. Caller phải bắt đầu lại phân trang.
- `process: ready` không phải dispatch readiness. Xác nhận capability trong evidence register trước khi dựa vào.

## 10. Evidence chưa biết và đường bị chặn

- Unknown không phải absent. Nêu field nào, nguồn nào và vì sao chưa biết.
- Nếu tool lỗi chung (ví dụ "Audit query unavailable"), không đoán nguyên nhân. Kiểm tra `npm run status`, rồi báo blocker.
- Nếu capability cần thiết bị blocked, dừng ở ranh giới và báo đã thử gì. Không tạo giải pháp thay thế giả.

## 11. Nạp hướng dẫn trong client

- Root `CLAUDE.md` chỉ chứa `@AGENTS.md`. Đây là cú pháp import mà Claude Code hỗ trợ theo hiểu biết hiện tại của tác giả; việc client nạp file này **chưa được quan sát** trong repo này.
- Không coi việc file tồn tại là bằng chứng đã nạp. Việc nạp chỉ được ghi nhận khi có quan sát thực tế.
