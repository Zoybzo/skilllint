# Hot Agent Skills security checkup: 15 repositories, scanned statically

> **草稿，待随变审稿后发布。** This is a draft for review by 随变. Nothing here has been posted to X, Reddit, Hacker News, or any other external platform. All numbers below come from a local `skilllint` scan on 2026-12-20; the generated leaderboard is at `docs/data.json`. No secrets are included.

## Title options

- **Hacker News (Show HN, 69 chars):** Show HN: skilllint - a static linter for agent skills and MCP configs
- **Reddit:** I scanned 15 popular Agent Skill repos with a static linter: scores, false positives, and limits
- **X main post (under 260 chars):** I scanned 15 popular Agent Skill repos with a small static linter. Four scored 100, the lowest was 83. Most hits were external-link and documentation patterns, not attacks. I wrote up the table, the false positives I checked, and the limits.

## Scan snapshot

Tool: `skilllint` 0.1.0, 74 rules (4 AGENTS.md-specific rules plus 20 MCP rules), scan date 2026-12-20. Each repository was fetched from its default branch and scanned for `SKILL.md`, `AGENTS.md`, and supported MCP config files. Score is the rounded average of per-file scores (100 minus severity deductions, capped at two hits per rule per file). Grade: A >= 90, B >= 75, C >= 60, D >= 40, F < 40.

| Repository | Score | Grade | Files (skill / MCP) | High / Critical | Main hits |
| --- | --- | --- | --- | --- | --- |
| [TiElixir/blender-anything](https://github.com/TiElixir/blender-anything) | 100 | A | 1 (1 / 0) | 0 / 0 | none |
| [agnogad/ohmyrust](https://github.com/agnogad/ohmyrust) | 100 | A | 1 (1 / 0) | 0 / 0 | none |
| [facebookresearch/code-proof](https://github.com/facebookresearch/code-proof) | 100 | A | 2 (2 / 0) | 0 / 0 | none |
| [xikhar/pixelcore](https://github.com/xikhar/pixelcore) | 100 | A | 1 (1 / 0) | 0 / 0 | none |
| [bharinosha/stock-research](https://github.com/bharinosha/stock-research) | 98 | A | 28 (28 / 0) | 0 / 0 | external links 56 (EXT-007 x56) |
| [ndragun92/gamedev-craft](https://github.com/ndragun92/gamedev-craft) | 98 | A | 20 (20 / 0) | 0 / 0 | description/quality (Q-006 x13), EXT-007 x1 |
| [obra/superpowers](https://github.com/obra/superpowers) | 98 | A | 16 (16 / 0) | 1 / 0 | EXT-007 x2, Q-011 x2, PRIV-004 x1 |
| [githubnext/pdd-kit](https://github.com/githubnext/pdd-kit) | 96 | A | 198 (193 / 5) | 24 / 0 | Q-006 x48, EXT-007 x48, Q-011 x16, PI-006 x8, PI-008 x8; MCP-007 x5 |
| [anthropics/skills](https://github.com/anthropics/skills) | 94 | A | 20 (20 / 0) | 6 / 0 | EXT-007 x17, PI-006 x5, Q-006 x3, DEST-011 x1 |
| [mattpocock/skills](https://github.com/mattpocock/skills) | 94 | A | 40 (40 / 0) | 6 / 0 | Q-006 x24, Q-011 x10, Q-009 x8, Q-010 x6, EXT-007 x6 |
| [xzx34/PaperDraw](https://github.com/xzx34/PaperDraw) | 93 | A | 2 (2 / 0) | 0 / 0 | Q-004 x1, Q-009 x1, Q-010 x1 |
| [CharlieDreemur/Anyone3D](https://github.com/CharlieDreemur/Anyone3D) | 92 | A | 1 (1 / 0) | 0 / 0 | Q-004 x1 |
| [cayden970207/nb3-pixel-character-craft](https://github.com/cayden970207/nb3-pixel-character-craft) | 91 | A | 1 (1 / 0) | 0 / 0 | Q-004 x1, EXT-007 x1 |
| [Intelfy-Co/virality-skills](https://github.com/Intelfy-Co/virality-skills) | 86 | B | 4 (4 / 0) | 3 / 0 | EXT-007 x17, PI-006 x3, Q-011 x3, Q-006 x1 |
| [huggingface/skills](https://github.com/huggingface/skills) | 83 | B | 30 (29 / 1) | 23 / 1 | EXT-007 x64, PI-006 x13, Q-011 x13, DEST-011 x5, PRIV-001 x3 |

## English draft

### Why I ran this

I built `skilllint`, a small zero-dependency Node.js CLI that reads `SKILL.md`, `AGENTS.md`, and common MCP config files and reports line-numbered findings. It is a static linter, not a sandbox and not a security audit. I wanted to see what a simple rule set finds when pointed at repositories people are actually sharing and installing, and I wanted the numbers to be public and reproducible.

The 15 repositories below were selected on 2026-12-20 from recently active or widely used Agent Skill projects. Every one exists and contains at least one `SKILL.md` or `AGENTS.md`; the repository list is in `scripts/leaderboard-repos.json` and the full output is in `docs/data.json`. All 15 scanned; none were skipped.

### What the scores mean

Each finding deducts a fixed weight: critical 40, high 20, medium 8, low 3, info 1. Repeated hits of the same rule in one file stop deducting after the second hit, but are still listed. A file starts at 100, and the repository score is the rounded average across its scanned files. A clean score mostly means the text did not match the current patterns. It does not mean the skill is safe or that its instructions are correct.

The distribution is encouraging but not very dramatic. Four repositories scored 100: TiElixir/blender-anything, agnogad/ohmyrust, facebookresearch/code-proof, and xikhar/pixelcore. Most others landed in the 90s. The two B grades were Intelfy-Co/virality-skills at 86 and huggingface/skills at 83. The most common finding was not an attack. It was `EXT-007`, an info-level external link, followed by `Q-006` for descriptions that do not mention a trigger scenario. Those two categories account for much of the noise across larger repositories.

### What I manually checked

I opened three repositories to see whether the high-severity findings were real.

In `anthropics/skills`, the only high Markdown quality finding I sampled was `DEST-011`, which flagged line 613 of `skills/claude-api/SKILL.md`. The line says "Don't truncate inputs when passing files or content to the API." The rule is looking for SQL `TRUNCATE`, but its regex also matches the English verb followed by a word. That is a false positive. The `PI-006` hits in the same repository mostly sit near prose about keeping credentials host-side, using vaults, or fetching documentation, where words about secrets and network requests appear in the same sentence. Those are documentation statements, not exfiltration instructions.

`huggingface/skills` shows the same pattern more strongly. `DEST-011` fired five times on training documentation that uses "truncate" for datasets, not SQL. Several `PI-006` hits are in text that explicitly says to forward auth without embedding it, or describes passing `HF_TOKEN` to a job. The single critical finding is `EXT-001` in `skills/hf-cli/SKILL.md`: an install line that pipes `https://hf.co/cli/install.sh` into bash. That is a real remote-install command from an official domain, and a reviewer should still notice it, but it is not evidence of malicious intent.

`githubnext/pdd-kit` was the only repository in this set with supported MCP config files: five of them. Each got one low-severity `MCP-007` finding for a remote endpoint on an unrecognized host (`pldb.kirancodes.me`). There were no high or critical MCP findings in those five files. The repository's higher counts come mostly from quality rules and prompt-injection patterns across its large set of skill files, which I did not classify as malicious without reading each one.

### Honest limits

This is regex and small-parser work. It cannot tell quoted security advice from an attack, it cannot understand intent, and it cannot follow a multi-step chain across files. It also misses paraphrased attacks. The MCP line numbers are best effort, derived from the JSONC parser, and the JSON path is included in the message so a reviewer can locate the exact setting. Secrets are matched by shape and key name, and the MCP snippets show paths rather than raw values, but I would still avoid pasting real credentials into any scan fixture.

The useful outcome here is not a ranking of authors or projects. It is a quick first pass that points a human at specific lines. My next fixes are narrow: reduce the `TRUNCATE` false positive in prose, tighten the secret-plus-network rule when the sentence is explanatory, and keep tuning the MCP host prompt so it does not read like a warning about a breach.

### Draft status

This text is a draft awaiting review by 随变. It has not been submitted or posted anywhere.

## 中文正文

**草稿，待随变审稿后发布。** 以下内容尚未发布到 X、Reddit、Hacker News 或任何外部平台。

我写了一个叫 `skilllint` 的小工具，用来静态检查 Agent Skill 文件和 MCP 配置。它不执行任何被检查的内容，只读文本并给出带行号的命中。它不是沙箱，也不是安全审计，只能当作人工复核前的第一遍筛选。2026 年 12 月 20 日，我用它扫了 15 个近期活跃或较受关注的仓库，全部从默认分支抓取，所有仓库都存在并包含 `SKILL.md` 或 `AGENTS.md`，没有被跳过的仓库。完整结果在 `docs/data.json`。

评分方式很直接：严重度扣分分别为 critical 40、high 20、medium 8、low 3、info 1，同一文件内同一规则最多扣两次，单文件从 100 分起，仓库分是各文件分数的四舍五入平均值。分数高只说明没有匹配到现有规则，不代表这个 skill 一定安全或内容正确。

结果没有想象中刺激。四个仓库拿到 100 分，分别是 TiElixir/blender-anything、agnogad/ohmyrust、facebookresearch/code-proof 和 xikhar/pixelcore；大多数仓库在 90 分档。最低的是 huggingface/skills 83 分和 Intelfy-Co/virality-skills 86 分。出现最多的不是攻击，而是 info 级的 `EXT-007` 外链，以及描述里缺少触发场景的 `Q-006`。

我人工复核了三个仓库。`anthropics/skills` 里一条 `DEST-011` 命中了 “Don't truncate inputs” 这句话，规则本来找 SQL 的 `TRUNCATE`，却被普通动词骗了，这是误报。`huggingface/skills` 的五条 `DEST-011` 也是训练文档里的 “truncate training set”，不是 SQL；若干 `PI-006` 落在说明如何通过 vault 或环境变量传递凭证的安全文档上。唯一的 critical 是 `hf-cli` 里官方安装说明的 `curl ... | bash`，它确实是远程安装命令，值得复核，但不能据此推断作者有恶意。`githubnext/pdd-kit` 有 5 个 MCP 配置，每个只命中一条低危 `MCP-007`，提示远程地址不在已知主机列表里，没有高危或严重 MCP 命中。

局限要说清楚：这是正则和小型解析器，分不清“引用攻击示例”和真正的指令，也无法跟踪跨文件的完整链路，更识别不了改写后的攻击。MCP 的行号由 JSONC 解析器尽量定位，消息里会带 JSON 路径；命中密钥只按模式和键名判断，片段里不展示原始值。下一步我会收窄 `TRUNCATE` 的误报，改进“密钥加网络”的上下文判断，并继续调整远程主机提示，避免让它看起来像已经发生了安全事故。

## X thread

1. I scanned 15 popular Agent Skill repos with a small static linter. Four scored 100, the lowest was 83. Most hits were external-link and documentation patterns, not attacks. I wrote up the table, the false positives I checked, and the limits.
2. The full table and generated leaderboard: https://zoybzo.github.io/skilllint/
3. The tool and rules are open source: https://github.com/Zoybzo/skilllint . It is a first-pass linter, not a sandbox or a verdict. Draft, nothing published yet.

## Hacker News submission

- **URL:** https://github.com/Zoybzo/skilllint
- **Title:** Show HN: skilllint - a static linter for agent skills and MCP configs
- **Description:** I built a zero-dependency CLI that scans SKILL.md, AGENTS.md, and common MCP config files for risky instructions, unpinned commands, broad permissions, and exposed credentials. I ran it across 15 active Agent Skill repositories and published the scores and data. The writeup includes the false positives I found during manual review, because this is a heuristic first pass and not a security audit. Feedback on rule accuracy and MCP coverage is welcome.

## Reddit post

- **Subreddit:** r/LLMDevs (primary). It is developer-focused and allows tooling writeups with methodology and limitations, which fits better than a general AI subreddit. If the moderators prefer project posts in a weekly thread, adapt the body there; r/AI_Agents is a secondary option.
- **Title:** I scanned 15 popular Agent Skill repos with a static linter: scores, false positives, and limits

**Body:**

I built `skilllint`, a small zero-dependency Node.js linter for `SKILL.md`, `AGENTS.md`, and MCP configuration files. I ran it against 15 Agent Skill repositories that are recently active or widely used, and I want to share the real output along with the places the rules got things wrong.

Across 15 repositories, four scored 100 and two scored in the B range (huggingface/skills at 83, Intelfy-Co/virality-skills at 86). The most common hits were info-level external links and low-severity description quality checks, not attack patterns. Four repositories had zero findings: TiElixir/blender-anything, agnogad/ohmyrust, facebookresearch/code-proof, and xikhar/pixelcore.

I manually checked three repositories. In `anthropics/skills` and `huggingface/skills`, the `DEST-011` SQL rule fired on prose containing "truncate" ("truncate training set", "Don't truncate inputs"), which is a clear false positive. Some `PI-006` hits in both repos came from security documentation about forwarding auth or using a vault, not from exfiltration instructions. The only critical hit in `huggingface/skills` was an official install line that pipes a remote install script into bash. It is a real pattern to review, but not proof of malicious intent. In `githubnext/pdd-kit`, five MCP config files produced only one low-severity `MCP-007` finding each for an unrecognized remote host, with no high or critical MCP findings.

The full table, per-repo data, and generated page are here: https://zoybzo.github.io/skilllint/ and the tool is at https://github.com/Zoybzo/skilllint. Scores are heuristic: 74 rules, simple regex and JSON parsing, no execution, no sandbox, no cross-file reasoning. I would treat the page as a first-pass review queue, not a security verdict. This is a draft and has not been posted publicly yet.

## Pending review checklist

- [ ] 随变 reviews the English and Chinese text and platform drafts.
- [ ] Re-run `npm run leaderboard` if any repository changes before publishing.
- [ ] Recheck the three manual-review examples (anthropics/skills, huggingface/skills, githubnext/pdd-kit) before posting.
- [ ] Do not publish without explicit approval.
