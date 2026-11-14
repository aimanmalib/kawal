#!/usr/bin/env node
// Fails when a message key exists in one language file but not another, when a message is empty,
// or when the {placeholders} differ between languages. Usage: node scripts/check-i18n.mjs [dir]
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = resolve(process.argv[2] ?? join(fileURLToPath(new URL('.', import.meta.url)), '../config/i18n'));

function flatten(node, prefix, out, problems, file) {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      if (v.trim() === '') problems.push(`${file}: "${key}" is empty`);
      out.set(key, [...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(','));
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      flatten(v, key, out, problems, file);
    } else {
      problems.push(`${file}: "${key}" must be a string or an object`);
    }
  }
  return out;
}

const problems = [];
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
if (!files.includes('en.json')) problems.push(`${dir}: en.json is missing`);
if (files.length < 2) problems.push(`${dir}: expected at least two languages`);

const maps = new Map();
for (const f of files) {
  let data;
  try {
    data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  } catch (err) {
    problems.push(`${f}: ${err.message}`);
    continue;
  }
  maps.set(f, flatten(data, '', new Map(), problems, f));
}

const allKeys = new Set([...maps.values()].flatMap((m) => [...m.keys()]));
for (const key of [...allKeys].sort()) {
  const owners = [...maps].filter(([, m]) => m.has(key));
  for (const [f, m] of maps) if (!m.has(key)) problems.push(`${f}: missing "${key}"`);
  const shapes = new Set(owners.map(([, m]) => m.get(key)));
  if (shapes.size > 1) problems.push(`"${key}": placeholders differ (${owners.map(([f, m]) => `${f}={${m.get(key)}}`).join(' ')})`);
}

if (problems.length) {
  for (const p of problems) console.error(`i18n: ${p}`);
  process.exit(1);
}
console.log(`i18n OK: ${files.length} languages, ${allKeys.size} keys`);
