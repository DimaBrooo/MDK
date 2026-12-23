import json
import os
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from contextlib import closing
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / 'chat.db'
HOST = '127.0.0.1'
PORT = 8001
BOT_NAME = 'Помощник'
DEFAULT_AI_URL = 'https://api.openai.com/v1/chat/completions'
DEFAULT_AI_MODEL = 'gpt-4o-mini'
AI_SYSTEM_PROMPT = (
    'Ты дружелюбный ИИ-помощник в учебном чате. Отвечай по-русски, '
    'понятно и по делу. Учитывай историю переписки.'
)
STATIC_FILES = {
    '/index.html',
    '/style.css',
    '/script.js',
    '/images/chat.svg',
    '/images/avatar-bot.svg',
    '/images/avatar-user.svg',
}
condition = threading.Condition()


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    db_exists = DB_PATH.exists()
    with closing(get_db()) as conn:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        ''')
        if not db_exists:
            conn.executemany(
                'INSERT INTO messages (username, text) VALUES (?, ?)',
                [
                    (BOT_NAME, 'Привет! Это упрощённый чат с long-polling.'),
                    (BOT_NAME, 'Напиши сообщение снизу — оно сохранится на сервере и появится у всех открытых вкладок.'),
                ],
            )
        conn.commit()


def row_to_message(row):
    return dict(row)


def fetch_messages(after_id):
    with closing(get_db()) as conn:
        rows = conn.execute(
            'SELECT * FROM messages WHERE id > ? ORDER BY id ASC LIMIT 100',
            (after_id,),
        ).fetchall()
    return [row_to_message(row) for row in rows]


def insert_message(username, text):
    with closing(get_db()) as conn:
        cursor = conn.execute(
            'INSERT INTO messages (username, text) VALUES (?, ?)',
            (username, text),
        )
        conn.commit()
        row = conn.execute('SELECT * FROM messages WHERE id = ?', (cursor.lastrowid,)).fetchone()
    message = row_to_message(row)
    with condition:
        condition.notify_all()
    return message


def bot_reply_text(text):
    lowered = text.lower()
    if 'привет' in lowered or 'здравств' in lowered:
        return 'Привет! Сообщение успешно дошло до сервера 👋'
    if 'как дела' in lowered:
        return 'Отлично! Long-polling работает, сообщения приходят без обновления страницы.'
    if 'пока' in lowered:
        return 'Пока! История переписки останется в базе chat.db.'
    if 'спасибо' in lowered:
        return 'Пожалуйста! Если хочешь, отправь ещё одно сообщение.'
    return 'Получил твоё сообщение. Оно сохранено на сервере и разослано другим вкладкам чата.'


def normalize_ai_url(url):
    url = url.strip().rstrip('/')
    parsed = urlparse(url)
    if parsed.scheme not in {'http', 'https'} or not parsed.netloc:
        raise ValueError('Некорректный адрес ИИ API')
    if parsed.scheme == 'http' and parsed.hostname not in {'127.0.0.1', 'localhost'}:
        raise ValueError('HTTP разрешён только для локального ИИ API')
    if url.endswith('/v1'):
        url += '/chat/completions'
    return url


def validate_ai_config(data):
    api_key = data.get('ai_api_key') or os.getenv('AI_API_KEY', '') or os.getenv('OPENAI_API_KEY', '')
    model = data.get('ai_model') or os.getenv('AI_MODEL', DEFAULT_AI_MODEL)
    base_url = data.get('ai_base_url') or os.getenv('AI_API_URL', DEFAULT_AI_URL)
    if not isinstance(api_key, str) or len(api_key) > 500:
        raise ValueError('Некорректный API-ключ')
    if not isinstance(model, str) or not model.strip() or len(model.strip()) > 100:
        raise ValueError('Некорректное название модели ИИ')
    if not isinstance(base_url, str) or len(base_url) > 500:
        raise ValueError('Некорректный адрес ИИ API')
    return {
        'api_key': api_key.strip(),
        'model': model.strip(),
        'base_url': normalize_ai_url(base_url),
    }


def fetch_recent_messages(limit=12):
    with closing(get_db()) as conn:
        rows = conn.execute(
            'SELECT * FROM messages ORDER BY id DESC LIMIT ?',
            (limit,),
        ).fetchall()
    return [row_to_message(row) for row in reversed(rows)]


def call_ai(ai_config):
    hostname = urlparse(ai_config['base_url']).hostname
    is_local = hostname in {'127.0.0.1', 'localhost'}
    if not ai_config['api_key'] and not is_local:
        raise RuntimeError('не указан API-ключ')

    messages = [{'role': 'system', 'content': AI_SYSTEM_PROMPT}]
    for item in fetch_recent_messages():
        if item['username'] == BOT_NAME:
            messages.append({'role': 'assistant', 'content': item['text']})
        else:
            messages.append({'role': 'user', 'content': f"{item['username']}: {item['text']}"})

    payload = json.dumps({
        'model': ai_config['model'],
        'messages': messages,
        'temperature': 0.7,
        'max_tokens': 600,
    }, ensure_ascii=False).encode('utf-8')
    headers = {'Content-Type': 'application/json'}
    if ai_config['api_key']:
        headers['Authorization'] = f"Bearer {ai_config['api_key']}"
    request = urllib.request.Request(
        ai_config['base_url'],
        data=payload,
        headers=headers,
        method='POST',
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'ИИ API вернул ошибку {error.code}') from error
    except (urllib.error.URLError, TimeoutError) as error:
        raise RuntimeError('не удалось подключиться к ИИ API') from error

    try:
        content = result['choices'][0]['message']['content']
    except (KeyError, IndexError, TypeError) as error:
        raise RuntimeError('ИИ API вернул неожиданный ответ') from error
    if isinstance(content, list):
        content = ''.join(part.get('text', '') for part in content if isinstance(part, dict))
    if not isinstance(content, str) or not content.strip():
        raise RuntimeError('ИИ вернул пустой ответ')
    return content.strip()[:2000]


def schedule_bot_reply(text, ai_config):
    def generate_reply():
        try:
            reply = call_ai(ai_config)
        except Exception as error:
            reply = (
                f'Не удалось получить ответ ИИ ({error}). '
                'Проверь API-ключ, модель и адрес API в настройках слева.'
            )
        insert_message(BOT_NAME, reply)

    timer = threading.Timer(0.3, generate_reply)
    timer.daemon = True
    timer.start()


def validate_message(data):
    if not isinstance(data, dict):
        raise ValueError('Данные должны быть объектом JSON')
    username = data.get('username', 'Гость')
    text = data.get('text', '')
    if not isinstance(username, str):
        raise ValueError('Имя должно быть текстом')
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Сообщение не должно быть пустым')
    username = username.strip() or 'Гость'
    text = text.strip()
    if len(username) > 30:
        raise ValueError('Имя слишком длинное')
    if len(text) > 500:
        raise ValueError('Сообщение слишком длинное')
    return username, text, bool(data.get('auto_reply', True)), validate_ai_config(data)


class ChatHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format, *args):
        print(f'[{self.log_date_time_string()}] {format % args}')

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get('Content-Length', 0))
        if length <= 0:
            return {}
        if length > 100000:
            raise ValueError('Запрос слишком большой')
        return json.loads(self.rfile.read(length).decode('utf-8'))

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path == '/api/health':
            self.send_json(200, {
                'status': 'ok',
                'ai_configured': bool(os.getenv('AI_API_KEY') or os.getenv('OPENAI_API_KEY')),
                'ai_model': os.getenv('AI_MODEL', DEFAULT_AI_MODEL),
            })
            return
        if path == '/api/messages':
            try:
                after_id = int(parse_qs(parsed.query).get('after', ['0'])[0])
            except ValueError:
                self.send_json(400, {'error': 'Параметр after должен быть числом'})
                return
            messages = fetch_messages(after_id)
            if after_id > 0 and not messages:
                deadline = time.monotonic() + 20
                with condition:
                    while not messages:
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            break
                        condition.wait(timeout=remaining)
                        messages = fetch_messages(after_id)
            self.send_json(200, {'messages': messages})
            return
        if path == '/':
            path = '/index.html'
        if path in STATIC_FILES:
            self.path = path
            super().do_GET()
            return
        self.send_json(404, {'error': 'Страница не найдена'})

    def do_POST(self):
        path = urlparse(self.path).path
        if path != '/api/messages':
            self.send_json(404, {'error': 'Маршрут не найден'})
            return
        try:
            username, text, auto_reply, ai_config = validate_message(self.read_json())
            message = insert_message(username, text)
            if auto_reply and username != BOT_NAME:
                schedule_bot_reply(text, ai_config)
            self.send_json(201, {'message': message})
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {'error': 'Некорректный JSON'})
        except ValueError as error:
            self.send_json(400, {'error': str(error)})


def main():
    init_db()
    try:
        server = ThreadingHTTPServer((HOST, PORT), ChatHandler)
    except OSError:
        print(f'Порт {PORT} уже занят. Возможно, сервер уже запущен.')
        return
    url = f'http://{HOST}:{PORT}'
    print(f'Чат запущен: {url}')
    print('Остановка сервера: Ctrl+C')
    if '--no-browser' not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nСервер остановлен.')


if __name__ == '__main__':
    main()
