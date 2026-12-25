# Distribution and marketplace status

Status as of 2026-12-21 for the skilllint Agent Skill
([`skills/skilllint/SKILL.md`](../skills/skilllint/SKILL.md)).

Repository: <https://github.com/Zoybzo/skilllint> ·
Leaderboard: <https://zoybzo.github.io/skilllint/> ·
License: MIT + NO CLAUDE License (MITNC-1.0)

The skill itself is complete and passes `node bin/skilllint.js scan
skills/skilllint` with **100/100 (grade A, 0 findings)**. Everything below is
about listing/distribution, not about the scanner implementation.

## Status overview

| Platform | Status | How / command | Listing URL | Blocker | Owner action |
| --- | --- | --- | --- | --- | --- |
| **npm** | **Published** | `npm publish --access public` from `main`; verify with `npm view @zoybzo/skilllint version` | <https://www.npmjs.com/package/@zoybzo/skilllint> | None | Install with `npx @zoybzo/skilllint` or `npm i -g @zoybzo/skilllint`; the CLI binary remains `skilllint` |
| **skills.sh** (Vercel) | **Install validated on branch; index trigger partially done** | `npx skills add 'Zoybzo/skilllint#Zoybzo/skilllint-studio' --list` found exactly 1 skill (`skilllint`); project-scoped install in `/tmp` copied it to `./.claude/skills/skilllint` with telemetry left enabled | <https://skills.sh/zoybzo/skilllint> (auto-created when indexed) · badge <https://skills.sh/b/Zoybzo/skilllint> | No form or account exists; indexing follows anonymous install telemetry for the **default branch**. `main` does not contain `skills/skilllint` yet (a `--list` against `main` falls back to the 5 example skills in `examples/`) | Merge the branch into `main`, then run `npx skills add Zoybzo/skilllint` once from a project directory with telemetry enabled, and wait for skills.sh to index (can take days) |
| **ClawHub** | **Dry-run validated; publish pending login** | `npx clawhub skill publish ./skills/skilllint ... --dry-run --json` returned `{"ok":true,"status":"would-publish","slug":"skilllint","version":"1.0.0","fileCount":2,...}`; `npx clawhub whoami` returned `Not logged in` | <https://clawhub.ai> (slug `skilllint`) | Publish requires an authenticated ClawHub account (`clawhub login`); no login was attempted | Run `npx clawhub login` in your own terminal (browser flow), then the publish command below without `--dry-run` |
| **Tencent SkillHub** (腾讯) | **Not attempted — needs owner login + real-name** | Web upload at <https://skillhub.tencent.com/dashboard/publish?from=home> or official CLI; see requirements below | <https://skillhub.tencent.com/> | Phone registration + Tencent Cloud real-name/face verification; review includes content compliance, Keen Lab vulnerability scan, and Yunding AI model safety | Owner registers, completes real-name verification, obtains a SkillHub API key from `/dashboard/keys`, runs login/publish locally, and tracks `pending_review` |
| **Qianwen Skill Marketplace** (千问) | **Not attempted — needs owner login + real-name** | Upload folder or ZIP (<10 MB) at <https://qianwenai.com/hub/skills>; manage at <https://qianwenai.com/hub/skills/manage> | <https://qianwenai.com/hub/skills> | Login + personal/enterprise real-name verification; public skills also need service agreement and pass security + human review. First publish requires setting a public personal name | Owner logs in, completes real-name verification, uploads the packaged skill, fills the form copy below, selects a license accepted by the platform (only MIT or Apache-2.0; this repo is now MITNC-1.0, so not eligible as-is), submits, and monitors review |
| **Claude Code plugin directory** | **Not attempted — not eligible without plugin manifest** | Portal <https://claude.ai/directory/manage>; requires `.claude-plugin/plugin.json`, `skills/<name>/SKILL.md`, a paid Claude plan (Pro/Max/Ultra or Team/Enterprise owner), GitHub repo connection, and `claude plugin validate <dir> --strict` | <https://claude.ai/directory> | Repo ships a standalone Agent Skill, not a Claude plugin bundle; portal submission needs owner's paid account | Optional: add `.claude-plugin/plugin.json`, validate locally, then submit through the portal as the owner |
| **OpenAI plugin portal** | **Not attempted — needs owner account** | Skills-only bundles (`.claude-plugin/plugin.json` + `skills/<name>/SKILL.md`) can be uploaded at <https://platform.openai.com/plugins> | <https://platform.openai.com/plugins> | Same plugin-manifest gap and an owner OpenAI account | Optional after adding plugin manifest; owner uploads through the portal |
| **Awesome lists** (PR-based) | **Not attempted — PR only, intentionally deferred** | No submission API; open a PR against a relevant list following its contributing guide | e.g. `awesome-claude-skills` / `awesome-agent-skills` lists | Needs human-written PR from the owner's GitHub account; better after `main` is merged and public | Optional: fork a list, add the single-line entry below, open a PR |

No login, registration, real-name verification, token export, or marketplace
publish was performed by the worker. Only public unauthenticated reads,
`npx` package downloads, one **project-scoped** install under `/tmp`, and
ClawHub's offline `--dry-run` were run. No global skill directories were
modified.

## npm

The CLI is published as the scoped npm package `@zoybzo/skilllint` (the bare
name `skilllint` was rejected by the registry as too similar to an existing
package). The project and the installed CLI binary are still named
`skilllint`; only the npm package name carries the `@zoybzo` scope.

```sh
npx @zoybzo/skilllint scan .
npm i -g @zoybzo/skilllint
npm view @zoybzo/skilllint version dist-tags
```

Publish a new version from the repository root with:

```sh
npm publish --access public
```

## skills.sh (Vercel)

- Mechanism: skills.sh has no submit form and no publish API. Its CLI (`npx
  skills add <owner>/<repo>`) reports anonymous install telemetry, and
  public skills are indexed from those installs (see
  <https://www.skills.sh/docs/faq> and <https://github.com/vercel-labs/skills>).
- `--list` is read-only: it clones the repo and prints discovered skills
  without installing or emitting install telemetry.
- Validated on branch `Zoybzo/skilllint-studio` (CLI 1.11.0, Node 23):

  ```sh
  # Discovery: prints "Found 1 skill" -> skilllint
  npx skills add 'Zoybzo/skilllint#Zoybzo/skilllint-studio' --list

  # Project-scoped install inside a temp directory (no global changes):
  # copies to ./.claude/skills/skilllint and writes ./skills-lock.json
  npx skills add 'Zoybzo/skilllint#Zoybzo/skilllint-studio' \
    -p -a claude-code -s skilllint --copy -y
  ```

- Important pre-merge caveat: on `main` (which lacks `skills/`), the
  skills CLI falls back to a deep scan and discovers 5 skills —
  `changelog-writer`, `pr-review-helper`, and the three intentionally risky
  examples under `examples/risky-skills/`. Do **not** install from `main`
  without `-s skilllint` until this branch is merged. Once merged, the
  priority `skills/` directory yields only `skilllint` (verified on the
  branch).
- Owner steps after merge to `main`:

  ```sh
  mkdir -p /tmp/skilllint-install && cd /tmp/skilllint-install
  npx skills add Zoybzo/skilllint -p -a claude-code -s skilllint --copy -y
  ```

  Keep telemetry enabled (do not pass `--no-telemetry`, and ensure
  `DO_NOT_TRACK` / `DISABLE_TELEMETRY` are unset). Then check
  <https://skills.sh/zoybzo/skilllint>; if it is still missing after a few
  days, re-run the install once and report it in the vercel-labs/skills
  repository.

## ClawHub

Validated locally with `npx clawhub` (the CLI banner reports v0.23.3; npm
`latest` is 0.28.0, so use `npx clawhub@latest` if you want the newest
release):

```sh
# Read-only auth check -> "Error: Not logged in. Run: clawhub login"
npx clawhub whoami

# Offline validation (succeeds without login):
npx clawhub --no-input skill publish ./skills/skilllint \
  --slug skilllint --name skilllint --version 1.0.0 \
  --changelog "Initial release" \
  --tags "latest,agent-skills,security,linter" \
  --categories "development,security" \
  --topics "agent-skills,security,lint,cli" \
  --dry-run --json
```

Observed dry-run result: `ok: true`, `status: "would-publish"`, `slug:
"skilllint"`, `version: "1.0.0"`, `fileCount: 2`, fingerprint
`8bf288c5628f9b766a83cb0c3eaf5ef486ce09739299830db4b558b090a9e9d5`.

Owner publish steps (requires your own ClawHub login; never paste a token
into chat or commit it):

```sh
npx clawhub login          # browser flow in your terminal
npx clawhub whoami         # confirm the account

npx clawhub skill publish ./skills/skilllint \
  --slug skilllint --name skilllint --version 1.0.0 \
  --changelog "Initial release" \
  --tags "latest,agent-skills,security,linter" \
  --categories "development,security" \
  --topics "agent-skills,security,lint,cli" \
  --source-repo Zoybzo/skilllint \
  --source-ref Zoybzo/skilllint-studio \
  --source-path skills/skilllint \
  --json
```

Remove `--dry-run` only when you are ready to make the listing public, and
replace/add `--source-commit <sha>` with the merged `main` commit if you
publish after merging.

## Tencent SkillHub (腾讯)

References: <https://skillhub.tencent.com/> ,
<https://skillhub.cloud.tencent.com/tutorials> ,
<https://skillhub.tencent.com/dashboard/publish?from=home>

Requirements found in the public documentation:

- Account: phone-number registration plus Tencent Cloud real-name
  verification (includes face verification) — **owner must do this in
  person**.
- Review: content compliance, Keen Lab security/vulnerability scan, and
  Yunding AI model safety review before a skill goes live.
- Skill metadata: in addition to `name` and `description`, SkillHub expects
  `slug` (unique, e.g. `skilllint`), `displayName`, `version`, `summary`,
  and `license` (`MITNC-1.0`). If the web form asks for these, fill them from the
  copy block below; `skills/skilllint/SKILL.md` itself keeps the standard
  agentskills.io fields.
- Fairness/quality notes: no fake installs, no marketing spam, and no
  secrets in the package. The skill folder contains only `SKILL.md` and
  `reference.md`.

Owner steps:

1. Register/login and finish real-name verification at
   <https://skillhub.tencent.com/>.
2. Create an API key at `/dashboard/keys` (or use the web upload form at
   `/dashboard/publish?from=home`).
3. Install the official SkillHub CLI by following the current tutorial page
   (do not blindly pipe an install script; read it first), then run locally:

   ```sh
   skillhub login --key "$SKILLHUB_KEY"   # export it locally; never share it
   skillhub publish ./skills/skilllint --dry-run
   skillhub publish ./skills/skilllint --changelog "首次发布"
   ```

4. The CLI should report `pending_review`; track the review result in the
   dashboard and fix any scanner findings if requested.

## Qianwen Skill Marketplace (千问)

References: <https://qianwenai.com/hub/skills> ,
<https://platform.qianwenai.com/docs/agent-infra/skills/publish> ,
<https://platform.qianwenai.com/docs/agent-infra/skills/introduction> ,
<https://qianwenai.com/hub/skills/manage>

Requirements found in the public documentation:

- Login and, for public listing, personal or enterprise **real-name
  verification**; first publish also requires choosing a public personal
  name and accepting the service agreement.
- Upload the skill folder or a ZIP (under 10 MB) whose root contains
  `SKILL.md` with `name` and `description`. `name` must be a unique
  English identifier.
- Form fields: display name (optional icon), description/简介 (defaults to
  `description`, max 200 characters for the short intro), version (defaults
  to `0.0.1`), and open-source license — **only MIT or Apache-2.0** are
  accepted (this repo uses MITNC-1.0, which is not among the accepted licenses).
- Moderation: platform security check plus human review. Statuses include
  审核中 / 待处置 / 已上线; manage uploads at
  <https://qianwenai.com/hub/skills/manage>.

Owner steps:

1. Login at <https://qianwenai.com/hub/skills>, complete real-name
   verification, accept the agreement, and set the public personal name.
2. Package the skill locally (keep it small; no secrets):

   ```sh
   cd skills && zip -r /tmp/skilllint-skill.zip skilllint -x '*.DS_Store'
   ```

3. Upload `/tmp/skilllint-skill.zip` (or the `skills/skilllint` folder)
   and use the copy block below; do not submit while the platform accepts
   only **MIT** or **Apache-2.0** and this repository is MITNC-1.0.
4. Track review status at <https://qianwenai.com/hub/skills/manage>.

## Claude Code plugin directory and OpenAI plugin portal

- Claude's directory portal is <https://claude.ai/directory/manage>. It
  requires a paid Claude plan, a connected GitHub repository, and a plugin
  bundle containing `.claude-plugin/plugin.json` and
  `skills/<skill-name>/SKILL.md`; validate with
  `claude plugin validate ./<plugin> --strict`.
- OpenAI's portal (<https://platform.openai.com/plugins>) accepts
  Skills-only plugin uploads in the same `.claude-plugin/plugin.json` +
  `skills/<name>/SKILL.md` layout.
- This repository currently ships a standard Agent Skill at
  `skills/skilllint/`, not a Claude/OpenAI plugin bundle, so neither portal
  was submitted. Adding `.claude-plugin/plugin.json` is a small optional
  follow-up; the owner would then submit through the portals with their own
  account.

## Awesome lists (PR-based)

No PR was opened. After this branch is merged to `main`, the repository is
a reasonable candidate for awesome lists that accept agent skills and
developer tools (for example `awesome-claude-skills` or
`awesome-agent-skills`; check each list's contributing guide first).

Suggested single-line entry:

```markdown
- [skilllint](https://github.com/Zoybzo/skilllint) — Zero-dependency CLI, GitHub Action, and leaderboard that statically audit `SKILL.md`/`AGENTS.md` for prompt injection, credential access, remote scripts, destructive commands, and quality issues.
```

## Copy blocks for submissions

Shared links for every platform:

- Repository: `https://github.com/Zoybzo/skilllint`
- Skill path: `skills/skilllint`
- Leaderboard: `https://zoybzo.github.io/skilllint/`
- License: `MITNC-1.0`

### 1. skills.sh

- **English description:** Static security and quality linter for Agent Skills. Scans `SKILL.md` and `AGENTS.md` for prompt injection, credential access, remote-script execution, destructive commands, and structure problems; returns evidence (`file:line`), a 0–100 score, JSON output, and a GitHub Action. Use when asked to audit or score a skill.
- **中文简介：** 面向 Agent Skill 的静态安全体检与质量评分工具，检查提示注入、凭证越权、外链脚本、破坏性操作与结构问题，输出 `文件:行号` 证据、0–100 分、JSON 结果和 GitHub Action。
- **Tags:** `agent-skills`, `security`, `linter`, `cli`, `static-analysis`, `github-action`, `prompt-injection`, `claude-skills`
- **Install trigger:** `npx skills add Zoybzo/skilllint`
- **Repo / leaderboard:** `https://github.com/Zoybzo/skilllint` · `https://zoybzo.github.io/skilllint/`

### 2. ClawHub

- **Slug / display name:** `skilllint` / `skilllint`
- **Version:** `1.0.0`
- **Changelog:** `Initial release`
- **English description:** Audit Agent Skills before you trust them. Zero-dependency CLI scores `SKILL.md` and `AGENTS.md` from 0–100, reports `file:line` evidence for prompt injection, credential access, remote-script execution, and destructive commands, and supports inline ignores, JSON output, and a GitHub Action.
- **中文简介：** 给 Agent Skill 做安全体检与质量打分：零依赖 CLI，扫描 `SKILL.md`/`AGENTS.md` 的提示注入、凭证访问、远程脚本和破坏性操作，输出 `文件:行号` 证据与 0–100 分，支持 JSON 和 GitHub Action。
- **Tags:** `latest,agent-skills,security,linter`
- **Categories:** `development,security`
- **Topics:** `agent-skills,security,lint,cli`
- **Source:** `Zoybzo/skilllint` · ref `main` (after merge) · path `skills/skilllint`
- **Repo / leaderboard:** `https://github.com/Zoybzo/skilllint` · `https://zoybzo.github.io/skilllint/`

### 3. Tencent SkillHub

- **名称 / 展示名：** `skilllint`
- **Slug：** `skilllint`
- **版本：** `1.0.0`
- **简介（中文）：** 给 Agent Skill 做安全体检与质量评分：静态扫描 `SKILL.md`/`AGENTS.md` 中的提示注入、凭证越权、外链脚本、破坏性操作和结构问题，输出 `文件:行号` 证据、0–100 分与修复建议，支持 JSON、行内忽略和 GitHub Action。
- **English description:** Static security audit and quality scoring for Agent Skills (`SKILL.md`/`AGENTS.md`), with `file:line` evidence, 0–100 score, JSON output, inline suppressions, and a GitHub Action.
- **Tags / 标签：** `agent-skills`, `安全`, `security`, `linter`, `cli`, `GitHub Action`
- **License：** `MITNC-1.0`
- **Repo / leaderboard：** `https://github.com/Zoybzo/skilllint` · `https://zoybzo.github.io/skilllint/`

### 4. Qianwen Skill Marketplace (千问)

- **名称 / Name：** `skilllint`
- **简短描述（英文，≤200 字符）：** Static security and quality linter for Agent Skills (SKILL.md/AGENTS.md): prompt-injection, credential, remote-script, and destructive-command checks with 0–100 score and JSON output.
- **简短描述（中文，≤200 字符）：** 面向 Agent Skill 的静态安全体检与质量评分工具，检查提示注入、凭证越权、外链脚本、破坏性操作和结构问题，输出 `文件:行号` 证据、0–100 分与修复建议，支持 JSON 和 GitHub Action。
- **版本：** `0.1.0`（与 CLI/package 版本和 `v0.1.0` 标签一致）
- **License：** `MITNC-1.0`
- **Tags：** `agent-skills`, `security`, `linter`, `cli`
- **Repo / leaderboard：** `https://github.com/Zoybzo/skilllint` · `https://zoybzo.github.io/skilllint/`
