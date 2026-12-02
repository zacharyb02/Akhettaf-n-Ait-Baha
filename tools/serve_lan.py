#!/usr/bin/env python3
"""Sert le jeu (et garde le portefeuille de chaque joueur), sur ce PC ou pour les PC du même réseau local.

    python tools/serve_lan.py --local    # ce PC seulement : http://localhost:8000/
    python tools/serve_lan.py            # + les PC du même réseau local (port 8000)
    python tools/serve_lan.py 8080       # autre port

- Réseau : écoute sur l'adresse de la carte réseau qui mène à Internet (celle de la route par défaut) et n'accepte
  que les clients du même sous-réseau, plus ce PC : si l'adresse du PC est publique (réseau d'entreprise ou d'école),
  un simple `python -m http.server` serait joignable depuis Internet.
- Ne sert que le jeu : refuse les fichiers et dossiers cachés (.git, .saves…) et le dossier tools/.
- Portefeuilles : chaque joueur (son nom) cumule l'argent gagné partie après partie, dans .saves/players.json.
    GET  /api/players/<nom>   -> {"name", "money", "rides", "best", "games"}
    POST /api/players/<nom>   {"money": +/-, "rides": +, "games": +, "best": n}  (ajouts, pas des totaux)
    GET  /api/leaderboard     -> les 10 plus riches
"""
import ipaddress
import json
import re
import socket
import subprocess
import sys
import threading
import time
import unicodedata
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
BLOCKED_TOP = {"tools"}
SAVES = ROOT / ".saves" / "players.json"
NAME_RE = re.compile(r"^[\w' -]{1,20}$")
MAX_DELTA = 5000      # Dhs par envoi, au plus (une course rapporte 6 à 30 Dhs)


def local_network():
    """Adresse IPv4 de la carte qui porte la route par défaut, et son sous-réseau."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))          # aucun paquet envoyé : sert juste à choisir l'interface sortante
        ip = s.getsockname()[0]
    finally:
        s.close()
    prefix = 24
    if sys.platform == "win32":               # longueur de préfixe réelle de cette adresse
        try:
            out = subprocess.run(["powershell", "-NoProfile", "-Command",
                                  f"(Get-NetIPAddress -IPAddress {ip}).PrefixLength"],
                                 capture_output=True, text=True, timeout=10).stdout.strip()
            prefix = int(out.splitlines()[-1])
        except Exception:
            pass
    return ip, ipaddress.ip_network(f"{ip}/{prefix}", strict=False)


class Bank:
    """Portefeuilles des joueurs, dans un fichier JSON (écriture atomique, un verrou pour tous les fils)."""

    def __init__(self, path: Path):
        self.path, self.lock = path, threading.Lock()
        try:
            self.players = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.players = {}

    @staticmethod
    def clean(name: str):
        name = " ".join(unicodedata.normalize("NFC", name).split())
        return name if NAME_RE.match(name) else None

    def get(self, name):
        p = self.players.get(name.casefold())
        return dict(p) if p else {"name": name, "money": 0, "rides": 0, "best": 0, "games": 0}

    def add(self, name, d):
        num = lambda k, lo, hi: int(max(lo, min(hi, int(d.get(k, 0) or 0))))
        with self.lock:
            p = self.get(name)
            p["name"] = name
            p["money"] += num("money", -MAX_DELTA, MAX_DELTA)  # peut passer sous zéro : les amendes se paient
            p["rides"] += num("rides", 0, 100)
            p["games"] += num("games", 0, 10)
            p["best"] = max(p["best"], num("best", 0, 100000))
            p["updated"] = int(time.time())
            self.players[name.casefold()] = p
            self.path.parent.mkdir(exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.players, ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(self.path)
            return dict(p)

    def top(self, n=10):
        with self.lock:
            ps = sorted(self.players.values(), key=lambda p: -p["money"])[:n]
        return [{k: p[k] for k in ("name", "money", "rides", "best")} for p in ps]


class GameHandler(SimpleHTTPRequestHandler):
    allowed = None   # sous-réseau autorisé (None : ce PC seulement)
    bank = None

    def _client_ok(self):
        addr = ipaddress.ip_address(self.client_address[0])
        return addr.is_loopback or (self.allowed is not None and addr in self.allowed)

    def _path_ok(self):
        parts = [p for p in unquote(urlsplit(self.path).path).split("/") if p]
        if any(p.startswith(".") for p in parts):
            return False
        return not (parts and parts[0] in BLOCKED_TOP)

    def _guard(self):
        if not self._client_ok():
            self.send_error(403, "Réservé au réseau local")
            return False
        if not self._path_ok():
            self.send_error(404)
            return False
        return True

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _api(self, method):
        path = unquote(urlsplit(self.path).path)
        if path == "/api/leaderboard" and method == "GET":
            return self._json(self.bank.top())
        m = re.fullmatch(r"/api/players/(.+)", path)
        if not m:
            return self._json({"error": "inconnu"}, 404)
        name = self.bank.clean(m.group(1))
        if not name:
            return self._json({"error": "nom invalide (1 à 20 lettres, chiffres, espaces, - ou ')"}, 400)
        if method == "GET":
            return self._json(self.bank.get(name))
        try:
            n = min(int(self.headers.get("Content-Length") or 0), 4096)
            d = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(d, dict):
                raise ValueError
        except (ValueError, TypeError):
            return self._json({"error": "JSON attendu"}, 400)
        return self._json(self.bank.add(name, d))

    def _range(self):
        """Requête « Range » sur un fichier (la radio démarre à un moment au hasard : le navigateur ne lit que la fin
        du fichier). Répond 206 avec la plage ; False si pas de Range exploitable (réponse complète habituelle)."""
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", (self.headers.get("Range") or "").strip())
        path = Path(self.translate_path(self.path))
        if not m or m.groups() == ("", "") or not path.is_file():
            return False
        size, (a, b) = path.stat().st_size, m.groups()
        start, end = (max(0, size - int(b)), size - 1) if a == "" else (int(a), min(size - 1, int(b)) if b else size - 1)
        if start >= size or start > end:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        with path.open("rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                chunk = f.read(min(1 << 16, left))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break                          # le navigateur annule la requête quand on zappe : normal
                left -= len(chunk)
        return True

    def do_GET(self):
        if self._guard():
            if self.path.startswith("/api/"):
                self._api("GET")
            elif not self._range():
                super().do_GET()

    def do_HEAD(self):
        if self._guard():
            super().do_HEAD()

    def do_POST(self):
        if self._guard():
            if self.path.startswith("/api/"):
                self._api("POST")
            else:
                self.send_error(405)

    def end_headers(self):                     # toujours revérifier : chaque modif arrive au rechargement
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Accept-Ranges", "bytes")   # lecture audio à partir de n'importe quel moment
        super().end_headers()

    def list_directory(self, path):            # pas de listing de dossiers
        self.send_error(404)
        return None


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    local_only = "--local" in sys.argv
    port = int(args[0]) if args else 8000
    GameHandler.bank = Bank(SAVES)
    handler = partial(GameHandler, directory=str(ROOT))
    servers = [ThreadingHTTPServer(("127.0.0.1", port), handler)]
    if not local_only:
        ip, net = local_network()
        GameHandler.allowed = net
        servers.append(ThreadingHTTPServer((ip, port), handler))
    for s in servers[1:]:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    print(f"Taxi n'Ait Baha — sur ce PC : http://localhost:{port}/")
    if not local_only:
        print(f"Sur les PC du réseau local : http://{ip}:{port}/  (accès limité au sous-réseau {net})")
    print(f"Portefeuilles des joueurs : {SAVES.relative_to(ROOT)} ; Ctrl+C pour arrêter.", flush=True)
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
