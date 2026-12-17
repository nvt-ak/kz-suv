# Phiên orchestrator, task workspace và nhiều phiên kz-suv

Trạng thái: đề xuất thiết kế; chưa phải capability đã triển khai hoặc runtime acceptance.

Tài liệu này bổ sung cho [brief-orchestration.md](brief-orchestration.md): trả lời cách bắt đầu một phiên kz-suv, cách cấp folder cho task/sub-agent, và cách xử lý nhiều phiên kz-suv đồng thời.

**Đề xuất mặc định: một daemon kz-suv dùng chung, nhiều phiên điều phối; mỗi task có execution workspace riêng, nhưng không ép mọi sub-agent cùng ghi vào một folder.**

## 1. Phân biệt các khái niệm

| Khái niệm | Ý nghĩa | Vòng đời |
|---|---|---|
| Project | Repository hoặc tập repositories đang làm việc | Dài hạn |
| Orchestrator session | Phiên Human trao đổi với Chief of Staff qua Claude/Codex/OMP | Có thể disconnect, resume hoặc đổi provider |
| Task / workflow | Đơn vị công việc có grant, scope, checkpoints và acceptance | Độc lập với cửa sổ/provider session |
| Execution workspace | Nhóm worktrees, artifacts và resources của task | Tồn tại đến khi được phép cleanup |
| Herdr presentation | Space/tab/panes để nhìn và tương tác | Không quyết định identity hoặc quyền ghi |

Không dùng chung từ “workspace” cho cả Herdr workspace, filesystem folder và workflow/session.

**Workflow phải tồn tại độc lập với orchestrator session.** Đóng pane điều phối hoặc chuyển từ OMP sang Claude không được tạo task mới, mất checkpoint hoặc tự gửi lại công việc.

## 2. Bắt đầu phiên orchestrator

```mermaid
sequenceDiagram
    participant H as Human
    participant P as Provider trong Herdr pane
    participant D as kz-suv daemon
    participant W as Workflow registry

    H->>P: Mở phiên Chief of Staff
    P->>D: Registration qua provider bridge
    D->>D: Xác minh pane, provider và identity
    D->>W: Tạo session hoặc bind continuation
    D-->>P: Context, policy và operative revision
    P->>D: Acknowledge contract
    D-->>H: Ready hoặc blocked với lý do
    H->>P: Giao task
    P->>D: Task proposal và scope
    D->>W: Persist task, grant và ownership
```

Hai entry routes cần hỗ trợ:

| Route | Cách dùng | Giới hạn |
|---|---|---|
| Explicit start/attach | Human chủ động bắt đầu hoặc nối lại phiên kz-suv trong pane | Nên làm trước vì identity và ý định rõ |
| Automatic registration | Provider bridge tự đăng ký khi provider khởi động | Chỉ bật sau khi kiểm chứng startup mechanism của từng provider |

**Không bắt đầu bằng việc daemon thấy `app: omp` rồi tự inject prompt.** Status đó không chứng minh phiên đang muốn làm Chief of Staff hay là agent Human mở để làm việc riêng.

Để đạt trải nghiệm “mở provider nào cũng tự có workflow”, cần cấu hình activation bridge một lần cho từng provider. Chưa xác minh hook/extension/startup route cụ thể của Claude, Codex và OMP; chưa thể chốt command hoặc khẳng định chúng hoạt động tương đương.

### Điều kiện Ready

Phiên chỉ sẵn sàng điều phối khi:

- Bind đúng pane/terminal/provider.
- Đọc được context và policy hiện hành.
- Xác định được phiên mới hay continuation.
- Acknowledge đúng contract revision.
- Không còn ownership conflict ngăn hành động dự kiến.

Daemon đang chạy hoặc provider đã mở không đủ để báo Ready.

## 3. Cấp folder khi nhận task

Có execution resources riêng đối với task; không nhất thiết tạo bản copy repository mới cho mọi loại task.

| Task | Filesystem mặc định |
|---|---|
| Hỏi đáp, brainstorm | Không cần worktree mới |
| Read-only investigation/review | Đọc repository hoặc candidate được pin rõ; artifacts riêng theo task |
| Chỉnh code | Dedicated task worktree theo assignment |
| Nhiều repositories | Một execution workspace nhóm nhiều repo worktrees |
| Tiếp tục task cũ | Reuse workspace cũ sau khi xác minh identity, candidate và ownership |

Điều này khớp policy hiện tại: [verification-and-safety.md](../../hc-ochestrator/verification-and-safety.md) yêu cầu code-changing assignment có dedicated verified task worktree; documentation-only không bắt buộc.

Layout minh họa, chưa chốt thành đường dẫn triển khai:

```text
execution-root/
  task-A/
    artifacts/
    worktrees/
      repo-api-writer/
      repo-web-writer/
      repo-integration/
  task-B/
    artifacts/
    worktrees/
      repo-api-writer/
```

Task record và ownership vẫn authoritative trong daemon/database. Tên folder không tự tạo quyền hoặc chứng minh task binding.

**Không đổi `cwd` của phiên Human hiện hữu một cách ngầm định.** Orchestrator có thể điều phối từ control pane; worker được launch với absolute cwd đã xác minh.

## 4. Sub-agents: cùng workspace hay cùng folder?

**Cùng logical task workspace; không mặc định cùng writable folder.**

| Vai trò | Cwd/candidate |
|---|---|
| Investigator read-only | Có thể cùng đọc một pinned candidate |
| Writer A | Worktree riêng cho assignment A |
| Writer B | Worktree riêng cho assignment B |
| Reviewer | Đọc đúng candidate của writer hoặc integrated candidate; không tự sửa |
| Integration owner | Worktree tích hợp riêng khi cần kết hợp nhiều outputs |

Hai writer làm file khác nhau trong cùng checkout vẫn có thể va chạm: Git index/branch state, lockfile/generated files, build outputs, formatters/code generators, test database/dev server, uncommitted changes. **Khác file không đủ để cho cùng ghi trong một folder.**

Worktrees chưa giải quyết mọi xung đột: port, database, service, cache và external resources vẫn cần ownership riêng.

Chỉ dùng chung writable folder khi:

- Nhiều read-only agents đọc cùng pinned candidate.
- Reviewer xem candidate của author, với cơ chế xác định candidate không bị thay đổi âm thầm.
- Chuyển giao writer tuần tự sau khi writer trước đã dừng và bàn giao được xác minh.

Không dùng chung writable folder cho nhiều agents chỉ vì chúng thuộc cùng task.

## 5. Bố trí trên Herdr

Về UX, đề xuất:

- Space theo project hoặc nhóm công việc dài hạn.
- Tab theo task đang hoạt động.
- Panes trong tab: task Lead/coordinator, writers và reviewers liên quan.
- Phiên Chief of Staff chính có thể điều phối nhiều task tabs.

Đây là presentation mapping, không phải filesystem mapping:

> Cùng tab không bắt buộc cùng cwd. Khác tab không bảo đảm filesystem isolation.

Ràng buộc hiện tại: [agent-lifecycle.md](../../hc-ochestrator/agent-lifecycle.md) yêu cầu workers nằm trong current Main tab, không tự tạo tab/space mới nếu Human chưa đổi hướng. Mô hình “mỗi task một tab” là đề xuất cần cập nhật policy, chưa phải hành vi được phép mặc định ngay.

Không nên tạo Herdr Space mới cho mọi request nhỏ; làm inventory phình ra và lẫn task lifecycle với project navigation.

## 6. Nhiều phiên kz-suv đồng thời

**Nhiều clients/sessions, không nhiều daemon độc lập cùng điều khiển một scope.**

| Trường hợp | Hành vi đề xuất |
|---|---|
| Hai phiên làm hai task độc lập | Chạy song song nếu grants, resources và concurrency budget cho phép |
| Hai phiên mở cùng một task | Một active coordinator; phiên còn lại observer hoặc yêu cầu explicit handover |
| Hai task đụng cùng resources | Daemon phát hiện conflict và serialize/isolate; không chỉ dựa vào tên task |

Một session có thể theo dõi nhiều tasks; một task có thể được xem từ nhiều sessions. Nhưng **mỗi task chỉ có một active dispatch coordinator tại một thời điểm**.

### Không để hai Chiefs cùng dispatch

Ngoài single-writer daemon, cần per-task coordination ownership:

- `task_id`.
- Active coordinator session.
- Ownership generation/fencing token.
- Operative brief revision.
- Human grant reference.
- Handover/recovery state.

Mọi dispatch phải kiểm tra ownership hiện hành. Provider session cũ reconnect không được tiếp tục dùng quyền coordinator đã chuyển cho phiên khác.

**Timeout không tự động cho phép takeover.** Daemon phải khóa dispatch từ owner cũ tại gateway, reconcile các attempts chưa rõ outcome và xử lý worker đang chạy trước khi owner mới tiếp tục.

Fencing chỉ chặn hành động qua kz-suv; không ngăn process cùng user tự thao tác ngoài gateway. Không được gọi đó là sandbox.

## 7. Disconnect một phiên có dừng các agents không?

Không mặc định. Cần tách:

- Mất kết nối UI/control client.
- Provider orchestrator ngừng phản hồi.
- Worker mất kết nối.
- Core hoặc daemon gặp sự cố.

Đề xuất policy:

- Công việc đã được cấp quyền và giao rõ có thể tiếp tục trong giới hạn grant đã persist.
- Không mở rộng scope hoặc tự tạo quyết định cần coordinator/Human khi nguồn quyết định đó unavailable.
- Bước phụ thuộc review/approval phải chờ đúng gate.
- Worker đang chạy không bị thay thế chỉ vì coordinator disconnect.
- Phiên nối lại nhận journal/checkpoint, active executions và uncertain commands trước khi điều phối tiếp.

Continuity không phụ thuộc vào một cuộc hội thoại còn mở, nhưng disconnect không trở thành quyền tự trị vô hạn.

## 8. Phần còn thiếu trong plan chính

[brief-orchestration.md](brief-orchestration.md) có single-daemon ownership nhưng chưa đủ cụ thể về session–task–workspace binding. Cần bổ sung:

1. Session registry: phiên Human/provider và continuation identity.
2. Per-task coordinator ownership: khác với daemon singleton.
3. Execution workspace provisioning: task root, worktrees, candidates và resource allocations.
4. Presentation mapping: project Space/task Tab/panes, độc lập cwd.
5. Explicit adoption/handover: không auto-adopt manual pane.
6. Multi-session conflict policy: cùng task, cùng repo, overlapping resources.
7. Recovery tests: stale coordinator reconnect, concurrent attach, handover khi có uncertain send và worker chưa dừng.

## 9. Quyết định đề xuất chốt

Một daemon dùng chung; mỗi task có record và execution workspace riêng; mỗi code writer có worktree riêng; agents cùng task được nhóm trên Herdr nhưng không buộc cùng folder; nhiều phiên kz-suv được mở đồng thời, còn quyền dispatch được serialize theo task và resource ownership.
