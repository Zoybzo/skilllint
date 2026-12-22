import fs from 'node:fs';
import path from 'node:path';
import { isScriptPath, toPosixPath } from './engine.js';
import { MCP_CONFIG_BASENAMES } from './mcp.js';

export const DEFAULT_EXCLUDES = ['node_modules', '.git', 'dist', 'coverage'];
export const TARGET_FILENAMES = new Set(['SKILL.md', 'AGENTS.md']);
export const MCP_TARGET_FILENAMES = MCP_CONFIG_BASENAMES;

function isTargetFilename(name) {
  return TARGET_FILENAMES.has(name) || MCP_CONFIG_BASENAMES.has(name);
}

export class SkilllintIOError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SkilllintIOError';
  }
}

function globToRegExp(pattern) {
  let out = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        out += '.*';
        i += 1;
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out);
}

function compileExcludes(patterns = []) {
  const list = [];
  for (const raw of patterns) {
    if (typeof raw !== 'string') continue;
    for (const part of raw.split(',')) {
      const pattern = part.trim().replace(/^\.\//, '').replace(/\/+$/, '');
      if (!pattern) continue;
      list.push({
        raw: pattern,
        hasSlash: pattern.includes('/'),
        regex: globToRegExp(pattern),
      });
    }
  }
  return list;
}

function matchesCandidate(entry, candidates) {
  if (!entry.hasSlash) {
    for (const candidate of candidates) {
      const base = candidate.split('/').pop();
      if (entry.regex.test(base)) return true;
    }
    return false;
  }
  for (const candidate of candidates) {
    if (entry.regex.test(candidate)) return true;
    // A pattern matching a parent directory also excludes everything under it.
    const parts = candidate.split('/');
    for (let i = parts.length - 1; i > 0; i -= 1) {
      if (entry.regex.test(parts.slice(0, i).join('/'))) return true;
    }
  }
  return false;
}

function isExcluded(name, candidates, compiledExcludes, defaultExcludes) {
  if (defaultExcludes) {
    const defaults = defaultExcludes === true ? DEFAULT_EXCLUDES : defaultExcludes;
    if (defaults.includes(name)) return true;
  }
  for (const entry of compiledExcludes) {
    if (entry.hasSlash ? matchesCandidate(entry, candidates) : entry.regex.test(name)) return true;
  }
  return false;
}

function byName(a, b) {
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return 0;
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function candidatePaths(absPath, walkRoot, cwd) {
  const list = [toPosixPath(path.relative(walkRoot, absPath))];
  if (isInside(cwd, absPath)) {
    const relCwd = toPosixPath(path.relative(cwd, absPath));
    if (!list.includes(relCwd)) list.push(relCwd);
  }
  return list;
}

/**
 * Discover SKILL.md, AGENTS.md, and common MCP configuration files under the
 * given paths, plus bundled script files inside a scanned skill directory
 * (siblings/subdirectories of a SKILL.md). Explicit files are always scanned.
 * Symlinks are followed, with real-path deduplication and cycle protection.
 */
export function discoverFiles(inputPaths, options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const compiledExcludes = compileExcludes(options.excludes || []);
  const defaultExcludes = options.defaultExcludes ?? true;
  const candidates = [];
  const scriptCandidates = [];
  const skillDirs = new Set();
  const visitedDirs = new Set();
  const seenRealFiles = new Set();

  const resolvedInputs = inputPaths && inputPaths.length > 0 ? inputPaths : ['.'];

  function addFile(absPath, displayPath, staticExplicit = false) {
    let realPath;
    try {
      realPath = fs.realpathSync(absPath);
    } catch (error) {
      if (staticExplicit) {
        throw new SkilllintIOError(`Cannot read path: ${absPath} (${error.code || error.message})`);
      }
      return;
    }
    if (path.basename(absPath) === 'SKILL.md') skillDirs.add(path.dirname(absPath));
    candidates.push({ absPath, displayPath: toPosixPath(displayPath), realPath, explicit: staticExplicit });
  }

  function walk(dirAbs, walkRoot, rootAbs) {
    let entries;
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch (error) {
      if (dirAbs === rootAbs) {
        throw new SkilllintIOError(`Cannot read directory: ${dirAbs} (${error.code || error.message})`);
      }
      return;
    }
    entries.sort(byName);
    for (const entry of entries) {
      const fullPath = path.join(dirAbs, entry.name);
      let stats;
      if (entry.isSymbolicLink()) {
        try {
          stats = fs.statSync(fullPath);
        } catch {
          continue; // dangling symlink
        }
      } else if (entry.isDirectory()) {
        stats = { isDirectory: () => true, isFile: () => false };
      } else if (entry.isFile()) {
        stats = { isDirectory: () => false, isFile: () => true };
      } else {
        continue;
      }

      const candidatesForMatch = candidatePaths(fullPath, walkRoot, cwd);
      if (isExcluded(entry.name, candidatesForMatch, compiledExcludes, defaultExcludes)) continue;

      if (stats.isDirectory()) {
        let realDir;
        try {
          realDir = fs.realpathSync(fullPath);
        } catch {
          continue;
        }
        if (visitedDirs.has(realDir)) continue;
        visitedDirs.add(realDir);
        walk(fullPath, walkRoot, rootAbs);
      } else if (stats.isFile() && isTargetFilename(entry.name)) {
        const display = isInside(cwd, fullPath)
          ? path.relative(cwd, fullPath)
          : path.relative(rootAbs, fullPath);
        addFile(fullPath, display || entry.name, false);
      } else if (stats.isFile() && isScriptPath(entry.name)) {
        const display = isInside(cwd, fullPath)
          ? path.relative(cwd, fullPath)
          : path.relative(rootAbs, fullPath);
        scriptCandidates.push({ absPath: fullPath, displayPath: display || entry.name });
      }
    }
  }

  for (const input of resolvedInputs) {
    const absInput = path.resolve(cwd, input);
    let stats;
    try {
      stats = fs.statSync(absInput);
    } catch (error) {
      throw new SkilllintIOError(`Path not found: ${input} (${error.code || error.message})`);
    }
    if (stats.isFile()) {
      const display = isInside(cwd, absInput) ? path.relative(cwd, absInput) : toPosixPath(absInput);
      addFile(absInput, display, true);
    } else if (stats.isDirectory()) {
      let realRoot;
      try {
        realRoot = fs.realpathSync(absInput);
      } catch (error) {
        throw new SkilllintIOError(`Cannot read directory: ${input} (${error.code || error.message})`);
      }
      if (visitedDirs.has(realRoot)) continue;
      visitedDirs.add(realRoot);
      walk(absInput, absInput, absInput);
    } else {
      throw new SkilllintIOError(`Unsupported path type: ${input}`);
    }
  }

  for (const script of scriptCandidates) {
    const parent = path.dirname(script.absPath);
    let bundled = false;
    for (const skillDir of skillDirs) {
      if (isInside(skillDir, parent)) {
        bundled = true;
        break;
      }
    }
    if (bundled) addFile(script.absPath, script.displayPath, false);
  }

  candidates.sort((a, b) => {
    if (a.displayPath !== b.displayPath) return a.displayPath < b.displayPath ? -1 : 1;
    if (a.absPath !== b.absPath) return a.absPath < b.absPath ? -1 : 1;
    return 0;
  });

  const files = [];
  for (const candidate of candidates) {
    if (seenRealFiles.has(candidate.realPath)) continue;
    seenRealFiles.add(candidate.realPath);
    files.push({ absPath: candidate.absPath, displayPath: candidate.displayPath, explicit: candidate.explicit });
  }
  return files;
}
