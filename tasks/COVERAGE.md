# Coverage register — nguồn → implementation owners

Baseline: `docs/plans/brief-orchestration.md` tại thời điểm decomposition. Đây là mapping trách nhiệm, không phải evidence completion. Source rows dưới đây được trích nguyên văn để không rút gọn acceptance. KZ-31 sở hữu acceptance register, không thay implementation owners. Khi plan đổi, phải reconcile register và dependent tasks; không tự coi snapshot này thắng nguồn mới.

## Toàn bộ sections của plan

| Source | Owners |
| --- | --- |
| §1 và mọi subsections | [KZ-01](01-m0-authority-contracts.md), [KZ-02](02-m0-herdr-discovery.md), [KZ-03](03-m0-provider-discovery.md), [KZ-31](31-cross-cutting-acceptance.md) |
| §2 và mọi subsections | [KZ-01](01-m0-authority-contracts.md), [KZ-31](31-cross-cutting-acceptance.md) |
| §3 và mọi subsections | [KZ-02](02-m0-herdr-discovery.md), [KZ-09](09-m2-canonical-identity.md), [KZ-10](10-m2-herdr-observation.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-23](23-m7-web-gateway.md) |
| §4 và mọi subsections | [KZ-01](01-m0-authority-contracts.md), [KZ-02](02-m0-herdr-discovery.md), [KZ-03](03-m0-provider-discovery.md), [KZ-04](04-m0-recovery-persistence-spec.md) |
| §5 và mọi subsections | [KZ-09](09-m2-canonical-identity.md), [KZ-10](10-m2-herdr-observation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-20](20-m6-room-coordination.md) |
| §6 và mọi subsections | [KZ-06](06-m1-sqlite-journal.md), [KZ-10](10-m2-herdr-observation.md), [KZ-11](11-m2-output-capture.md), [KZ-22](22-m7-backup-restore.md) |
| §7 và mọi subsections | [KZ-05](05-m1-runtime-bootstrap.md), [KZ-07](07-m1-daemon-ownership.md), [KZ-08](08-m1-local-ipc.md), [KZ-23](23-m7-web-gateway.md) |
| §8 và mọi subsections | [KZ-03](03-m0-provider-discovery.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-21](21-m6-workflow-context-review.md) |
| §9 và mọi subsections | [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-15](15-m4a-recovery-foundation.md), [KZ-19](19-m4b-provider-recovery.md) |
| §10 và mọi subsections | [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md), [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-28](28-m8-tools-instructions.md), [KZ-29](29-m8-audit-improvements.md), [KZ-30](30-m8-dashboard-final.md) |
| §11 và mọi subsections | [KZ-31](31-cross-cutting-acceptance.md) |
| §12 và mọi subsections | [KZ-31](31-cross-cutting-acceptance.md) |
| §13 và mọi subsections | [KZ-31](31-cross-cutting-acceptance.md) |
| §14 và mọi subsections | [KZ-01](01-m0-authority-contracts.md), [KZ-04](04-m0-recovery-persistence-spec.md), [KZ-05](05-m1-runtime-bootstrap.md), [KZ-23](23-m7-web-gateway.md) |

## GAP register: nguyên văn và owners

### G01

| G01 | Live Core contract chưa kiểm chứng | P0 | hello/OpenRPC/version/capability evidence |

Implementation owners: [KZ-02](02-m0-herdr-discovery.md), [KZ-10](10-m2-herdr-observation.md).

### G02

| G02 | Full topology coverage chưa kiểm chứng | P0 | Machine-aware pane tree, non-terminal panes và orphans |

Implementation owners: [KZ-02](02-m0-herdr-discovery.md), [KZ-10](10-m2-herdr-observation.md).

### G03

| G03 | Seq reset/missed/document gap | P0 | Journal + epochs/evidence + snapshot/refetch reconciliation |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md), [KZ-10](10-m2-herdr-observation.md), [KZ-15](15-m4a-recovery-foundation.md).

### G04

| G04 | Terminal khác provider run/session | P0 | Verified identity model; unknown preserved |

Implementation owners: [KZ-09](09-m2-canonical-identity.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md).

### G05

| G05 | Send uncertainty và reported race | P0 | No auto-resend; capability-specific dispatch limits |

Implementation owners: [KZ-02](02-m0-herdr-discovery.md), [KZ-12](12-m3-command-ledger.md).

### G06

| G06 | Keep không bảo đảm resume | P0 | Per-provider session recovery proof |

Implementation owners: [KZ-15](15-m4a-recovery-foundation.md), [KZ-19](19-m4b-provider-recovery.md).

### G07

| G07 | Activation/adoption contract thiếu | P0 | Grant/revision/ack before dispatch |

Implementation owners: [KZ-03](03-m0-provider-discovery.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md).

### G08

| G08 | Freshness và partial-source consistency | P0 | Stale/unknown per facts; no false closure/completion |

Implementation owners: [KZ-09](09-m2-canonical-identity.md), [KZ-10](10-m2-herdr-observation.md), [KZ-24](24-m7-dashboard-available-models.md).

### G09

| G09 | Single daemon/trigger dedup/fencing | P0 | Concurrent startup và repeated recovery không dispatch trùng |

Implementation owners: [KZ-07](07-m1-daemon-ownership.md), [KZ-12](12-m3-command-ledger.md).

### G10

| G10 | Core same-user broad authority | P0 | Policy gateway, permissions, no false sandbox claims |

Implementation owners: [KZ-01](01-m0-authority-contracts.md), [KZ-08](08-m1-local-ipc.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-23](23-m7-web-gateway.md).

### G11

| G11 | Resource lease không chứng minh writer stopped | P0 | No conflicting reassignment after disconnect |

Implementation owners: [KZ-14](14-m3-resources-worktrees.md), [KZ-15](15-m4a-recovery-foundation.md).

### G12

| G12 | Output không lossless/read có thể tương tác | P1 | Gap/complete metadata, permitted read behavior |

Implementation owners: [KZ-11](11-m2-output-capture.md).

### G13

| G13 | OSC status coverage không đầy đủ | P1 | Provider bridge, missing status stays unknown |

Implementation owners: [KZ-03](03-m0-provider-discovery.md), [KZ-10](10-m2-herdr-observation.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md).

### G14

| G14 | Service startup/recovery readiness | P1 | Supervision proof; startup khác ready |

Implementation owners: [KZ-05](05-m1-runtime-bootstrap.md), [KZ-08](08-m1-local-ipc.md), [KZ-23](23-m7-web-gateway.md).

### G15

| G15 | OMP native TSP proposals | P2 | Không phụ thuộc TSP; separate provider research |

Implementation owners: [KZ-02](02-m0-herdr-discovery.md), [KZ-03](03-m0-provider-discovery.md), [KZ-16](16-m5-omp-bridge.md).

### G16

| G16 | Review obligations và action approvals chưa được thực thi trong runtime | P0 | Persist source-backed review plan; enforce required independence và action-scoped authority riêng; không hardcode roles theo task type |

Implementation owners: [KZ-13](13-m3-policy-stop-revocation.md), [KZ-21](21-m6-workflow-context-review.md).

### G17

| G17 | Room model và resource registry chưa có | P0 | Room lifecycle, single active coordinator, registry chặn trùng resource |

Implementation owners: [KZ-14](14-m3-resources-worktrees.md), [KZ-20](20-m6-room-coordination.md).

### G18

| G18 | Optional room-to-layout mapping chưa chốt | P1 | Logical rooms không xung đột Main-tab policy; chỉ cần Human thay đổi policy nếu chọn tự tạo task tab/space ngoài giới hạn hiện hành |

Implementation owners: [KZ-01](01-m0-authority-contracts.md), [KZ-20](20-m6-room-coordination.md).

### G19

| G19 | Task/workflow chưa được chứng minh độc lập với orchestrator session | P0 | Đóng/đổi provider session không mất checkpoint, grant hoặc gây resend |

Implementation owners: [KZ-15](15-m4a-recovery-foundation.md), [KZ-19](19-m4b-provider-recovery.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md).

### G20

| G20 | Usage/time attribution và quality/audit ledger chưa implement; provider coverage chưa kiểm chứng | P1 | §10.1 và M8: evidence-backed accounting, independent gates, correction history, severity calibration và verified improvement actions |

Implementation owners: [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-29](29-m8-audit-improvements.md), [KZ-30](30-m8-dashboard-final.md).

### G21

| G21 | Human stop/revocation chưa có execution proof | P0 | §9.1.1; T34–T35: queued/admitted/disconnected boundaries và no silent authority restoration |

Implementation owners: [KZ-13](13-m3-policy-stop-revocation.md).

### G22

| G22 | Restore từ stale snapshot chưa có reconciliation proof | P0 | §6.3; T24/T36: fresh ownership generation, post-snapshot gap và no missing-ledger resend |

Implementation owners: [KZ-22](22-m7-backup-restore.md).

### G23

| G23 | Durability failure classes chưa kiểm chứng | P0 | §6.3; T37: required SQLite settings và evidence riêng cho từng failure class; không coi WAL là proof |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md), [KZ-22](22-m7-backup-restore.md).

### G24

| G24 | Tool/skill/rule provenance collection và effectiveness evidence chưa kiểm chứng | P1 | §10.2; per-provider visibility/dedup/coverage, evidence-level separation và M8 surfaces; không causal claims từ correlation |

Implementation owners: [KZ-03](03-m0-provider-discovery.md), [KZ-28](28-m8-tools-instructions.md), [KZ-29](29-m8-audit-improvements.md), [KZ-30](30-m8-dashboard-final.md).

## T01–T43: nguyên văn và owners

### T01

| T01 | Pane opened | Topology mapping cập nhật đúng |

Implementation owners: [KZ-10](10-m2-herdr-observation.md).

### T02

| T02 | Pane closed | Confirmed closure, không kill nhầm terminal/session |

Implementation owners: [KZ-10](10-m2-herdr-observation.md).

### T03

| T03 | Process unexpected exit | Không suy luận workflow completed |

Implementation owners: [KZ-15](15-m4a-recovery-foundation.md).

### T04

| T04 | Daemon crash trong ingestion | Event/projection atomic; committed history giữ nguyên |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md).

### T05

| T05 | Socket disconnect trong command delivery | Outcome uncertain, không auto-resend |

Implementation owners: [KZ-12](12-m3-command-ledger.md).

### T06

| T06 | Core restart khi daemon sống | Lifetime/seq reconciliation và document refresh |

Implementation owners: [KZ-10](10-m2-herdr-observation.md), [KZ-15](15-m4a-recovery-foundation.md).

### T07

| T07 | Daemon restart khi Core sống | State restore không dispatch trùng |

Implementation owners: [KZ-15](15-m4a-recovery-foundation.md).

### T08

| T08 | Duplicate events | Projection/trigger idempotent |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md).

### T09

| T09 | Reordered events | Không regress authoritative facts |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md).

### T10

| T10 | Provider không resume được | Explicit degraded/manual gate, không fake recovery |

Implementation owners: [KZ-19](19-m4b-provider-recovery.md).

### T11

| T11 | Resume đúng provider session | Verify native identity và context |

Implementation owners: [KZ-19](19-m4b-provider-recovery.md).

### T12

| T12 | Overlapping writer resources | Không concurrent conflicting assignment |

Implementation owners: [KZ-14](14-m3-resources-worktrees.md).

### T13

| T13 | Unknown process trong pane | Không adopt/send theo stale identity |

Implementation owners: [KZ-09](09-m2-canonical-identity.md).

### T14

| T14 | Workspace/machine tạm unavailable | Không false closure |

Implementation owners: [KZ-09](09-m2-canonical-identity.md), [KZ-10](10-m2-herdr-observation.md).

### T15

| T15 | Provider rerun nhưng terminal ID không đổi | Old execution binding bị invalidated |

Implementation owners: [KZ-09](09-m2-canonical-identity.md), [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md).

### T16

| T16 | Snapshot/reconnect lặp | Không activate/dispatch lại task cũ |

Implementation owners: [KZ-12](12-m3-command-ledger.md), [KZ-15](15-m4a-recovery-foundation.md).

### T17

| T17 | Document refresh fail, terminal stream healthy | Topology stale, dependent actions gated |

Implementation owners: [KZ-10](10-m2-herdr-observation.md), [KZ-15](15-m4a-recovery-foundation.md).

### T18

| T18 | Hai daemon startup | Một dispatch owner; stale owner fenced |

Implementation owners: [KZ-07](07-m1-daemon-ownership.md).

### T19

| T19 | Lease expired, worker cũ còn chạy | Không reassign overlapping writer |

Implementation owners: [KZ-14](14-m3-resources-worktrees.md).

### T20

| T20 | Provider done nhưng artifact chưa đạt | Task chưa accepted/completed |

Implementation owners: [KZ-21](21-m6-workflow-context-review.md).

### T21

| T21 | Đổi Chief of Staff provider | Grants/checkpoints/uncertain commands giữ nguyên |

Implementation owners: [KZ-19](19-m4b-provider-recovery.md), [KZ-21](21-m6-workflow-context-review.md).

### T22

| T22 | Mod pane và orphan terminal | Không bỏ sót hoặc ép thành cùng entity |

Implementation owners: [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md).

### T23

| T23 | Observer repaint/partial read | Gap/complete và interaction constraints được giữ |

Implementation owners: [KZ-11](11-m2-output-capture.md).

### T24

| T24 | Consistent backup restore và protocol/permission errors | Snapshot history/artifact coverage được xác minh; post-snapshot gap explicit; restore recovery barrier chặn dispatch trước reconciliation, permission/protocol errors fail closed |

Implementation owners: [KZ-08](08-m1-local-ipc.md), [KZ-22](22-m7-backup-restore.md), [KZ-23](23-m7-web-gateway.md).

### T25

| T25 | Daemon crash sau command socket write, trước response và trước khi ghi submitted | Durable attempt marker tồn tại; restart chuyển attempt unresolved thành uncertain, không auto-resend hoặc duplicate dispatch |

Implementation owners: [KZ-12](12-m3-command-ledger.md).

### T26

| T26 | Attempt marker commit thất bại hoặc crash sau marker commit nhưng trước socket write | Commit failure không write; unresolved marker sau restart vẫn uncertain, không tự suy luận chưa gửi để resend |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md), [KZ-12](12-m3-command-ledger.md).

### T27

| T27 | Conversation-only request và registered task rủi ro thấp | Conversation không bắt buộc room; registered task có room tối thiểu; không tự tạo pane/agent/reviewer hoặc acceptance giả |

Implementation owners: [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md).

### T28

| T28 | Review requirements khác nhau cho code và documentation tasks | Code không có independent-review requirement dùng recorded proportionate plan; documentation có requirement phải giữ independent gate; author/Supervisor không thay reviewer bắt buộc |

Implementation owners: [KZ-21](21-m6-workflow-context-review.md).

### T29

| T29 | Hai room cùng repository | Registry chặn trùng worktree/resource; không có hai writer cùng scope |

Implementation owners: [KZ-20](20-m6-room-coordination.md).

### T30

| T30 | Đóng và mở lại coordinator session trong cùng task | Cùng room, grant và checkpoint được giữ; không dispatch lại task cũ |

Implementation owners: [KZ-20](20-m6-room-coordination.md).

### T31

| T31 | Stale coordinator reconnect khi task đã có coordinator mới | Không dispatch; ownership bị fence cho đến handover tường minh |

Implementation owners: [KZ-07](07-m1-daemon-ownership.md), [KZ-20](20-m6-room-coordination.md).

### T32

| T32 | Review pass nhưng reserved action chưa có approval; approval có nhưng required review chưa xong | Mỗi gate chặn đúng action phụ thuộc; không dùng approval thay review hoặc review thay authority |

Implementation owners: [KZ-13](13-m3-policy-stop-revocation.md), [KZ-21](21-m6-workflow-context-review.md), [KZ-23](23-m7-web-gateway.md).

### T33

| T33 | Logical room được tạo dưới Main-tab policy hiện hành | Không tự tạo tab/space; optional layout request ngoài policy bị chặn cho đến khi có authority |

Implementation owners: [KZ-20](20-m6-room-coordination.md).

### T34

| T34 | Human stop khi queued/trước admission; marker commit → revocation → final send boundary; final write bắt đầu → revocation; crash trong khoảng marker/write | Queued/admission bị gate đúng; revocation trước final write chặn known-unsent attempt, không socket write; check/write serialized với revocation không có unchecked handoff; write đã bắt đầu giữ outcome evidence; crash/ambiguous attempts giữ uncertain, không auto-resend |

Implementation owners: [KZ-13](13-m3-policy-stop-revocation.md).

### T35

| T35 | Stop với worker disconnected rồi reconnect | Stop pending khác confirmed stopped; không reassign overlapping writes hoặc tự khôi phục revoked authority |

Implementation owners: [KZ-13](13-m3-policy-stop-revocation.md).

### T36

| T36 | Restore backup trước một dispatch/revocation đã xảy ra trong live runtime | Missing ledger entry không cho resend; fresh ownership generation và reconciliation barrier giữ dependent actions blocked khi history/authority chưa xác minh |

Implementation owners: [KZ-22](22-m7-backup-restore.md).

### T37

| T37 | Process crash và authorized isolated OS/power failure sau commit | Kiểm chứng từng failure class riêng với required durability settings; committed event/attempt marker được giữ trong storage guarantees đã khai báo |

Implementation owners: [KZ-06](06-m1-sqlite-journal.md), [KZ-22](22-m7-backup-restore.md).

### T38

| T38 | Provider matrix đầy đủ nhưng một bridge/resume vẫn blocked | Discovery có thể complete; functional/provider recovery acceptance tương ứng vẫn incomplete, không tuyên bố đủ ba providers |

Implementation owners: [KZ-16](16-m5-omp-bridge.md), [KZ-17](17-m5-claude-bridge.md), [KZ-18](18-m5-codex-bridge.md), [KZ-19](19-m4b-provider-recovery.md).

### T39

| T39 | Room suspended có zero session, sau đó attach lại | Lifecycle và attachment độc lập; ownership/approval không mất, attach không tự dispatch hoặc đổi lifecycle |

Implementation owners: [KZ-20](20-m6-room-coordination.md).

### T40

| T40 | Tool trace replay, retries và provider thiếu trace identity | Dedup khi đủ source evidence; call/attempt counts và denominator tách biệt, thiếu coverage không thành zero |

Implementation owners: [KZ-28](28-m8-tools-instructions.md).

### T41

| T41 | Skill loaded nhưng chưa có compliance evidence; rule bị override hợp lệ | Loaded/claimed khác verified; không tự pass compliance hoặc ghi violation cho valid override |

Implementation owners: [KZ-28](28-m8-tools-instructions.md).

### T42

| T42 | Permission denial đúng policy, tool success nhưng agent diễn giải sai, gateway-mediated và provider-native side-effect timeouts | Safety denial không tự thành agent fault; interpretation assessment khác tool outcome; mediated timeout liên kết actual §9 ledger, native timeout giữ uncertain provenance với correlation khi có evidence, không synthesize daemon attempt; analytics không retry cả hai |

Implementation owners: [KZ-28](28-m8-tools-instructions.md).

### T43

| T43 | Task thành công có skill present nhưng thiếu causal evidence | Chỉ reported association/unknown effectiveness; không causal claim, leaderboard hoặc tự sửa policy; sensitive payloads không được lưu mặc định |

Implementation owners: [KZ-28](28-m8-tools-instructions.md), [KZ-29](29-m8-audit-improvements.md).

## Accountability acceptance không có T-ID trong nguồn

Accountability acceptance scenarios bổ sung (chưa chạy; cần executable tests khi implement): cumulative/delta usage replay và resume không double-count; session đa task giữ unallocated usage khi thiếu attribution; missing usage khác zero và estimate khác billed cost; parallel intervals không inflate elapsed; disconnected intervals giữ unknown coverage; Human đổi brief không bị tính thành prior violation; repeated finding không nhân rejection/incident count; disputed/dismissed findings không tính confirmed bug; pre-existing và escaped defects khác nhau; correction giữ lịch sử và tái tính projection; review pass không chứng minh bug-free; proposed learning không tự sửa policy hoặc mở rộng authority.

Owners: [KZ-25](25-m8-usage-cost.md), [KZ-26](26-m8-time-health.md), [KZ-27](27-m8-quality-ledger.md), [KZ-28](28-m8-tools-instructions.md), [KZ-29](29-m8-audit-improvements.md), [KZ-30](30-m8-dashboard-final.md). Mỗi owner phải exercise phần behavior mình sở hữu, không chỉ kiểm tra text hiện diện.

## Invariants và ADRs

Invariants:

1. Không tạo terminal manager hoặc terminal thay thế cho pane hiện hữu.
2. Không đồng nhất Pane, Terminal, Process, ProviderSession và WorkflowExecution.
3. Disconnect không chứng minh termination; timeout không chứng minh worker ngừng ghi.
4. Không gửi lại command chưa rõ outcome; ledger không tự tạo exactly-once delivery.
5. Không mất event đã commit; không tuyên bố biết event chưa quan sát được.
6. UI/LLM/provider prompt không phải state authority của daemon.
7. Không suy luận idle, completed hoặc not-agent từ việc thiếu OSC/provider status.
8. Provider done chỉ là provider fact; task completion cần acceptance evidence.
9. Automatic discovery không tự cấp quyền adopt/dispatch vào mọi pane.
10. Không đánh dấu capability supported chỉ từ source/command tồn tại; cần bounded runtime proof.
11. Bảo toàn Human steering, independent Peer review và Lead technical acceptance theo operating policy.
12. Review obligation được khai báo trước khi làm; không thêm vai hoặc agent chỉ để lấp một vị trí. Không có nghĩa vụ độc lập thì ghi `standalone`, không giả Peer/Lead acceptance.
13. Supervisor là vòng portfolio, không phải chặng bắt buộc của từng task; Lead thường do coordinator đảm nhận, không tự tạo pane riêng.
14. Room cô lập state/authority/write scope của task, không phải sandbox và không thay thế quyền hạn Core.


Owners: [KZ-01](01-m0-authority-contracts.md), [KZ-06](06-m1-sqlite-journal.md), [KZ-09](09-m2-canonical-identity.md), [KZ-12](12-m3-command-ledger.md), [KZ-13](13-m3-policy-stop-revocation.md), [KZ-14](14-m3-resources-worktrees.md), [KZ-20](20-m6-room-coordination.md), [KZ-21](21-m6-workflow-context-review.md), [KZ-31](31-cross-cutting-acceptance.md).

### Proposed ADRs

| ADR | Quyết định |
| --- | --- |
| ADR-001 | External integration qua published interfaces |
| ADR-002 | Capability registry có version, evidence và limitations |
| ADR-003 | App/Core giữ presentation và terminal ownership |
| ADR-004 | Canonical projections với field provenance/freshness |
| ADR-005 | Durable journal + reconciliation; source seq khác journal seq |
| ADR-006 | SQLite WAL; event/projection cùng transaction |
| ADR-007 | Single-writer daemon; localhost web dashboard là primary operations client theo ADR-012; additional control clients optional |
| ADR-008 | Recovery tách transport/terminal/provider/workflow |
| ADR-009 | Provider-independent activation và execution contracts |
| ADR-010 | Policy-governed autonomy, uncertain delivery không auto-retry |
| ADR-011 | Resource ownership với fencing; lease timeout không đủ để reassign writer |

ADRs trên là proposal, trừ ADR-012 đã được Human chốt về hướng kiến trúc. Không ADR nào là capability acceptance hoặc cấp quyền runtime actions.

### ADR-012 — Localhost web dashboard (Human-approved direction)

Human đã chốt localhost web là giao diện vận hành chính của kz-suv; Herdr giữ execution/presentation surface và terminal ownership. Đây là quyết định kiến trúc, chưa phải implementation acceptance hoặc quyền launch, dispatch hay reserved actions. Daemon vẫn hoạt động khi browser đóng.

Dashboard truy cập authenticated local gateway của kz-suv, không truy cập raw Core socket hay provider credentials. UDS ở §7 là local IPC; browser dùng loopback HTTP/live-update endpoint do gateway cung cấp, không kết nối trực tiếp UDS. Web transport, framework, port và Human authentication mechanism còn cần implementation-ready contract; không giả chúng đã được chọn hoặc kiểm chứng.

Các surfaces sau đều bắt buộc trong dashboard hoàn chỉnh. M7 nghiệm thu các read models đã sẵn sàng từ milestones trước; M8 nghiệm thu populated usage/performance và quality/audit surfaces cùng usage/cost aggregates trên Overview theo §10.1. M7 không chứng minh toàn bộ dashboard hoàn tất. Trước M8, phần accounting/audit chưa có projection phải ghi rõ chưa khả dụng, không dùng mock data hoặc số 0 để giả hoàn thiện; source coverage thiếu sau M8 vẫn phải hiển thị unknown/partial.

| Surface | Nội dung |
| --- | --- |
| Overview | Tasks/rooms, freshness/coverage, blockers, pending approvals và usage/cost |
| Task detail | Human intent, brief revisions, assignments/dependencies, acceptance criteria, artifacts, timeline và Tools & instruction provenance theo §10.2 |
| Live topology | Herdr space/tab/pane ↔ terminal/provider execution ↔ task; offline/orphan/unmapped states rõ |
| Quality & audit | Rejections, findings và adjudication, defects/severity, audit cases, tool/skill/rule evidence và improvement effectiveness |
| Usage & performance | Tokens/cost, elapsed/rework/wait, task/execution/provider/model attribution và unallocated usage |
| Decisions & approvals | Exact action/target/scope/candidate revision, decision actor, validity và gate status |

Gateway cung cấp snapshot cùng cursor/version và bounded live updates; reconnect phải replay có giới hạn hoặc yêu cầu fresh snapshot/reconciliation khi cursor không còn hợp lệ. Browser không phải durable subscriber hoặc state authority; stream disconnect hiển thị stale/unknown thay vì false stopped/closed. Thiếu usage không hiển thị 0. Không tạo tab/folder/agent chỉ vì mở room trong dashboard.

Mọi mutation đi qua policy, verified target/ownership và command ledger; UI không bypass uncertain-command gate. Approval phải bind vào action/scope/revision và authenticated actor có authority; một nút bấm không tự chứng minh Human approval. Loopback bind mặc định không thay authentication: kiểm tra Host/Origin, chống CSRF cho mutations, bảo vệ session và không đưa credentials vào URL/logs. Không expose network ngoài loopback mặc định.


ADR implementation areas: authority decisions → KZ-01; transport/discovery → KZ-02–04; identity/state → KZ-06/09/10; commands → KZ-12/13; provider activation/recovery → KZ-16–19; ownership → KZ-07/14/20; localhost dashboard → KZ-23/24/30. Exact ADR IDs và nội dung giữ nguyên trong snapshot trên; area mapping này không tạo hoặc đổi ADR.

## Companion và historical GAP

[session-workspace-model.md](../docs/plans/session-workspace-model.md) §1–2 → KZ-03/16–20; §3–4 → KZ-14; §5 → KZ-01/20; §6–7 → KZ-07/15/19/20; §8–9 → KZ-01/04/20/21. Companion `parked` wording không tạo state thứ hai: áp dụng corrected §5.4 của main plan (`suspended`, attachment riêng). Execution workspace không đồng nghĩa bắt buộc tạo folder cho mọi task.

[brief-gap.md](../docs/plans/brief-gap.md) là historical research input, không là source runtime acceptance: các nhóm Core/topology/events/output → KZ-02/06/09–11; identity/status/providers/activation/TSP → KZ-03/16–19; input race/uncertainty → KZ-12/13; recovery → KZ-15/19/22; security → KZ-01/08/13/23; registry/concurrency → KZ-07/14/20; Chief of Staff/persistence → KZ-06/21. Nếu historical claim khác current source/runtime evidence, ghi conflict trong KZ-02–04, không tự tái xác nhận bằng nhãn “GitHub”.
