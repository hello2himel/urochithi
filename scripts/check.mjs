#!/usr/bin/env node
// Syntax-check every hand-written .mjs file and parse package.json.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['netlify', 'public/js', 'scripts', 'tests'];
const files = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (full.includes('vendor')) continue;
      walk(full);
    } else if (full.endsWith('.mjs') || full.endsWith('.js')) {
      files.push(full);
    }
  }
}

for (const root of roots) {
  try {
    walk(root);
  } catch {
    // Missing optional directory.
  }
}

let failed = 0;
for (const file of files.sort()) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    console.log(`ok    ${file}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL  ${file}`);
    console.error(String(error.stderr || error.message).trim());
  }
}

try {
  JSON.parse(readFileSync('package.json', 'utf8'));
  console.log('ok    package.json');
} catch (error) {
  failed += 1;
  console.error('FAIL  package.json');
  console.error(error.message);
}

console.log('');
console.log(`${files.length} file(s) checked, ${failed} failure(s).`);
process.exit(failed ? 1 : 0);
