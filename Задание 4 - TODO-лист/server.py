import json
import re
import sqlite3
import sys
import webbrowser
from contextlib import closing
from datetime import date, datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / 'tasks.db'
HOST = '127.0.0.1'
PORT = 8000
STATIC_FILES = {'/index.html', '/style.css', '/script.js'}
PRIORITIES = {'low', 'medium', 'high'}


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    db_exists = DB_PATH.exists()
    today = date.today()
    seed_tasks = [
        ('Презентовать проект', 'Показать добавление, редактирование, удаление и выполнение задач', 'high', (today + timedelta(days=1)).isoformat()),
        ('Проверить адаптивность', 'Уменьшить окно браузера или открыть приложение на телефоне', 'medium', (today + timedelta(days=2)).isoformat()),
        ('Сделать копию базы данных', 'Все задачи хранятся в файле tasks.db', 'low', None),
    ]
    with closing(get_db()) as conn:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                completed INTEGER NOT NULL DEFAULT 0,
                priority TEXT NOT NULL DEFAULT 'medium',
                due_date TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        ''')
        if not db_exists:
            conn.executemany(
                'INSERT INTO tasks (title, description, priority, due_date) VALUES (?, ?, ?, ?)',
                seed_tasks,
            )
        conn.commit()


def row_to_task(row):
    task = dict(row)
    task['completed'] = bool(task['completed'])
    return task


def validate_task(data, existing=None):
    if not isinstance(data, dict):
        raise ValueError('Данные должны быть объектом JSON')

    task = dict(existing) if existing else {
        'title': '',
        'description': '',
        'completed': False,
        'priority': 'medium',
        'due_date': None,
    }

    if existing is None or 'title' in data:
        title = data.get('title', '')
        if not isinstance(title, str) or not title.strip():
            raise ValueError('Название задачи не должно быть пустым')
        if len(title.strip()) > 120:
            raise ValueError('Название задачи слишком длинное')
        task['title'] = title.strip()

    if existing is None or 'description' in data:
        description = data.get('description', '')
        if description is None:
            description = ''
        if not isinstance(description, str):
            raise ValueError('Описание должно быть текстом')
        if len(description.strip()) > 500:
            raise ValueError('Описание слишком длинное')
        task['description'] = description.strip()

    if existing is None or 'priority' in data:
        priority = data.get('priority', 'medium')
        if priority not in PRIORITIES:
            raise ValueError('Недопустимый приоритет задачи')
        task['priority'] = priority

    if existing is None or 'due_date' in data:
        due_date = data.get('due_date')
        if due_date in (None, ''):
            task['due_date'] = None
        elif not isinstance(due_date, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', due_date):
            raise ValueError('Дата должна быть в формате ГГГГ-ММ-ДД')
        else:
            try:
                datetime.strptime(due_date, '%Y-%m-%d')
            except ValueError:
                raise ValueError('Некорректная дата выполнения')
            task['due_date'] = due_date

    if 'completed' in data:
        completed = data['completed']
        if type(completed) is not bool:
            raise ValueError('Поле completed должно быть true или false')
        task['completed'] = completed

    return task


class TaskHandler(SimpleHTTPRequestHandler):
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
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get('Content-Length', 0))
        if length <= 0:
            return {}
        if length > 1_000_000:
            raise ValueError('Запрос слишком большой')
        raw = self.rfile.read(length)
        return json.loads(raw.decode('utf-8'))

    def fetch_task(self, conn, task_id):
        row = conn.execute('SELECT * FROM tasks WHERE id = ?', (task_id,)).fetchone()
        return row_to_task(row) if row else None

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/api/health':
            self.send_json(200, {'status': 'ok'})
            return
        if path == '/api/tasks':
            with closing(get_db()) as conn:
                rows = conn.execute('SELECT * FROM tasks ORDER BY completed ASC, id DESC').fetchall()
            self.send_json(200, {'tasks': [row_to_task(row) for row in rows]})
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
        try:
            if path == '/api/tasks':
                task = validate_task(self.read_json())
                with closing(get_db()) as conn:
                    cursor = conn.execute(
                        '''INSERT INTO tasks (title, description, completed, priority, due_date)
                           VALUES (?, ?, ?, ?, ?)''',
                        (task['title'], task['description'], int(task['completed']), task['priority'], task['due_date']),
                    )
                    conn.commit()
                    created = self.fetch_task(conn, cursor.lastrowid)
                self.send_json(201, {'task': created})
                return

            match = re.fullmatch(r'/api/tasks/(\d+)/toggle', path)
            if match:
                task_id = int(match.group(1))
                with closing(get_db()) as conn:
                    existing = self.fetch_task(conn, task_id)
                    if not existing:
                        self.send_json(404, {'error': 'Задача не найдена'})
                        return
                    conn.execute(
                        'UPDATE tasks SET completed = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                        (0 if existing['completed'] else 1, task_id),
                    )
                    conn.commit()
                    updated = self.fetch_task(conn, task_id)
                self.send_json(200, {'task': updated})
                return

            self.send_json(404, {'error': 'Маршрут не найден'})
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {'error': 'Некорректный JSON'})
        except ValueError as error:
            self.send_json(400, {'error': str(error)})

    def do_PATCH(self):
        path = urlparse(self.path).path
        match = re.fullmatch(r'/api/tasks/(\d+)', path)
        if not match:
            self.send_json(404, {'error': 'Маршрут не найден'})
            return
        task_id = int(match.group(1))
        try:
            data = self.read_json()
            with closing(get_db()) as conn:
                existing = self.fetch_task(conn, task_id)
                if not existing:
                    self.send_json(404, {'error': 'Задача не найдена'})
                    return
                task = validate_task(data, existing)
                conn.execute(
                    '''UPDATE tasks
                       SET title = ?, description = ?, completed = ?, priority = ?, due_date = ?,
                           updated_at = CURRENT_TIMESTAMP
                       WHERE id = ?''',
                    (task['title'], task['description'], int(task['completed']), task['priority'], task['due_date'], task_id),
                )
                conn.commit()
                updated = self.fetch_task(conn, task_id)
            self.send_json(200, {'task': updated})
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {'error': 'Некорректный JSON'})
        except ValueError as error:
            self.send_json(400, {'error': str(error)})

    def do_PUT(self):
        self.do_PATCH()

    def do_DELETE(self):
        path = urlparse(self.path).path
        if path == '/api/tasks/completed':
            with closing(get_db()) as conn:
                cursor = conn.execute('DELETE FROM tasks WHERE completed = 1')
                conn.commit()
                deleted = cursor.rowcount
            self.send_json(200, {'ok': True, 'deleted': deleted})
            return

        match = re.fullmatch(r'/api/tasks/(\d+)', path)
        if not match:
            self.send_json(404, {'error': 'Маршрут не найден'})
            return
        task_id = int(match.group(1))
        with closing(get_db()) as conn:
            cursor = conn.execute('DELETE FROM tasks WHERE id = ?', (task_id,))
            conn.commit()
            deleted = cursor.rowcount
        if deleted == 0:
            self.send_json(404, {'error': 'Задача не найдена'})
            return
        self.send_json(200, {'ok': True, 'deleted': deleted})


def main():
    init_db()
    try:
        server = ThreadingHTTPServer((HOST, PORT), TaskHandler)
    except OSError:
        print(f'Порт {PORT} уже занят. Возможно, сервер уже запущен.')
        return
    url = f'http://{HOST}:{PORT}'
    print(f'TaskFlow запущен: {url}')
    print('Остановка сервера: Ctrl+C')
    if '--no-browser' not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nСервер остановлен.')


if __name__ == '__main__':
    main()
