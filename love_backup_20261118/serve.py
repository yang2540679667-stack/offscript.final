# -*- coding: utf-8 -*-
"""Static server + AI image proxy for the love project.

Why this exists: python -m http.server lets the browser cache .js/.css, so
edits to dialogue.js silently keep running the OLD copy until a hard refresh.
This handler sends no-store on every response, so a normal refresh is enough.

Added: POST /api/generate — a tiny proxy in front of DashScope (Aliyun)
text-to-image. The browser never sees the API key; it only talks to this
process. Flow: submit async task -> poll -> download bytes -> return PNG.

Key location: config.json next to this file, {"dashscope_api_key": "sk-..."}.
Re-read on every request, so filling the key needs no server restart.

Usage: python serve.py [port] [root]
"""
import functools
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))

DASHSCOPE_BASE = 'https://dashscope.aliyuncs.com/api/v1'
IMAGE_MODEL = 'wanx2.1-t2i-turbo'
IMAGE_SIZE = '1280*720'          # landscape, matches a desktop browser bg
POLL_INTERVAL = 2.0              # seconds between task polls
POLL_TIMEOUT = 90.0              # give up after this long

STYLE_SUFFIX = (
    'extremely out-of-focus 35mm film still, heavy film grain, low contrast, '
    'desaturated, dreamlike faded memory, soft bokeh, dissolving edges, '
    'no text, no sharp edges'
)
NEGATIVE_PROMPT = (
    'text, watermark, logo, signature, sharp focus, high contrast, '
    ' oversaturated, cartoon, anime style, modern clean look'
)


def load_api_key():
    """Read config.json next to this file; return the key or None."""
    try:
        with io.open(os.path.join(HERE, 'config.json'), encoding='utf-8') as f:
            return (json.load(f).get('dashscope_api_key') or '').strip() or None
    except (OSError, ValueError):
        return None


def dashscope_request(url, key, payload=None):
    """One HTTP call to DashScope. Returns parsed JSON dict."""
    headers = {
        'Authorization': 'Bearer ' + key,
        'Content-Type': 'application/json',
    }
    data = None
    if payload is not None:
        data = json.dumps(payload).encode('utf-8')
        headers['X-DashScope-Async'] = 'enable'
    req = urllib.request.Request(url, data=data, headers=headers, method='POST' if data else 'GET')
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode('utf-8'))


def generate_image(prompt, seed=None):
    """Submit + poll + fetch. Returns (png_bytes, error_string). One of them is None."""
    key = load_api_key()
    if not key:
        return None, 'no api key: put {"dashscope_api_key": "sk-..."} into config.json next to serve.py'

    submit_payload = {
        'model': IMAGE_MODEL,
        'input': {'prompt': prompt, 'negative_prompt': NEGATIVE_PROMPT},
        'parameters': {'size': IMAGE_SIZE, 'n': 1, 'prompt_extend': True},
    }
    if seed is not None:
        submit_payload['parameters']['seed'] = int(seed)

    try:
        res = dashscope_request(DASHSCOPE_BASE + '/services/aigc/text2image/image-synthesis',
                                key, submit_payload)
    except urllib.error.HTTPError as e:
        detail = e.read().decode('utf-8', 'replace')[:300]
        return None, 'submit failed http %d: %s' % (e.code, detail)
    except Exception as e:
        return None, 'submit failed: %s' % e

    task_id = (res.get('output') or {}).get('task_id')
    if not task_id:
        return None, 'submit returned no task_id: %s' % json.dumps(res)[:300]

    # poll until finished
    deadline = time.time() + POLL_TIMEOUT
    status_url = DASHSCOPE_BASE + '/tasks/' + task_id
    while time.time() < deadline:
        time.sleep(POLL_INTERVAL)
        try:
            res = dashscope_request(status_url, key)
        except Exception as e:
            return None, 'poll failed: %s' % e
        status = (res.get('output') or {}).get('task_status')
        if status == 'SUCCEEDED':
            break
        if status in ('FAILED', 'CANCELED', 'UNKNOWN'):
            msg = json.dumps(res.get('output') or res)[:300]
            return None, 'task %s: %s' % (status, msg)
    else:
        return None, 'task timed out after %.0fs (task_id %s)' % (POLL_TIMEOUT, task_id)

    url = ((res.get('output') or {}).get('results') or [{}])[0].get('url')
    if not url:
        return None, 'task succeeded but no image url: %s' % json.dumps(res)[:300]

    try:
        with urllib.request.urlopen(url, timeout=30) as resp:
            return resp.read(), None
    except Exception as e:
        return None, 'download failed: %s' % e


class NoCacheHandler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'   # keep-alive so the page loads fast

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # quiet console

    # ---- the AI proxy branch -------------------------------------------
    def do_POST(self):
        if self.path.rstrip('/').endswith('/api/generate'):
            return self.handle_generate()

        self.send_error(404)

    def handle_generate(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(length).decode('utf-8') or '{}') if length else {}
        except ValueError:
            return self.json_error(400, 'bad json body')

        prompt = (body.get('prompt') or '').strip()
        if not prompt:
            return self.json_error(400, 'missing "prompt"')
        if len(prompt) > 2000:
            prompt = prompt[:2000]
        seed = body.get('seed')

        png, err = generate_image(prompt, seed)
        if err:
            print('[generate] FAIL:', err)
            return self.json_error(502, err)

        self.send_response(200)
        self.send_header('Content-Type', 'image/png')
        self.send_header('Content-Length', str(len(png)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(png)
        print('[generate] ok, %d bytes' % len(png))

    def json_error(self, code, msg):
        payload = json.dumps({'error': msg}).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_OPTIONS(self):
        # allow the page (served from same origin anyway) to preflight
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '600')
        self.end_headers()


def resolve_root(arg):
    """Find a directory that really contains the page, and the URL that reaches it.

    The page sits in <something>/love/index.html, so the server root must be the
    PARENT of this folder. Passing the wrong root (or the page folder itself)
    used to hand out a bare 404 with no clue why, so try the obvious candidates.
    """
    cands = []
    if arg:
        cands.append(os.path.abspath(arg))
    cands += [os.path.dirname(HERE), HERE, os.path.dirname(os.path.dirname(HERE))]
    seen = set()
    for c in cands:
        if c in seen:
            continue
        seen.add(c)
        if os.path.isfile(os.path.join(c, 'love', 'index.html')):
            return c, '/love/index.html'
        if os.path.isfile(os.path.join(c, 'index.html')):
            return c, '/index.html'
    return (os.path.abspath(arg) if arg else os.path.dirname(HERE)), '/love/index.html'


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8788
    root, page_path = resolve_root(sys.argv[2] if len(sys.argv) > 2 else None)
    handler = functools.partial(NoCacheHandler, directory=root)
    print('serving %s' % root)
    print('open  http://localhost:%d%s' % (port, page_path))
    print('no-cache enabled - a normal refresh always loads the newest files')
    print('ai proxy      - POST /api/generate (key: %s)' %
          ('config.json OK' if load_api_key() else 'MISSING - fill config.json'))
    ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()


if __name__ == '__main__':
    main()
