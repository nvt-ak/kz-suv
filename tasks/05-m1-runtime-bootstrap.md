# KZ-05 — Daemon lifecycle, configuration và supervision

- Trạng thái: in_progress; fix-r3 author `t1t0` (`kz/room-lead`) đã FROZEN/QUIESCENT. Main `t1pk` xác minh đúng frozen manifest và chạy typecheck/build/64 tests PASS; independent Peer `t1t2` (`kz/room-peer`) trả PASS bằng static review. Lifecycle remediation đã có bằng chứng mới; chưa full-task technical acceptance/tích hợp. Supervision ADR vẫn Proposed/design-only, chưa runtime validation; Core/SQLite/IPC và service installation ngoài scope.
- Milestone: M1.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §7; §14.
- Dependencies: [KZ-04](04-m0-recovery-persistence-spec.md)
- GAP liên quan: G14.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Thiết lập Node.js 24.15.0/TypeScript modular monolith theo selected persistence/setup decisions. Implement start/status/stop/config/logs và readiness; chọn supervision bằng ADR có evidence. Browser/provider window không sở hữu daemon lifecycle.

## Review progress

### Continuation receipt — fix-r3 frozen candidate

- Human provenance: yêu cầu tiếp tục KZ-05 đang do fix-r3 Lead xử lý. Main tiếp tục coordination/review, không giành implementation ownership hoặc sửa runtime. Author `t1t0` và outgoing author `t1ss` không được giao thêm code edits.
- Live binding: caller Main `t1pk`, space `sp63b61ed80e411fb00264837c38c976a0`, Main pane `pf5391539046bb894b4168d33f74d9842`; fix-r3 `t1t0` tại pane `pb6395406194ae34263f37122e6e1ddf1`, observed idle. Reviewer mới `t1t2`, pane `p3a1fc891b541a55528ec6e3e67e8af9b`, split cạnh Main trong cùng tab bằng `herdr-app`, interactive OMP, selected `kz/room-peer`, thinking high, tools read/write (write chỉ report). Không dùng native subagent/Core control route.
- Candidate: `/tmp/kz-suv-kz05-runtime`, branch `task/kz-05-runtime`, base/HEAD `7279d6d258503c33448d39fc0b236389c74bcf10`, status `?? runtime/`. Main tạo `/tmp/kz-suv-kz05-main-fixr3.manifest` theo canonical recipe và `cmp` khớp `/tmp/kz-suv-kz05-fixr3.manifest`: SHA256 `52d1d5debbea3f14d88ee28e4b272705c1ee5ee9715faafd3cb0132c3842e103`, 26 files, loại node_modules/dist. Không có runtime source edits trong continuation này.
- Author handback: `/tmp/kz-suv-kz05-fixr3-handback.md`, frozen, không implementation/check jobs còn chạy theo declaration của author.
- Main execution, Node `v24.15.0`: `npm run typecheck` PASS; `npm run build` PASS; `npx vitest run test/config.test.ts test/lifecycle.test.ts test/redact.test.ts test/fixr3.test.ts` PASS, 4 files/64 tests (6 config, 38 lifecycle, 11 redaction, 9 fix-r3). Vitest duration 2.52s. Npm warnings về existing python/scope/registry config không làm fail checks; không sửa shared config.
- Edge evidence thực thi gồm shutdown trong startup flush, startup persistence failure cleanup, shared shutdown completion, replacement-generation retention, logger sink failure, config-only dataDir và relative log path; lifecycle suite bao gồm ownership/readiness mismatch, identity unavailable, stale-lock refusal, concurrent-start, existing permissions/symlink refusal và CLI start/status/stop/logs.
- Independent report: `/tmp/kz-suv-kz05-fixr3-peer-review.md`, verdict PASS, static-only; surface hiển thị acknowledgment sender/task/scope/revision và `REVIEW_DONE`. Không tính Main checks là Peer execution. Acknowledgment xuất hiện ở final surface, không có bằng chứng đã acknowledge trước substantive work như brief yêu cầu. Report có line references lệch (ví dụ daemon `168-202` trong file chỉ 182 dòng); không dùng các line citations đó làm acceptance evidence. Main đọc actual source riêng; Peer PASS không tự động certify toàn bộ task.
- Main assessment: startup/shutdown fencing và memoized cleanup có trong `runtime/src/daemon.ts`; lock/state cleanup kiểm tra generation; config/log path dùng resolved context; sink failure có failure channel; acquisition không reclaim stale lock. Generation check-before-unlink không phải atomic compare-and-delete trước arbitrary same-user replacement; safe boundary chỉ cooperating owners, không mở rộng claim thành hostile/manual replacement safety.
- Pending: ADR-013 vẫn Proposed/design-only và chưa có startup/login/crash-recovery runtime evidence. Peer claim “meets all technical contracts” rộng hơn evidence này. Full-task acceptance, supervision decision validation và integration chưa hoàn tất; không install service, commit, merge, publish hay Human acceptance. Candidate/worktree và reviewer pane được giữ nguyên; không cleanup owned resources khi chưa có grant riêng.

### Historical review progress (superseded by receipt above)

Main source review yêu cầu author sửa ba findings trước acceptance: (1) status có thể trả ready/capabilities từ state không khớp lock owner; (2) identity lookup thất bại bị coi là process gone, có thể reclaim live owner's lock; (3) existing runtime/data directory permissions và symlinks chưa được kiểm tra. Author `t1ss` giữ quyền sửa duy nhất, cần regressions và checks sau lần sửa cuối; 33 tests PASS trước đó không xác minh các sửa mới.

Independent Peer riêng đã launch `t1sz`, tab `KZ-05 Peer review`, model selector `kz/room-peer-lite`, read-only candidate; report path `/tmp/kz-suv-kz05-review.md`. Source review và remediation đang chạy, chưa Peer acceptance hoặc integration.

Human bổ sung acceptance gate: concurrent stale-lock cleanup không được unlink lock của owner mới giữa check và unlink. Main đã giao author vô hiệu hóa in-band stale reclaim trong bootstrap trừ khi cleanup và acquisition dùng cùng primitive serialization có proof; cập nhật callers/docs/assertions, kiểm tra concurrency sau lần sửa cuối. Independent Peer đã được thông báo gate này; ACK review-r1 đã quan sát trên surface, chưa có kết luận review.

Independent review đang bị chặn tại Human approval `Allow tool: bash` cho read-only grep/export/permission inspection trong candidate (screenshot `/tmp/kz-suv-review-result-state.png`). Reviewer đã phát hiện trạng thái giữa chừng: supervisor bỏ stale reclaim nhưng docs/tests còn nhắc route cũ; chưa coi đây là residual cuối vì author vẫn đang sửa. Không nghiệm thu hoặc tích hợp cho đến author handback, checks và review candidate cuối. Main chưa approve thay Human.

## Corrected candidate verification — fix-r1

Author handback: `/tmp/kz-suv-kz05-author-handback.md`; candidate tại `/tmp/kz-suv-kz05-runtime/runtime`. Sau handback Main chạy `npm run typecheck` PASS và `npm test` PASS (build + 3 files, 50 tests, 2.11s test duration). Đây là verification candidate sửa bốn blocker, thay cho 33 tests cũ; chưa technical acceptance/integration. Peer đã tiếp tục đọc candidate cuối trên surface, approval blocker trước không còn chặn tiến trình quan sát được; report cuối vẫn pending.

## Pinned candidate và fix-r2 gate

Main đã chạy `npm run typecheck`, `npm run build`, `npm test`: PASS, 3 files / 52 tests (2.01s). Manifest `/tmp/kz05-candidate-before.sha256` gồm src/test/docs và package.json/package-lock.json/tsconfig.json có SHA256 `78a516ee86e1068e041f2b399f17acad866ee056357dfed547c2bd1467ecd5b8`; before/after `cmp` không có khác biệt. Kết quả 33/50 tests không phải evidence cuối của snapshot này.

Snapshot 52 tests chưa được acceptance: Human chỉ ra start readiness trong supervisor chưa đối chiếu current lock/bootId, dù status đã có gate. Main giao author `t1ss` fix-r2: dùng chung state-owner admissibility, regressions live child với missing/mismatched lock và boot generation; handback xong phải freeze. Peer `t1sz` được yêu cầu chốt baseline report trước, review delta sau handback mới, không tiếp tục review moving target.

Root-cause analysis đã báo Human: acceptance invariants đến muộn; lỗi ownership fix chưa phủ mọi readiness caller; thiếu frozen candidate khiến checks 50 tests lệch handback 52; bounded review không được khép thành verdict; progress records bị cũ. Không có comparison evidence để quy lỗi model. Corrective gates: một writer, snapshot hash, checks và Peer trên cùng snapshot, findings batch có scope rõ, không tích hợp khi còn blocker.

## Workflow correction và model escalation

Human yêu cầu sửa quy trình để giảm vòng lặp/token lãng phí và cho phép đổi implementer/reviewer từ `kz/room-peer-lite` sang `kz/room-peer`, hoặc `kz/room-lead` khi task khó. Quy tắc nằm tại `hc-ochestrator/model-routing-and-context.md`; KZ-05 cần đánh giá escalation vì lỗi readiness/ownership xuất hiện ở nhiều caller. Đây là quyền chọn route mới, không phải bằng chứng đã launch/thay worker. Trước replacement phải quiesce author cũ, chốt candidate/handback và giữ independent review; không chạy song song hai writer. Không quy kết lỗi model hoặc hứa giảm token khi chưa có measurements.

## Successor assignment — fix-r3

Author `t1ss` đã handback fix-r2 và tuyên bố FROZEN/QUIESCENT tại `/tmp/kz-suv-kz05-author-handback.md`; báo 55 tests PASS là worker claim, chưa Main verification. Peer `t1sz` trả partial report `/tmp/kz-suv-kz05-review.md`, NOT PASS, baseline moving-target limitation; assignment exploration đã bị suspend. Report giữ findings A–E về shutdown/start race, release ownership, log path, config dataDir và sink errors để xác minh trên source mới.

Main chuyển sole runtime writer sang successor terminal `t1t0`, tab `KZ-05 fix-r3 Lead`, worktree cũ, selector `kz/room-lead` (catalog có exact selector). Lý do: lifecycle/ownership xuyên nhiều paths và nhiều vòng sửa; không có claim backend attestation/token savings. Launch trả terminal/tab, chưa ACK. Scope: xác minh và sửa confirmed root causes từ report, preserve prior fixes, handback `/tmp/kz-suv-kz05-fixr3-handback.md` rồi freeze. Manual checkpoint 15 phút, không phải enforced timeout. Reviewer successor độc lập sẽ review snapshot sau freeze; không còn hai writer được phép cùng scope.

## Deliverables

Runtime entrypoints, validated configuration, structured redacted logs và lifecycle operations; manifest/checks khi implementation được phép.

## Acceptance

Started khác ready; không chạy hai dispatch owners; chỉ stop owned resources có authority, không restart Herdr shared runtime.

## Evidence và authority gate

Đọc nguyên source sections và [coverage register](COVERAGE.md) trước khi implement; bullet task không thay thế contract nguồn. Ghi candidate/version, checks thực chạy, result, coverage/limits và invalidation conditions. Code changes chỉ trong dedicated verified task worktree theo [verification policy](../hc-ochestrator/verification-and-safety.md); một accountable writer mỗi scope. Review obligation lấy từ applicable requirements; giữ independent Peer và named accepting Lead khi yêu cầu, không tạo vai để lấp chỗ. Task này không phải grant launch/control/fault injection/external publication; thiếu authority chỉ chặn dependent actions. Không chọn route/provider capability chưa có evidence hoặc làm mock/stub để vượt acceptance.
