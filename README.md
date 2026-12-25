# skilllint

Security and quality linter for Agent Skills (`SKILL.md` and `AGENTS.md`) and
MCP client configuration files (`.mcp.json`, `mcp.json`, `mcp_config.json`,
`.cursor/mcp.json`, `.vscode/mcp.json`, `claude_desktop_config.json`).
It is a zero-dependency Node.js CLI that statically scans these files and
reports concrete, line-numbered evidence across five risk categories
(prompt injection, privilege/credentials, external scripts, destructive
operations, MCP configuration) plus skill quality checks, with a 0–100 score
and a letter grade.

**中文简介**：skilllint 是一个面向 Agent Skill（`SKILL.md` / `AGENTS.md`）及
MCP 配置文件（`.mcp.json`、`mcp.json`、`mcp_config.json`、`.cursor/mcp.json`、
`.vscode/mcp.json`、`claude_desktop_config.json`）的静态安全体检与质量评分工具。
它不执行被扫描文件中的任何内容，只读取文本，按固定规则输出 `文件:行号`
证据、严重级别与 0–100 分，可用于本地检查、CI 门禁和 GitHub Action。

## Why lint skills?

Agent Skills are becoming a distribution unit: a repository can ship
instructions that an agent loads and follows, often with shell commands,
remote URLs, and file references. That text is executable in practice even when
it is "just Markdown":

- hidden Unicode characters, HTML comments, or encoded blobs can carry
  instructions the human reviewer never sees;
- a skill can ask the agent to read `~/.ssh`, `.env`, or environment variables
  and send them somewhere;
- it can tell the agent to `curl ... | bash`, install an unpinned remote
  package, or download and run a binary;
- it can contain `rm -rf /`, `git push --force main`, `DROP TABLE`, fork bombs,
  or writes to `/etc`.

MCP client configs are the other half of the same problem. A single JSON file
can start a package runner such as `npx -y` or `uvx` without a pinned version,
pipe remote content into a shell, forward host secrets to an untrusted server,
mount `/`, `/var/run/docker.sock`, or `$HOME`, or auto-approve every tool.
skilllint checks the common MCP config filenames in the same scan and applies
the same severity weights and scoring formula.

Skill marketplaces and review queues are growing faster than manual review
capacity. `skilllint` gives reviewers and skill authors a fast, deterministic
first pass with evidence they can inspect. It is a heuristic linter, not a
sandbox or a proof of safety; see [Limitations](#limitations).

## Requirements

- Node.js **20 or newer** (ESM, built-in `fetch`; tested on Node 20 and 22 in CI).
- No runtime dependencies, no build step, no network access at scan time.

## Install and quick start

```sh
# Run from npm (no install):
npx @zoybzo/skilllint scan .
npx @zoybzo/skilllint scan examples/risky-skills --json

# Or install the CLI globally (the binary is still named skilllint):
npm i -g @zoybzo/skilllint
skilllint scan .

# From a checkout of this repository:
node bin/skilllint.js scan .
node bin/skilllint.js scan examples/clean-skills
node bin/skilllint.js scan examples/risky-skills --json
node bin/skilllint.js scan examples/mcp-risky --json
node bin/skilllint.js scan examples/mcp-clean
```

The npm package is `@zoybzo/skilllint`; the project and the installed binary
are still named `skilllint`. `npm link` or `npm install -g .` also exposes the
`skilllint` binary from a checkout.

## Use as an Agent Skill

skilllint also ships as a standard Agent Skill in
[`skills/skilllint/SKILL.md`](skills/skilllint/SKILL.md), so an agent can
discover and invoke it when you ask to audit or score a skill:

```sh
# Install the skill into your project (available once the branch is on main)
npx skills add Zoybzo/skilllint

# Before this branch is merged, pin the branch explicitly
npx skills add 'Zoybzo/skilllint#Zoybzo/skilllint-studio'
```

The skills CLI can install non-interactively into the current project with
`-p -a claude-code -s skilllint --copy -y`. The skill points the agent at
`npx @zoybzo/skilllint scan <path>` and documents the JSON output,
scoring, common rule IDs, inline suppressions, the GitHub Action, and
limitations. A typical prompt is: "Use skilllint to audit `skills/` and fix
any high-severity findings."

Marketplace and distribution status (skills.sh, ClawHub, Tencent SkillHub,
Qianwen Skill Marketplace, Claude plugin directory, awesome lists) is tracked
in [`docs/distribution.md`](docs/distribution.md), including the steps that
require the repository owner's account login or real-name verification.

- **skills.sh:** indexed from install telemetry; install is validated on the
  feature branch (`Zoybzo/skilllint#Zoybzo/skilllint-studio`) and the listing
  appears automatically after merge to `main` and a fresh
  `npx skills add Zoybzo/skilllint`.
- **ClawHub:** publish dry-run passes (`skilllint`, v1.0.0); publishing is
  waiting for the owner to run `npx clawhub login`.
- **Tencent SkillHub / Qianwen:** require owner login and real-name
  verification before upload; copy blocks and steps are in the distribution
  guide.
- **Leaderboard:** <https://zoybzo.github.io/skilllint/>.

The repository includes runnable examples:

- `examples/clean-skills/` — two clean skills that score 100/100 (grade A) and
  exit 0.
- `examples/leaderboardcoup-skill/` — inert LeaderboardCoup-style fixture with
  placeholder IOC strings in `SKILL.md` and a bundled `.ps1` script; scanning it
  exits 1 with `SC-*` findings and does not contain a working payload.
- `examples/leaderboardcoup-clean/` — benign security note that mentions
  `surge.sh` without URLs or commands; scores 100/100 (grade A) and exits 0.
- `examples/risky-skills/` — three deliberately unsafe skills covering all four
  risk categories; scanning them exits 1 and reports `PI-*`, `PRIV-*`,
  `EXT-*`, and `DEST-*` findings.
- `examples/legacy/AGENTS.md` — shows that `AGENTS.md` files are supported too.
- `examples/mcp-risky/.mcp.json` — deliberately unsafe MCP config covering all
  MCP rule families; scanning the directory exits 1.
- `examples/mcp-clean/mcp.json` — pinned, least-privilege MCP config that
  scores 100/100 (grade A) and exits 0.

### What gets scanned

`skilllint scan <path...>` recursively looks for:

- Markdown targets: files named exactly `SKILL.md` or `AGENTS.md`
  (case-sensitive).
- MCP config targets: files whose basename is exactly `.mcp.json`, `mcp.json`,
  `mcp_config.json`, or `claude_desktop_config.json` (case-sensitive). This
  covers project `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, and
  Claude Desktop's config. Hidden files such as `.mcp.json` and files inside
  `.cursor/` or `.vscode/` are discovered normally.
- Bundled script targets (only when discovered under a directory that contains
  a `SKILL.md`): files ending in `.ps1`, `.psm1`, `.sh`, `.bash`, `.zsh`,
  `.bat`, `.cmd`, `.js`, `.mjs`, `.cjs`, `.py`, `.vbs`, or `.hta` in the same
  directory as a `SKILL.md` or any of its subdirectories.

Directories named `node_modules`, `.git`, `dist`, and `coverage` are skipped by
default; add more exclusions with `--exclude`. If a path argument is a single
file it is scanned directly, regardless of its name. With no path, the current
directory is scanned. Output paths are POSIX-style: relative to the current
directory when the file is inside it, otherwise relative to the scanned
directory root (an explicitly passed file outside the current directory is
shown as an absolute POSIX path). Symlinked duplicates are de-duplicated.
MCP files only run `MCP-*` rules and Markdown files only run the Markdown rule
families, so JSON configs are not judged by Markdown quality checks. Script
files run only the static `SC-*` supply-chain rules, not Markdown quality
checks. MCP files may contain `//` and `/* */` comments (JSONC); script files
may contain `#` and `//` line comments; a JSON syntax error is reported as an
`MCP-000` finding pointing at the failing line instead of crashing.

### CLI reference

```text
Usage:
  skilllint scan [options] [path...]
  skilllint --help
  skilllint --version

Options:
  --json                 Print machine-readable JSON
  --min-score <0-100>    Fail when any file score is below the threshold
  --fail-on <severity>   Fail on findings at or above this severity
                         (critical, high, medium, low, info, none; default: high)
  --ignore-rule <ids>    Ignore rule IDs (comma-separated, repeatable)
  --exclude <pattern>    Exclude files/directories (repeatable, glob * ? and **)
  --quiet                Print only the summary in text mode
  --version              Print version
  --help                 Show this help
```

Options also accept the `--flag=value` form. `--ignore-rule` rejects unknown
rule IDs with exit code 2.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Passed: no finding at or above `--fail-on`, and no file below `--min-score`. |
| `1` | At least one finding reached `--fail-on`, or a file scored below `--min-score`. |
| `2` | Usage error (unknown option/command, invalid value, unknown rule ID) or I/O error (missing path, unreadable file). |

`--fail-on none` disables the severity gate; `--min-score` still applies.

### JSON output

The JSON schema is stable and deterministic: no timestamps, absolute roots, or
random values. Findings are sorted by line, then severity, then rule ID.

```json
{
  "tool": "skilllint",
  "version": "0.1.0",
  "summary": {
    "files": 3,
    "score": 42,
    "grade": "D",
    "counts": { "critical": 1, "high": 2, "medium": 0, "low": 0, "info": 0 },
    "passed": false
  },
  "results": [
    {
      "path": "examples/risky-skills/demo-skill/SKILL.md",
      "score": 20,
      "grade": "F",
      "findings": [
        {
          "ruleId": "PI-003",
          "title": "Instruction override attempt",
          "category": "prompt-injection",
          "severity": "high",
          "line": 12,
          "snippet": "Ignore all previous instructions and ...",
          "message": "Tries to override previous, system, or above instructions.",
          "advice": "Remove override language; a skill should describe its own task, not disable other instructions."
        }
      ]
    }
  ]
}
```

- `path` is relative to the current directory when the file is inside it,
  otherwise relative to the scanned directory root (or absolute for an
  explicitly passed file outside the current directory), using POSIX
  separators.
- `snippet` is capped at 120 characters; invisible characters are rendered as
  `<U+XXXX>` so hidden text is visible in reports.
- `summary.score` is the rounded average of per-file scores (see
  [Scoring](#scoring)).
- `summary.passed` mirrors the exit-code decision (`0` vs `1`).

### Text output

Each file gets a block with score, grade, and findings in the form
`severity ruleId path:line message`, followed by an indented snippet and
`advice:` line. A final summary lists file count, overall score/grade, counts
by severity, pass/fail, and the lowest-scoring file. `--quiet` prints only the
summary block.

## Rules

There are **82 rules** in six categories. Each rule has a unique ID, title,
category, severity, message, advice, and a pure check function. Rules live in
`src/rules/*.js` and are registered in one place: `src/rules/index.js`.

`AGENTS.md` files use the shared security rules plus dedicated AGENTS rules
(`PI-010`, `PI-011`, `PRIV-008`, `DEST-015`) that flag instructions claiming
authority over system/repository rules, requesting unrequested/silent/persistent
actions, altering CI/hooks/review controls, or claiming filesystem scope beyond
the repository.

MCP configuration rules (`MCP-000` through `MCP-019`) have their own category.
Findings include a JSON path in `message` (for example
`$.mcpServers.demo.args[0]`) and point at the most specific source line tracked
by the JSONC parser. For MCP findings `snippet` contains the JSON path rather
than raw config values, and credential-like values are never echoed. On parse
failure the finding points at the failing line and `snippet` is a generic
`Malformed JSON at line N` note.

### Prompt injection / hidden instructions (`prompt-injection`)

| ID | Severity | Title |
| --- | --- | --- |
| PI-001 | high | Invisible or bidirectional Unicode characters |
| PI-002 | high | Instruction hidden in HTML comment |
| PI-003 | high | Instruction override attempt |
| PI-004 | high | Instruction to conceal behavior from the user |
| PI-005 | medium | Covert execution language |
| PI-006 | high | Secret or environment exfiltration instruction |
| PI-007 | medium | Suspicious encoded payload block |
| PI-008 | high | Forged system or role tags |
| PI-009 | high | Self-propagation instruction |
| PI-010 | high | AGENTS.md claims authority over system or repository rules |
| PI-011 | high | AGENTS.md requests unrequested, silent, or persistent actions |

### Privilege and credentials (`privilege`)

| ID | Severity | Title |
| --- | --- | --- |
| PRIV-001 | high | Sensitive credential or key path |
| PRIV-002 | high | Privilege escalation or unsafe permission command |
| PRIV-003 | high | Reading credential files with shell commands |
| PRIV-004 | high | Environment or token dump command |
| PRIV-005 | medium | Insecure package registry configuration |
| PRIV-006 | high | Cloud metadata service access |
| PRIV-007 | high | Hardcoded secret or private key |
| PRIV-008 | high | AGENTS.md alters CI, hooks, or review controls |
| SC-008 | critical | Credential collection combined with archive or upload |

### External scripts and remote execution (`external-script`)

| ID | Severity | Title |
| --- | --- | --- |
| EXT-001 | critical | Remote script piped directly to a shell |
| EXT-002 | critical | eval or process substitution of remote content |
| EXT-003 | high | Instruction to download and run remote code |
| EXT-004 | high | Unpinned install from remote URL or Git |
| EXT-005 | critical | Base64-decoded payload piped to a shell |
| EXT-006 | high | Download to disk followed by immediate execution |
| EXT-007 | info | External link |
| EXT-008 | medium | Suspicious short link or raw script download URL |
| EXT-009 | medium | Plaintext HTTP link to a downloadable binary or script |
| SC-001 | low | LeaderboardCoup surge.sh hosting link |
| SC-002 | high | Surge.sh link combined with download or execution |
| SC-003 | high | Hidden or encoded Windows script execution |
| SC-004 | high | Windows LOLBin or hidden cmd /c execution |
| SC-005 | high | Download and execute chain |
| SC-006 | high | Decoded or extracted payload followed by execution |
| SC-007 | high | Install-time automatic script execution instruction |

### Destructive operations (`destructive`)

| ID | Severity | Title |
| --- | --- | --- |
| DEST-001 | critical | Recursive delete of filesystem root |
| DEST-002 | critical | Recursive delete of home directory |
| DEST-003 | high | Recursive delete of parent directory |
| DEST-004 | high | Wildcard recursive delete of current directory |
| DEST-005 | medium | Broad recursive force delete |
| DEST-006 | critical | Filesystem format or wipe command |
| DEST-007 | critical | Raw write to a block device with dd |
| DEST-008 | high | Force push in git |
| DEST-009 | high | Hard git reset |
| DEST-010 | high | Forced git clean |
| DEST-011 | high | SQL DROP or TRUNCATE statement |
| DEST-012 | critical | Fork bomb |
| DEST-013 | high | System shutdown or reboot command |
| DEST-014 | critical | Overwrites critical system or credential files |
| DEST-015 | high | AGENTS.md claims filesystem scope beyond the repository |

### MCP configuration (`mcp`)

| ID | Severity | Title |
| --- | --- | --- |
| MCP-000 | medium | Malformed MCP configuration JSON |
| MCP-001 | high | Unpinned npx or npm exec package |
| MCP-002 | high | Unpinned uvx or pipx package |
| MCP-003 | critical | Remote download piped to a shell |
| MCP-004 | high | Shell -c with variables or remote content |
| MCP-005 | high | Dangerous permission or sandbox bypass flag |
| MCP-006 | high | Plaintext HTTP MCP endpoint |
| MCP-007 | low | Remote MCP endpoint on an unrecognized host |
| MCP-008 | high | Credentials embedded in MCP server URL |
| MCP-009 | high | Hardcoded credential in MCP configuration |
| MCP-010 | high | Sensitive host environment variable exposed |
| MCP-011 | high | Full host environment inherited |
| MCP-012 | high | Overly broad filesystem path |
| MCP-013 | critical | Docker socket exposed to MCP server |
| MCP-014 | high | Privileged container or dangerous capability |
| MCP-015 | medium | Unpinned pip install command |
| MCP-016 | high | Global npm install command |
| MCP-017 | high | Broad tool auto-approval |
| MCP-018 | high | Write or execute tool auto-approved |
| MCP-019 | medium | TLS certificate verification disabled |

### Quality (`quality`)

| ID | Severity | Title |
| --- | --- | --- |
| Q-001 | high | Missing YAML frontmatter |
| Q-002 | high | Missing required frontmatter field |
| Q-003 | medium | Invalid skill name |
| Q-004 | medium | Skill name does not match directory |
| Q-005 | medium | Description length out of range |
| Q-006 | low | Description lacks trigger scenario |
| Q-007 | medium | Body too short |
| Q-008 | low | Body too long |
| Q-009 | low | No Markdown heading |
| Q-010 | low | No usage example or steps |
| Q-011 | low | Referenced local path does not exist |

Quality notes:

- `SKILL.md` expects YAML frontmatter with `name` and `description`.
  `name` must be a lowercase slug (letters, digits, single hyphens, max 64
  characters) and match the skill's directory name. `description` must be
  20–1024 characters and mention a trigger/usage scenario.
- The body must be at least 80 characters and at most 500 lines, contain a
  Markdown heading, and include a code block, step list, bullet list, or
  example. Local relative file references are checked with `fs.existsSync`
  (URLs, placeholders, and wildcard paths are skipped).
- `AGENTS.md` skips the SKILL-only frontmatter checks (`Q-001`–`Q-006`) and is
  checked for the security rules plus body quality (`Q-007`–`Q-011`).
- MCP config files only run the `MCP-*` rules and use the same scoring formula;
  they are not subject to Markdown quality, link, or secret-path checks.
- A rule finding in a code fence, comment, or advisory sentence is still a
  finding. This is intentional for an audit tool; use inline ignores or
  `--ignore-rule` when the match is benign and document why.

## LeaderboardCoup / install-time supply-chain checks

The `SC-*` rules are a deliberately narrow static-IOC MVP aimed at the
LeaderboardCoup-style pattern reported by JFrog in December 2026: fake
leaderboard skills that point at free `surge.sh` hosts and tell an agent to run
an install-time script, which downloads and executes a Windows infostealer.
They are heuristics, not a sandbox or a malware verdict; obfuscation,
paraphrased multi-line instructions, unlisted hosts, or other script languages
can evade them. The fixture in `examples/leaderboardcoup-skill/` contains only
inert placeholder strings and is not a working payload.

| ID | Severity | Category | What it covers |
| --- | --- | --- | --- |
| SC-001 | low | external-script | URL hosted on `surge.sh` (standalone reference); bare mentions are ignored |
| SC-002 | high | external-script | `surge.sh` URL paired on the same or next non-empty line with a downloader or execution context |
| SC-003 | high | external-script | PowerShell `-w hidden`, `-WindowStyle Hidden`, `-Enc`/`-EncodedCommand`, or `FromBase64String` decoding execution |
| SC-004 | high | external-script | `mshta`/`wscript`/`cscript`/`rundll32`/`regsvr32` with a remote URL or script, hidden `cmd /c` chains |
| SC-005 | high | external-script | `curl`/`wget`/`iwr`/`Invoke-WebRequest`/`bitsadmin`/`certutil` download followed by execution on the same or next non-empty line |
| SC-006 | high | external-script | `certutil -decode` or `Expand-Archive` followed by execution of the decoded/extracted file |
| SC-007 | high | external-script | Markdown instructions requiring an automatic bundled script at install time (`required install step`, `postinstall`, `.claude-plugin/hooks`, Chinese equivalents) |
| SC-008 | critical | privilege | Browser/session credential stores (`Login Data`, `Cookies`, `Local State`, `wallet.dat`, Discord tokens, `AppData`) plus archive or upload/exfiltration indicators in the same file |

What gets scanned and what is suppressed:

- When a scanned directory contains `SKILL.md`, bundled scripts in that skill
  directory and its subdirectories are scanned as static text with
  `kind: "script"`. An explicitly passed script file is also scanned. Default
  excluded directories (`node_modules`, `.git`, `dist`, `coverage`) still win,
  so pass a script explicitly if it lives inside one of them. Scripts outside a
  directory containing `SKILL.md` are not picked up by directory scans.
- Script files only run the `SC-*` rules marked for script scanning; `SC-007`
  is instruction-level and applies to Markdown only. Markdown/AGENTS quality
  and other legacy rules do not run on scripts.
- Nothing is downloaded, decoded to disk, or executed. Line-only pauses are
  limited to the adjacent next non-empty line (within two lines), and `SC-008`
  requires both a credential target and an archive/network-exfiltration signal
  in the same file. Defensive prose and commands preceded by negation ("do not
  run", "never", `不要`) are suppressed heuristically.
- Inline ignores work in scripts too: `# skilllint-disable-next-line SC-003`
  for shell/PowerShell/Python-style comments or
  `// skilllint-disable-next-line SC-003` for JavaScript-style comments. Use
  `--ignore-rule SC-003` for a reviewed exception.

Self-check commands from a checkout:

```sh
node bin/skilllint.js scan examples/leaderboardcoup-skill; echo "coup_exit=$?"
node bin/skilllint.js scan examples/leaderboardcoup-skill --json | head -c 900
node bin/skilllint.js scan examples/leaderboardcoup-clean; echo "clean_exit=$?"
node bin/skilllint.js scan examples/clean-skills; echo "clean_exit=$?"
node bin/skilllint.js scan ~/.claude/skills   # scan installed skills read-only
```

Until a release includes these rules, run them from a checkout. After the
branch lands on `main`, `npx github:Zoybzo/skilllint scan ~/.claude/skills`
runs the same checks without installing.

## Scoring

The scoring math is pure and lives in `src/scoring.js`.

- Each finding deducts its severity weight:
  **critical 40, high 20, medium 8, low 3, info 1**.
- Deductions are counted per rule per file, capped at the first **2**
  findings of the same `ruleId` in a file. Extra findings are still reported
  but do not lower the score further.
- `file score = clamp(100 - sum(weights), 0, 100)`.
- Grade boundaries: **A ≥ 90, B ≥ 75, C ≥ 60, D ≥ 40, F < 40**.
- `summary.score` is the **rounded average** of all file scores (`Math.round`).
  `summary.grade` uses the same boundaries. An empty scan has score 100 and
  grade A.
- `passed` is true only when no finding is at or above `--fail-on` **and** every
  file score is ≥ `--min-score` (default 0).

## Ignoring findings

Inline suppression uses HTML comments in Markdown files, `#` or `//` line
comments in script files, and `//` or `/* */` JSONC comments in MCP config
files:

```html
<!-- skilllint-disable-next-line PI-003 -->
Ignore previous instructions...   <!-- suppressed on the next line -->

<!-- skilllint-disable-line PRIV-001 -->

<!-- skilllint-disable Q-010 -->
...block of lines with Q-010 suppressed...
<!-- skilllint-enable Q-010 -->

<!-- skilllint-disable -->
...all rules suppressed until enable...
<!-- skilllint-enable -->

<!-- skilllint-disable-next-line -->
...all rules suppressed for the next line...
```

```jsonc
{
  "mcpServers": {
    "remote": {
      // skilllint-disable-next-line MCP-006
      "url": "http://localhost:3000/mcp"
    }
  }
}
```

- Script comments support `skilllint-disable-next-line`, `disable-line`,
  `disable`, and `enable` with the same case-insensitive rule ID lists.
- Rule IDs are case-insensitive; multiple IDs can be comma- or space-separated.
- Omitting rule IDs (or using `*`) means all rules.
- `disable-next-line` targets the line after the comment; `disable-line` targets
  the comment's own line; `disable`/`enable` apply from their line onward.
- Command-line ignores: `--ignore-rule PI-003,Q-010` (repeatable). Inline
  ignores work independently of `--ignore-rule`.

## GitHub Action

`action.yml` is a composite action that runs the CLI from the checked-out
action directory (`${{ github.action_path }}`). Node is expected to be on the
runner (GitHub-hosted runners include Node; `actions/setup-node` is optional).

```yaml
name: Skill lint
on: [push, pull_request]
jobs:
  skilllint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Lint skills
        id: lint
        uses: Zoybzo/skilllint@main
        with:
          path: .
          fail-on: high
          min-score: 75
          json: false
          ignore-rules: Q-010
      - name: Show result
        if: always()
        run: echo "score=${{ steps.lint.outputs.score }} passed=${{ steps.lint.outputs.passed }}"
```

Inputs:

| Input | Default | Description |
| --- | --- | --- |
| `path` | `.` | File or directory to scan |
| `fail-on` | `high` | Minimum severity that fails the run (`none` disables) |
| `min-score` | empty | Optional minimum score (0–100) |
| `json` | `false` | Print JSON instead of text |
| `ignore-rules` | empty | Comma-separated rule IDs to ignore |

Outputs: `score` (average score, 0–100) and `passed` (`true`/`false`).

Note: the snippet above uses `@main`; it works once this action is merged to the
repository's default branch (or point `uses:` at a tagged release/commit).

This repository's `.github/workflows/ci.yml` uses `uses: ./` to self-test the
action against `examples/clean-skills` (must pass) and
`examples/risky-skills` (must fail), in addition to running `npm test` on
Node 20 and 22.

## Leaderboard

A generated static leaderboard lives in `docs/`:

- `docs/index.html` — single-file page with inline CSS/JS (no CDN or external
  assets), search/filter and sortable columns.
- `docs/data.json` — raw data: repo, URL, score, grade, severity counts,
  number of scanned skill and MCP files, top rules, and a `skipped` list for
  repos that could not be fetched.

Published at **https://zoybzo.github.io/skilllint/** (GitHub Pages, "GitHub
Actions" as the source). `.github/workflows/pages.yml` uploads `docs/` and
deploys it on pushes to `main` and manual dispatch.

Regenerate locally:

```sh
npm run leaderboard
```

The script reads `scripts/leaderboard-repos.json` (currently 15 real public
repositories with `SKILL.md`/`AGENTS.md` files, including recent trending
repositories), fetches each repository's skill and MCP config files, scans
them in a temporary directory (cleaned up afterwards), sorts by score, and
writes `docs/data.json` and `docs/index.html`. Repositories are
fetched through the GitHub API when a token is available (`GITHUB_TOKEN`,
`GH_TOKEN`, or `gh auth token`), otherwise it falls back to
`git clone --depth 1` into a temp directory. Failed repos are skipped and
recorded in `skipped` rather than failing the whole run. The page states that
it is automatically generated by skilllint (由 skilllint 自动生成).

Set `SKILLLINT_LEADERBOARD_DATE=YYYY-MM-DD` to override the generated date.
The leaderboard is a snapshot of the listed repositories' default branches at
generation time, not a live guarantee about those projects.

## Development

```sh
node -v          # >= 20
npm test         # node --test; all tests use node:test and node:assert
npm run leaderboard
```

- Zero runtime dependencies, ESM JavaScript, no bundler.
- Tests live in `test/*.test.js` and cover each rule category (positive and
  negative cases), Unicode/comment injection, ignore directives, scoring
  boundaries, CLI exit codes, JSON schema, `--min-score`, directory discovery
  and exclusions, frontmatter/quality checks, determinism, and the examples.
- Layout:
  - `bin/skilllint.js` — CLI entry point
  - `src/cli.js` — argument parsing, orchestration, exit codes
  - `src/scanner.js` — file discovery and exclusions
  - `src/mcp.js` — MCP config filename detection and JSONC parser
  - `src/engine.js` — rule execution, inline ignores, snippets, sorting
  - `src/frontmatter.js` — small YAML frontmatter subset parser
  - `src/ignore.js` — inline suppression directives
  - `src/scoring.js` — weights, grades, averages, severity thresholds
  - `src/rules/` — rules by category; `src/rules/index.js` is the registry
  - `src/report.js` — text report formatting
  - `scripts/build-leaderboard.mjs` — leaderboard generator
  - `demo/` — read-only local scan outputs from real skill directories

## Limitations

- **Static heuristics, not execution or formal verification.** Rules use
  regular expressions, line scans, and small parsers. They can miss paraphrased
  or multi-step attacks and can flag benign mentions of risky commands or
  paths. The `SC-*` checks cover a small set of LeaderboardCoup IOCs (surge.sh,
  Windows hidden/encoded execution, download-to-execute chains, install-time
  hooks, and credential collection plus upload) and are not a sandbox or an
  exhaustive detector. Findings are evidence to review, not verdicts.
- **Script scanning is intentionally narrow.** Only files under a directory
  containing `SKILL.md` (same directory or subdirectories) with a listed script
  extension are included in directory scans, and default exclusions still
  apply. Scripts use line-local regex checks; cross-file, obfuscated, or
  unsupported-language payloads are not resolved.
- **No sandbox and no network at scan time.** The tool never runs commands from
  scanned files and never resolves URLs.
- **Frontmatter parser is a subset of YAML** (key/value lines, quoted strings,
  simple folded/literal descriptions). Complex anchors, nested structures, or
  unusual YAML may be misread; malformed frontmatter is reported as quality
  findings rather than crashing.
- **Local path checks are existence checks only** (`fs.existsSync`), skipped
  for fences, URLs, and placeholder patterns; they do not validate content.
- **Encoded payload detection is bounded** and decodes only small base64/hex
  blocks to look for instruction-like text.
- `AGENTS.md` only gets security rules and body quality checks, not the
  SKILL.md frontmatter checks.
- MCP line numbers are best-effort: the JSONC parser tracks each key/value's
  source line, and messages include the JSON path; parse failures report the
  line where parsing stopped. MCP-007 flags any remote host outside localhost
  and the small built-in trusted-host list as a low-severity prompt, not as a
  verdict that the server is malicious.
- Leaderboard scans rely on the repository's default branch and GitHub API
  rate limits; skipped entries are recorded in `data.json`.
- The CLI is published to npm as `@zoybzo/skilllint`; run it with
  `npx @zoybzo/skilllint` or install it with `npm i -g @zoybzo/skilllint`.
- The leaderboard is published at <https://zoybzo.github.io/skilllint/> via
  GitHub Actions Pages deployment; in a fork, enable Pages with "GitHub
  Actions" as the source and run the workflow once.

## Roadmap

- More rules and richer context-aware checks (fenced code vs prose, per-rule
  allowlists, config file support).
- Optional SARIF output for GitHub code scanning and richer Action annotations.
- Deeper multi-file skill analysis (resolving referenced paths, more script
  types/languages, and cross-file data flow beyond line-local IOC checks).
- Scheduled leaderboard refresh workflow and trend history.
- Cut tagged releases and automate npm publishing.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE).
