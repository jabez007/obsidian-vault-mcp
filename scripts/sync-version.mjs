#!/usr/bin/env node
// Copies the package.json version into the host manifests and the npx launch
// commands. `npm version` runs this before it commits.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mcpServerName = 'obsidian-vault-mcp';

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(repoRoot, relativePath), 'utf-8'));
}

async function writeJson(relativePath, value) {
  await writeFile(
    path.join(repoRoot, relativePath),
    `${JSON.stringify(value, null, 2)}\n`,
    'utf-8',
  );
}

const packageJson = await readJson('package.json');
// Launch commands name an exact version. npm before 11.2.0 reuses any cached
// npx install that satisfies a range, so `@2` would never pick up an update.
const packageSpec = `${packageJson.name}@${packageJson.version}`;

for (const manifestPath of ['gemini-extension.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
  const manifest = await readJson(manifestPath);
  manifest.version = packageJson.version;
  if (manifestPath !== 'gemini-extension.json') {
    manifest.license = packageJson.license;
  }
  await writeJson(manifestPath, manifest);
}

for (const manifestPath of ['gemini-extension.json', '.mcp.json']) {
  const manifest = await readJson(manifestPath);
  manifest.mcpServers[mcpServerName].args = ['-y', packageSpec];
  await writeJson(manifestPath, manifest);
}

const escapedPackageName = packageJson.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const packagePinPattern = new RegExp(`${escapedPackageName}@\\d(?:[\\w.-]*\\w)?`, 'g');
for (const relativePath of ['scripts/session-init.sh', 'README.md']) {
  const filePath = path.join(repoRoot, relativePath);
  const text = await readFile(filePath, 'utf-8');
  await writeFile(filePath, text.replace(packagePinPattern, packageSpec), 'utf-8');
}

process.stdout.write(`synced project version ${packageJson.version}\n`);
