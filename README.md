# Опросы

Сервис для создания опросов и голосования. Главная сущность: опрос, связанная: голос.
Flask, SQLite, Alembic, bcrypt, JWT. Страница на чистом HTML, CSS и JavaScript.

## Запуск

```
pip install -r requirements.txt
copy .env.example .env
python -m alembic upgrade head
python seed.py
python main.py
```

Сервис работает на http://localhost:8000, страница открывается по этому же адресу, документация на /docs.
Настройки читаются из `.env` (образец в `.env.example`): строка подключения `DATABASE_URL`, секрет токенов `JWT_SECRET`, время жизни токена в минутах `JWT_EXPIRES_MINUTES`, логин и пароль администратора `ADMIN_USERNAME` и `ADMIN_PASSWORD`, разрешённые адреса страницы для CORS `CORS_ORIGINS`.

## Страница

Страницу отдаёт сам сервис: `static/index.html`, `static/style.css`, `static/app.js`. Открывается на http://localhost:8000.

Что умеет: показывать список опросов с пагинацией (запрос `GET /api/polls` виден во вкладке Network), регистрация и вход, создание, изменение и удаление
опроса (кнопки «Изменить» и «Удалить» только у автора, администратор меняет любые). Адрес `#/polls/{id}` открывает страницу опроса: варианты, список голосов с пагинацией
и форма голосования (нужен вход, в закрытом опросе форма скрыта). Без входа форма создания и кнопки изменения скрыты. Токен после входа хранится только в памяти страницы.
Ошибки показываются текстом: 400 с названием поля, 401, 403, 404, 409, 429 и недоступность сервера.


Страницы обновляются сами: сервер отправляет события через Server-Sent Events (`GET /api/events`), поэтому опрос или голос, созданный в одном окне, появляется в другом без перезагрузки.


<img width="335" height="418" alt="image" src="https://github.com/user-attachments/assets/d88b59c2-2f3c-4546-b79f-9c9b1807a0e4" />


<img width="337" height="206" alt="image" src="https://github.com/user-attachments/assets/935ff7d7-369c-4e17-a7cc-705323eed1e9" />

<img width="353" height="295" alt="image" src="https://github.com/user-attachments/assets/264ad025-b169-4100-b460-c0f50950a32d" />



## Сущности

- опрос: id, title, description, options, status (open или closed), owner_id
- голос: id, poll_id, option, user_id (пользователь определяется по токену авторизации)
- пользователь: id, username, пароль (в базе хэш bcrypt)

## Эндпоинты

| Метод | Путь | Доступ | Описание | Коды |
|---|---|---|---|---|
| GET | /health | все | проверка сервиса | 200 |
| POST | /auth/register | все | регистрация | 201, 400, 409 |
| POST | /auth/login | все | вход, возвращает JWT-токен | 200, 400, 401, 429 |
| GET | /auth/me | вошедшие | текущий пользователь (id, username, role) | 200, 401 |
| POST | /api/polls | вошедшие | создать опрос | 201, 400, 401 |
| GET | /api/polls | все | список, параметры limit, offset, status, title, q | 200, 400 |
| GET | /api/polls/stats | все | статистика | 200 |
| GET | /api/events | все | поток событий (SSE) | 200 |
| GET | /api/polls/{id} | все | получить опрос | 200, 404 |
| PUT | /api/polls/{id} | автор, админ | заменить опрос | 200, 400, 401, 403, 404 |
| PATCH | /api/polls/{id} | автор, админ | изменить часть полей | 200, 400, 401, 403, 404 |
| DELETE | /api/polls/{id} | автор, админ | удалить опрос | 204, 401, 403, 404 |
| POST | /api/polls/{id}/votes | вошедшие | проголосовать | 201, 400, 401, 404, 409 |
| GET | /api/polls/{id}/votes | все | голоса опроса | 200, 400, 404 |

Ошибки валидации приходят в виде `{"error": "текст", "field": "поле"}` с кодом 400.

## ER-диаграмма

```mermaid
erDiagram
    users ||--o{ polls : "owner_id"
    polls ||--o{ votes : "poll_id"
    users {
        INTEGER id PK
        TEXT username
        TEXT password_hash
        TEXT role
    }
    polls {
        INTEGER id PK
        TEXT title
        TEXT description
        TEXT options
        TEXT status
        INTEGER owner_id FK
    }
    votes {
        INTEGER id PK
        INTEGER poll_id FK
        TEXT option
        INTEGER user_id FK
        TEXT email (legacy, для старых записей)
    }
```

## Миграции

Схема создаётся миграциями Alembic из папки `migrations/versions`: таблицы опросов и голосов, индекс, пользователи, автор опроса, роль пользователя.
Применить: `python -m alembic upgrade head`. Тестовые данные: `python seed.py`.

## Индекс

Частый запрос: голоса одного опроса.

```
SELECT * FROM votes WHERE poll_id = 1 ORDER BY id LIMIT 10 OFFSET 0;
```

Индекс `idx_votes_poll_id` по `votes.poll_id` создаётся миграцией `0002`.

Без индекса:

```
EXPLAIN QUERY PLAN SELECT * FROM votes WHERE poll_id = 1 ORDER BY id LIMIT 10 OFFSET 0;
SCAN votes
```

С индексом:

```
EXPLAIN QUERY PLAN SELECT * FROM votes WHERE poll_id = 1 ORDER BY id LIMIT 10 OFFSET 0;
SEARCH votes USING INDEX idx_votes_poll_id (poll_id=?)
```

## Поиск, правило, статистика

- `GET /api/polls?q=слово` ищет по названию без учёта регистра, поиск выполняет база (`LIKE`).
- В закрытом опросе голосовать нельзя, ответ 409. Проверка статуса и запись голоса идут в одной транзакции.
- `GET /api/polls/stats` считает база: `GROUP BY`, `COUNT`, `SUM`, `AVG`.

## Пользователи и доступ

Вход через Basic Auth или по JWT-токену. Читать может любой, создавать опросы и голосовать может вошедший, менять и удалять только автор опроса. Чужой опрос даёт 403, без входа 401.
Автора (`owner_id`) ставит сервер. Проверка доступа находится в `check_access` и `require_owner` в `main.py`.

## JWT

`POST /auth/login` принимает `{"username", "password"}` и возвращает `{"access_token": "...", "token_type": "bearer", "expires_in": 1800}`.
Дальше токен передаётся в заголовке `Authorization: Bearer <токен>`. Токен подписан HS256 секретом `JWT_SECRET`, внутри id пользователя и время окончания.
Подделанный, изменённый и просроченный токен дают 401. Секрет и время жизни берутся из окружения, без `JWT_SECRET` сервис не запускается.

## Администратор

У пользователя есть роль: `user` или `admin`. Администратор может изменять и удалять любые опросы (в том числе без автора). Остальные права у него такие же, как у обычного пользователя.
Через регистрацию стать администратором нельзя: поле `role` в теле запроса игнорируется, роль всегда `user`.
Администратор создаётся при старте сервиса из переменных окружения `ADMIN_USERNAME` и `ADMIN_PASSWORD`. Если пользователь с таким логином уже есть, он становится администратором, а пароль берётся из окружения.
Проверка роли находится там же, где проверка автора: в `require_owner` в `main.py`.

## Лимит попыток входа

Неверные логин или пароль считаются отдельно для каждой пары «адрес клиента и логин» (регистр логина не важен). После 5 неудачных попыток за минуту сервер отвечает 429 и заголовком `Retry-After` с числом секунд ожидания. Пока действует блокировка, не пускает даже верный пароль.
Счётчик считает неудачи и в `POST /auth/login`, и при входе через Basic Auth (`check_credentials` в `main.py`, счётчик `LoginLimiter` в `security.py`). Успешный вход обнуляет счётчик. Счётчик хранится в памяти процесса.

## Безопасность в браузере

- Весь текст из базы выводится через `textContent`, `innerHTML` в коде страницы нет. Название опроса `<img src=x onerror=...>` показывается как обычный текст и не выполняется.
- CORS настроен на сервере: адреса из `CORS_ORIGINS` и адрес самого сервиса получают заголовки `Access-Control-Allow-*`, остальным они не выдаются. Если страница открывается с другого порта, адрес сервера указывается в `<meta name="api-base">` в `index.html`.
- Все ответы сервера содержат `X-Content-Type-Options: nosniff`.
- Страница отдаётся с `Content-Security-Policy`: `script-src 'self'` без `'unsafe-inline'`. Для этого скрипты и стили лежат в отдельных файлах, встроенных скриптов нет.

## SQL-инъекции

Значения передаются в запросы параметрами (`?`), поэтому строка `'); DROP TABLE polls;--` сохраняется как обычный текст.


## Лабораторная 5: Docker и соседний сервис

Запуск всего проекта одной командой:

```bash
cp .env.example .env
docker compose up --build
```

http://localhost:8080. 
Остановка: `docker compose down`. Данные SQLite лежат в именованном volume `polls_data`, поэтому обычный `down` их сохраняет. Для полного удаления данных используется `docker compose down -v`.

### Голосование

Для голосования пользователь должен войти в аккаунт. API получает пользователя из Bearer-токена, поэтому в теле запроса передаётся только `option`; email в форме не нужен. Миграция `0006` добавляет `user_id` к голосам, сохраняя старые записи.
