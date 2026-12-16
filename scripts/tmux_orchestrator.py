#!/usr/bin/env python3
"""Local orchestration primitives; no runtime adapter is currently verified."""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import tempfile
import subprocess
from typing import Protocol


class Transport(Protocol):
    def execute(self, operation: str, payload: dict) -> dict:
        """Perform one operation; exceptions mean delivery is uncertain."""


class UncertainOperation(RuntimeError):
    pass


def task_id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', value):
        raise ValueError('invalid task ID')
    return value


def bounded_text(value):
    return isinstance(value, str) and bool(value.strip()) and len(value.encode('utf-8')) <= 4096


class Store:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        if self.root.is_symlink() or not self.root.is_dir():
            raise ValueError('invalid state directory')
        if self.root.stat().st_uid != os.getuid() or self.root.stat().st_mode & 0o077:
            raise ValueError('state directory must be private and owned by the current user')

    @contextmanager
    def lock(self, ident):
        ident = task_id(ident)
        fd = os.open(self.root / (ident + '.lock'), os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            yield
        finally:
            fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)

    def read(self, ident):
        path = self.root / (task_id(ident) + '.json')
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, encoding='utf-8') as stream:
            return json.load(stream)

    def _write(self, ident, data):
        fd, name = tempfile.mkstemp(prefix='.state-', dir=self.root)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                json.dump(data, stream, sort_keys=True)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(name, self.root / (ident + '.json'))
            directory = os.open(self.root, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        finally:
            if os.path.exists(name):
                os.unlink(name)

    def create(self, ident, data):
        ident = task_id(ident)
        allowed = {'owner', 'runtime', 'cwd', 'scope', 'acceptance'}
        if not isinstance(data, dict) or data.keys() - allowed or any(not bounded_text(v) for v in data.values()):
            raise ValueError('invalid task metadata')
        with self.lock(ident):
            if os.path.lexists(self.root / (ident + '.json')):
                raise FileExistsError(ident)
            value = dict(data)
            value.update(task_id=ident, operations={}, verification={'verified': False})
            self._write(ident, value)

    @contextmanager
    def transaction(self, ident):
        ident = task_id(ident)
        with self.lock(ident):
            data = self.read(ident)
            yield data
            self._write(ident, data)


def perform(store: Store, ident: str, operation: str, payload: dict, transport: Transport):
    task_id(operation)
    ident = task_id(ident)
    with store.lock(ident):
        data = store.read(ident)
        previous = data['operations'].get(operation)
        if previous and previous['status'] != 'not_delivered':
            raise UncertainOperation('operation requires reconciliation or is already delivered')
        data['operations'][operation] = {'status': 'pending'}
        store._write(ident, data)
        try:
            transport.execute(operation, payload)
        except Exception:
            data['operations'][operation] = {'status': 'uncertain'}
            store._write(ident, data)
            return {'status': 'uncertain'}
        data['operations'][operation] = {'status': 'delivered'}
        store._write(ident, data)
        return {'status': 'delivered'}


def reconcile(store, ident, operation, outcome, evidence):
    if outcome not in ('delivered', 'not_delivered') or not bounded_text(evidence):
        raise ValueError('explicit outcome and evidence required')
    with store.transaction(ident) as data:
        record = data['operations'][operation]
        if record['status'] not in ('pending', 'uncertain'):
            raise ValueError('operation is not uncertain')
        data['operations'][operation] = {'status': outcome, 'evidence': evidence}


def set_candidate(store, ident, candidate):
    if not bounded_text(candidate):
        raise ValueError('candidate required')
    with store.transaction(ident) as data:
        if data.get('candidate') != candidate:
            data['candidate'] = candidate
            data['verification'] = {'verified': False}


def verify_candidate(store, ident, candidate, evidence):
    if not bounded_text(evidence):
        raise ValueError('verification evidence required')
    with store.transaction(ident) as data:
        if not candidate or data.get('candidate') != candidate:
            raise ValueError('candidate mismatch')
        data['verification'] = {'verified': True, 'candidate': candidate, 'evidence': evidence}


def run_argv(argv):
    return subprocess.run(argv, check=True, capture_output=True, text=True, timeout=10).stdout.strip()


class Tmux:
    def __init__(self, environ, runner=run_argv):
        self.environ = dict(environ)
        self.runner = runner

    def preflight(self):
        parts = self.environ.get("TMUX", "").rsplit(",", 2)
        pane = self.environ.get("TMUX_PANE", "")
        if (len(parts) != 3 or not os.path.isabs(parts[0]) or
                not parts[1].isdigit() or not parts[2].isdigit() or
                not re.fullmatch(r"%[0-9]+", pane)):
            raise ValueError("missing or invalid tmux caller identity")
        socket = parts[0]
        result = self.runner(["tmux", "-S", socket, "display-message", "-p", "-t", pane,
                              "#{pane_id}\t#{window_id}\t#{session_id}"])
        fields = result.strip().split("\t")
        if (len(fields) != 3 or fields[0] != pane or
                not re.fullmatch(r"@[0-9]+", fields[1]) or
                not re.fullmatch(r"\$[0-9]+", fields[2])):
            raise ValueError("tmux caller binding is ambiguous")
        return {"socket": socket, "pane": pane, "window": fields[1], "session": fields[2]}

    def split(self, binding, cwd):
        if not os.path.isabs(cwd) or "\x00" in cwd:
            raise ValueError("absolute cwd required")
        if self.preflight() != binding:
            raise ValueError("tmux caller binding changed")
        result = self.runner(["tmux", "-S", binding["socket"], "split-window", "-d", "-P", "-F",
                              "#{pane_id}", "-t", binding["pane"], "-c", cwd]).strip()
        if not re.fullmatch(r"%[0-9]+", result):
            raise UncertainOperation("split result is ambiguous")
        return result


def runtime_status(name):
    if name not in ("omp", "claude", "codex"):
        raise ValueError("unknown runtime")
    return {"runtime": name, "status": "blocked", "reason": "runtime readiness and acknowledgement unverified"}


def delegate(store, ident, tmux, cwd):
    if not os.path.isabs(cwd) or "\x00" in cwd:
        raise ValueError("absolute cwd required")
    binding = tmux.preflight()
    with store.lock(ident):
        data = store.read(ident)
        if data.get("cwd") != cwd:
            raise ValueError("task cwd mismatch")
        previous = data["operations"].get("split")
        if previous and previous["status"] != "not_delivered":
            raise UncertainOperation("split requires reconciliation or already exists")
        data["binding"] = binding
        data["operations"]["split"] = {"status": "pending"}
        store._write(ident, data)
        try:
            pane = tmux.split(binding, cwd)
        except Exception:
            data["operations"]["split"] = {"status": "uncertain"}
            store._write(ident, data)
            return {"status": "uncertain"}
        data["worker"] = {"pane": pane, "cwd": cwd}
        data["operations"]["split"] = {"status": "delivered"}
        store._write(ident, data)
    return {"status": "created", "pane": pane, "runtime": "blocked", "readiness": "unknown"}


def owned_worker(store, ident, tmux):
    data = store.read(ident)
    binding, worker = data.get("binding"), data.get("worker")
    if not binding or not worker or tmux.preflight() != binding:
        raise ValueError("worker ownership unavailable")
    pane = worker["pane"]
    result = tmux.runner(["tmux", "-S", binding["socket"], "display-message", "-p", "-t", pane,
                          "#{pane_id}\t#{window_id}\t#{session_id}\t#{pane_current_path}"])
    if result.rstrip("\n").split("\t") != [pane, binding["window"], binding["session"], worker["cwd"]]:
        raise ValueError("worker ownership or cwd changed")
    return data


def capture(store, ident, tmux):
    data = owned_worker(store, ident, tmux)
    output = tmux.runner(["tmux", "-S", data["binding"]["socket"], "capture-pane", "-p", "-t", data["worker"]["pane"], "-S", "-100"])
    # Output can contain secrets. Do not persist or return it by default.
    return {"status": "captured", "bytes": len(output.encode("utf-8")), "content": "withheld", "completion": "unknown"}


def cleanup(store, ident, tmux):
    # Killing a pane is destructive and requires a separate, human-controlled action.
    owned_worker(store, ident, tmux)
    return {"status": "blocked", "reason": "manual cleanup required"}


def main(argv=None, environ=None, runner=run_argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-dir", default=os.path.expanduser("~/.local/state/tmux-orchestrator"))
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("preflight")
    for name in ("status", "capture", "cleanup"):
        command = sub.add_parser(name)
        command.add_argument("task")
    command = sub.add_parser("delegate")
    command.add_argument("task")
    command.add_argument("--cwd", required=True)
    command.add_argument("--runtime", choices=("omp", "claude", "codex"), required=True)
    command = sub.add_parser("reconcile")
    command.add_argument("task")
    command.add_argument("operation")
    command.add_argument("outcome", choices=("delivered", "not_delivered"))
    command.add_argument("--evidence", required=True)
    command = sub.add_parser("verify")
    command.add_argument("task")
    command.add_argument("candidate")
    command.add_argument("--evidence", required=True)
    args = parser.parse_args(argv)
    tmux = Tmux(os.environ if environ is None else environ, runner)
    try:
        if args.command == "preflight":
            result = {"status": "ready", "binding": tmux.preflight()}
        else:
            store = Store(args.state_dir)
            if args.command == "delegate":
                try:
                    store.create(args.task, {"cwd": args.cwd, "runtime": args.runtime})
                except FileExistsError:
                    if store.read(args.task).get("runtime") != args.runtime:
                        raise ValueError("task runtime mismatch")
                result = delegate(store, args.task, tmux, args.cwd)
            elif args.command == "status":
                result = store.read(args.task)
            elif args.command == "capture":
                result = capture(store, args.task, tmux)
            elif args.command == "cleanup":
                result = cleanup(store, args.task, tmux)
            elif args.command == "reconcile":
                reconcile(store, args.task, args.operation, args.outcome, args.evidence)
                result = {"status": "reconciled"}
            else:
                verify_candidate(store, args.task, args.candidate, args.evidence)
                result = {"status": "verified"}
        print(json.dumps(result, sort_keys=True))
        return 1 if result.get("status") in ("blocked", "uncertain") else 0
    except (ValueError, KeyError, OSError, subprocess.SubprocessError, UncertainOperation):
        print(json.dumps({"status": "blocked", "reason": "operation failed or requires manual reconciliation"}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
