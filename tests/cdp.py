#!/usr/bin/env python3
"""Raw Chrome DevTools Protocol harness (stdlib only).

Launches a static http.server for the project root on 127.0.0.1 and headless
Chrome with a remote-debugging port, speaks RFC6455 WebSocket by hand, drives
the page via CDP (Runtime.evaluate, Input.dispatchKeyEvent/MouseEvent,
Page.captureScreenshot) and collects console / exception / log events.
Everything (profile, artifacts) stays inside tests/artifacts/.
"""
import base64, hashlib, json, os, secrets, socket, struct, subprocess, sys
import time, urllib.request, urllib.error
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

PY = sys.executable  # we are run with python3.13 explicitly by callers
PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARTIFACTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "artifacts")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


# ---------------------------------------------------------------- websocket
class WS:
    def __init__(self, url, timeout=10):
        # url like ws://127.0.0.1:PORT/devtools/page/ID
        rest = url[5:]
        hostport, path = rest.split("/", 1); path = "/" + path
        host, port = hostport.split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=timeout)
        self.sock.settimeout(timeout)
        self.buf = b""
        key = base64.b64encode(os.urandom(16)).decode()
        req = (f"GET {path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n"
               f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n")
        self.sock.sendall(req.encode())
        resp = self._read_until(b"\r\n\r\n", timeout)
        if b"101" not in resp.split(b"\r\n")[0]:
            raise RuntimeError(f"WS handshake failed: {resp[:200]!r}")
        expect = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        if expect.encode() not in resp:
            raise RuntimeError("WS handshake accept-key mismatch")

    def _recv_some(self, timeout):
        self.sock.settimeout(timeout)
        chunk = self.sock.recv(65536)
        if not chunk:
            raise ConnectionError("websocket closed by peer")
        self.buf += chunk

    def _read_until(self, marker, timeout):
        end = time.time() + timeout
        while marker not in self.buf:
            if time.time() > end: raise TimeoutError("handshake timeout")
            self._recv_some(max(0.1, end - time.time()))
        i = self.buf.index(marker) + len(marker)
        out, self.buf = self.buf[:i], self.buf[i:]
        return out

    def send(self, text):
        data = text.encode()
        mask = os.urandom(4)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
        n = len(data)
        if n < 126: hdr = bytes([0x81, 0x80 | n])
        elif n < 65536: hdr = bytes([0x81, 0x80 | 126]) + struct.pack(">H", n)
        else: hdr = bytes([0x81, 0x80 | 127]) + struct.pack(">Q", n)
        self.sock.sendall(hdr + mask + masked)

    def _frame(self, timeout):
        """Return (fin, opcode, payload) for next frame."""
        end = time.time() + timeout
        while len(self.buf) < 2:
            if time.time() > end: raise TimeoutError("ws frame timeout")
            self._recv_some(max(0.05, end - time.time()))
        b0, b1 = self.buf[0], self.buf[1]
        fin, op = bool(b0 & 0x80), b0 & 0x0F
        masked, ln = bool(b1 & 0x80), b1 & 0x7F
        hdr = 2
        if ln == 126:
            while len(self.buf) < 4: self._recv_some(max(0.05, end - time.time()))
            ln = struct.unpack(">H", self.buf[2:4])[0]; hdr = 4
        elif ln == 127:
            while len(self.buf) < 10: self._recv_some(max(0.05, end - time.time()))
            ln = struct.unpack(">Q", self.buf[2:10])[0]; hdr = 10
        if masked: hdr += 4
        while len(self.buf) < hdr + ln:
            if time.time() > end: raise TimeoutError("ws frame body timeout")
            self._recv_some(max(0.05, end - time.time()))
        payload = self.buf[hdr:hdr + ln]; self.buf = self.buf[hdr + ln:]
        if masked:
            mask = payload[:0]  # server frames are unmasked; kept for safety
        return fin, op, payload

    def recv(self, timeout=10):
        """Next complete text message (handles fragmentation, ping/pong, close)."""
        parts = []
        while True:
            fin, op, payload = self._frame(timeout)
            if op == 9:  # ping -> pong (unmasked reply is fine from client? must mask)
                mask = os.urandom(4)
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
                self.sock.sendall(bytes([0x8A, 0x80 | len(payload)]) + mask + data)
                continue
            if op == 8: raise ConnectionError("websocket close frame")
            if op == 10: continue
            parts.append(payload)
            if fin:
                return b"".join(parts).decode("utf-8", "replace")

    def close(self):
        try: self.sock.close()
        except Exception: pass


# ------------------------------------------------------------------ chrome
class _Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


class CDPSession:
    """One page target. Collects console/exceptions/logs while awaiting replies."""

    def __init__(self, ws):
        self.ws = ws; self._id = 0
        self.console = []; self.exceptions = []; self.logs = []; self.events = []

    def _pump_until(self, want_id, timeout):
        end = time.time() + timeout
        while time.time() < end:
            try:
                msg = json.loads(self.ws.recv(timeout=max(0.05, end - time.time())))
            except TimeoutError:
                break
            self.events.append(msg)
            m = msg.get("method", "")
            if m == "Runtime.consoleAPICalled":
                p = msg.get("params", {})
                args = []
                for a in p.get("args", []):
                    args.append(a.get("value", a.get("description", "")))
                self.console.append({"type": p.get("type"), "args": [str(x)[:500] for x in args]})
            elif m == "Runtime.exceptionThrown":
                d = msg.get("params", {}).get("exceptionDetails", {})
                self.exceptions.append({
                    "text": d.get("text", ""),
                    "url": (d.get("url") or ""), "line": d.get("lineNumber"), "col": d.get("columnNumber"),
                    "desc": str((d.get("exception") or {}).get("description", ""))[:600],
                    "stack": str((d.get("exception") or {}).get("description", ""))[:600]})
            elif m == "Log.entryAdded":
                e = msg.get("params", {}).get("entry", {})
                self.logs.append({"level": e.get("level"), "text": e.get("text", "")[:500],
                                  "url": e.get("url", "")})
            if msg.get("id") == want_id:
                return msg
        raise TimeoutError(f"CDP id={want_id} timeout; events seen={len(self.events)}")

    def call(self, method, params=None, timeout=15):
        self._id += 1; mid = self._id
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        resp = self._pump_until(mid, timeout)
        if "error" in resp:
            raise RuntimeError(f"{method} -> {resp['error']}")
        return resp.get("result", {})

    def evaluate(self, expr, timeout=15, await_promise=False):
        r = self.call("Runtime.evaluate", {
            "expression": expr, "returnByValue": True, "awaitPromise": await_promise,
            "generatePreview": False}, timeout=timeout)
        if r.get("exceptionDetails"):
            d = r["exceptionDetails"]
            desc = str((d.get("exception") or {}).get("description", d.get("text", "")))
            raise RuntimeError(f"JS exception: {desc[:800]}")
        return (r.get("result") or {}).get("value")

    def navigate(self, url, timeout=20):
        self.call("Page.navigate", {"url": url}, timeout=timeout)

    def screenshot(self, path):
        r = self.call("Page.captureScreenshot", {"format": "png", "fromSurface": True}, timeout=20)
        data = base64.b64decode(r["data"])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f: f.write(data)
        return path, len(data)

    # ---- synthetic input -------------------------------------------------
    _VK = {"Space": 32, "Enter": 13, "Escape": 27, "Tab": 9, "ShiftLeft": 16, "ShiftRight": 16}
    _VK.update({f"Key{c}": ord(c) for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"})
    _VK.update({f"Digit{d}": 48 + int(d) for d in "0123456789"})
    _VK.update({"ArrowUp": 38, "ArrowDown": 40, "ArrowLeft": 37, "ArrowRight": 39})

    def key(self, code, down=True):
        vk = self._VK.get(code, 0)
        key = code.replace("Key", "").replace("Digit", "").replace("Left", "").replace("Right", "")
        if code == "Space": key = " "
        elif code == "Escape": key = "Escape"
        elif code == "Enter": key = "Enter"
        elif code == "Tab": key = "Tab"
        elif code.startswith("Arrow"): key = code
        self.call("Input.dispatchKeyEvent", {
            "type": "keyDown" if down else "keyUp", "key": key, "code": code,
            "windowsVirtualKeyCode": vk, "nativeVirtualKeyCode": vk,
            "autoRepeat": False}, timeout=10)

    def key_down(self, code): self.key(code, True)
    def key_up(self, code): self.key(code, False)
    def tap(self, code, hold=0.12):
        self.key(code, True); time.sleep(hold); self.key(code, False)

    def mouse(self, x, y, kind, button="left", buttons=0, click=0):
        self.call("Input.dispatchMouseEvent", {
            "type": kind, "x": float(x), "y": float(y), "button": button,
            "buttons": buttons, "clickCount": click}, timeout=10)

    def click(self, x, y):
        self.mouse(x, y, "mouseMoved")
        self.mouse(x, y, "mousePressed", buttons=1, click=1)
        time.sleep(0.08)
        self.mouse(x, y, "mouseReleased", buttons=0, click=1)

    def mouse_down(self, x, y):
        self.mouse(x, y, "mouseMoved"); self.mouse(x, y, "mousePressed", buttons=1, click=1)

    def mouse_up(self, x, y):
        self.mouse(x, y, "mouseReleased", buttons=0, click=1)


class Harness:
    def __init__(self, width=1280, height=720):
        os.makedirs(ARTIFACTS, exist_ok=True)
        self.port = free_port(); self.debug_port = free_port()
        self.server = None; self.chrome = None; self.session = None
        self.width = width; self.height = height

    def __enter__(self): return self.start()

    def __exit__(self, *a): self.stop()

    def start(self):
        handler = lambda *a, **k: _Quiet(*a, directory=PROJECT, **k)
        self.server = ThreadingHTTPServer(("127.0.0.1", self.port), handler)
        Thread(target=self.server.serve_forever, daemon=True).start()
        profile = os.path.join(ARTIFACTS, "chrome-profile")
        os.makedirs(profile, exist_ok=True)
        self.chrome = subprocess.Popen([
            CHROME, f"--remote-debugging-port={self.debug_port}",
            f"--user-data-dir={profile}", "--headless=new", "--disable-gpu",
            "--no-sandbox", "--disable-dev-shm-usage", "--no-first-run",
            "--no-default-browser-check", "--mute-audio",
            f"--window-size={self.width},{self.height}",
            "--remote-allow-origins=*", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ws_url = self._wait_target(20)
        self.session = CDPSession(WS(ws_url, timeout=15))
        s = self.session
        s.call("Page.enable"); s.call("Runtime.enable"); s.call("Log.enable")
        try: s.call("Network.enable")
        except Exception: pass
        s.call("Emulation.setDeviceMetricsOverride", {
            "width": self.width, "height": self.height, "deviceScaleFactor": 1, "mobile": False})
        return self

    def _wait_target(self, timeout):
        end = time.time() + timeout; last = ""
        while time.time() < end:
            try:
                with urllib.request.urlopen(
                        f"http://127.0.0.1:{self.debug_port}/json/list", timeout=3) as r:
                    targets = json.loads(r.read())
                for t in targets:
                    if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                        return t["webSocketDebuggerUrl"]
            except Exception as e:
                last = str(e)
            time.sleep(0.3)
        raise RuntimeError(f"Chrome debug target never appeared: {last}")

    @property
    def url_base(self): return f"http://127.0.0.1:{self.port}"

    def goto(self, path, settle=1.2):
        self.session.navigate(self.url_base + path)
        # poll for document readiness
        end = time.time() + 15
        while time.time() < end:
            try:
                if self.session.evaluate("document.readyState") in ("complete", "interactive"):
                    break
            except Exception:
                pass
            time.sleep(0.25)
        time.sleep(settle)

    def errors(self):
        s = self.session
        out = []
        for c in s.console:
            if c["type"] in ("error", "assert"):
                out.append({"kind": "console." + c["type"], "text": " ".join(c["args"])})
        for e in s.exceptions:
            out.append({"kind": "exception", "text": f"{e['text']} {e['desc']}", "url": e.get("url"), "line": e.get("line")})
        for l in s.logs:
            if l["level"] in ("error",):
                out.append({"kind": "log.error", "text": l["text"], "url": l.get("url")})
        return out

    def stop(self):
        try:
            if self.session: self.session.ws.close()
        except Exception: pass
        for p in (self.chrome,):
            try:
                if p and p.poll() is None:
                    p.terminate()
                    try: p.wait(timeout=5)
                    except Exception: p.kill()
            except Exception: pass
        try:
            if self.server: self.server.shutdown()
        except Exception: pass
