# @local/dsh-translate-preset

Agent preset «Перевод» для DeepSeek Harness: новая сессия открывается с persona
переводчика документации и интерфейса плагинов DSH.

Пакет — чистый patch-бандл: `cordis.patch.yml` вставляет в профиль один пресет
`translate` («Перевод»). Кода и сборки нет.

## Что внутри

Пресет собирается из тех же плагинов, что `standard`, и добавляет к ним правила
работы переводчика:

- `persona` — системная инструкция: переводить `README.ru.md`, подписи в словаре
  `UI_ru` и связанные файлы, код плагина без отдельной просьбы не трогать;
- `agent-instructions`, `time-context`, `skill-filesystem` — обязательная загрузка
  скилла `dsh-plugin-ru` (глоссарий, типографика, четыре проверки);
- инструменты `tool-pwsh`/`tool-bash` по платформе, `tool-fs`, `tool-fs-search`,
  `tool-jobs`, `tool-schedule`, план-режим, компакция, делегирование, web, todo,
  `tool-plugin-manager` (последний — только в профиле).

Требования к оформлению текста в пресете: проза в „…“, подписи интерфейса в «…»,
цитаты подписей — ровно как в `UI_ru`, без перевода имён полей и кода.

## Зависимость

Пресет рассчитан на скилл `dsh-plugin-ru` из профиля: без него переводчик не
получит глоссарий и проверки. Ставьте скилл вместе с пресетом.

## Установка

Пакет ставится в профиль как обычная зависимость (`@local/...` — просто имя,
резолвится по `dependencies`, публикации в npm нет).

Способ 1, через CLI DSH:

```bash
dsh plugin --profile desktop add github:aleXela17/dsh-translate-preset#<sha>
```

Способ 2, вручную: добавьте в `dependencies` профиля
(`~/.dsh/profiles/<профиль>/package.json`)

```json
"@local/dsh-translate-preset": "github:aleXela17/dsh-translate-preset#<sha>"
```

и это же имя — в `dsh.profile.bundles`, затем обновите зависимости. Если хост
DSH уже запущен и `pnpm install` отказывается пересоздавать `node_modules`
(`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`), ставьте lockfile без purge:

```bash
pnpm install --lockfile-only
```

после чего распакуйте
`https://codeload.github.com/aleXela17/dsh-translate-preset/tar.gz/<sha>` в
`node_modules/@local/dsh-translate-preset`.

Пин на коммит (`#<sha>`) обязателен: установка без пина тянет HEAD и ломает
воспроизводимость. `.gitattributes` с `* text=auto eol=lf` уже в репозитории —
без него Windows-установка из git приходит с CRLF и файлы расходятся с
исходником.

После установки перезапустите DSH: в списке пресетов новой сессии появится
«Перевод».

## Лицензия

MIT, см. [LICENSE](LICENSE).
