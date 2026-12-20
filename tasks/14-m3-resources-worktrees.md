# KZ-14 — Resource registry và verified execution workspaces

- Trạng thái: **done, scoped**. Main `t1tb` chấp nhận và tích hợp resource registry/workspace cục bộ sau khi Peer độc lập `t1vr` xác nhận hai blocker đã được sửa. Chưa xác nhận live runtime.
- Milestone: M3/M6.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.4; §9; companion §3–§6; verification-and-safety.md.
- Dependencies: [KZ-07](07-m1-daemon-ownership.md), [KZ-09](09-m2-canonical-identity.md), [KZ-13](13-m3-policy-stop-revocation.md)
- GAP liên quan: G11,G17.
- Scenario liên quan: T12,T19.

## Phạm vi và công việc

Implement global resource registry gồm worktree, port/db/service/cache/external scope. Code-changing assignments có dedicated verified task worktree; read-only pin candidate; docs không bắt buộc worktree. Không đổi cwd Human, stash/reset hoặc reuse occupied writer.

## Deliverables

Ownership/preparation/handover APIs và execution workspace allocation; one accountable writer mỗi changing scope.

## Acceptance

Khác file không đủ shared writable checkout; lease expiry không proof stopped; same repo khác isolated resources không bị lock toàn repo vô cớ; cleanup cần grant riêng.

## Evidence và authority gate

Runtime contract: [Resource registry và workspaces](../runtime/docs/resource-workspaces.md). Author: room-lead `t1vp`; correction/integration: Main `t1tb`. `integration-r2` dựa trên `ffb15b7`; patch SHA-256 `693afad2ad02a5279fcee211b8c3550190459cf132e2c0c617ba61bdbe242491`. Peer `t1vq` chặn `integration-r1` vì first dispatch có thể bỏ qua preparation và code dispatch có thể dùng read lease. Peer `t1vr` xác nhận cả hai đã đóng trong `integration-r2` (`/tmp/kz14-peer-integration-r2.md`).

Trên checkout đích sau tích hợp: TypeScript build và 55 tests qua 7 file (`resources`, `migration-backup`, `ownership`, `policy`, `commands`, `durable-boundaries`, `ipc`) PASS. Bao phủ T12/T19, handover, pin candidate và dispatch gate. Không chạy provider/Core live, external target hay fault injection; read grant không sandbox worker. Cần xác minh lại khi đổi candidate, dependencies, ownership/handover, workspace pin hoặc grant/dispatch contract.

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
