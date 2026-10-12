"""Linux real-process lifetime tests, with a bounded synthetic converter only."""
import os
import json
import pathlib
import signal
import sys
import tempfile
import time
import unittest

import test_core as fixture


@unittest.skipUnless(sys.platform.startswith('linux') and not fixture.WINE,
                     'Linux supervisor; Windows Job Objects have separate tests')
class ConverterLifetimeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='novel-converter-lifetime-')
        self.root = pathlib.Path(self.tmp.name)
        self.tools = self.root / 'tools 日本語 空白'
        (self.tools / 'bin').mkdir(parents=True)
        self.marker = self.root / 'heartbeat'
        self.pids = self.root / 'pids'
        self.rpc = None
        self.owned_pids = []

    def tearDown(self):
        if self.rpc:
            self.rpc.close()
        if self.pids.exists():
            self.owned_pids = list(map(int, self.pids.read_text().split()))
        for pid in self.owned_pids:
            descriptor = None
            try:
                descriptor = os.pidfd_open(pid)
                cmdline = pathlib.Path(f'/proc/{pid}/cmdline').read_bytes()
                if str(self.root).encode() in cmdline:
                    signal.pidfd_send_signal(descriptor, signal.SIGKILL)
            except (ProcessLookupError, FileNotFoundError):
                pass
            finally:
                if descriptor is not None:
                    os.close(descriptor)
        self.tmp.cleanup()

    def start(self, normal_exit=False, inherit_output=False, finish_code=0, wait_heartbeat=True):
        code = (f"import time,pathlib; p=pathlib.Path({str(self.marker)!r});\n"
                "while True:\n with p.open('ab') as stream: stream.write(b'x')\n time.sleep(.02)")
        engine = self.tools / 'bin/pandoc'
        output = '' if inherit_output else ',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL'
        ast = json.dumps({'pandoc-api-version': [1,23,1], 'meta': {}, 'blocks': [{'t':'Para','c':[{'t':'Str','c':'本文'}]}]}, ensure_ascii=False)
        ending = ('time.sleep(.2)\n'
                  + f'text={ast!r} if sys.argv[sys.argv.index("-t")+1] == "json" else "<html>完了</html>"\n'
                  + 'if "-o" in sys.argv: pathlib.Path(sys.argv[sys.argv.index("-o")+1]).write_text(text,encoding="utf8")\n'
                  + 'else: sys.stdout.write(text)\n'
                  + f'sys.exit({finish_code})\n') if normal_exit else 'time.sleep(120)\n'
        engine.write_text('#!/usr/bin/env python3\nimport subprocess,sys,time,os,pathlib\nassert "NOVEL_RPC_TOKEN" not in os.environ\nassert "NOVEL_PARENT_PID" not in os.environ\n'
                          f'child=subprocess.Popen([sys.executable,"-c",{code!r}]{output})\n'
                          f'with pathlib.Path({str(self.pids)!r}).open("a") as stream: stream.write(str(os.getpid())+" "+str(child.pid)+"\\n")\n'
                          + ending, encoding='utf8')
        engine.chmod(0o755)
        self.rpc = fixture.RPC(self.root / 'workspace 日本語', self.tools)
        self.pid = self.rpc.call('project.create', {'name': '異常終了の検証'})['id']
        self.node = self.rpc.call('node.create', {'project_id': self.pid, 'kind': 'scene',
                                                'title': '本文', 'content': '保存済み。𠮷😀\r\n次の行。'})
        self.job = self.rpc.call('export.submit', {'project_id': self.pid,
                                                 'format': 'html' if normal_exit else 'pdf', 'preset': {}})['job_id']
        if not wait_heartbeat:
            return
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if self.marker.exists() and self.marker.stat().st_size >= 2:
                self.owned_pids = list(map(int, self.pids.read_text().split()))
                return
            time.sleep(.02)
        self.fail('Converter descendant did not start')

    def stopped(self):
        self.owned_pids = list(map(int, self.pids.read_text().split()))
        deadline = time.monotonic() + 5
        for pid in self.owned_pids:
            while time.monotonic() < deadline:
                status = pathlib.Path(f'/proc/{pid}/stat')
            try:
                process_state = status.read_text().split(') ', 1)[1]
            except FileNotFoundError:
                # The expected process exit can remove /proc/<pid>/stat
                # between an existence check and the read itself.
                break
            if process_state.startswith('Z'):
                    break
                time.sleep(.02)
            else:
                self.fail(f'Fixture process still running: {pid}')
        before = self.marker.stat().st_size
        time.sleep(.15)
        self.assertEqual(self.marker.stat().st_size, before)

    def preserved(self):
        self.assertEqual(self.rpc.call('document.read', {'project_id': self.pid,
                          'node_id': self.node['id']})['content'], '保存済み。𠮷😀\r\n次の行。')

    def test_forced_core_exit_stops_converter_grandchild_and_reopens_saved_text(self):
        self.start()
        self.rpc.p.kill()
        self.rpc.p.wait()
        self.stopped()
        self.rpc.close()
        self.rpc.start()
        previous = next(row for row in self.rpc.call('export.list', {'project_id': self.pid}) if row['id'] == self.job)
        self.assertEqual(previous['state'], 'failed')
        self.assertTrue(any('INTERRUPTED:' in message for message in previous['diagnostics']))
        self.preserved()

    def test_cancel_stops_converter_group_and_preserves_manuscript(self):
        self.start()
        self.rpc.call('export.cancel', {'job_id': self.job})
        self.stopped()
        self.assertEqual(self.rpc.call('export.status', {'job_id': self.job})['state'], 'cancelled')
        self.preserved()

    def test_memory_release_stops_converter_group(self):
        self.start()
        self.assertGreaterEqual(self.rpc.call('runtime.release_memory')['cancelled'], 1)
        self.stopped()
        self.preserved()

    def test_normal_engine_exit_closes_inherited_pipes_and_stops_background_child(self):
        self.start(normal_exit=True, inherit_output=True)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            job = self.rpc.call('export.status', {'job_id': self.job})
            if job['state'] not in ['queued', 'running']:
                break
            time.sleep(.02)
        self.assertEqual(job['state'], 'succeeded', job)
        self.stopped()
        self.preserved()

    def test_failing_engine_closes_pipes_preserves_error_and_saved_text(self):
        self.start(normal_exit=True, inherit_output=True, finish_code=7)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            job = self.rpc.call('export.status', {'job_id': self.job})
            if job['state'] not in ['queued', 'running']:
                break
            time.sleep(.02)
        self.assertEqual(job['state'], 'failed')
        self.assertTrue(any('CONVERT:' in message and 'exit status: 7' in message for message in job['diagnostics']), job)
        self.stopped()
        self.preserved()

    def test_core_exit_during_startup_does_not_leave_a_late_converter(self):
        self.start(wait_heartbeat=False)
        self.rpc.p.kill()
        self.rpc.p.wait()
        time.sleep(.2)
        before = self.marker.stat().st_size if self.marker.exists() else 0
        time.sleep(.2)
        after = self.marker.stat().st_size if self.marker.exists() else 0
        self.assertEqual(after, before)
        if self.pids.exists():
            self.stopped()
