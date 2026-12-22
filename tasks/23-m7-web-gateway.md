# KZ-23 — Authenticated loopback web gateway và live read contract

- Trạng thái: implemented candidate r2; scoped checks PASS; chưa independent review hoặc runtime/Human acceptance.
- Milestone: M7.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) ADR-012; §7; §14.
- Dependencies: [KZ-08](08-m1-local-ipc.md), [KZ-10](10-m2-herdr-observation.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md)
- GAP liên quan: G10,G14.
- Scenario liên quan: T23,T24,T32.

## Phạm vi và công việc

Chọn framework/port/auth/transport qua contract decision không tự coi đã chốt. Implement loopback HTTP endpoint riêng browser không kết nối UDS; session/Host/Origin/CSRF, no credentials URL/log. Snapshot version/cursor + bounded live updates/replay hoặc snapshot on expired cursor.

## Deliverables

Authenticated web API, read projections và policy-controlled mutations; browser không raw Core socket/provider credentials.

## Acceptance

Browser close không stop daemon; disconnected stream stale/unknown; unauthorized mutation bị từ chối; approval bind authenticated authorized actor/action/scope/revision.

## Candidate evidence — r2 (2026-12-22)

- Kế thừa r1, sửa startup sau crash: `web.json` được ghi qua file tạm private rồi atomic rename dưới single-owner daemon lock; stale address không chặn restart. `close()` bỏ qua `ENOENT` nếu address đã bị xóa. Test mới pre-create stale address, kiểm tra gateway thực sự lắng nghe tại port mới, rồi xóa address trước close. Các giới hạn acceptance/review của r1 vẫn áp dụng.
- Checks sau edit: `npm run typecheck` PASS; `npx vitest run test/web-gateway.test.ts test/lifecycle.test.ts` PASS (2 files, 40 tests). Không thử crash/kill daemon thực; test bounded mô phỏng stale file và ENOENT.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` tại base `71df5bd`; Main checkout exception trong verification policy; một writer cho gateway. Contract decision: Node 24 built-in HTTP, ephemeral `127.0.0.1` port công bố bằng file private `runtime/web.json`; session in-memory 30 phút từ private policy operator credential khác IPC token; cookie HttpOnly/SameSite=Strict, exact Host/Origin và CSRF cho POST; không credentials qua URL hoặc logs. Chưa có bằng chứng operator principal chính là Human: policy grant issuer vẫn phải match và approval không được suy ra từ login.
- Read: bounded snapshot v1 (tasks, rooms, topology, decisions; tối đa 256 dòng mỗi nhóm, explicit truncation), event cursor replay tối đa 128 sequence; expired/future cursor → `SNAPSHOT_REQUIRED`; updates kèm fresh projection, disconnect/coverage `unknown`, M8 usage/quality `unavailable`. Không expose raw event payload, UDS hoặc provider credential. Snapshot version chỉ là protocol version, không thay durable version cho mọi mutation ngoài journal; browser phải refresh sau reconnect.
- Mutation chỉ expose approval qua `Policy.recordApproval` (issuer, grant scope/revision và validity được policy kiểm tra); không expose dispatch/control vì không có bằng chứng verified target và ledger route qua browser. Authenticated operator khác issuer bị từ chối; chưa chứng minh end-to-end Human authentication, do đó không claim Human-approval acceptance.
- Checks: `npm run typecheck` PASS; `npx vitest run test/web-gateway.test.ts test/ipc.test.ts test/lifecycle.test.ts test/policy.test.ts` PASS (4 files, 55 tests). Test gồm missing session, forged Origin, CSRF, unauthorized approval, invalid cursor, logout. Chưa actual-browser test, sustained stream/backpressure, real Human authentication, restore/fault injection, independent Peer hoặc named accepting Lead. Invalidate khi đổi policy schema/credential, journal projections, daemon lifecycle, Node HTTP semantics hoặc plan contract.
- Herdr peer pane/session: kiểm tra bằng project-selected `herdr-app` và `$HC_TERMINAL_ID=t1tb` (terminal-address candidate); `herdr-app ls` bind terminal vào pane `pfd1f88cf53c2f8b9cfda15769c51812b` trong tab `tb00ab18d65aefcc7bb14a00e7e2d5700e`, space `spbef83ee5a7a509bc6e75f9f6d76cdbd8`. Tab của Main chỉ có terminal này, không có peer-review pane/session KZ-23 để kết thúc hoặc đóng. Không đóng pane không thuộc verified ownership; independent review của candidate r1 vẫn chưa được thực hiện. Binding này là observation tại thời điểm kiểm tra, không phải quyền quản lý các space khác.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
