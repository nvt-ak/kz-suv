# kz-suv

kz-suv là daemon cục bộ và dashboard cho workflow Chief of Staff trong Herdr. Repository còn chứa [architecture plan](docs/plans/brief-orchestration.md), [31 task records](tasks/README.md) và [acceptance/regression register](docs/discovery/kz31-acceptance-register.md). Hoàn thành task/documentation **không** đồng nghĩa toàn hệ thống đã được chấp nhận cho vận hành production: xem [candidate evidence](docs/discovery/kz31-evidence.md) trước khi dựa vào một capability.

Agent và client: đọc [AGENTS.md](AGENTS.md) (entrypoint ngắn, nguồn duy nhất); `CLAUDE.md` chỉ nạp `AGENTS.md`. Setup MCP audit, preflight, guard cờ và quy trình task nằm trong [runtime/docs/agent-workflow.md](runtime/docs/agent-workflow.md).

## Chạy cục bộ

Yêu cầu Node.js **24.15.0** và npm. Lệnh dưới đây dùng data directory mặc định `~/.local/share/kz-suv`; có thể chọn data directory riêng bằng `--data-dir <path>` trên **mọi** lệnh CLI hoặc đặt `KZ_SUV_DATA_DIR`. Không dùng data directory đang thuộc daemon khác.

```sh
cd runtime
npm ci
npm run build
npm start
npm run status
npm run logs -- --lines 50
# Khi kết thúc:
npm stop
```

`start` khởi chạy daemon detached và đợi trạng thái process `ready`; trạng thái đó **không** xác nhận Core/provider dispatch hay workflow recovery. Browser đóng không dừng daemon. Nếu gặp stale lock/socket, **không** xóa hoặc ghi đè khi chưa xác minh chủ cũ đã ngừng và quyền sở hữu; xem [CLI lifecycle và recovery](runtime/docs/runtime-cli.md). Chưa có macOS service tự cài đặt hoặc bằng chứng supervision/restart lúc login được chấp nhận.

Sau khi build, có thể cài CLI bằng `npm install -g .` trong `runtime`, rồi dùng `kz-suv start`, `kz-suv status`, `kz-suv logs` và `kz-suv stop`. Cài đặt CLI không tự start daemon; chạy `kz-suv` không có subcommand sẽ hiện help.

### Setup hướng dẫn agent

Setup hướng dẫn agent là bước riêng sau `npm install -g .`; npm **không** chạy hook postinstall. Có thể chạy `kz-suv setup` để chọn phạm vi và xác nhận tương tác, hoặc dùng các tùy chọn sau (phần trong `[...]` là tùy chọn, không nhập nguyên dấu ngoặc):

```sh
kz-suv setup --scope project [--project <dir>] [--data-dir <path>] [--yes]
kz-suv setup --scope global [--data-dir <path>] [--yes]
```

- `project` ghi `AGENTS.md` và `CLAUDE.md` trong `--project` (mặc định thư mục hiện tại); `global` ghi `~/.agents/AGENTS.md` và `~/.claude/CLAUDE.md`. `--project` chỉ dùng với `project`.
- Chạy tương tác sẽ hỏi phạm vi và xác nhận. Không có TTY thì phải truyền `--scope` và `--yes`. Không xác nhận thì không đổi file nào.
- File đã có được sao lưu thành `.bak` bằng cách tạo độc quyền, không ghi đè backup sẵn có. Khối do kz-suv quản lý nằm giữa marker `<!-- kz-suv:start -->` và `<!-- kz-suv:end -->`. Chạy lại setup không tạo thêm khối.
- Setup từ chối và không sửa gì khi thư mục cha là symlink, file không phải regular file, manifest/backup/khối đã bị chỉnh sửa, hoặc file đổi sau khi xác nhận.
- Setup in một entry MCP stdio (`kz-suv-audit`) kèm data directory tuyệt đối đang hiệu lực. Xem [agent workflow](runtime/docs/agent-workflow.md) để biết chi tiết.
- `kz-suv uninstall` nhận cùng flag. Nếu file chưa đổi, uninstall khôi phục bản gốc; nếu đã đổi, chỉ gỡ khối kz-suv còn nguyên và giữ các chỉnh sửa khác. Backup hoặc khối bị chỉnh sửa thì bị từ chối.
- Uninstall **không** dừng daemon, không xóa data directory hay credential, và không gỡ package. Gỡ package riêng bằng `npm uninstall -g kz-suv`.

Ví dụ cài hướng dẫn vào một project, không phải thư mục `runtime` đang dùng để build:

```sh
kz-suv setup --scope project --project /path/to/your-project

# Hoặc chọn global cho tài khoản hiện tại:
kz-suv setup --scope global

# Dùng trong script: xác nhận rõ ràng và chọn data directory
kz-suv setup --scope project --project /path/to/your-project \
  --data-dir "$HOME/.local/share/kz-suv" --yes
```

Giữ `.bak` và manifest `.kz-suv-setup.json` để uninstall xác minh và rollback. Manifest project nằm trong project; manifest global nằm trong `~/.agents/`. Không chỉnh sửa chúng bằng tay. Khi gỡ khối nhưng giữ các chỉnh sửa ngoài khối, backup được giữ lại. Setup global không bảo đảm mọi client đều tự nạp instruction; kiểm tra cơ chế discovery của client đang dùng.

### Kết nối MCP audit sau khi cài

Thêm entry sau vào server registry MCP của client (ví dụ bên trong `mcpServers` nếu client dùng định dạng đó). Đổi data directory cho đúng máy; đây là cấu hình mẫu, chưa phải bằng chứng client đã kết nối thành công:

```json
{
  "kz-suv-audit": {
    "type": "stdio",
    "command": "kz-suv",
    "args": ["audit-mcp", "--data-dir", "/Users/nvt/.local/share/kz-suv"]
  }
}
```

- Client phải tìm được `kz-suv` trong `PATH`; nếu không, dùng đường dẫn tuyệt đối tới executable đã cài.
- Daemon và MCP phải dùng cùng data directory. Setup chỉ in cấu hình, không tự sửa MCP config hoặc start daemon.
- Trước khi start trên máy mới, provision `<data-dir>/runtime/policy.operator.json`: regular file thuộc UID hiện tại, mode `0600`, chứa principal hợp lệ và token ngẫu nhiên 32 byte dạng lowercase hex. `start` không tự tạo file này; xem [operator setup](runtime/docs/policy-gateway.md). Không đưa token vào MCP config.
- Reload kết nối MCP, kiểm tra có `get_task_evidence` và `get_task_evidence_details`. Đọc summary trước, rồi phân trang/drill-down bằng reference trả về. Actor phải là author đã xác minh hoặc thành viên active trong room của task; operator credential không tự cấp quyền đọc mọi task.
- Audit MCP chỉ đọc, không cần bật continuation. Nếu dùng `/kz-suv-continue`, cần daemon bật `KZ_SUV_OMP_CONTINUATION=1`, principal operator và source session/epoch đã được quan sát; chờ lượt trước và telemetry hoàn tất. Xem [workflow đầy đủ](runtime/docs/agent-workflow.md).

### Gỡ hướng dẫn và rollback

Dùng đúng scope và project đã setup, xác nhận trước khi thay đổi:

```sh
kz-suv uninstall --scope project --project /path/to/your-project
kz-suv uninstall --scope global

# Trong script:
kz-suv uninstall --scope project --project /path/to/your-project --yes
```

File chưa bị sửa sẽ được khôi phục từ `.bak`; file do setup tạo mới sẽ được xóa nếu chưa thay đổi. Nếu có chỉnh sửa bên ngoài khối kz-suv, uninstall chỉ gỡ khối còn nguyên, giữ nội dung và permission hiện tại. Backup thiếu/bị đổi hoặc khối bị sửa sẽ khiến thao tác bị từ chối thay vì ghi đè dữ liệu.

Nếu muốn gỡ cả package, chạy **sau khi** uninstall instruction cho từng scope/project đã setup:

```sh
npm uninstall -g kz-suv
```

Lệnh này không thay thế việc dừng daemon hay xóa dữ liệu. Các bước đó cần quyết định riêng; không xóa journal hoặc credential chỉ để gỡ instruction.

## Read-only Herdr observation

Để quan sát Core local đã chọn, thêm `herdr` vào JSON config của daemon (giữ các cấu hình khác). Không có endpoint mặc định:

```json
{
  "herdr": {
    "endpoint": "/absolute/path/to/active-core.sock",
    "machineId": "local-machine-identity",
    "appSchema": "herdr-app@11ca88ff7f968cf7bb6503b9707893ebb7b53bef",
    "evidence": [
      "Operator selected this local Core; endpoint verified from running Core"
    ]
  }
}
```

Restart daemon sau khi đổi config. Observer chỉ đọc inventory/topology; không attach provider hoặc gửi command. Dashboard Overview hiển thị coverage, các thế hệ refresh và lỗi nguồn; trang Topology hiển thị **observed Core/App inventory** riêng với **recorded workflow mappings**. Inventory stale/degraded vẫn có thể còn bản ghi cũ và không xác nhận kết nối hiện tại, mapping hay dispatch readiness. Core unavailable không ngăn mở dashboard. Schema App không khớp giữ topology unknown. Observation không tự tạo task, room, token/cost hoặc quality/audit evidence; những bảng này chỉ có dữ liệu khi workflow/provider ghi evidence tương ứng.

## Ghi nhận task tự động từ OMP

Khi daemon kz-suv đang chạy với **operator credential** đã provision (xem [operator setup](runtime/docs/policy-gateway.md)), build runtime (`cd runtime && npm run build`) rồi link package ở user scope bằng `omp plugin link /đường/dẫn/tuyệt/đối/đến/runtime --scope user`. Các phiên OMP **mới** tải extension sẽ ghi nhận prompt đầu tiên từ nguồn interactive hoặc RPC thành một task `intake` trong dashboard (sau khi gửi prompt, không phải lúc mở terminal). Extension dùng operator token cục bộ để gọi `task.intake`; IPC token thường không có quyền này. Data directory mặc định là `~/.local/share/kz-suv`; nếu dùng data directory khác, đặt `KZ_SUV_DATA_DIR` trong môi trường tiến trình OMP. Kiểm tra `omp plugin list` để xác nhận link; phiên đang chạy cần reload extension hoặc mở phiên mới. Phiên native do provisioner chạy (`KZ16_NATIVE_SOCKET`) không tự tạo task `intake`.

Task này chỉ là **bản ghi ý định chưa xác minh**, không phải task đã phân công: không tự nhận quyền sở hữu pane/session, không tạo grant, không dispatch, không khẳng định Human approval. Prompt được áp dụng `redactText` **trước khi lưu** vào journal; bộ lọc chỉ nhận diện một số mẫu secret, không bảo đảm loại bỏ mọi thông tin nhạy cảm (ví dụ dữ liệu cá nhân hoặc secret không theo mẫu). Chỉ bật cơ chế khi chấp nhận lưu nội dung prompt đã lọc. Phiên chạy với `--no-tools`, không tải extension, hoặc daemon không sẵn sàng sẽ không ghi nhận cho tới lần gửi prompt tiếp theo khi kết nối phục hồi. Phiên cũ không tự backfill.

Trong cùng phiên interactive, extension còn ghi **observed interactive audit** dưới intake task đó qua `task.observe` (cũng dùng operator token): metadata session, các context instruction file phát hiện được kèm hash, tool call bắt đầu/kết thúc (tên tool, thời gian, kết quả thành công/lỗi/chưa rõ), usage của assistant message và turn kết thúc. Tool argument, nội dung kết quả/read result và nội dung instruction **không** được lưu. Đây là bằng chứng quan sát với coverage `partial` (progress `observed_session`, provenance call/attempt/source/exposure, usage attribution và `turn_ended`); không tạo coordinator, dispatch grant, quyền sở hữu terminal, Human approval hay task acceptance. File instruction phát hiện chỉ được ghi là nguồn khả dụng coverage `partial`; exposure `loaded` chỉ được ghi khi read tool đọc file đã pin, với coverage `observed` nếu kết quả trả về đúng toàn bộ file khớp hash và `partial` nếu chỉ đọc được một phần hoặc không xác nhận đủ nội dung. Telemetry có thể bị refuse, mất khi hàng đợi đầy hoặc không tới được daemon; khi đó coverage vẫn partial và không được suy luận là đã ghi đủ mọi hành động.

## Mở dashboard

Khi daemon chạy, địa chỉ HTTP loopback được ghi tại `<data-dir>/runtime/web.json` (`host`, `port`); port được chọn động. Với data directory mặc định, từ thư mục `runtime` chạy:

```sh
node -e 'const a=require(process.env.HOME+"/.local/share/kz-suv/runtime/web.json"); console.log(`http://${a.host}:${a.port}/`)'
```

Mở URL in ra trong browser **trên cùng máy**. Với `--data-dir` hoặc `KZ_SUV_DATA_DIR`, đọc `<data-dir>/runtime/web.json` tương ứng. Không expose port hoặc file credentials ra mạng. Nếu không thấy file hoặc không kết nối được, kiểm tra `status` và `logs` thay vì đoán port.

Đăng nhập bằng **operator token riêng** trong `<data-dir>/runtime/policy.operator.json`, không dùng IPC token. File này phải do operator provision: regular file do UID hiện tại sở hữu, mode `0600`, JSON có `principal` là grant issuer và `token` là 32 byte ngẫu nhiên mã hóa lowercase hex (64 ký tự). Không có credential mặc định hoặc tự sinh. Dashboard đọc lại credential mỗi lần đăng nhập, nên có thể provision/rotate file khi daemon đang chạy để đăng nhập mới; **IPC/policy** chỉ đọc credential khi gateway khởi động, cần restart daemon để thay đổi có hiệu lực ở đó. Các browser session đã cấp vẫn tồn tại đến khi logout, hết hạn hoặc daemon restart. Xem [operator setup và authority](runtime/docs/policy-gateway.md). Giữ token bí mật, không đưa vào URL, logs hoặc commit.

Dashboard hiển thị snapshot/evidence đã lưu (Overview, Task detail, Usage & performance, Quality & audit, topology); nguồn chưa được quan sát vẫn là **unknown**, không phải zero hay bằng chứng vắng mặt. Task `intake` không có telemetry hiển thị là chưa xác minh; task `intake` có telemetry quan sát được phân biệt rõ là observed interactive audit coverage partial, không phải authorized/provisioned audit và vẫn không có coordinator/grant/acceptance. Usage OMP native chỉ gắn task/execution khi message thuộc đúng agent run đã được liên kết với dispatch attempt; message ngoài run vẫn shared/unallocated. Tool call trong đúng agent run đó được ghi tên tool, thời điểm và kết quả thành công/lỗi/chưa rõ; tham số và nội dung kết quả không được lưu. Instruction đã pin hiển thị là nguồn được giao, không phải bằng chứng worker đã nạp hay tuân thủ. Cost OMP là ước tính USD do OMP báo cho từng message, không phải hóa đơn; OMP báo 0 hoặc không báo thì vẫn là `missing:cost`; mẫu lịch sử không được tự phân bổ lại. Với OMP native dispatch, turn kết thúc được ghi `execution_observed` và progress `turn_ended` khi còn đúng channel/attempt; đây không phải kết quả được xác minh, task/room completion hoặc Peer/Lead/Human acceptance. Phiên đăng nhập không chứng minh người dùng là Human hoặc tự cấp quyền approval. Các mutation được phép vẫn chịu grant/revision và policy gate riêng. Không coi dashboard hoặc local IPC là giao diện điều khiển Core/provider tùy ý.

## Tra cứu và kiểm tra

- `node dist/cli.js --help` — lệnh, flags và exit codes hiện có; `node dist/cli.js config` — cấu hình hiệu lực đã redact.
- `npm run typecheck` — kiểm tra TypeScript; `npm test` — Vitest (tự build trước). Các lệnh kiểm tra không thay thế runtime/Peer/Human acceptance.
- [Coverage register](tasks/COVERAGE.md) — source/owner của G01–G24 và T01–T43; [KZ-31](tasks/31-cross-cutting-acceptance.md) — giới hạn chấp nhận và các receipt E01–E30.
- [Local IPC](runtime/docs/local-ipc.md), [policy gateway](runtime/docs/policy-gateway.md) — ranh giới auth/authority. Live provider control, fault injection, external publication và cleanup cần quyền riêng theo [operating policy](HC_OCHESTRATOR.md).

Các giới hạn quan trọng tại thời điểm ghi: OMP mới có một lần giao task scoped được acknowledgment, không chứng minh unattended/general dispatch; Claude bridge chưa được functional-accepted; Codex và provider-native recovery còn blocked. KZ-22 backup/restore có Peer yêu cầu sửa; KZ-29 còn partial. Không suy luận các milestone M0–M8 hoặc 24 GAP đã đóng chỉ từ 31 task records.
