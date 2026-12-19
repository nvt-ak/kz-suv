# KZ-05 — Daemon lifecycle, configuration và supervision

- Trạng thái: **implemented — pending supervision validation / full-task acceptance** (chưa `done`). Lifecycle remediation đã tích hợp theo receipt direct-tasks-r1. Trial r2 được Human cấp quyền đã bootstrap gui-domain, initial readiness và graceful stop thành công; `kickstart` timeout, chưa chứng minh supervised restart/login. Direct crash/stale refusal/manual recovery PASS riêng, không thay thế launchd restart. ADR-013 Proposed/partially validated; G14 open. Core/SQLite/IPC và persistent service installation ngoài scope.
- Milestone: M1.
- Nguồn: [plan](../docs/plans/brief-orchestration.md) §7; §14.
- Dependencies: [KZ-04](04-m0-recovery-persistence-spec.md)
- GAP liên quan: G14.
- Scenario liên quan: Accountability scenarios trong §13 (xem COVERAGE.md); phải viết executable checks khi implement..

## Phạm vi và công việc

Thiết lập Node.js 24.15.0/TypeScript modular monolith theo selected persistence/setup decisions. Implement start/status/stop/config/logs và readiness; chọn supervision bằng ADR có evidence. Browser/provider window không sở hữu daemon lifecycle.

## Review progress

### Current implementation status

Runtime lifecycle/configuration/logging đã implement và tích hợp; scoped lifecycle remediation được Main technical acceptance. Checks gần nhất: typecheck/build PASS, 70/70 lifecycle-related tests PASS; independent Peer PASS chỉ đúng scope đã ghi bên dưới. Không còn implementation worker đang được giao scope này.

Phần còn mở là validation/acceptance supervision, không phải chưa implement lifecycle: supervised relaunch và actual login chưa có proof; ADR-013 vẫn Proposed/partially validated, G14 open. Read-only artifact review không cần grant mới; live trial mới vẫn ngoài grant đã dùng hết. Không đổi trạng thái thành `done` khi các gates này chưa đạt.


### Continuation 2026-12-19 — bounded gui trial r2

Human selected `bounded_gui_trial`: one bootstrap, at most three daemon executions, exact-owner crash/cleanup, no persistent service or login/reboot. Main `t1tb` performed the isolated trial; [full evidence, failed harness expectation and limits](../docs/discovery/kz05-supervision-r2.md). `gui/501` bootstrap exit 0, initial status ready, graceful stop exit 0. `launchctl kickstart` exceeded the 10-second command deadline; unloaded exact job exit 0, target absent exit 113. No retry or root/domain fallback.

After unload, Main reports direct CLI crash with verified PID/start time, stale status exit 4 without capabilities, stale start exit 5 without reclaim, offline generation-checked cleanup, direct manual start/status/stop exit 0. Peer corroborated retained stale-status/final recovery outputs; individual identity/signal/cleanup checks and stale-start exit 5 were not independently evidenced in retained files. Three ready PIDs appear in daemon logs; Main reports three executions total. Runtime code unchanged. Select KeepAlive=false/manual fail-closed recovery; reject throttled automatic refusal loops. Actual login and supervised relaunch remain unproven; **do not mark KZ-05 done or G14 closed**. No persistent LaunchAgent remains. Existing dist was used without a frozen source/dist equivalence check; operational evidence does not certify current source identity. Current source checks after documentation changes: `npm run typecheck` PASS; `npm run build` PASS; scoped Vitest `cleanup`, `continuation`, `fixr3`, `lifecycle` PASS **70/70**, four files, 2.49s. These do not retroactively identify the dist used in the live trial.

Independent Peer `t1v5` (`kz/room-peer`) reviewed assigned docs and retained artifacts, report `/tmp/kz05-r2-peer.md`: **FINDINGS, not PASS**. Main applied both requested documentation corrections: operator-reported checks distinguished from independently retained evidence; native crash-restart capability distinguished from selected KeepAlive=false/manual recovery. Independent Peer `t1v6` re-reviewed both corrections: `/tmp/kz05-r2-peer-final.md`, **PASS limited to the two documentation corrections**, not full-task acceptance. Main accepts that scoped documentation correction, not supervision completion. Full-task acceptance remains blocked; the approved one-bootstrap/three-execution trial is exhausted. Further live retry needs a new bounded grant after read-only diagnosis of kickstart timeout.

### Current-checkout integration — direct-tasks-r1

Main `t1t4` integrated the frozen c7 scoped remediation directly under Human's current-checkout exception, without implementation delegation. All 11 c7 manifest entries matched SHA-256 before transfer. Transferred cli/daemon/log-follow/directory-race/supervisor changes and cleanup/continuation regressions; preserved baseline state owner-generation predicate and unrelated work. Historical actual RED/GREEN and scoped independent Peer evidence remain in [cleanup handback](../docs/discovery/kz05-cleanup-fix.md) and [frozen review](../docs/discovery/kz05-frozen-peer.md).

After final runtime edit in current checkout: `npm run typecheck` PASS; `npm run build` PASS; `node node_modules/vitest/vitest.mjs run test/cleanup.test.ts test/continuation.test.ts test/fixr3.test.ts test/lifecycle.test.ts` **70/70 PASS, four files, 2.67s**. This includes heartbeat shutdown/cleanup ownership, all three generation mismatches plus matching control, log-follow byte boundaries and directory races. Late editor diagnostic about missing `DaemonHandle.stopped` preceded the daemon cutover; final TypeScript check PASS covers the completed candidate.

Scoped runtime integration technically accepted by Main; **full KZ-05 remains blocked on supervision runtime evidence**. No LaunchAgent trial, service loading, crash injection or live provider/Core control performed here. No claim that G14 is closed. KZ-06 persistence choice remains a separate dependent decision.

### Continuation 2026-12-18 — TDD remediation, chưa tích hợp

Human yêu cầu tiếp tục backlog, đánh giá TypeScript/Rust, best practices/clean code, không hardcode và TDD; cho sub-agents implementation/integration và independent Peer qua herdr-app, không recursive delegation. Main `t1t4` giữ accepting Lead; [grant/receipts](../docs/discovery/implementation-continuation-2026-12-18.md).

- Giữ TypeScript/Node theo runtime hiện có; chưa có measured native-performance requirement để biện minh rewrite Rust.
- Independent Peer `t1t6` phát hiện năm vấn đề; author mới `t1t9` sửa trong dedicated worktree `/private/tmp/kz-suv-kz05-runtime`, không sửa runtime ở checkout gốc. [TDD handback](../docs/discovery/kz05-continuation-fix.md): heartbeat failure completion/nonzero exit, log follow handoff/UTF-8, directory creation race giữ safety gates, direct daemon ownership exit codes, foreign-generation state withholding. Claim orphan của review được hiệu chỉnh bằng executed RED evidence trong handback; không coi inference ban đầu là runtime fact.
- Main chạy trên frozen c3 candidate: `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` PASS; build cùng compiler PASS; `node node_modules/vitest/vitest.mjs run test/continuation.test.ts test/fixr3.test.ts test/lifecycle.test.ts` PASS **63 tests / 3 files**, 2.43s. Không chạy lại config/redaction vì không thuộc changed behavior. Đây không phải supervision proof.
- Human advisory phát hiện ownership gap trong CLI-injected logger cleanup. c5 actual RED: gated sink-close resolving/rejecting đều cho contender acquire quá sớm. Fix chuyển rõ logger ownership cho daemon, await close trước release lock, giữ injected external logger mặc định thuộc caller. Main sau edit cuối chạy typecheck/build PASS và `cleanup.test.ts`, `continuation.test.ts`, `fixr3.test.ts`, `lifecycle.test.ts` **66/66 PASS**, 2.47s. Chứng minh giữ ownership trong cleanup interval, **không** chứng minh giữ lock đến OS process exit. [c5 handback](../docs/discovery/kz05-cleanup-fix.md).
- c7 sửa thêm foreign state ở nhánh spawned-child-exited/competing-held-lock. Actual RED: ba generation mismatch failures và matching control PASS; sau fix Main typecheck/build PASS, `cleanup.test.ts`, `continuation.test.ts`, `fixr3.test.ts`, `lifecycle.test.ts` **70/70 PASS**, 2.45s. Independent Peer `t1tc` c8 **PASS scoped five fixes + cleanup interval**; manifest hashes do author cung cấp, reviewer không tự hash. [Final Peer report](../docs/discovery/kz05-frozen-peer.md). Main `t1t4` chấp nhận technical evidence cho scoped remediation, không full-task acceptance. Candidate frozen trong worktree, chưa tích hợp/commit/push; supervision vẫn blocked.
- [Read-only diagnosis](../docs/discovery/kz05-supervision-diagnosis.md) hoàn tất theo Human chọn `diagnose`: trial dùng `user/501`, ADR mô tả `gui/$UID`. Sai khác domain được chứng minh; nguyên nhân exit 5 vẫn **chưa xác định**. Không lặp bootstrap, load service hoặc fault injection. KZ-06 chưa mở vì prerequisite còn blocked.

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

### Supervision validation-r1 — explicit Human grant

Human chọn `bounded_runtime_trial` trong form: cho phép Lead điều phối temporary LaunchAgent trong user domain, tài nguyên test riêng, kiểm tra start/crash restart/stop và cleanup đúng job; không service production hoặc RunAtLoad lâu dài, không logout/reboot. Login thực tế vẫn cần bằng chứng riêng.

Main launch interactive `t1t3` (`kz/room-lead`, thinking high), pane `p25f2d1552f301ecfc411387859eb77ba` dưới Main trong cùng tab. Assignment chỉ experiment/report; runtime candidate vẫn frozen, không source/docs edits hoặc delegation. Report: `/tmp/kz-suv-kz05-supervision-trial.md`; Main là accepting Lead. Stale-lock refusal được giữ nguyên; không automatic unlink/reclaim hoặc restart loop.

**Main disposition:** Chấp nhận `/tmp/kz-suv-kz05-supervision-trial.md` làm handback đầy đủ của bounded trial assignment; assignment đã hoàn tất, không phải supervision validation PASS hoặc full-task acceptance. Human xác nhận distinction này. Không authorize trial mới trước khi Main giải quyết bootstrap blocker và ghi rõ basis/route cho lần thử tiếp theo. ADR-013 giữ Proposed; G14 open. Exit 5 chưa xác định root cause.

**Trial disposition: BLOCKED, không phải PASS.** Temporary plist `plutil -lint` PASS; `launchctl bootstrap user/501` trả exit 5 (`Input/output error`), exact label `dev.kz-suv.kz05.trial.4439sG8r` absent (exit 113). Không daemon launch, vì vậy readiness/graceful stop/crash/restart chưa thực thi. Không root retry, đổi domain hoặc direct-daemon fallback. Nguyên nhân bootstrap chưa xác định; user domain đọc được không chứng minh có quyền bootstrap. ADR-013 giữ Proposed/design-only, G14 chưa đóng.

Main đọc full report và tự kiểm tra exact target absent exit 113, exact temporary plist/data directory đã không còn. Trial không signal PID hoặc delete stale lock; evidence workspace `/tmp/kz-suv-kz05-supervision.4439sG8r` được giữ. Report ghi frozen manifest và dist hashes unchanged trước/sau. Main screenshot sau trial hiển thị Human đã chuyển sang workspace JWCSR, không phải trial completion surface; không dùng screenshot đó làm proof và không đổi focus Human. Không có current worker completion/idle attestation từ surface này.

Design risk còn mở: `KeepAlive.SuccessfulExit=false` ngụ ý initial execution dù `RunAtLoad=false`; throttle không phải bounded retry count. [INFERENCE] Abrupt crash để stale lock có thể dẫn tới throttled refusal loop thay vì usable recovery; chưa quan sát runtime do bootstrap fail. Không khắc phục bằng auto-unlink. Cần giải quyết registration route và chọn manual fail-closed recovery hoặc ownership protocol đủ an toàn trước production enablement. Login/reboot vẫn ngoài trial; full-task acceptance/integration chưa thực hiện. Procedural gap: trial author thừa nhận thiếu acknowledgment trước initial read-only calls; report không phải independent acceptance.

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
