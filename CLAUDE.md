## Agent skills

### Issue tracker

Issues live in GitHub Issues on the fork `davfrt/Akhettaf-n-Ait-Baha` (via `gh`, set as `gh repo set-default`); `upstream` is `zacharyb02/Akhettaf-n-Ait-Baha`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary (labels exist on the fork): `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Testing

- Pure game logic (no THREE, no DOM, no `game`/`taxi` globals: pass values in, return values out) goes in `rules.js`, a classic script exposing the global `Rules` (and `module.exports` under Node). Call it from `index.html` as `Rules.xxx(...)`. Do not turn it into an ES module: local imports break `index.html` opened via `file://`.
- Tests: `tests/<topic>.test.js`, CommonJS, `node:test` + `node:assert`, `require('../rules.js')`. No npm dependencies.
- Run: `node --test "tests/*.test.js"` (quoted glob, works in PowerShell and bash; `node --test tests/` fails on Node 22: a directory is not expanded)
