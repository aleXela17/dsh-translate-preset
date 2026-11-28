# dsh-translate-preset

Пресет для DeepSeek Harness: сессия работает как переводчик документации и
интерфейса плагинов на русский язык.

English version: [README.md](README.md).

## Что делает

Сессия, начатая с пресета «Перевод», получает системную инструкцию: работать в
репозитории плагина DSH, переводить `README.ru.md`, подписи в словаре `UI_ru` и
связанные с ними файлы, код плагина без просьбы не трогать. Перед первой правкой
агент загружает скилл `dsh-plugin-ru`: там глоссарий, правила типографики и
проверки. В отчёте он перечисляет все переименованные подписи.

Инструкцию задаёт штатный плагин `@deepseek-ai/dsh-persona`, как и у встроенных
пресетов. Остальное — обычный набор инструментов: оболочка, файлы, поиск,
план-режим, компакция, субагенты, веб, todo, скиллы.

В пакете один файл, `cordis.patch.yml`. Кода и сборки нет.

## Что нужно

- DeepSeek Harness 0.2.0-rc.2 или новее;
- Node.js 20 или новее;
- скилл `dsh-plugin-ru` в профиле. В пакет он не входит.

## Установка

Через CLI DSH:

```
dsh plugin --profile <профиль> add github:aleXela17/dsh-translate-preset#<sha>
```

Вручную: добавить в `dependencies` файла
`~/.dsh/profiles/<профиль>/package.json`

```json
"dsh-translate-preset": "github:aleXela17/dsh-translate-preset#<sha>"
```

и это же имя в `dsh.profile.bundles`, затем установить зависимости и
перезапустить DSH.

`<sha>` — хэш коммита, например `0167e4b`. Взять текущий: `git rev-parse HEAD`
в клоне или на странице коммитов на GitHub.

## Почему коммит, а не ветка

`main` и теги двигаются. pnpm разворачивает git-спек без хэша при каждой
установке, поэтому по тому же манифесту завтра может приехать другой код, а
`pnpm-lock.yaml` — переписаться. С хэшем ставятся одни и те же файлы на любой
машине и через год, а `pnpm install --frozen-lockfile` ничего не меняет.

## Если pnpm не хочет ставить в запущенный профиль

`pnpm install` пересоздаёт `node_modules` и под работающим DSH падает с
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`. Останавливать DSH не обязательно:

1. обновить только lockfile: `pnpm install --lockfile-only` в каталоге профиля;
2. скачать
   `https://codeload.github.com/aleXela17/dsh-translate-preset/tar.gz/<sha>` и
   распаковать в `node_modules/dsh-translate-preset`, заменив прежний каталог.

Потом перезапустить DSH.

## Лицензия

MIT, см. [LICENSE](LICENSE).
