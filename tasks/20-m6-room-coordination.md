# KZ-20 — Task intake, logical rooms và multi-session coordination

- Trạng thái: implemented trong dedicated worktree `task/kz-20-room`; scoped tests pass, chưa live runtime-accepted.
- Milestone: M6.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §5.4; §8.3; companion §1–§9.
- Dependencies: [KZ-09](09-m2-canonical-identity.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-15](15-m4a-recovery-foundation.md)
- GAP liên quan: G17,G18,G19.
- Scenario liên quan: T27,T29,T30,T31,T33,T39.

## Phạm vi và công việc

Implement registered task/logical room và lifecycle created/active/suspended/blocked/completed/archived; attachment dimension riêng, no parked state. Một active coordinator mỗi task; observer/handover/room dependencies và cross-room logged communication. Conversation-only không bắt buộc room.

## Deliverables

Room/member/resource/dependency registry, explicit continuation/handover và ownership transfer.

## Acceptance

Zero sessions không mất task/grant/approval; room không sandbox, không tự tạo folder/pane/reviewer. Main-tab policy giữ nguyên trừ Human thay đổi optional layout.

## Evidence và authority gate

Candidate: branch `task/kz-20-room`, base `558999bf08c8206739fe8386c5d82e59850e03fb`, `/private/tmp/kz-suv-kz20-room`; author/integrating Lead: Main `t1tb`. Scope: durable trusted-local RoomRegistry with task intake, lifecycle, member attachment, coordinator transfer, dependency registry, communication ledger, continuation snapshot; ownership checks in the same writer transaction. No UI layout or provider startup automation. Existing global resource ownership and approval/policy ledgers remain authoritative; rooms are not a sandbox.

Source reviewed: plan §5.4/§8.3 and companion §1–§9, [coverage register](COVERAGE.md), verification policy. Independent read-only Peer `t1z1` initially found non-atomic handover, direct acquisition/reconciliation bypass, incomplete authority continuation and completion guard; after corrections, Peer re-review verdict: **no blocking findings** (static only, no independent checks). Lead technical acceptance is scoped to the checks below, not Human/live acceptance.

Checks on candidate after corrections: `npm run build` PASS; `npx vitest run test/rooms.test.ts test/ownership.test.ts test/resources.test.ts test/recovery.test.ts test/workflow-schema.test.ts test/policy.test.ts test/commands.test.ts test/durable-boundaries.test.ts test/omp.test.ts` PASS (9 files, 81 passed, 1 skipped). Scenarios covered locally: T27 conversation-only remains unregistered, T29 global ownership retained, T30/T31/T39 zero attachment/reopen/fencing, T33 no UI side effects, blocked/uncertain command retention, dependency and cross-room log. Limits: no live provider/Core session, no failure injection, no external publication or Human acceptance; fixture identities are not live binding evidence. Invalidate on schema, command/fence, grant, recovery or provider-session contract changes, or when runtime behavior contradicts these tests.
