# KZ-24 — Dashboard với available read models

- Trạng thái: implemented candidate r1; scoped build/tests và isolated actual-browser checks PASS; chưa independent Peer/Lead hoặc Human acceptance.
- Milestone: M7.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) ADR-012; M7.
- Dependencies: [KZ-22](22-m7-backup-restore.md), [KZ-23](23-m7-web-gateway.md)
- GAP liên quan: G08,G14.
- Scenario liên quan: ADR-012/M7 actual-browser checks; T23 output metadata hiển thị đúng khi được sử dụng.

## Phạm vi và công việc

Implement Overview, Task detail, topology và Decisions/approvals trên read models M0–M6 đã sẵn sàng; timeline/artifacts/freshness/orphans/uncertainty hiện rõ. M8 accounting/audit chưa có projection phải ghi unavailable, không mock data hoặc 0.

## Deliverables

Actual localhost surfaces và actual-browser verification evidence; backup/restore/long-lived operations evidence liên quan.

## Acceptance

M7 không claim final dashboard complete; UI không auto-create room layout hoặc bypass authority/uncertain gates.

## Candidate evidence — r1 (2026-12-22)

- Candidate: `master` base `8924970f190aa4882ff893ed7ee06700d1ecd033`, Main-checkout exception in verification policy; một writer cho KZ-24. `runtime/src/web/dashboard.*`, authenticated static routes trong gateway, expanded read-only journal projection, scoped gateway test.
- `cd runtime && npm run build` PASS; `npx vitest run test/web-gateway.test.ts test/workflow-engine.test.ts` PASS (2 files, 8 tests). Test xác nhận static HTML/JS/CSS, CSP, unauthenticated snapshot 401, authenticated projection, M8 unavailable và freshness unknown.
- Actual Chromium (`channel=chromium`) against isolated loopback `127.0.0.1:48139` and disposable SQLite/operator credential: login, Overview, Task detail, topology, Decisions/approvals, unavailable accounting, logout PASS; không có page exception. Screenshots: `/tmp/kz24-login.png`, `/tmp/kz24-overview.png`. Browser check dùng empty DB; không chứng minh populated production read models hoặc live Herdr connection.
- Dashboard chỉ read-only; policy approvals vẫn phải dùng policy gate của KZ-23, UI không gửi mutation hoặc auto-create room. Contract revisions, declared artifacts, members, dependencies, progress/acceptance, gap và mapping history hiển thị nếu đã được journal ghi. Topology/freshness giữ partial/unknown; accounting/audit/provenance chưa có projection giữ unavailable; chưa có task-attributed complete output capture hoặc orphan terminal inventory, không suy diễn absence từ empty data. Per-list projections capped, `truncated` báo cap; không khẳng định complete dashboard M7/M8.
- KZ-22 backup evidence là scoped isolated tests và excludes artifacts; không chạy restore/fault injection hoặc long-lived service trên live owner. KZ-22 Peer requests changes; KZ-23 chưa independent review. Task này không được technical/Human accepted thay cho các prerequisite.
- Herdr-app local discovery cho space `kz-suv` chỉ thấy Main `t1tb`/`pfd1f88cf53c2f8b9cfda15769c51812b`; không có related Peer review session/pane để kết thúc. `HERDR_ENV` rỗng nên không sử dụng Herdr CLI. Không đóng unrelated pane. Independent Peer review và named accepting Lead vẫn pending.
- Invalidation: thay đổi code, schemas, gateway transport/auth, dependency revisions, actual browser/profile, provider/Core topology hoặc authority evidence phải kiểm tra lại phần liên quan. Isolated empty-db check không chứng minh backup restore/long-lived operation hay T23 populated output metadata.

## Correction — 2026-12-28

Việc receipt cũ nhắc `HERDR_ENV` chỉ liên quan CLI `herdr` riêng biệt, không phải prerequisite của `herdr-app` hay workflow SLP. Giữ nguyên phạm vi discovery App đã ghi trong receipt; correction này không bổ sung quan sát live, target binding hoặc independent review mới.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
