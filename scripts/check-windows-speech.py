"""Render a short public test sentence to WAV; do not play audio or copy voices."""
import json
import os
import pathlib
import queue
import subprocess
import tempfile
import threading
import time
import wave

ROOT = pathlib.Path(__file__).resolve().parents[1]
helper = ROOT / 'resources/platforms/win32-x64/runtime/novel-speech.exe'
process = subprocess.Popen([str(helper)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
frames = queue.Queue()
def consume():
    for line in process.stdout:
        frames.put(json.loads(line))
thread = threading.Thread(target=consume, daemon=True)
thread.start()
def send(command, **args):
    process.stdin.write(json.dumps({'id': command, 'command': command, **args}, ensure_ascii=False) + '\n')
    process.stdin.flush()
def wait_for(predicate, timeout=20):
    deadline = time.monotonic() + timeout
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise RuntimeError('Windows speech did not complete within its deadline')
        frame = frames.get(timeout=remaining)
        if frame.get('error'):
            raise RuntimeError(frame['error'])
        if predicate(frame):
            return frame
try:
    send('voices')
    installed = wait_for(lambda f: f.get('id') == 'voices')['voices']
    japanese = [v for v in installed if v['culture'] == 'ja-JP']
    if not japanese:
        raise RuntimeError('No Japanese OS voice installed')
    with tempfile.TemporaryDirectory(prefix='novel-speech-') as folder:
        audio = pathlib.Path(folder) / 'public-test.wav'
        send('speak', text='吾輩は猫である。名前はまだ無い。', voice=japanese[0]['name'], rate=0, segment_id='native-japanese-test', wave_file=str(audio))
        first_word = wait_for(lambda f: f.get('type') == 'word')
        completed = wait_for(lambda f: f.get('type') == 'done')
        assert not completed['cancelled']
        send('close')
        process.stdin.close()
        process.wait(timeout=10)
        with wave.open(str(audio), 'rb') as wav:
            receipt = {'platform': 'Windows 11', 'japanese_voices': japanese, 'selected_voice': japanese[0]['name'], 'frames': wav.getnframes(), 'sample_rate': wav.getframerate(), 'duration_seconds': wav.getnframes()/wav.getframerate(), 'first_word_utf16': {'start': first_word['start'], 'length': first_word['length']}, 'played_on_speakers': False, 'checked_at': time.strftime('%Y-%m-%dT%H:%M:%S%z')}
        assert receipt['frames'] > 0
        destination = ROOT / 'docs/quality/v1.3.0/windows-speech.json'
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(json.dumps(receipt, ensure_ascii=False))
finally:
    if process.poll() is None:
        process.kill()
        process.wait(timeout=10)
    if not process.stdin.closed:
        process.stdin.close()
    process.stdout.close()
    process.stderr.close()
