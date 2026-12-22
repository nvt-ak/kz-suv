# KZ-17 — Claude provider bridge

- Trạng thái: **scoped OMP delivery acknowledged; Claude bridge chỉ có static evidence, chưa functional-accepted**. Human cho phép tối đa hai lần gửi KZ-17; một fresh-key send được OMP native acknowledgment và worker handback. Candidate Claude ở dedicated worktree còn cần independent Peer, Lead acceptance và provider runtime proof; không suy diễn registration/ack từ static transcript.
- Milestone: M5.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §8; §10.1–10.2; M5; companion §2.
- Dependencies: [KZ-03](03-m0-provider-discovery.md), [KZ-09](09-m2-canonical-identity.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md)
- GAP liên quan: G04,G07,G13,G20,G24.
- Scenario liên quan: T15,T22,T38.

## Phạm vi và công việc

### Scoped trial grant (2026-12-22)

Human chọn `scoped_live` cho production route và chỉ định: “Implement thử task 17-m5-claude-bridge.md luôn”, resource “kz-suv này luôn”, limits “2”. Diễn giải thận trọng: tối đa hai lần gửi cùng assignment KZ-17, không phải hai worker song song hoặc quyền cho tác vụ khác. Writer scope là `/private/tmp/kz-suv-kz17-claude` trên branch `task/kz-17-claude`, tạo từ `886e913`; Main chịu trách nhiệm tích hợp, không giao đệ quy. Không có quyền external publication, sửa hook toàn cục, restart dịch vụ hay đóng pane không sở hữu. Acceptance vẫn cần evidence Claude native riêng và independent Peer theo applicable requirements.

Authenticated provisioner đã giao đúng KZ-17 đến owned OMP pane `p821dad2b80c513241560c0bd410022b4` / terminal `t1yv` bằng fresh key `kz17-production-assignment-2`; isolated ledger ghi delivery `acknowledged`, attempt `resolved`, execution `unknown`. Worker hoàn thành handback, tạo `runtime/src/provider/claude.ts`, `runtime/test/claude.test.ts` và cập nhật task record trong `/private/tmp/kz-suv-kz17-claude`; báo typecheck PASS và 3 scoped tests PASS. Không có live Claude launch/hook/ack evidence. Daemon đã shutdown và đóng owned pane; giữ worktree và candidate để review/integrate. Ba diagnostic launches trước không gửi task, đã reconcile receipt/pane riêng. Không tự retry key cũ hay coi static source work là nghiệm thu Claude.

Implement Claude activation/attach, native identity, ack, execution/approval observation theo verified Claude contracts; structured usage/provenance với source semantics. Không sao chép assumption hooks/resume từ OMP.

## Deliverables

Claude bridge, versioned capability/evidence matrix và functional acceptance record.

## Acceptance

Không infer consent từ app name; provider approval observation khác Human authorization; limitations không đủ functional exit.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
