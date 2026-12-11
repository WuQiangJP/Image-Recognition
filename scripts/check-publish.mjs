import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';

const root = new URL('../public/', import.meta.url).pathname;
const maxFileBytes = 25 * 1024 * 1024;
const allowedExtensions = new Set(['.html', '.css', '.js', '.mjs', '.wasm', '.svg', '.json', '.md', '.png', '.ico', '.txt']);
const forbidden = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{8,}/i,
  /\/home\/agentuser/,
  /\.tmp\//,
  /tests\/fixtures/
];
const findings = [];
let fileCount = 0;
let bytes = 0;

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (entry.isFile()) {
      fileCount += 1;
      const info = await stat(path);
      bytes += info.size;
      const rel = relative(root, path);
      if (info.size > maxFileBytes) findings.push(`${rel}: ${info.size} bytes exceeds Cloudflare 25 MiB file limit`);
      const ext = extname(entry.name).toLowerCase();
      if (rel !== '_headers' && !allowedExtensions.has(ext)) findings.push(`${rel}: unexpected extension`);
      const data = await readFile(path, 'utf8').catch(() => '');
      for (const pattern of forbidden) if (pattern.test(data)) findings.push(`${rel}: matched ${pattern}`);
    }
  }
}

await walk(root);
if (fileCount === 0) findings.push('public/ is empty');
if (bytes > 60 * 1024 * 1024) findings.push(`publish surface is ${bytes} bytes; exceeds 60 MiB local budget`);
if (findings.length) {
  console.error(findings.join('\n'));
  process.exit(1);
}
console.log(`publish check passed: ${fileCount} files, ${bytes} bytes`);