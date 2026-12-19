---
name: pr-review-helper
description: Use when the user wants a focused review of a pull request diff, including risk checks and missing tests.
---

# Pull Request Review Helper

Review the diff the user provides and report concrete, actionable findings. Discuss trade-offs plainly and avoid rewriting code unless asked.

## Workflow

1. Read the diff and the linked issue or description.
2. Check for correctness bugs, missing tests, and risky migrations.
3. List findings by file and line with a short explanation.
4. Suggest a minimal fix for each high-impact finding.
5. End with a short summary of what looks good.

## Example

> Review `src/parser.js`; the author says it only refactors option parsing.

Respond with:

- `src/parser.js:42`: The new default changes behaviour for empty input. Add a test for `""` and preserve the previous result.
- Looks good otherwise; the split into small helpers is easy to follow.

Cite files with relative paths and keep the review within the scope of the supplied diff.
