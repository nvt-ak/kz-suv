# KZ-05 supervision diagnosis — c2

## Assignment acknowledgment

ACK sender **Main t1t4**, revision **c2**. Human selected **diagnose**. This worker owns only `docs/discovery/kz05-supervision-diagnosis.md`; runtime remains frozen, with no code changes or integration. Independent Peer t1t6 retains review ownership; author t1t5 is idle/frozen.

Scope: one bounded read-only investigation of the retained `launchctl bootstrap user/501` exit 5, using existing artifacts, local help/man, current-user identity/environment evidence and scoped read-only launchd information. No repeat trial; no bootstrap, bootout, kickstart, service install/load/stop, daemon execution, crash injection, permissions changes, secrets, broad unrelated logs, subagents or speculative retry. Distinguish direct evidence from hypotheses. Deliver evidence table, exact commands/results, limitations, and smallest next action/authority needed. No service acceptance claim.

Status: **one bounded pass complete; exact historical rejection cause unresolved.** No trial repeated; runtime/source/ADR unchanged by c2. No integration, delegation, service control, log query, permission change or daemon execution performed.

## Decision-ready result

The retained failure is at **launchctl service registration**, not an observed kz-suv lifecycle failure. The historical command returned `5: Input/output error`; its exact service was absent before and after. That error string does **not** identify a particular failing file, policy, permission, domain constraint or executable. No successful registration, daemon start, restart or graceful-stop proof is established.

**Established discrepancy:** the frozen ADR documents a future **`gui/$UID` LaunchAgent**, whereas the trial targeted **`user/501`**. Installed `launchctl` documentation distinguishes user and GUI/login domains. Both currently exist and have UID 501, but different session/audit contexts. This makes the trial non-equivalent to the ADR's documented operational target. **It does not prove that using the user domain caused exit 5.** Switching domains or trying root would be a new mutating experiment, not diagnosis of the retained event; neither was done or recommended as an unapproved retry.

**Precise unresolved question:** what launchd condition rejected the historical plist submission to `user/501`? The retained client error is generic, the retained label-filtered log has no diagnostic event, and the temporary plist was deleted by authorized trial cleanup. Current `print` output cannot recover a past failed registration's reason.

## Evidence and interpretation

| Evidence | Exact observation | What it establishes / does not establish |
| --- | --- | --- |
| Retained `bootstrap.txt` and trial report | `Bootstrap failed: 5: Input/output error`; suggestion to retry as root; historical exit 5 | Submission failed. The suggestion is not proof that root was required and is not authority to retry. |
| Retained preflight, post-bootstrap and cleanup exact-target prints | Exact label absent; report records exit 113 | No successful registration demonstrated. Does not distinguish rejection causes or prove no transient execution occurred. |
| Retained domain header | `user/501`: `type=user`, `session=Background`, security UID 501 / ASID 100036, GUI ASID 100020 | Domain existed at trial observation. “User domain absent” is inconsistent with this evidence; domain readability is not permission to register a job. |
| Current bounded identity | Effective and real UID both 501; terminal `ttys008`, command `omp` | Diagnosis runs as the same numeric user. Does not recover the trial caller's audit/security context. No environment values or secrets read. |
| Current bounded `print user/501` | Exit 0; type user, Background, security UID 501 / ASID 100036; GUI subdomain | User domain currently exists. This is current evidence, not reconstruction of bootstrap authorization. |
| Current bounded `print gui/501` | Exit 0; type login, Aqua, security UID 501 / ASID 100020; endpoint destination user.501 | GUI/login domain currently exists and differs from user domain. Does not authorize loading there. |
| Current bounded `print pid/4617` | Exit 0; type pid, security UID 501 / ASID 100020 | This diagnosis shell's PID context is in audit session 100020. Historical caller identity is not established. |
| Current exact-label prints in user and GUI domains | Both exit 113; service not found | Exact trial label is absent now in both checked domains. No broad service listing retained or reported. |
| Trial's syntax check | Report records `plutil -lint <exact temporary plist>` → `OK` | Syntax success only; not launchd semantic/policy/path acceptance. Actual plist bytes and concrete historical plist pathname are not retained in the artifacts inspected. |
| Retained `launchd-diagnostic.txt` | Only `Timestamp ... Ty Process[PID:TID]` header; historical label-filtered `log show` exit 0 | No matching diagnostic retained. Does not prove no launchd error existed; no broader or fresh log search performed. |
| Retained runtime status | `not_started`, dispatch `not_ready`; historical exit 4 | Author observed no running daemon via this status check. This is not new c2 daemon execution or a launchd rejection explanation. |
| Frozen ADR-013 | Proposed/design-only; documented operation uses `bootstrap gui/$UID`; user-domain trial instead | Target mismatch merits an explicit design/validation decision. ADR is not runtime proof. |
| Retained trial KeepAlive policy | `SuccessfulExit=false`; trial report/local manual notes it implies RunAtLoad | A future authorized bootstrap can start execution even with `RunAtLoad=false`. Not evidence for exit 5, and not a safe “registration-only” retry. |

### Cause classification

- **Supported:** a failed registration with a generic error; historical/current user-domain existence; current same-UID identity; ADR/trial domain discrepancy; missing rejection-specific evidence.
- **Not established:** wrong-domain rejection, plist ownership/mode rejection, inaccessible path/executable, privacy/sandbox/host restriction, resource-limit failure, label collision, or a kz-suv code defect. No probability ranking from this evidence.
- **Not ruled out by plist lint:** semantic or path-access rejection. No original plist/path metadata was retained for c2 to validate.
- **Not implicated by this error alone:** daemon stale-lock/restart behavior. Historical runtime exit codes must not be equated with `launchctl`'s bootstrap exit 5. Crash recovery remains a separate unexecuted acceptance requirement.

## Exact command/result record

Historical commands below are **quoted from retained evidence, not rerun**. The report uses `<exact temporary plist>` rather than preserving a concrete pathname; c2 does not invent that path.

```text
launchctl bootstrap user/501 <exact temporary plist>
Bootstrap failed: 5: Input/output error
Try re-running the command as root for richer errors.
exit=5

launchctl print user/501/dev.kz-suv.kz05.trial.4439sG8r
Bad request.
Could not find service "dev.kz-suv.kz05.trial.4439sG8r" in domain for uid: 501
exit=113

launchctl error 5
5: Input/output error

/usr/bin/log show --last 2m --style compact \
 --predicate "process == 'launchd' AND eventMessage CONTAINS 'dev.kz-suv.kz05.trial.4439sG8r'"
Timestamp               Ty Process[PID:TID]
exit=0; no matching diagnostic event
```

### Local help and identity — executed by c2

```sh
/bin/launchctl help print; printf 'help_print_exit=%s\n' "$?"
/bin/launchctl help error; printf 'help_error_exit=%s\n' "$?"
/bin/launchctl help bootstrap; printf 'help_bootstrap_exit=%s\n' "$?"
/usr/bin/id -u; printf 'id_exit=%s\n' "$?"
/bin/ps -p $$ -o uid=,ruid=,sid=,tty=,comm=; printf 'shell_identity_exit=%s\n' "$?"
```

```text
Usage: launchctl print <domain-target> | <service-target>
help_print_exit=0
Usage: launchctl error [posix|mach|bootstrap] <code>
help_error_exit=0
Usage: launchctl bootstrap <domain-target> [service-path, service-path2, ...]
help_bootstrap_exit=0
501
id_exit=0
ps: sid: keyword not found
  501   501 ttys008  omp
shell_identity_exit=1
```

The unsupported `ps` field was omitted for the bounded identity capture; no session-ID claim is based on that failed command.

```sh
/usr/bin/id -u; printf 'effective_uid_exit=%s\n' "$?"
/usr/bin/id -ru; printf 'real_uid_exit=%s\n' "$?"
/bin/ps -p $$ -o uid=,ruid=,tty=,comm=; printf 'shell_identity_exit=%s\n' "$?"
```

```text
501
effective_uid_exit=0
501
real_uid_exit=0
  501   501 ttys008  omp
shell_identity_exit=0
```

### Bounded current-domain evidence — executed by c2

Domain content was limited to headers, before environment/service entries; no broad service details or environment values were collected in output.

```sh
for target in user/501 gui/501 "pid/$$"; do
  printf '\n--- %s ---\n' "$target"
  /bin/launchctl print "$target" 2>&1 | /usr/bin/awk 'NR <= 22 {print} /^\t(environment|services|endpoints|inherited endpoints|properties) =/ {if(NR<=22) exit}'
  s=("${PIPESTATUS[@]}")
  printf 'launchctl_exit=%s filter_exit=%s\n' "${s[0]}" "${s[1]}"
done
for target in user/501/dev.kz-suv.kz05.trial.4439sG8r gui/501/dev.kz-suv.kz05.trial.4439sG8r; do
  printf '\n--- %s ---\n' "$target"
  /bin/launchctl print "$target"
  printf 'target_print_exit=%s\n' "$?"
done
```

Relevant exact output fields (remaining header counts omitted here; not causal evidence):

```text
user/501 = {
  type = user
  handle = 501
  session = Background
  gui asid = 100020
  security context = {
    uid = 501
    asid = 100036
  }
  subdomains = {
    gui/501
  }
launchctl_exit=0 filter_exit=0

gui/501 = {
  type = login
  handle = 100020
  session = Aqua
  endpoint destination = com.apple.xpc.launchd.domain.user.501
  security context = {
    uid = 501
    asid = 100020
  }
launchctl_exit=0 filter_exit=0

pid/4617 = {
  type = pid
  handle = 4617
  creator = launchctl[4815]
  creator euid = 501
  security context = {
    uid = 501
    asid = 100020
  }
launchctl_exit=0 filter_exit=0

--- user/501/dev.kz-suv.kz05.trial.4439sG8r ---
Bad request.
Could not find service "dev.kz-suv.kz05.trial.4439sG8r" in domain for uid: 501
target_print_exit=113

--- gui/501/dev.kz-suv.kz05.trial.4439sG8r ---
Bad request.
Could not find service "dev.kz-suv.kz05.trial.4439sG8r" in domain for user gui: 501
target_print_exit=113
```

### Artifact-only command reads — executed by c2

```sh
for f in preflight.txt bootstrap.txt bootstrap-print.txt error5.txt launchd-diagnostic.txt status.txt final-target-print.txt launchd-semantics.txt; do
  printf '\n=== %s ===\n' "$f"
  /bin/cat "/tmp/kz-suv-kz05-supervision.4439sG8r/$f"
  printf 'read_exit=%s\n' "$?"
done
/usr/bin/awk 'NR <= 20 { print } /dev\.kz-suv\.kz05\.trial\.4439sG8r/ { print "target_match: " $0 }' /tmp/kz-suv-kz05-supervision.4439sG8r/domain-print.txt
printf 'retained_domain_read_exit=%s\n' "$?"
```

All eight file reads and retained-domain filter returned 0. Bootstrap/absence/error/log/status results are reproduced above or in the evidence table. Retained domain header matched the UID/session/ASIDs noted above; no exact-label match was emitted. `launchd-semantics.txt` includes the documented `SuccessfulExit` → RunAtLoad implication. No other service details from the retained domain dump were exposed.

### Installed manual reads — executed by c2

```sh
MANPAGER=cat /usr/bin/man launchctl | /usr/bin/col -b | /usr/bin/awk '/^TARGET SPECIFIERS/{p=1} /^COMMANDS/{p=0} p {print} /Errors in the POSIX/{e=1} e {print; if (++n==12) e=0}'
printf 'man_pipeline_status=%s\n' "${PIPESTATUS[*]}"
/usr/bin/man -w launchctl; printf 'man_path_exit=%s\n' "$?"
MANPAGER=cat /usr/bin/man launchctl | /usr/bin/col -b | /usr/bin/awk '/domain-target may be/{p=1} /COMMANDS/{p=0} /bootstrap |bootout /{b=18} /error \[/{e=18} p {print; next} b>0 {print; b--; next} e>0 {print; e--}'
printf 'manual_extract_status=%s\n' "${PIPESTATUS[*]}"
MANPAGER=cat /usr/bin/man launchctl | /usr/bin/col -b | /usr/bin/grep -n -A 9 -B 2 -E 'user/<uid>|gui/<uid>|pid/<pid>|flat|Background|subset|error.*posix|ownership|permissions'
printf 'manual_anchor_status=%s\n' "${PIPESTATUS[*]}"
```

First extraction matched no text despite pipeline statuses `0 0 0`; it provides no substantive evidence. Manual path was `/usr/share/man/man1/launchctl.1`, exit 0. The corrected extraction and anchor search both returned `0 0 0`. Relevant documented results: user domains may exist without a logged-in user; login domains are identified by audit session; GUI is an alternative specifier for the UID's login domain. User and GUI domains share Mach bootstrap name lookups but retain discrete service sets. Thus shared lookup visibility does not make their service-registration targets identical.

Repository/artifact reads also covered the continuation c2 grant, KZ-05 task, c1 author report, retained trial report, frozen ADR-013, governing orchestration/safety references and memory summary. No runtime source inspection was necessary to interpret a failure before any demonstrated daemon start. No runtime tests/builds were run: this is a read-only diagnosis, not a code change or acceptance trial.

## Limitations and minimum next action

1. **No exact-cause verdict is available in the retained evidence.** The removed plist's original bytes/path metadata, a rejection-specific launchd diagnostic and the trial caller's audit context are missing. Current domain prints cannot supply those historical facts. No broader log access or privileged inspection was attempted.
2. **Smallest next action without new runtime authority:** Main t1t4 records this as unresolved registration failure, not a diagnosed permissions/domain bug, and reconciles the documented `gui/$UID` target against the trial's `user/501` target with the independent Peer. If an existing exact-plist capture or exact-event rejection diagnostic is already held by Main/author, supply only that artifact for read-only analysis; c2 did not establish that such an artifact exists. No runtime edit is justified by this report.
3. **If those artifacts do not exist:** stop diagnosis here. To obtain new causal runtime evidence requires a **new explicit Human grant** for an instrumented, isolated registration/start experiment with the exact target/domain, owned cleanup, execution/restart limits and narrowly scoped diagnostics specified in advance. Preserve the exact plist and metadata before any submission. Do not treat `RunAtLoad=false` as preventing execution with this KeepAlive policy. Do not silently switch to GUI or root; a GUI test would validate the ADR target, not retrospectively prove the user-domain rejection cause. Privileged diagnostics, if proposed, need separate explicit authority and a concrete question.
4. **Acceptance remains separate:** independent Peer t1t6 reviews the frozen candidate; Main t1t4 is accepting Lead. c2 supplies diagnosis only. Human acceptance/publication, runtime supervision proof and full KZ-05 acceptance are not granted or completed here. Author t1t5 remains idle/frozen; no integration performed; no running jobs started or left by c2.
