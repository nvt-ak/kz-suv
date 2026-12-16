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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_subparsers(dest='command', required=True).add_parser('preflight')
    parser.parse_args()
    reason = 'outside Herdr' if os.environ.get('HERDR_ENV') != '1' else 'runtime contract unverified'
    print(json.dumps({'status': 'blocked', 'reason': reason}))
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
