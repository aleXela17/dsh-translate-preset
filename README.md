# dsh-translate-preset

Agent preset for DeepSeek Harness that runs a session as a translator of plugin
documentation and interface into Russian.

Русская версия: [README.ru.md](README.ru.md).

## What it does

A new session started with the «Перевод» (Translate) preset gets a system
instruction: work in a DSH plugin repository, translate `README.ru.md`, the
labels in the `UI_ru` dictionary and the files that go with them, leave the
plugin code alone unless asked. Before the first edit the agent loads the `dsh-plugin-ru` skill, which holds
the glossary, the typography rules and the checks. The skill ships inside this
package (`skills/dsh-plugin-ru`), and the preset adds that directory to the
session's skill roots, so there is nothing else to install. The final report
lists every label it renamed.

The instruction comes from the stock `@deepseek-ai/dsh-persona` plugin, the same
way the built-in presets get their system prompt. The rest of the preset is the
standard plugin set: shell, files, search, planning, compaction, subagents, web,
todo, skills.

The package is one file, `cordis.patch.yml`. There is no code and no build step.

## Requirements

- DeepSeek Harness 0.2.0-rc.2 or newer;
- Node.js 20 or newer.

If the profile already has its own `~/.dsh/skills/dsh-plugin-ru`, remove it: the
copy inside the package wins, and two copies drift apart.

## Install

From the DSH CLI:

```bash
dsh plugin --profile <profile> add github:aleXela17/dsh-translate-preset#<sha>
```

By hand: add to `dependencies` in `~/.dsh/profiles/<profile>/package.json`

```json
"dsh-translate-preset": "github:aleXela17/dsh-translate-preset#<sha>"
```

add the same name to `dsh.profile.bundles`, install dependencies, restart DSH.

`<sha>` is a commit hash, for example `0167e4b`. Take the current one with
`git rev-parse HEAD` in a clone or from the commit list on GitHub.

## Why a commit hash

`main` and tags move. pnpm resolves a git spec without a hash on every install,
so the same manifest can bring different code tomorrow and rewrite
`pnpm-lock.yaml`. With a hash you get the same files on any machine and a year
later, and `pnpm install --frozen-lockfile` changes nothing.

## If pnpm refuses to install into a running profile

`pnpm install` recreates `node_modules` and stops with
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` while DSH is running. Stopping it
is not required:

1. update the lockfile only: `pnpm install --lockfile-only` in the profile
   directory;
2. download
   `https://codeload.github.com/aleXela17/dsh-translate-preset/tar.gz/<sha>` and
   unpack it into `node_modules/dsh-translate-preset`, replacing the previous
   directory.

Restart DSH after that.

## License

MIT, see [LICENSE](LICENSE).
