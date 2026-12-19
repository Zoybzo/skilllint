---
name: changelog-writer
description: Use when the user asks to draft or update a changelog from merged pull requests and commit history.
---

# Changelog Writer

Draft a clear changelog entry from the commits and pull requests the user provides. Keep the tone factual and avoid speculation.

## Steps

1. Collect the pull request titles, authors, and labels supplied by the user.
2. Group changes under Added, Changed, Fixed, and Removed.
3. Rewrite each entry as a short user-facing sentence.
4. Ask the user to confirm anything that looks like a breaking change.

## Example

Input:

- feat: add JSON output to the scan command

Output:

- Added a `--json` flag to the scan command for machine-readable reports.

Only use information from the supplied commits and pull requests. Do not invent issue numbers or links.
