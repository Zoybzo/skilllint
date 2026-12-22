import { VERSION } from './version.js';
import { discoverFiles, SkilllintIOError } from './scanner.js';
import { scanFile } from './engine.js';
import { isRuleId } from './rules/index.js';
import { averageScore, countBySeverity, gradeFor, meetsFailThreshold } from './scoring.js';
import { formatTextReport } from './report.js';

export const FAIL_ON_VALUES = ['critical', 'high', 'medium', 'low', 'info', 'none'];

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

export const HELP_TEXT = `skilllint ${VERSION} - security and quality linter for agent skills and MCP configs

Usage:
  skilllint scan [paths...] [options]
  skilllint --help
  skilllint --version

Commands:
  scan    Recursively find and lint SKILL.md, AGENTS.md, MCP config files
          (.mcp.json, mcp.json, mcp_config.json, claude_desktop_config.json),
          and scripts bundled beside SKILL.md (default path: .)

Options:
  --json                 Print machine-readable JSON
  --min-score <0-100>    Fail when any file score is below the threshold
  --fail-on <severity>   Fail on findings at or above this severity (default: high)
                         Values: critical, high, medium, low, info, none
  --ignore-rule <ids>    Ignore rule IDs (comma-separated, repeatable)
  --exclude <pattern>    Exclude files/directories (repeatable); node_modules,
                         .git, dist, and coverage are always excluded
  --quiet                Print only the summary in text mode
  --version              Print version
  --help                 Show this help

Exit codes:
  0  passed
  1  findings reached --fail-on or a file score is below --min-score
  2  usage or I/O error

Inline ignores (Markdown HTML comments; # or // in scripts; // or /* */ in MCP JSONC):
  <!-- skilllint-disable-next-line PI-003 -->
  <!-- skilllint-disable-line PI-003 -->
  <!-- skilllint-disable PI-003 --> ... <!-- skilllint-enable PI-003 -->
  // skilllint-disable-next-line MCP-001

Examples:
  skilllint scan .
  skilllint scan examples/risky-skills --json
  skilllint scan examples/mcp-risky --json
  skilllint scan . --fail-on medium --min-score 80 --ignore-rule Q-010
`;

const VALUE_OPTIONS = new Set(['--min-score', '--fail-on', '--ignore-rule', '--exclude']);

function parseMinScore(raw) {
  if (typeof raw !== 'string' || !/^\d+(?:\.\d+)?$/.test(raw.trim())) {
    throw new UsageError(`--min-score must be a number between 0 and 100 (got "${raw}")`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new UsageError(`--min-score must be a number between 0 and 100 (got "${raw}")`);
  }
  return value;
}

function parseFailOn(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (!FAIL_ON_VALUES.includes(value)) {
    throw new UsageError(`--fail-on must be one of ${FAIL_ON_VALUES.join(', ')} (got "${raw}")`);
  }
  return value;
}

function applyValueOption(options, name, raw) {
  if (name === '--min-score') {
    options.minScore = parseMinScore(raw);
    return;
  }
  if (name === '--fail-on') {
    options.failOn = parseFailOn(raw);
    return;
  }
  if (name === '--ignore-rule') {
    const parts = String(raw || '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) throw new UsageError('--ignore-rule requires at least one rule id');
    for (const part of parts) {
      const id = part.toUpperCase();
      if (!isRuleId(id)) throw new UsageError(`Unknown rule id in --ignore-rule: ${part}`);
      options.ignoreRules.push(id);
    }
    return;
  }
  if (name === '--exclude') {
    const parts = String(raw || '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) throw new UsageError('--exclude requires a pattern');
    options.excludes.push(...parts);
  }
}

export function parseScanArgs(args) {
  const options = {
    json: false,
    quiet: false,
    minScore: undefined,
    failOn: 'high',
    ignoreRules: [],
    excludes: [],
    paths: [],
    help: false,
    version: false,
  };
  let positionalOnly = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (positionalOnly) {
      options.paths.push(arg);
      continue;
    }
    if (arg === '--') {
      positionalOnly = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--version' || arg === '-v') {
      options.version = true;
      continue;
    }
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--quiet' || arg === '-q') {
      options.quiet = true;
      continue;
    }

    let name = arg;
    let value;
    const equals = arg.indexOf('=');
    if (arg.startsWith('--') && equals !== -1) {
      name = arg.slice(0, equals);
      value = arg.slice(equals + 1);
    }
    if (VALUE_OPTIONS.has(name)) {
      if (value === undefined) {
        i += 1;
        if (i >= args.length) throw new UsageError(`Option ${name} requires a value`);
        value = args[i];
      }
      applyValueOption(options, name, value);
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') {
      throw new UsageError(`Unknown option: ${arg}`);
    }
    options.paths.push(arg);
  }
  if (options.paths.length === 0) options.paths.push('.');
  return options;
}

export function parseArgs(argv) {
  if (argv.length === 0) {
    return { error: 'missing command' };
  }
  const [command, ...rest] = argv;
  if (command === '--help' || command === '-h' || command === 'help') {
    return { help: true };
  }
  if (command === '--version' || command === '-v') {
    return { version: true };
  }
  if (command !== 'scan') {
    return { error: `unknown command: ${command}` };
  }
  return { command: 'scan', ...parseScanArgs(rest) };
}

export function run(argv, io = {}) {
  const cwd = io.cwd || process.cwd();
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;

  try {
    const parsed = parseArgs(argv);
    if (parsed.error) {
      throw new UsageError(parsed.error);
    }
    if (parsed.help) {
      stdout.write(HELP_TEXT);
      return 0;
    }
    if (parsed.version) {
      stdout.write(`skilllint ${VERSION}\n`);
      return 0;
    }

    const discovered = discoverFiles(parsed.paths, { cwd, excludes: parsed.excludes });
    const ignoreRules = new Set(parsed.ignoreRules);
    const results = discovered.map((entry) =>
      scanFile(entry.absPath, { displayPath: entry.displayPath, ignoreRules }),
    );

    const allFindings = [];
    for (const result of results) {
      for (const finding of result.findings) allFindings.push(finding);
    }
    const minScore = parsed.minScore === undefined ? 0 : parsed.minScore;
    const scores = results.map((result) => result.score);
    const score = averageScore(scores);
    const grade = gradeFor(score);
    const counts = countBySeverity(allFindings);
    const failOnHit = allFindings.some((finding) => meetsFailThreshold(finding.severity, parsed.failOn));
    const belowMinScore = results.some((result) => result.score < minScore);
    const passed = !failOnHit && !belowMinScore;

    const report = {
      tool: 'skilllint',
      version: VERSION,
      summary: {
        files: results.length,
        score,
        grade,
        counts,
        passed,
      },
      results,
    };

    if (parsed.json) {
      stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      stdout.write(formatTextReport(report, { quiet: parsed.quiet }));
    }
    return passed ? 0 : 1;
  } catch (error) {
    if (error instanceof UsageError) {
      stderr.write(`skilllint: ${error.message}\n`);
      stderr.write("Run 'skilllint --help' for usage.\n");
      return 2;
    }
    if (error instanceof SkilllintIOError || (error && typeof error.code === 'string')) {
      stderr.write(`skilllint: error: ${error.message}\n`);
      return 2;
    }
    stderr.write(`skilllint: unexpected error: ${error && error.message ? error.message : String(error)}\n`);
    return 2;
  }
}
