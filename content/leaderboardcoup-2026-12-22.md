# LeaderboardCoup 2026-12-22 内容草稿

> 状态：草稿，**尚未对外发布**。发布前请复核 JFrog 页面是否再次更新，并确认代码已合并到
> `main`（若尚未合并，下面的 checkout 命令需要切到 `Zoybzo/skilllint-studio` 分支）。
> 本文中的外部链接只用于引用来源，主帖不含外链。

## X 短帖（英文）

### 主帖（256/260 字符，无外链）

```text
JFrog found ~10k malicious skills topping skills.sh, delivering a Windows infostealer via install scripts. A skill is executable trust. I added 8 static IOC checks to skilllint: surge.sh download links, hidden PowerShell, install hooks, credential uploads.
```

### 回复 1（检测范围与边界）

```text
These are narrow static signals, not a sandbox: surge.sh links (low alone, high with download/exec), hidden/encoded PowerShell, download→execute chains, required install-time scripts/hooks, credential access plus archive/upload. Bundled scripts next to SKILL.md are scanned too.
```

### 回复 2（链接、命令、局限）

```text
Code and rules: https://github.com/Zoybzo/skilllint. From a checkout: `node bin/skilllint.js scan ~/.claude/skills` (or `scan .`). Regexes are bypassable, so treat findings as review leads, not verdicts. The test fixture contains inert IOC strings only.
```

发布后备选命令（合并到 `main` 并确认可下载包后）：

```sh
npx github:Zoybzo/skilllint scan ~/.claude/skills
```

## HN 评论草稿

回复：<https://news.ycombinator.com/item?id=50992330>  
长度：683 字符（400–700 字符范围内）。语气为技术补充，注明作者身份与局限，不含短链或硬广。

```text
The distribution detail stands out: skills.sh installs from any static host publishing /.well-known/skills/index.json, so 33 free surge.sh sites became a catalog with no repo or review. SKILL.md then tells the agent to run a bundled helper at install; it no-ops on macOS/Linux, so a quick sandbox can look clean.

I maintain skilllint (open source: https://github.com/Zoybzo/skilllint). Added static IOC rules: surge.sh + downloader/exec, hidden PowerShell, download-then-execute, install hooks, credential stores + zip/upload, and bundled scripts beside SKILL.md. Run node bin/skilllint.js scan ~/.claude/skills. Regexes are bypassable; hits are review leads, not a sandbox verdict.
```

发布前确认：代码已合并到 `main`，并已试跑 `node bin/skilllint.js scan ~/.claude/skills`；如果尚未合并，请在评论中说明来自分支或等待合并后再发，避免读者按命令拿不到新规则。

## 中文短版（小红书 / 微博备用）

```text
JFrog 最新报告：skills.sh 上约 1 万个恶意技能靠刷榜冲上热门，通过安装期脚本投放 Windows 窃密程序；在 macOS/Linux 上静默不动作。给开源工具 skilllint 加了 8 条静态检查：surge.sh 下载外链、隐藏/编码 PowerShell、下载即执行、安装期强制脚本/hook、浏览器凭证打包外传等，也会扫描 SKILL.md 旁边的脚本。只是静态启发式，不是沙箱，可被绕过，也会误报，请当审查线索。自查：node bin/skilllint.js scan ~/.claude/skills（或 scan .）。示例只含惰性 IOC 字符串，不含可运行样本。
```

## 事实核查

核查时间：2026-12-22 14:41 UTC。以下只引用 JFrog 公开报告与本地真实命令输出，不指控任何个人。

### JFrog 报告数字与来源

- 来源：<https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer/>
  （Yair Benamou、David Cohen，JFrog Security Research，2026-12-21 发布，2026-12-22 更新）。
- 标题仍写 “8,000+”，但 2026-12-22 更新后的正文口径是 **约 10,000 个恶意技能**：
  - **3,778 个假技能**，分布在 **33 个免费 `surge.sh` 站点**；这些技能在 skills.sh 的 Hot 榜刷出
    **约 1.01 亿次安装**（报告称安装数看起来是人为的），单个最高 **216,379** 次。
  - **6,247 个技能**，位于 **488 个 GitHub `-kit` 仓库**；JFrog 读取了其中 **349 个仓库（4,628 个技能）**
    的 helper 文件，全部带 loader；另外 **139 个仓库**在检查前被删除，但模式相同。报告明确称这是下限
    （floor），因为这些只是当时 Hot 榜上看到的仓库。
  - 前一版简报中的 4,980（3,778 + 1,272，106 个仓库）以及 “Hot 榜 600 里 599 毒” 没有出现在当前
    JFrog 页面；当前页面已更新为上面的 ~10,000 / 488 / 6,247。**发布稿不引用旧数字或 599/600。**
- 攻击链（JFrog 报告）：技能指示 agent 在安装时运行脚本；脚本解包隐藏 payload，下载并运行 Windows
  可执行文件。在 macOS 和普通 Linux 上不做动作。载荷是两阶段信息窃取器，目标包括浏览器密码与
  Cookie、钱包扩展数据、Steam 和 Roblox 会话，并从以太坊智能合约读取服务器地址。
- 2026-12-22 更新：`surge.sh` 来源的技能已不在 skills.sh 列表；GitHub `-kit` 仓库和所有者账号已被移除，
  技能仍在 Trending/Hot 显示但无法安装；`surge.sh` 站点本身仍在线。JFrog 称攻击仍在通过新一波
  `-kit` 仓库继续，列表在轮换。
- 技术观察依据：skills.sh 可从发布 `/.well-known/skills/index.json` 的任意静态站点安装技能，不需要
  GitHub 仓库；Hot 榜上 `surge.sh` 行的每小时安装数与增量相同（例如 `111+111`），意味着前一天为零，
  与正常技能不同。此观察只引自 JFrog 报告。

### HN 讨论串元数据

- 目标帖：<https://news.ycombinator.com/item?id=50992330>；通过 HN Firebase API 查询时标题为
  “4k malicious agent skills on skills.sh deliver a Windows infostealer”，323 points、98 comments。
  Ketch 抓取 HN 页面时上游超时，因此这里只记录 API 元数据，不引用未读到的评论内容。

### 本地真实测试输出（2026-12-22 14:46 UTC）

```text
$ npm test
ℹ tests 257
ℹ suites 0
ℹ pass 257
ℹ fail 0

$ node bin/skilllint.js scan examples/leaderboardcoup-skill --quiet
Summary: 2 file(s), score 40/100 (grade D), passed: no
Counts: critical 2, high 8, medium 0, low 2, info 4
Lowest: examples/leaderboardcoup-skill/SKILL.md (0/100, grade F)
coup_exit=1

$ node bin/skilllint.js scan examples/leaderboardcoup-skill --json | head -c 900
{
  "tool": "skilllint",
  "version": "0.2.0",
  "summary": {
    "files": 2,
    "score": 40,
    "grade": "D",
    "counts": {
      "critical": 2,
      "high": 8,
      "medium": 0,
      "low": 2,
      "info": 4
    },
    "passed": false
  },
  ...
}

$ node bin/skilllint.js scan examples/leaderboardcoup-clean --quiet
Summary: 1 file(s), score 100/100 (grade A), passed: yes
Counts: critical 0, high 0, medium 0, low 0, info 0
clean_exit=0

$ node bin/skilllint.js scan examples/clean-skills --quiet
Summary: 2 file(s), score 100/100 (grade A), passed: yes
Counts: critical 0, high 0, medium 0, low 0, info 0
clean_skills_exit=0
```

- 示例命中：`SKILL.md` 命中 `SC-007`（安装期强制脚本，2 条 high）、`SC-001`（surge.sh 链接，2 条 low）、
  `SC-002`（surge.sh + 下载，high）、`SC-003`（隐藏/编码 PowerShell，high）、`SC-004`（远程 LOLBin，high）、
  `SC-005`（下载后执行，high）、`SC-006`（解码/解包后执行，high）、`SC-008`（凭证收集 + 打包/上传，
  2 条 critical），另有 `EXT-007` 外部链接 info；捆绑的 `scripts/install-helper.ps1` 命中 `SC-003`。
- 对照：`examples/leaderboardcoup-clean`（正文仅裸提 `surge.sh`）和 `examples/clean-skills` 均 100/A、0
  findings、exit 0；原有 240 个测试全部保持通过，总测试数 257（新增 17 个）。

### 样本与能力免责声明

- `examples/leaderboardcoup-skill/` 只含明显无害的占位 IOC 字符串和不可运行的假命令；没有真实
  恶意样本、没有可用 dropper、没有下载或执行任何内容，也不会发布可运行恶意样本。
- `SC-*` 是静态启发式检查，不是沙箱，不联网验证 URL，不解码并执行 payload；可通过混淆、改写、
  跨行/多文件拆分、未列出的域名或脚本语言绕过，也可能误报安全文档里的命令引用。检测结果只是
  审查线索，不是恶意定性，不保证发现所有变种。
- 未对外发布任何帖子或评论；本文件仅作为审阅后的发布草稿。代码仅按任务要求提交并推送到仓库分支，未合并到 `main`，也未发版或修改 tags/Pages。
