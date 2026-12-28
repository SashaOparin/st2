#!/usr/bin/env python3
"""Tiny API for ST2 Squad Finder.

Serves JSON on 127.0.0.1:8091; nginx exposes it at /api/ on the site.
Only the public player list is stored. No authentication, no secrets.
"""

import json
import os
import re
import sqlite3
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "players.db")
MAX_BODY = 3 * 1024 * 1024
MAX_SCREENSHOT = 2.5 * 1024 * 1024
MAX_ROWS = 200
SCREENSHOT_RE = re.compile(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")

ALLOWED_PLATFORMS = {"pc", "android", "ios"}
ALLOWED_RANKS = {"bronze", "silver", "gold", "phoenix", "ranger", "champion", "master", "elite", "legend"}
ALLOWED_STYLES = {"sniper", "rgg", "tank", "team"}
ALLOWED_MIC = {"yes", "no", "text"}

RATE_LIMIT_READ = 120
RATE_LIMIT_WRITE = 10
RATE_WINDOW = 60.0
_hits = {}
_hits_lock = threading.Lock()


def connect():
    conn = sqlite3.connect(DB_PATH, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def init_db():
    conn = connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS players (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nick TEXT NOT NULL,
                platform TEXT NOT NULL,
                rank TEXT NOT NULL,
                region TEXT NOT NULL DEFAULT '',
                styles TEXT NOT NULL,
                mic TEXT NOT NULL,
                contact TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                screenshot TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )
        columns = {row[1] for row in conn.execute("PRAGMA table_info(players)")}
        if "screenshot" not in columns:
            conn.execute("ALTER TABLE players ADD COLUMN screenshot TEXT NOT NULL DEFAULT ''")
        conn.commit()
    finally:
        conn.close()


def clean_text(value, max_length):
    if not isinstance(value, str):
        return None
    value = value.replace("\u0000", " ").strip()
    value = re.sub(r"[\x00-\x1f\x7f]", " ", value)
    value = re.sub(r"\s+", " ", value)
    value = value.strip()
    if len(value) > max_length:
        return None
    return value


def valid_nick(value):
    if not isinstance(value, str):
        return False
    if not (2 <= len(value) <= 24):
        return False
    return re.fullmatch(r"[^\s<>\"/\\]{2,24}", value) is not None


def serialize(row):
    try:
        styles = json.loads(row["styles"])
    except (TypeError, ValueError):
        styles = []
    return {
        "id": row["id"],
        "nick": row["nick"],
        "platform": row["platform"],
        "rank": row["rank"],
        "region": row["region"],
        "styles": styles,
        "mic": row["mic"],
        "contact": row["contact"],
        "note": row["note"],
        "screenshot": row["screenshot"] or "",
        "created_at": row["created_at"],
    }


def rate_ok(ip, action, limit):
    key = f"{ip}:{action}"
    now = time.monotonic()
    with _hits_lock:
        if len(_hits) > 2000:
            for key, stamps in list(_hits.items()):
                if not stamps:
                    _hits.pop(key, None)
        stamps = _hits.setdefault(key, [])
        while stamps and now - stamps[0] > RATE_WINDOW:
            stamps.pop(0)
        if len(stamps) >= limit:
            return False
        stamps.append(now)
        return True


class Handler(BaseHTTPRequestHandler):
    server_version = "st2squad"
    protocol_version = "HTTP/1.1"

    def send_json(self, status, payload, extra_headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for key, value in extra_headers.items():
                self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def send_error_json(self, status, message):
        self.send_json(status, {"error": message})

    def client_ip(self):
        forwarded = self.headers.get("X-Forwarded-For", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
        real_ip = self.headers.get("X-Real-IP")
        if real_ip:
            return real_ip.strip()
        return self.client_address[0]

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/api/players", "/api/players/"):
            if not rate_ok(self.client_ip(), "read", RATE_LIMIT_READ):
                self.send_json(429, {"error": "Слишком много запросов. Подожди немного."}, {"Retry-After": "60"})
                return
            conn = connect()
            try:
                rows = conn.execute(
                    "SELECT * FROM players ORDER BY created_at DESC, id DESC LIMIT ?",
                    (MAX_ROWS,),
                ).fetchall()
            finally:
                conn.close()
            self.send_json(200, [serialize(row) for row in rows])
            return
        if path in ("/api/health", "/api/health/"):
            self.send_json(200, {"ok": True})
            return
        self.send_error_json(404, "Не найдено")

    def do_POST(self):
        path = urlparse(self.path).path
        if path not in ("/api/players", "/api/players/"):
            self.send_error_json(404, "Не найдено")
            return

        if not rate_ok(self.client_ip(), "write", RATE_LIMIT_WRITE):
            self.send_json(429, {"error": "Слишком много отправок. Подожди немного."}, {"Retry-After": "60"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error_json(400, "Некорректная длина запроса")
            return

        if length <= 0:
            self.send_error_json(400, "Пустой запрос")
            return
        if length > MAX_BODY:
            self.send_error_json(413, "Запрос слишком большой")
            return

        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_error_json(400, "Некорректный JSON")
            return

        if not isinstance(data, dict):
            self.send_error_json(400, "Ожидается JSON-объект")
            return

        if data.get("website"):
            self.send_error_json(400, "Запрос отклонён")
            return

        nick = clean_text(data.get("nick"), 24)
        contact = clean_text(data.get("contact"), 120)
        platform = data.get("platform")
        rank = data.get("rank")
        mic = data.get("mic")
        styles = data.get("styles", [])
        screenshot = data.get("screenshot", "")

        region_raw = data.get("region", "")
        note_raw = data.get("note", "")
        if region_raw is None:
            region_raw = ""
        if note_raw is None:
            note_raw = ""

        errors = []
        if not isinstance(region_raw, str) or len(region_raw) > 60:
            errors.append("Регион длинной 60 символов")
        if not isinstance(note_raw, str) or len(note_raw) > 240:
            errors.append("Описание длинной 240 символов")
        region = clean_text(region_raw, 60) or ""
        note = clean_text(note_raw, 240) or ""
        if not valid_nick(nick):
            errors.append("Ник должен быть от 2 до 24 символов без пробелов и угловых скобок")
        if contact is None or not (3 <= len(contact) <= 120):
            errors.append("Контакт должен быть от 3 до 120 символов")
        if "<" in contact or ">" in contact:
            errors.append("В контакте недопустимы угловые скобки")
        if platform not in ALLOWED_PLATFORMS:
            errors.append("Недопустимая платформа")
        if rank not in ALLOWED_RANKS:
            errors.append("Недопустимый ранг")
        if mic not in ALLOWED_MIC:
            errors.append("Недопустимый режим микрофона")
        if not isinstance(screenshot, str) or not SCREENSHOT_RE.fullmatch(screenshot):
            errors.append("Нужен скриншот профиля (JPG/PNG/WebP)")
        elif len(screenshot) > MAX_SCREENSHOT:
            errors.append("Скриншот слишком большой")
        if not isinstance(styles, list) or len(styles) > 4:
            errors.append("Выбери от 1 до 4 стилей игры")
        else:
            cleaned_styles = []
            for style in styles:
                if not isinstance(style, str) or style not in ALLOWED_STYLES:
                    errors.append("Недопустимый стиль игры")
                    break
                if style not in cleaned_styles:
                    cleaned_styles.append(style)
            if len(cleaned_styles) != len(styles):
                errors.append("Стили не должны повторяться")
            styles = cleaned_styles

        if errors:
            self.send_json(400, {"error": errors[0]})
            return

        created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        conn = connect()
        try:
            cursor = conn.execute(
                """
                INSERT INTO players
                    (nick, platform, rank, region, styles, mic, contact, note, screenshot, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (nick, platform, rank, region, json.dumps(styles, ensure_ascii=False), mic, contact, note, screenshot, created_at),
            )
            conn.commit()
            player_id = cursor.lastrowid
        finally:
            conn.close()

        conn = connect()
        try:
            row = conn.execute("SELECT * FROM players WHERE id = ?", (player_id,)).fetchone()
        finally:
            conn.close()

        self.send_json(201, {"player": serialize(row)})

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.client_address[0], fmt % args))


def main():
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", 8091), Handler)
    server.daemon_threads = True
    sys.stderr.write("ST2 squad API listening on 127.0.0.1:8091\n")
    sys.stderr.flush()
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
