# dsh-translate-preset

Пресет «Перевод» для DeepSeek Harness. Сессия открывается с persona переводчика:
он правит `README.ru.md`, подписи в словаре `UI_ru` и связанные с ними файлы,
код плагина без отдельной просьбы не трогает.

Пакет — один патч-бандл `cordis.patch.yml`. Кода и сборки в нём нет.

## Что появляется в DSH

В списке пресетов новой сессии — «Перевод». Набор плагинов тот же, что у
standard (инструменты, план-режим, компакция, делегирование), плюс `persona` с
правилами работы переводчика. Первым шагом пресет требует загрузить скилл
`dsh-plugin-ru`: там глоссарий, типографика и проверки, без них результат не
принимается.

## Что нужно

- DSH `>= 0.2.0-rc.2`, Node.js 20+;
- скилл `dsh-plugin-ru` в профиле.

## Установка

Через CLI DSH:

```bash
dsh plugin --profile desktop add github:aleXela17/dsh-translate-preset#<sha>
```

Вручную: в `~/.dsh/profiles/<профиль>/package.json` добавить в `dependencies`

```json
"@local/dsh-translate-preset": "github:aleXela17/dsh-translate-preset#<sha>"
```

и это же имя — в `dsh.profile.bundles`, затем обновить зависимости.

`<sha>` — хэш коммита, например `54be4a1`. Взять текущий: `git rev-parse HEAD`
в клоне или со страницы коммитов репозитория.

После установки перезапустить DSH.

## Почему коммит, а не ветка

`main` и теги — подвижные ссылки. pnpm разворачивает их при каждой установке
заново, поэтому завтра по тому же манифесту может приехать другой код, а
`pnpm-lock.yaml` — переписаться. С sha установка повторяема: одна и та же версия
на этой машине, на второй и через год, `pnpm install --frozen-lockfile` ничего
не меняет.

## Если DSH уже запущен

`pnpm install` в каталоге профиля под работающим хостом падает с
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`: pnpm хочет пересоздать
`node_modules`. Останавливать DSH не обязательно:

1. обновить только lockfile — `pnpm install --lockfile-only`;
2. скачать `https://codeload.github.com/aleXela17/dsh-translate-preset/tar.gz/<sha>`
   и распаковать в `node_modules/@local/dsh-translate-preset`, заменив прежний
   каталог или симлинк.

Перезапуск DSH — после этого.

## Лицензия

MIT, см. [LICENSE](LICENSE).
