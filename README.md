# ST2 Squad Finder

Сайт для поиска тимейтов в Standoff 2: статика, маленький JSON API и SQLite. Без фреймворков и сборки.

## Что внутри

- `site/` — HTML, CSS и JS интерфейса.
- `server.py` — API: `GET /api/players`, `POST /api/players`. Работает на `127.0.0.1:8091`.
- `dev_server.py` — локальный превью: сайт на `http://127.0.0.1:8000`, API на `8091`.
- `deploy/nginx-st2-squad.conf` — отдельный HTTP-vhost на порту 8090.
- `deploy/st2-squad.service` — systemd-сервис для API.
- `deploy/post-receive` — хук push-to-deploy.

## Локальный запуск

```bash
python dev_server.py
```

Открой `http://127.0.0.1:8000`. Сервис сам поднимет API на `8091` и создаст `dev-players.db`.

## Деплой

Remote — bare-репозиторий на сервере с push-to-deploy:

```bash
git push origin main
```

Хук `deploy/post-receive` делает:

1. checkout кода в `/var/www/st2-squad`;
2. ставит nginx-конфиг и включает vhost;
3. ставит systemd-unit и перезапускает `st2-squad`;
4. база `/var/www/st2-squad/players.db` остаётся на сервере и не попадает в git.

Сайт: `http://77.232.142.123/st2/` (порт 80, путь `/st2/`)
Прямой вариант: `http://77.232.142.123:8090/`

Порт 80 занят геометрической шпаргалкой, поэтому ST2 отдаётся под `/st2/` через прокси на `127.0.0.1:8090`. API в JS относительный, поэтому сайт работает и под `/st2/`, и напрямую на 8090. TLS нет — это осознанно, по просьбе.

## API

`GET /api/players` — последние 200 карточек, сортировка по новым.

`POST /api/players` — JSON:

```json
{
  "nick": "Пример",
  "platform": "pc",
  "rank": "bronze",
  "region": "Москва, MSK+3",
  "mic": "yes",
  "contact": "@example",
  "note": "Ищу команду",
  "screenshot": "data:image/jpeg;base64,...",
  "website": ""
}
```

Поля `platform`, `rank` и `mic` принимают значения из whitelist. `screenshot` — обязательный data URL JPG/PNG/WebP. Есть валидация длины, honeypot и rate limit (10 записей в минуту с IP).

## Важно

Сайт работает по HTTP без сертификата. Не отправляй пароли и личные данные. Контакт из карточки виден всем, кто открыл сайт.
