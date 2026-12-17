1. GAP quan trọng đã xác định
   Việc khám phá upstream cho thấy cần điều chỉnh kiến trúc kz-suv: Herdr Core đã cung cấp phần lớn nền tảng quan sát và quản lý terminal; kz-suv không nên tự xây một lớp terminal manager song song. Nhưng Core không phải là hệ thống quản lý workflow hay lưu lịch sử thực thi bền vững cho Chief of Staff.
   Hạng mục Bằng chứng từ upstream GAP thực tế của kz-suv
   Phát hiện terminal Core có terminal.list, terminal.get và events.subscribe. raw.githubusercontent.com raw.githubusercontent.com GitHub Xây adapter để đồng bộ mọi terminal, xử lý reconnect và đối soát trạng thái.
   Quan sát output Có terminal.attach với observe: true; observer không được gửi phím hoặc resize. raw.githubusercontent.com raw.githubusercontent.com Xây bộ thu thập output có đánh dấu khoảng trống; không được coi stream là transcript đầy đủ, bất biến.
   Event continuity Core có sequence, heartbeat và snapshot khi missed, nhưng sequence reset khi core process restart. GitHub Cần event journal SQLite riêng, phân biệt từng lần kết nối/đời core và reconcile sau restart.
   Pane/workspace model App API phân biệt spaces, tabs, panes; pane có thể không có terminal (terminal: null). raw.githubusercontent.com raw.githubusercontent.com Không được đồng nhất Pane với Terminal. Cần liên kết pane-terminal và giữ được pane không thuộc terminal.
   Agent state Herdr chỉ báo trạng thái agent khi chương trình gửi tín hiệu OSC 7501; không suy đoán từ nội dung màn hình. GitHub raw.githubusercontent.com Cần provider adapter cho trạng thái không được Herdr báo cáo; trạng thái không xác định phải giữ là unknown.
   Session recovery keep có thể tạo shell mới; OSC 7577 có thể khôi phục tiến trình tương thích trong điều kiện nhất định. Core không tự chạy lại task cũ. GitHub raw.githubusercontent.com Phải tách phục hồi terminal/process khỏi khôi phục phiên làm việc của Claude, Codex, OMP hoặc agent khác.
   Command reliability terminal.send gửi nội dung vào terminal, nhưng API không cung cấp idempotency key cho yêu cầu gửi. raw.githubusercontent.com Cần command ledger và trạng thái uncertain; không tự gửi lại khi chưa xác minh lần gửi trước đã thực thi hay chưa.
   Persistence Core lưu trạng thái terminal và document riêng; event sequence không phải lịch sử journal lâu dài. GitHub raw.githubusercontent.com SQLite của kz-suv vẫn cần thiết cho workflow, quyết định, checkpoint, lịch sử event và kết quả reconcile.
   Kết luận sơ bộ: GAP lớn nhất không nằm ở việc “làm sao nhìn thấy terminal”, mà nằm ở liên kết đúng Pane–Terminal–Agent–Provider Session, duy trì lịch sử đáng tin cậy, hiểu đúng trạng thái thực thi và khôi phục đúng phiên làm việc sau sự cố. Các phần này không thể suy ra chỉ từ việc terminal còn tồn tại.
2. Khám phá sâu herdr-app: phần nào thực sự thuộc App?
   2.1. Hai lớp dữ liệu khác nhau
   Tài liệu và source của herdr-app cho thấy mô hình sau:
   Herdr App — UI / Workspace model

Space → Tab → Split tree → Pane

- Space và Tab chứa cấu trúc workspace.
- Split tree biểu diễn cách chia pane.
- Pane có thể là terminal hoặc mod panel.
- Focus, zoom, tab được settle và trạng thái attention có phần gắn với từng màn hình.

Herdr Core — Runtime model

Machine → Terminal → Process / Status / Output

- Core quản lý terminal và process.
- Terminal có address, argv, cwd, labels, parent, state và status.
- Agent status đến từ chương trình gửi OSC 7501.

Phân lớp này dựa trên mô tả chính thức của App và cấu trúc source model.rs, layout.rs, hc.rs.
GitHub

raw.githubusercontent.com

raw.githubusercontent.com

raw.githubusercontent.com

Đây không chỉ là cách đặt tên. Source của App định nghĩa rõ Space, Tab, Model, trong khi layout.rs định nghĩa các node của cây giao diện. Một node có thể là:

- Block chứa Terminal.
- Block chứa Mod và props.
- Row, Column hoặc Stack chứa các node con.
- Block tham chiếu Tab hoặc Agent trong một số kiểu layout.
  Do đó, nếu kz-suv chỉ đọc terminal.list, nó sẽ không tái tạo được đầy đủ cấu trúc pane mà người dùng đang nhìn thấy. Ngược lại, nếu chỉ đọc App API, nó không có đủ lifecycle và process facts để xác minh terminal còn sống hay không.

raw.githubusercontent.com

raw.githubusercontent.com

2.2. Nguồn dữ liệu workspace có thể đọc
App documentation xác nhận cấu trúc spaces, tabs và splits được lưu trong core document tên herdr-app, riêng theo từng machine. Document này được truy cập bằng doc.get; Core chỉ lưu JSON và không diễn giải nội dung. Các thay đổi đồng thời dùng version check nhưng App nói rõ rằng thay đổi cấu trúc phải qua App commands, vì document không có cơ chế merge.

GitHub

GitHub

Điều này tạo ra quyết định tích hợp khá rõ:
Nhu cầu Nguồn phù hợp Cách dùng đề xuất
Terminal, process, event, status herdr-core API Nguồn chính cho daemon.
Space, tab, split tree Core document herdr-app Đọc và tạo projection trong SQLite.
Focus, zoom, selected pane theo màn hình App view.json / App runtime Chỉ cần khi Chief of Staff cần biết người dùng đang nhìn pane nào.
Điều khiển UI, tạo/move/close pane herdr-app commands Chỉ gọi qua interface App đã công bố; không tự ghi đè layout document.
Hiển thị widget trong cửa sổ App mod API Tùy chọn, không làm nguồn authoritative cho daemon.
Một chi tiết đáng chú ý: tài liệu cho biết focus, zoom và attention không được chia sẻ giống cấu trúc workspace giữa các màn hình. Vì vậy, không nên đưa các trạng thái này thành thuộc tính toàn cục của Terminal.

GitHub

raw.githubusercontent.com

2.3. Giới hạn của Mod API và App control
App mod API có spaces(), panes(), terminals(), agents(); trong đó panes() trả về pane của mọi tab, và terminals() trả về core terminal records. Tuy nhiên, đây là API chạy trong runtime của App mod, không phải API daemon độc lập.

raw.githubusercontent.com

raw.githubusercontent.com

raw.githubusercontent.com

Mod còn có thể chạy chương trình với môi trường và quyền của người dùng thông qua exec(). Vì thế, không được xem mod như một sandbox an toàn để chứa logic điều phối có quyền cao. Mod phù hợp làm UI bridge hoặc dashboard; không nên là nơi duy nhất giữ trạng thái của Chief of Staff.

GitHub

GitHub

3. Khám phá sâu herdr-core
   3.1. Giao thức tích hợp chính thức
   Core không chỉ cung cấp CLI. Upstream định nghĩa một giao thức JSON-RPC 2.0 và tài liệu OpenRPC, có thể lấy bằng hc schema hoặc rpc.discover.

Có hai cách kết nối được tài liệu xác nhận:

- Unix socket trên macOS/Linux.
- hc connect qua stdin/stdout, kể cả khi chạy từ xa qua SSH.
  Giao thức có chế độ framed để sử dụng terminal.attach và các phương thức truyền file. Chính herdr-app cũng mở kết nối framed với Core thông qua hc connect, thay vì dùng một terminal engine riêng.

GitHub

raw.githubusercontent.com

Đánh giá: đây là integration surface phù hợp nhất cho daemon kz-suv.

Tuy nhiên, API hiện được mô tả là preview, protocol generation 1, version 0.x. Core có cơ chế phát hiện API qua handshake và OpenRPC, nhưng kz-suv vẫn phải kiểm tra protocol generation, version và capabilities khi khởi động; không nên hardcode giả định rằng tất cả máy đang chạy cùng phiên bản.

GitHub

GitHub

3.2. Event system và khả năng đồng bộ
events.subscribe trả về snapshot ban đầu, gồm seq và danh sách terminal; sau đó gửi event theo thứ tự. Các event quan trọng có:

created, lost, restarted, keep, finished, removed, status, turn, title, labels, size, foreground.

Khi consumer bị tụt lại, Core gửi missed cùng snapshot mới. Heartbeat được gửi định kỳ. Nhưng seq reset theo mỗi lần Core process khởi động lại, nên sequence không phải một event cursor bền vững qua restart.

GitHub

GitHub

Có một chi tiết quan trọng đối với các machine từ xa:

- Event subscription có thể nhận terminal từ các machine đã kết nối.
- Document thuộc từng machine cần được đọc với tham số on.
- Document event chỉ thông báo tên và version, không mang nội dung document.
- Khi reconnect, missed hoặc remote machine kết nối lại, consumer phải đọc lại document. Snapshot event không chứa document và thay đổi xảy ra trong thời gian mất kết nối không được replay.
  GitHub
  GAP: kz-suv phải tự xây phần bền vững ở phía client. Cụ thể, SQLite cần lưu event journal, snapshot, source identity và connection generation; đồng thời có cơ chế tái đọc terminal và document sau mỗi lần reconnect hoặc missed.

Không nên chỉ ghi lại sequence của Core rồi xem đó là lịch sử toàn bộ phiên làm việc.
3.3. Terminal observation và output
Core có hai cơ chế đọc khác nhau:
API Công dụng Giới hạn
terminal.get / terminal.list Đọc metadata và trạng thái terminal. Không cung cấp lịch sử hội thoại đầy đủ của agent.
terminal.read Đọc màn hình và một phần scrollback. Có cờ complete; có thể báo thiếu dữ liệu.
terminal.attach với observe: true Nhận màn hình ban đầu và output stream liên tục. Chỉ quan sát, không gửi input hoặc resize. Stream kết thúc khi terminal mất; cần attach lại sau event restarted.

GitHub

GitHub

raw.githubusercontent.com
Tài liệu framed stream quy định khi observer chậm hơn một ngưỡng backlog, Core gửi repaint mới thay vì giữ lại toàn bộ backlog. Vì thế, stream rất hữu ích cho theo dõi trực tiếp nhưng không thể được coi là một transcript bất biến, không mất dữ liệu.

GitHub

Quyết định đề xuất:

- Event stream dùng để theo dõi lifecycle và metadata của toàn bộ terminal.
- terminal.get dùng để reconcile khi cần xác minh.
- terminal.attach dùng để thu thập nội dung trực tiếp cho những terminal cần phân tích.
- terminal.read dùng để bổ sung context, nhưng phải giữ cờ complete và lý do không đầy đủ.
- Output trong SQLite phải có giới hạn, retention và redaction; không lưu vô thời hạn mọi nội dung terminal.
  Đây là thiết kế dựa trên khả năng thực tế của Core, không phải giả định rằng Core cung cấp một hệ thống log hoàn chỉnh.
  3.4. Agent status và process identity
  Core không tự xác định một chương trình có phải coding agent hay không chỉ bằng việc đọc màn hình. Trạng thái agent đến từ OSC 7501 do chương trình gửi. status, app, turn và các thông tin liên quan được Core lưu trong terminal record. Nếu chương trình không gửi OSC 7501 thì Core không có agent status tương ứng.

GitHub

raw.githubusercontent.com

Source của App cũng phản ánh điều này: agents() chỉ trả về terminal có status do chương trình báo cáo, trong khi terminals() trả về tất cả terminal record.

raw.githubusercontent.com

raw.githubusercontent.com

Do đó:

- Không dùng agents() làm danh sách đầy đủ các tiến trình đang chạy.
- Không suy luận not agent chỉ vì một terminal không xuất hiện trong agents().
- Không suy luận idle khi status không tồn tại.
- Tách riêng trạng thái terminal, process và provider session.
  Một model phù hợp hơn:
  Terminal
  ├── lifecycle: live | lost | restarted | finished | unknown
  ├── process: pid | argv | cwd | foreground | unknown
  ├── agent_status: working | blocked | idle | done | error | unknown
  └── provider_identity: optional, from provider adapter

ProviderSession
├── provider
├── native_session_id
├── resume_capability
└── resume_verification

ProviderSession là entity của kz-suv, không phải một trường đã được chứng minh có sẵn trong Core. 4. GAP nghiêm trọng: recovery và gửi lệnh
Đây là phần có ảnh hưởng lớn nhất đến mục tiêu “maximum continuity” và “high autonomy”.
4.1. keep không đồng nghĩa resume agent session
Core phân biệt hai kịch bản:

- server.restart: planned restart, Core lưu screen và các chương trình tiếp tục chạy để Core mới tiếp nhận.
- server.stop hoặc mất tiến trình: các terminal được giữ có thể quay lại bằng shell mới sau khi Core khởi động.
  Ngoài ra, OSC 7577 cho phép một số chương trình cung cấp thông tin để Core khởi chạy lại chương trình. Đây là một khả năng có điều kiện, không phải quy tắc chung cho mọi ứng dụng.

GitHub

GitHub

Điểm cần nhấn mạnh: Core không tự khôi phục conversation/session ID của bất kỳ coding agent nào nếu chương trình không cung cấp cơ chế resume phù hợp.
4.2. Có bằng chứng thực tế về khoảng trống resume sau reboot
Issue herdr-core #653 được mở ngày 15/12/2026, hiện ở trạng thái Backlog. Người báo lỗi mô tả môi trường herdr-app 0.1.21, hc 0.1.23, macOS 27.0.1 arm64: sau khi restart Mac, các kept panes trở lại thành shell và agent session không được resume. Comment ngày 16/12 tiếp tục ghi nhận trường hợp Claude Code và Antigravity CLI không resume tự động.

GitHub

Đây là một upstream issue có môi trường rất gần với môi trường mục tiêu của kz-suv. Tuy nhiên, cần phân biệt chính xác: đây là bug report và reproduction do người dùng issue cung cấp, không phải cam kết rằng tất cả phiên bản hoặc mọi provider đều thất bại giống nhau.

Đánh giá GAP: Critical

kz-suv không thể dựa vào keep hoặc việc pane xuất hiện trở lại để kết luận task được khôi phục.

Recovery phải có các trạng thái riêng:
terminal_recovered
process_recovered
provider_session_recovered
workflow_recovered

Chỉ được đánh dấu provider_session_recovered sau khi xác minh provider session thực sự được nối lại.
4.3. OMP có thêm GAP về native UI
Có hai issue mới liên quan trực tiếp tới OMP:

- herdr-core #669 đề xuất hỗ trợ Tern Surface Protocol (TSP) trong Core để chương trình như OMP có thể gửi UI dạng component thay vì chỉ xuất text grid. Issue mở ngày 16/12/2026, trạng thái Backlog.
- herdr-app #2035 đề xuất Mod API cho phép mod render terminal pane của chương trình dùng TSP. Issue cũng đang ở Backlog.
  GitHub
  GitHub
  Issue #2035 mô tả workaround herdr-omp-native: một host bun ẩn chạy OMP, mod pane riêng để render UI. Cách này cần hai pane cho một phiên và phải ghép view pane với host bằng map/heuristic; không tương đương hỗ trợ TSP native trong Core/App.

GitHub

Điều này có hai hệ quả:

1. kz-suv không nên giả định rằng nó có thể đọc cấu trúc UI TSP của OMP qua Mod API tiêu chuẩn.
2. OMP cần một provider adapter riêng nếu Chief of Staff muốn hiểu task/session sâu hơn mức terminal output và OSC 7501.
   Issue #669 mô tả OMP có thể sử dụng OSC 7577 với --restore và session file khi OSC7577_TOKEN được thiết lập, nhưng đó là mô tả trong issue, chưa phải bằng chứng rằng OMP đang chạy trên máy của bạn đã bật và hoạt động với cơ chế đó.

GitHub

4.4. Gửi lệnh tự động chưa đủ an toàn
Core có terminal.send, terminal.wait, terminal.keys, terminal.interrupt. terminal.send nhận text, có thể kiểm tra status thông qua only_if, và trả về status, turn, started và wait result. Nhưng API không có client-provided idempotency key trong SendParams.

GitHub

GitHub

Đáng lo ngại hơn, issue herdr-core #656 được mở ngày 16/12/2026 ghi nhận một race condition: send --if idle có thể gửi nội dung vào một run khác của chương trình so với run mà orchestrator vừa kiểm tra. Tác giả mô tả reproduction trên macOS với hc 0.1.23; issue đang ở Backlog và chưa có branch hay PR được liên kết trên trang issue.

GitHub

Vì vậy, chỉ thực hiện chuỗi:
terminal.get
↓
check status == idle
↓
terminal.send

là chưa đủ để đảm bảo nội dung được gửi đúng vào cùng một agent process đã xác minh.

Đánh giá GAP: Critical đối với high autonomy

kz-suv cần có command ledger:
Command
├── command_id
├── terminal_address
├── expected_provider
├── expected_run_identity
├── payload_hash
├── submitted_at
├── delivery_state
└── execution_state

Các trạng thái nên bao gồm:
prepared
submitted
acknowledged
execution_observed
completed
failed
uncertain

Nếu kết nối mất trong lúc gửi, chuyển thành uncertain. Không gửi lại tự động chỉ vì client không nhận được response. Cần xác minh terminal/provider trước khi quyết định retry.

Đặc biệt, trong phiên bản Core có issue #656 chưa được xử lý, không thể tuyên bố rằng việc kiểm tra status trước send đã tạo thành một bảo đảm identity an toàn. Với tác vụ có tác động lớn, cần thêm approval gate hoặc provider-specific mechanism. 5. GAP về bảo mật và quyền điều khiển
Security documentation của herdr-core nói rõ Core chạy chương trình bằng quyền của tài khoản đang chạy Core. Nó không phải sandbox và không phải permission broker. Bất kỳ process nào có quyền kết nối API đều có thể chạy command, đọc/ghi file và điều khiển terminal với quyền tương ứng. Trên Unix, socket và state directory được tạo với permission 0700, nhưng Core không sửa permission của các thư mục đã tồn tại; cũng không có API password hoặc quyền riêng theo từng client.

GitHub

Điều này có tác động trực tiếp đến thiết kế:

- Không expose raw Core socket qua network cho client không đáng tin.
- Không cho provider agent tùy ý truy cập API điều khiển Core.
- Không coi trạng thái blocked là một security boundary.
- kz-suv cần có policy engine riêng, kể cả khi nó chạy cùng user với Herdr.
- Những hành động như terminal.kill, close pane/tab/space, thay đổi file hoặc gửi command phải có policy riêng.
  Nên chia quyền theo nhóm:
  Nhóm Mức tự động đề xuất
  Observe terminal/event/status Tự động
  Build context, phân tích tiến độ Tự động
  Read-only inspection Tự động
  Dispatch task đã qua policy Tự động khi identity và target được xác minh
  Retry khi execution outcome chưa rõ Không tự động
  Kill process, close workspace, ghi đè dữ liệu hoặc thay đổi cấu hình Cần approval
  Đây là giới hạn nên được đặt trong kz-suv, không nên kỳ vọng Core cung cấp quyền granular thay mình.

6. Kiến trúc tích hợp nên điều chỉnh
   Sau khi đối chiếu source, tôi đề xuất điều chỉnh ADR và chia thành các adapter rõ ràng.
   Chief of Staff / Workflow Engine

Task planning · DAG · dependencies · resource locks · recovery policy · approvals

Canonical State & Event Journal — SQLite

Workspace topology · Pane · Terminal · Process · Agent · Provider Session · Workflow Task

Core Adapter

JSON-RPC · events · terminal lifecycle · observe attach

Layout Adapter

herdr-app document · pane tree · machine mapping

Provider Adapters

Claude · Codex · OMP · capability discovery

App Control Adapter

herdr-app CLI · commands · optional Mod UI

Herdr App + herdr-core

App owns window/workspace/pane presentation; Core owns terminal/process runtime.

Quyết định kiến trúc đề xuất
Hạng mục Quyết định Lý do
Primary integration Core JSON-RPC qua hc connect hoặc Core socket Đây là API có OpenRPC và được App sử dụng. GitHub raw.githubusercontent.com
Workspace discovery Read-only doc.get document herdr-app App lưu topology trong document theo machine. GitHub GitHub
App UI control herdr-app commands / herdr-app do CLI cung cấp đường điều khiển App; không cần xây socket protocol của riêng App. GitHub GitHub
Event transport Core event subscription Có snapshot, sequence, heartbeat, missed và remote events. GitHub
Output Observer attach Core hỗ trợ read-only attach; không chiếm PTY. raw.githubusercontent.com
Terminal ownership Giữ nguyên Core Không tạo terminal manager cạnh tranh.
Provider state Adapter theo provider, không suy luận từ Core Core status phụ thuộc OSC 7501. GitHub
Recovery Tách terminal recovery và provider session recovery keep không tự đảm bảo resume agent session. GitHub GitHub
Persistence SQLite WAL của kz-suv Core event sequence và terminal records không thay thế workflow journal.
Send/retry Command ledger + verification + policy Không có idempotency key và có issue về race khi send --if. GitHub GitHub
Một lưu ý: herdr-app document là dữ liệu do App sở hữu, còn Core chỉ coi đó là JSON opaque. Vì thế adapter phải đọc theo version và schema tương ứng của App, giữ raw payload, xử lý field mới chưa biết và không tự doc.set để cập nhật workspace. Đây là integration contract yếu hơn OpenRPC của Core; cần coi nó là một adapter có version, không phải một schema độc lập được Core bảo đảm.

GitHub

GitHub

7. GAP Register và mức ưu tiên
   ID GAP Mức độ Hành động
   G-01 Chưa có Core adapter/handshake/version discovery P0 Dùng OpenRPC và capability negotiation.
   G-02 Chưa có workspace topology adapter P0 Đọc herdr-app doc theo từng machine, read-only.
   G-03 Event sequence reset, missed, doc event không replay P0 SQLite journal, snapshot reconciliation, connection epoch.
   G-04 Terminal identity không tương đương provider run identity P0 Tách Terminal/Process/ProviderSession.
   G-05 terminal.send thiếu idempotency và có race condition được báo cáo P0 Command ledger, verification, approval cho trường hợp không xác minh được.
   G-06 Core keep không bảo đảm provider session resume P0 Provider-specific resume adapter và test thực tế.
   G-07 Mod pane không được biểu diễn như terminal P1 Pane entity riêng, parser split tree.
   G-08 Output stream không phải transcript lossless P1 Gap marker, complete flag, context confidence.
   G-09 Agent status chỉ có khi provider phát OSC 7501 P1 Unknown state và provider adapter.
   G-10 Core API là quyền thực thi theo user, không có permission per client P0 Policy/approval gateway, bảo vệ local UDS.
   G-11 OMP TSP chưa được Core/App hỗ trợ native theo các issue hiện tại P2 Không phụ thuộc TSP; khảo sát mod/provider API riêng.
   G-12 Chưa xác minh binary và cấu hình Herdr thực tế của máy đích P0 Runtime discovery trước implementation.
8. Kế hoạch kiểm chứng trước khi code
   Tôi đề xuất chưa bắt đầu viết adapter dựa trên các giả định về local runtime. Trước tiên, cần lấy bằng chứng trực tiếp từ môi trường Herdr đang chạy.

Bước A — xác định đúng phiên bản
herdr-app --version
hc --version

Upstream source hiện tại có manifest herdr-app 0.1.21 và herdr-core 0.1.23; nhưng điều này không xác nhận binary trên máy đang dùng đúng các phiên bản đó.

GitHub

GitHub

Bước B — lấy API contract của Core
hc schema > /tmp/hc-openrpc.json

Đây là schema do Core sinh ra, không phải JSON schema tự viết hoặc copy từ một nguồn không cùng version.

GitHub

Bước C — lấy API contract của App
herdr-app commands > /tmp/herdr-app-commands.json

Lệnh này cho biết các command và argument hiện được App công bố. herdr-app ls và herdr-app status cần cửa sổ App đang chạy; chúng không thay thế Core API khi cửa sổ đã đóng.

GitHub

GitHub

Bước D — chụp trạng thái thực tế

Khi Herdr App đang mở:
herdr-app ls
herdr-app status
hc ls --json
hc machine ls

Mục tiêu là đối chiếu:

- Space/Tab/Pane nhìn thấy trong App.
- Terminal records của Core.
- Các terminal có OSC 7501 status.
- Parent/child agent.
- Các machine remote và machine offline.
- Pane không có terminal.
- Terminal không được gắn vào App workspace.
  Bước E — kiểm tra recovery không phá hủy

Dùng một terminal thử nghiệm riêng để kiểm tra:

- App window close/reopen có giữ Core process không.
- Core planned restart có tiếp nhận process cũ không.
- Core disconnect/reconnect có nhận restarted event và attach lại được không.
- Terminal có keep sau process loss thì có thành shell mới hay provider session resume.
- Với từng provider, xác minh session ID và nội dung hội thoại sau khi resume.
  Không thực hiện fault injection hoặc server.stop trên các terminal đang làm việc thật.

9. Kết luận và phạm vi GAP hiện tại
   Tôi đánh giá lại kiến trúc ban đầu như sau:
1. Không cần tự phát triển terminal/pane runtime. Herdr Core đã cung cấp API đủ tốt để quản lý terminal và quan sát event/output.
1. Cần một lớp App topology adapter. Core không hiểu workspace document; kz-suv phải kết hợp Core terminal data với App layout data.
1. Recovery là GAP lớn nhất. Việc terminal sống lại không chứng minh provider session hoặc workflow sống lại.
1. Autonomous dispatch chưa thể coi là an toàn tuyệt đối. Core hiện có issue về race condition khi gửi lệnh tới terminal; cần giới hạn tự động gửi/retry bằng identity verification và policy.
1. OMP cần adapter riêng. TSP native chưa được upstream hỗ trợ trong các issue hiện tại; không nên lấy khả năng render UI làm điều kiện để quản lý OMP session.
   Giới hạn của báo cáo: đây là GAP phân tích từ source/docs công khai của herdr-app và herdr-core trên nhánh master, không phải code review của repository kz-suv hay kiểm thử binary cài trên máy bạn. Tôi chưa có mã nguồn kz-suv hoặc output runtime để xác định GAP nào đã được bạn triển khai rồi. Các issue #653, #656, #669 và #2035 là issue đang được báo cáo/đề xuất trên upstream, không được diễn giải thành kết luận rằng mọi môi trường đều tái hiện lỗi.

Bước tiếp theo nên là kiểm chứng Bước A–D trên máy đang chạy Herdr, rồi đối chiếu với mã nguồn kz-suv để chuyển bảng trên thành Implementation GAP Register có file/module, bằng chứng, mức độ và tiêu chí nghiệm thu cụ thể.
