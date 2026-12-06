"""Extend the pinned Cedar T1 fixture with an integrity-checked offline shell."""
import base64
import hashlib
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "cedar-t2-hosted-restart"
destination = Path(sys.argv[1])
subprocess.run(
    [sys.executable, str(BASE / "build_fixture.py"), str(destination), sys.argv[2]],
    check=True,
)

script = b"\n".join(
    (destination / name).read_bytes().replace(b"\r\n", b"\n")
    for name in ("verify.js", "app.js")
)
assert b"</script" not in script.lower()
shell = (
    b'<!doctype html><meta charset="utf-8"><title>Cedar cold origin fixture</title>'
    b'<h1>Cedar cold origin fixture</h1><script>' + script + b'</script>'
)
csp = (
    "default-src 'none'; script-src 'sha256-"
    + base64.b64encode(hashlib.sha256(script).digest()).decode("ascii")
    + "'; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'"
)
(destination / "cold.html").write_bytes(shell)
worker = (HERE / "worker.js").read_text(encoding="utf-8")
worker = "const pin = " + json.dumps(hashlib.sha256(shell).hexdigest()) + ";\n" + worker
worker = "const policy = " + json.dumps(csp) + ";\n" + worker
(destination / "worker.js").write_text(worker, encoding="utf-8")
server_path = destination / "server.cjs"
server = server_path.read_text(encoding="utf-8")
anchor = "  if (url.pathname === '/') {"
assert server.count(anchor) == 1
server = server.replace(anchor, """
  if (url.pathname === '/cold.html' || url.pathname === '/worker.js') {
    const shell = url.pathname === '/cold.html';
    const headers = {
      'content-type': shell ? 'text/html;charset=utf-8' : 'text/javascript;charset=utf-8',
      'cache-control': 'no-store',
    };
    if (shell) headers['content-security-policy'] = CSP;
    res.writeHead(200, headers).end(await fs.readFile(path.join(__dirname, url.pathname.slice(1))));
    return;
  }
""" + anchor)
server_path.write_text("const CSP = " + json.dumps(csp) + ";\n" + server, encoding="utf-8")
