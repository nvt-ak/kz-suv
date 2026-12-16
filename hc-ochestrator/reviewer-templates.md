# Reviewer startup templates cho herdr-app

## Phạm vi và trạng thái

Ba file trong `reviewer-templates/` lưu chỉ dẫn khởi động reviewer theo skill.
Đây là bản nguồn trong repository, **không phải schema hoặc API template đã được
xác minh của `herdr-app`**. Chỉ dùng file qua cơ chế loading/delivery mà installed
application hỗ trợ và đã được kiểm chứng; không giả định application tự quét thư
mục này hoặc hiển thị chúng trong launcher.

Các symlink đã được Human cho phép ở lần cài đặt trước vẫn được giữ nguyên;
chúng không chứng minh application resolve template hoặc launch được reviewer.
Lần sửa policy này không đổi cấu hình ngoài repository, không tạo pane hoặc
khởi chạy reviewer, không sửa skill tại `~/.agents/skills/`.

| File nguồn | Skill gốc | Chế độ |
| --- | --- | --- |
| `reviewer-templates/kz-admin-reviewer.md` | `~/.agents/skills/kz-admin-review/SKILL.md` | MR React admin; cần MR URL hoặc project/IID |
| `reviewer-templates/kz-api-reviewer.md` | `~/.agents/skills/kz-api-review/SKILL.md` | MR API hoặc local diff có comparison rõ ràng |
| `reviewer-templates/kz-web-reviewer.md` | `~/.agents/skills/kz-web-review/SKILL.md` | MR Next.js, local diff hoặc scoped audit |

Các file là adapter mỏng: yêu cầu agent đọc skill gốc và references hiện hành,
không sao chép checklist hay tạo workflow review thứ hai. Thay đổi tên/path/mode
của skill cần cập nhật adapter. Khi cần tái hiện một lần review, ghi nhận revision
hoặc fingerprint của skill/references đã đọc; template không tự ghim chúng.

## Ba lớp trách nhiệm

- **Startup template:** chỉ dẫn vai trò lặp lại được, ví dụ reviewer API.
- **Skill:** quy trình chuyên môn, checklist, evidence gates và report contract.
- **Task brief:** MR/snapshot, scope, nguồn quyền hạn, coordinator, resource bound
  và nơi nhận báo cáo; dùng envelope ở [templates.md](templates.md).

Tạo file hoặc symlink không launch reviewer, không cài/import skill tự động,
không cấp quyền và không chứng minh tính độc lập. Provider phải đọc được skill
và references trên máy thực thi, có MCP phù hợp; thiếu gì báo đúng gap và chặn
kết luận phụ thuộc, không giả vờ đã có dữ liệu.

Reviewer không được là tác giả candidate khi cần independent review. Peer đưa ra
nhận định độc lập; Lead chịu trách nhiệm acceptance; Human quyết định publication.
Supervisor không thay independent Peer. Technical APPROVE không phải quyền đăng.

## Nội dung file và giới hạn loading

Các file hiện có header metadata `description` và `command`, rồi body Markdown:

```markdown
---
description: Independent read-only API review using kz-api-review.
command: omp
---
Instructions asking the agent to read the skill and interpret the task brief.
```

`command: omp` chỉ ghi nhận provider entry point, không phải lệnh gọi API của
application, cấu hình model/effort đã đủ điều kiện launch hoặc bằng chứng status
integration. Giữ permission prompts; không thêm cờ bypass. Chọn provider/model và
supported effort theo [model-routing-and-context.md](model-routing-and-context.md).

Không giả định application hiểu header, tự ghép task vào body, nội suy biến,
resolve file theo tên hoặc tự cài status reporting. Xác minh semantics loading,
readiness và delivery trước khi dùng. `$HOME` trong body là yêu cầu agent resolve
skill path trên máy chạy, không phải cam kết shell sẽ nội suy prompt.

Các symlink hiện có dùng đường dẫn tuyệt đối tới bản nguồn: move/xóa repository
có thể làm link hỏng. Không sửa hoặc cài lại cấu hình ngoài repository khi chưa
có authorization tương ứng. File hướng dẫn này không phải startup template.

## Luồng sử dụng duy nhất: herdr-app layout-first

1. Theo [agent-lifecycle.md](agent-lifecycle.md), đọc local `herdr-app --help` và
   `herdr-app commands`. Local discovery không cần environment marker hay skill
   integration cũ và không cấp quyền query session.
2. Trước `ls`/`status`, xác định đúng machine/session và authorized inspection
   scope từ caller context hoặc Human designation. Trong scope đó, match caller
   terminal với đúng window, space/tab và pane qua read-only evidence. Terminal
   address chỉ là candidate, không phải pane ID; unresolved mapping chặn mutation.
3. Xác minh riêng từng operation cần dùng: layout, launch vào existing pane,
   provider/model/effort, skill access, MCP, readiness, prompt delivery và reporting.
   Window-control support không chứng minh agent-lifecycle hoặc template support.
4. Chuẩn bị và kiểm tra toàn bộ layout trước khi launch reviewer được Human cho
   phép. Một startup file không phải quyền launch hay recursive delegation.
5. Chỉ dùng loading/delivery API của application đã được xác minh. Nếu thiếu,
   báo operation bị chặn và xin Human chọn hướng; không chuyển CLI/runtime,
   không tự giả lập template injection hoặc nhận phần implementation bị chặn.
6. Sau launch đúng route, xác minh readiness bằng lifecycle evidence và terminal
   output được hỗ trợ trước khi gửi bounded brief. Startup approval, timeout hoặc
   unknown state không phải ready. Nếu API đã được xác minh tự giao brief, kiểm
   tra readiness và delivery result của lần gọi đó, không gửi lại. Cả hai nhánh
   đều chờ acknowledgment về identity, scope và brief revision; delivery không
   phải acceptance. Dùng report route đã xác minh; nếu chưa giao được báo cáo,
   giữ nguyên trong terminal và ghi rõ chưa delivered.

## Brief mẫu

```text
Task/revision: <id / revision>
Actual sender and Human authority provenance: <source>
Mode: <MR / explicit local diff / scoped audit, if supported>
Repository and candidate: <absolute cwd; base/head/target/diff or dirty snapshot>
MR or local scope: <URL or explicit comparison; paths/screens/routes>
Spec/prototype revision: <paths / unavailable with reason>
Writer / independent Peer / accepting Lead / Supervisor: <actual identities or standalone>
Machine/session and caller terminal-to-pane evidence: <verified mapping>
Provider/model/effort and loading/delivery evidence: <verified record>
Read-only boundaries and external actions: <no source/data writes; publication gated>
Acceptance, time/resource bound and stop conditions: <bounded scope>
Report destination and handback protocol: <verified conversation/Lead route>
```

Không gửi nguyên placeholders hay tự dựng ID/quyền Human. Admin không có local
mode chỉ vì API/web có. Web reviewer giữ read-only; optional-fix step là
NOT_APPLICABLE. Muốn fix, mở implementation assignment được cho phép riêng,
áp dụng dedicated worktree và independent review.

## Báo cáo và publication

Reviewer trả đầy đủ report contract của skill: pins, execution ledger, coverage
và gaps, findings/evidence, exact proposed inline bodies khi có MR, commands và
results thực chạy, bất đồng và next owner. Báo cáo ở conversation/Lead route,
không đăng overview GitLab. Missing evidence không thành PASS; không có quota lỗi.

Publication dừng ở `WAITING_HUMAN`. Chỉ sau khi Human duyệt identified findings và
exact bodies của report đã giao cho đúng MR/snapshot mới dùng GitLab MCP đăng
positional inline, recheck freshness/dedup/anchors và xác minh receipt từng item.
Không fallback sang summary/general/file comments. Prompt không enforce read-only
ở mức OS/tool; vẫn cần runtime permissions và quan sát external writes.

## Nguồn và mức xác minh

- [Application identity/control contract](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/SKILL.md)
- [Local catalog before socket connection](https://github.com/herdrdev/herdr-app/blob/3b155aa71d8945d8fc3c5fbeb2be9ac711ce7885/src/control.rs)
- [Capability and identity records](runtime-compatibility.md)

Static validation chỉ kiểm tra format, references và adapter invariants; không
chứng minh model nhớ đủ checklist, MCP hoạt động, delivery thành công hoặc live
reviewer tuân thủ gates. Scenario validation của skill là lớp kiểm tra riêng;
không được thay bằng việc file tồn tại hay symlink resolve thành công.
