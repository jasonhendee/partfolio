#!/usr/bin/env node
// Claude Code PreToolUse hook: refuses shell commands that would skip or disable the privacy hooks.
import { readFileSync } from 'node:fs';

const command = JSON.parse(readFileSync(0, 'utf8')).tool_input?.command ?? '';
const gitParts = command.split(/&&|\|\||;|\n/).filter((part) => /\bgit\b/.test(part));
const bypass = gitParts.find(
  (part) =>
    /--no-verify\b/.test(part) ||
    (/\bcommit\b/.test(part) && /\s-[a-zA-Z]*n[a-zA-Z]*\b/.test(part)) ||
    (/core\.hooksPath/.test(part) && !/core\.hooksPath\s+\.githooks\s*$/.test(part.trim())),
);
if (bypass) {
  console.error('Blocked: this repo’s git hooks keep personal data out of it. Never skip or change them. Fix what the hook reports instead.');
  process.exit(2);
}
