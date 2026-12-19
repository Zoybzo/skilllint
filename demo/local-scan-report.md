# Local real-world scan report

Read-only scans run on 2026-12-19 with `skilllint 0.1.0` (default `--fail-on high`).
Full text reports are in `demo/local-scan-SKILLs.txt` and
`demo/local-scan-agents-skills.txt`. Snippets are truncated by the scanner to
120 characters and invisible characters are escaped; no secret values are copied
here.

## `/Users/mkpk/Projects/SKILLs`

Command: `node bin/skilllint.js scan /Users/mkpk/Projects/SKILLs`

| Files | Score | Grade | Critical | High | Medium | Low | Info | Exit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 100 | A | 0 | 0 | 0 | 0 | 0 | 0 |

No findings. Both `skills/g4-ds-orchestrate/SKILL.md` and
`skills/pet-film-portrait/SKILL.md` scored 100/100.

## `/Users/mkpk/.agents/skills`

Command: `node bin/skilllint.js scan /Users/mkpk/.agents/skills`

| Files | Score | Grade | Critical | High | Medium | Low | Info | Exit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 102 | 100 (average, rounded) | A | 0 | 1 | 0 | 1 | 2 | 1 |

Findings (4 findings across 3 files; the remaining 99 files had no findings):

- `high` `PRIV-001` — `gemlatch-delegate/SKILL.md:189` — prose mentions credential
  paths (`.env`) in a least-privilege note. This is a plausible false positive:
  the rule flags the credential file name even in advisory text.
- `low` `Q-010` — `fiction-craft-skills/fixtures/with-instructions/AGENTS.md:1` —
  short fixture AGENTS.md without a usage example or step list.
- `info` `EXT-007` — `gemlatch-delegate/SKILL.md:95` — local health-check URL
  (`http://127.0.0.1:3006/health`).
- `info` `EXT-007` — `workbench/SKILL.md:14` — external documentation link.

Lowest-scoring file: `gemlatch-delegate/SKILL.md` — 79/100 (grade B).

One finding line is a `high` (`PRIV-001`), so the run exits with code 1 under the
default `--fail-on high`.
