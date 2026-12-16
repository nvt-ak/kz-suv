import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest

PATH = Path(__file__).resolve().parents[1] / 'scripts' / 'herdr_orchestrator.py'
spec = importlib.util.spec_from_file_location('orchestrator', PATH)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = m.Store(Path(self.tmp.name) / 'state')

    def test_ids_and_private_atomic_state(self):
        for bad in ('../x', '', '.x', 'a/b', 'a' * 129):
            with self.assertRaises(ValueError):
                self.store.create(bad, {})
        self.store.create('task-1', {'scope': 'one'})
        self.assertEqual(self.store.read('task-1')['scope'], 'one')
        self.assertEqual(self.store.root.stat().st_mode & 0o777, 0o700)
        self.assertEqual((self.store.root / 'task-1.json').stat().st_mode & 0o777, 0o600)
        with self.assertRaises(FileExistsError):
            self.store.create('task-1', {})

    def test_receipt_before_delivery_and_no_retry_on_uncertainty(self):
        self.store.create('task', {})
        class Fake:
            calls = 0
            def execute(inner, operation, payload):
                inner.calls += 1
                self.assertEqual(self.store.read('task')['operations']['start']['status'], 'pending')
                raise TimeoutError('sensitive')
        fake = Fake()
        result = m.perform(self.store, 'task', 'start', {}, fake)
        self.assertEqual(result['status'], 'uncertain')
        self.assertNotIn('sensitive', json.dumps(result))
        with self.assertRaises(m.UncertainOperation):
            m.perform(self.store, 'task', 'start', {}, fake)
        self.assertEqual(fake.calls, 1)
        m.reconcile(self.store, 'task', 'start', 'not_delivered', 'operator evidence')
        self.assertEqual(self.store.read('task')['operations']['start']['status'], 'not_delivered')

    def test_inflight_cannot_be_reconciled_and_receipt_is_redacted(self):
        self.store.create('task', {})
        started, release, reconciled = threading.Event(), threading.Event(), threading.Event()
        errors = []
        class Fake:
            def execute(inner, operation, payload):
                started.set()
                self.assertTrue(release.wait(5))
                return {'token': 'secret-value'}
        worker = threading.Thread(target=lambda: m.perform(self.store, 'task', 'start', {}, Fake()))
        def reconcile():
            try:
                m.reconcile(self.store, 'task', 'start', 'not_delivered', 'evidence')
            except ValueError as exc:
                errors.append(exc)
            finally:
                reconciled.set()
        worker.start()
        self.assertTrue(started.wait(5))
        other = threading.Thread(target=reconcile)
        other.start()
        self.assertFalse(reconciled.wait(0.2))
        release.set()
        worker.join(5)
        other.join(5)
        self.assertFalse(worker.is_alive())
        self.assertFalse(other.is_alive())
        self.assertEqual(len(errors), 1)
        self.assertEqual(self.store.read('task')['operations']['start']['status'], 'delivered')
        self.assertNotIn('secret-value', (self.store.root / 'task.json').read_text())

    def test_metadata_allowlist_and_bounded_evidence(self):
        for key in ('token', 'headers', 'transcript'):
            with self.assertRaises(ValueError):
                self.store.create('task', {key: 'secret'})
        for value in (42, 'x' * 4097):
            with self.assertRaises(ValueError):
                self.store.create('task', {'scope': value})
        self.store.create('task', {'owner': 'worker', 'runtime': 'unknown', 'cwd': '/tmp', 'scope': 'code', 'acceptance': 'tests'})
        m.set_candidate(self.store, 'task', 'abc')
        with self.assertRaises(ValueError):
            m.verify_candidate(self.store, 'task', 'abc', 'x' * 4097)
        with self.store.transaction('task') as data:
            data['operations']['start'] = {'status': 'uncertain'}
        with self.assertRaises(ValueError):
            m.reconcile(self.store, 'task', 'start', 'delivered', 'x' * 4097)

    def test_candidate_bound_verification(self):
        self.store.create('task', {})
        m.set_candidate(self.store, 'task', 'abc')
        m.verify_candidate(self.store, 'task', 'abc', 'tests passed')
        self.assertTrue(self.store.read('task')['verification']['verified'])
        m.set_candidate(self.store, 'task', 'def')
        self.assertFalse(self.store.read('task')['verification']['verified'])
        with self.assertRaises(ValueError):
            m.verify_candidate(self.store, 'task', 'abc', 'stale')

    def test_lock_serializes_updates_across_processes(self):
        self.store.create('task', {})
        with self.store.transaction('task') as data:
            data['count'] = 0
        code = '''import importlib.util,sys\ns=importlib.util.spec_from_file_location("m",sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nst=m.Store(sys.argv[2])\nfor i in range(30):\n with st.transaction("task") as d: d["count"]+=1\n'''
        processes = [subprocess.Popen([sys.executable, '-c', code, str(PATH), str(self.store.root)]) for _ in range(3)]
        self.assertEqual([p.wait() for p in processes], [0, 0, 0])
        self.assertEqual(self.store.read('task')['count'], 90)

    def test_cli_preflight_blocks_without_calls(self):
        for value, reason in [('0', 'outside Herdr'), ('1', 'runtime contract unverified')]:
            env = dict(os.environ, HERDR_ENV=value)
            p = subprocess.run([sys.executable, str(PATH), 'preflight'], env=env, capture_output=True, text=True)
            self.assertNotEqual(p.returncode, 0)
            self.assertIn(reason, json.loads(p.stdout)['reason'])

if __name__ == '__main__':
    unittest.main()
