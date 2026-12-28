# Obsidian Vault MCP

This project integrates your **Obsidian Vault** into Claude Code, Codex CLI, OpenCode, Gemini CLI, and other MCP-capable hosts. It exposes a local MCP server so you can read, search, connect, and maintain notes from your workflow.

## Features

- **🧠 Hybrid Search (RAG + FTS)**: Ask natural language questions about your notes. The server indexes your vault using embeddings (via LanceDB) and native Full-Text Search (FTS / BM25) to find highly relevant context by combining semantic meaning with precise keyword matching.
- **🕸️ Graph Traversal**: Navigate your knowledge graph. Find backlinks (`[[linked from]]`) and outgoing links to surf your ideas.
- **🛠️ Link Repair**: Audit broken wikilinks and make surgical in-note replacements without rewriting whole files.
- **📝 Smart Journaling**: Fetch today's daily note or append logs to specific headings (e.g., `## Work Log`) with timestamps.
- **⚡ Management**: Create, move, rename notes, safely update YAML frontmatter in single or batch mode, and edit specific sections.
- **🔍 Fuzzy Search**: Quickly find files by name or content.

## Demo

![demo.gif](docs/demo.gif)

## Prerequisites

- **Node.js**: v20 or higher.
- **Claude Code**, **Codex CLI**, **OpenCode**, **Gemini CLI**, or another MCP-capable host.
- **Obsidian Vault**: A local folder containing your markdown notes.

## Installation

Every host runs the same MCP server. The Claude Code, Codex, and Gemini CLI plugins also add skills and a session-start hook that reports vault status and refreshes the RAG index. Other hosts run the npm package with `npx`.

### Claude Code

Add this repository as a plugin marketplace and install the plugin:

```text
/plugin marketplace add jabez007/obsidian-vault-mcp
/plugin install obsidian-vault-mcp@obsidian-vault-mcp
```

When Claude Code installs or updates the plugin, it installs the npm dependencies from `package-lock.json` into its copy of the plugin. The server then runs the committed `dist/index.js` with `node`. If `/plugin` reports that the plugin's packages are not installed, run `/plugin update obsidian-vault-mcp@obsidian-vault-mcp` to retry the install.

To add only the MCP server, without skills or the hook:

```sh
claude mcp add obsidian-vault-mcp -- npx -y @jabez007/obsidian-vault-mcp@2.4.4
```

### Codex

Add this repository as a plugin marketplace:

```sh
codex plugin marketplace add jabez007/obsidian-vault-mcp
```

Then open `/plugins` in Codex, choose the `Obsidian Vault MCP Repo` marketplace, and install `Obsidian Vault`. The plugin runs the server with `npx`. Codex asks you to review and trust the plugin's session hook before it runs.

To add only the MCP server:

```sh
codex mcp add obsidian-vault-mcp -- npx -y @jabez007/obsidian-vault-mcp@2.4.4
```

### OpenCode

Add the server to `opencode.json` in your project or to `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "obsidian-vault-mcp": {
      "type": "local",
      "command": ["npx", "-y", "@jabez007/obsidian-vault-mcp@2.4.4"],
      "enabled": true,
      "timeout": 30000
    }
  }
}
```

### Gemini CLI

```sh
gemini extensions install https://github.com/jabez007/obsidian-vault-mcp
```

The extension uses `gemini-extension.json`, which runs the server with `npx`, plus `skills/`, `commands/`, `agents/`, and the shared session hook. CI doesn't test the Gemini extension.

### Antigravity and other MCP hosts

Add this server to the host's MCP configuration:

```json
{
  "mcpServers": {
    "obsidian-vault-mcp": {
      "command": "npx",
      "args": ["-y", "@jabez007/obsidian-vault-mcp@2.4.4"]
    }
  }
}
```

The `npx` commands above name an exact version. To update a server you configured by hand, change that version in the host's configuration and restart the host. A range such as `@2` isn't reliable, because npm before 11.2.0 keeps running the first matching version it installed. Updating the Codex plugin or the Gemini CLI extension changes the version for you.

To run a local checkout instead, use `"command": "node"` and `"args": ["/absolute/path/to/obsidian-vault-mcp/dist/index.js"]`.

### Local development

Build the server in a checkout and run it directly:

```sh
npm install
npm run build
node dist/index.js
```

To try the Claude Code plugin from a checkout, run `claude plugin validate .` and start Claude Code with `claude --plugin-dir .`. The session hook uses the checkout's build when `node_modules/@lancedb/lancedb` exists, and otherwise runs the published npm package. To point the hook at another build, set:

```sh
export OBSIDIAN_MCP_SERVER_COMMAND="node /absolute/path/to/obsidian-vault-mcp/dist/index.js"
```

## Configuration

The server needs to know where your Obsidian vault is located.

### Option 1: Environment variables

Set these in your shell profile:

```bash
export OBSIDIAN_VAULT_PATH="/Users/you/Documents/MyVault"
# Optional: neutral, Codex, and legacy Gemini names are all accepted
export OBSIDIAN_WORKSPACE_PATH="/Users/you/Documents/MyProject"
export OBSIDIAN_VAULT_ID="my-personal-knowledge-base"
# Optional: colon-separated absolute roots allowed for vault_path and workspace_path overrides
export OBSIDIAN_ALLOWED_VAULTS="/Users/you/Documents/MyVault:/Users/you/Documents/MyProject"
```

Also supported for backward compatibility: `CODEX_OBSIDIAN_*` and `GEMINI_OBSIDIAN_*`.

### Vault boundary

Tools accept per-call `vault_path` and `workspace_path` overrides, which is useful
for explicit multi-vault workflows but risky when note content is injected into an
agent prompt. A malicious note could otherwise ask the agent to pass an override
that reads or writes outside the intended vault.

By default, overrides are locked to the configured vault and workspace after
bootstrap. To allow more than one root, set `OBSIDIAN_ALLOWED_VAULTS` to a
colon-separated list of absolute roots. `CODEX_OBSIDIAN_ALLOWED_VAULTS` and
`GEMINI_OBSIDIAN_ALLOWED_VAULTS` are also accepted. The server resolves symlinks
before enforcing the boundary, and applies the same containment check to
`workspace_path` because it creates index and cache directories.

For note paths, the server also resolves the deepest existing target ancestor
before reads and writes. A symlink inside the vault that points outside the vault
is blocked by default, even if the path looks like it is under the vault. Vault
scans and RAG indexing still follow symlinked folders, but each followed file is
kept only when its real path remains inside the vault or inside an
`OBSIDIAN_ALLOWED_VAULTS` root. If your vault intentionally links to another
folder, add both the vault and the linked folder's real parent/root to
`OBSIDIAN_ALLOWED_VAULTS`.

### Option 2: Runtime configuration

The first time you use a tool, the server can persist `vault_path`, `workspace_path`, and `vault_id`. The config source of truth is now `~/.obsidian-mcp.config.json`. The server still reads the legacy `~/.gemini-obsidian.config.json` as a fallback, but new writes no longer update that legacy file.

## Data Storage & Troubleshooting

- **Vector Index & Hashes**:
  - The server calculates a **Vault Identifier** to isolate metadata for different vaults.
  - By default, this is an **MD5 hash of the absolute vault path**.
  - If a **`vault_id`** is provided (via env var or config), it is used directly instead of the path hash. This is recommended if you sync your vault across machines where absolute paths might differ.
  - Storage location:
    - If a **workspace path** is configured, metadata is stored in `<workspace_path>/.obsidian-vault-mcp/vaults/<vault_identifier>/`.
    - Otherwise, it defaults to a **Hashed Global Cache** in `~/.obsidian-vault-mcp/vaults/<vault_identifier>/`.
  - On first access, if `.gemini-obsidian` exists and `.obsidian-vault-mcp` does not, the server automatically migrates the old storage directory to the neutral name so existing indexes are preserved.
- **Cache Reset**: If you suspect the index is corrupted or want a fresh start, you can manually delete the vault-specific folder (`.obsidian-vault-mcp/vaults/<vault_identifier>`) in your workspace or the corresponding entry in the global cache. The next time you run `obsidian_rag_index`, it will be recreated.
- **Rebuild After Upgrading to 2.0.0**: version 2.0.0 replaced the embedding library (`@xenova/transformers` → `@huggingface/transformers`). Existing indexes still load — the model and its 384 dimensions are unchanged — but vectors embedded by the new stack are not numerically identical to old ones, so an index mixing pre- and post-upgrade chunks quietly degrades ranking quality. Run a one-time full rebuild after upgrading: `npx -y @jabez007/obsidian-vault-mcp@2.4.4 obsidian_rag_index --force_reindex`.
- **Index Schema Migrations**: The index layout is stamped with a schema version (`schema-version.json`). After an upgrade that changes the layout (for example, the clean-text/heading-breadcrumb columns), both indexing and querying refuse with a message asking for a one-time `obsidian_rag_index` run with `force_reindex=true`; the rebuild restamps the version and everything resumes normally.
- **Index Coordination & Freshness**: Each vault index directory uses an advisory `index.lock` to coordinate queries, indexing, and snapshot preparation across processes. Queries wait for an active writer or exporter, subject to `OBSIDIAN_INDEX_LOCK_WAIT_MS`, which defaults to 30 seconds. Queries compare markdown file counts and mtimes against the last successful index metadata. Changes made directly in Obsidian can produce results with a stale-index notice. Restores that preserve both the file count and older timestamps remain invisible to this heuristic. Run `obsidian_rag_index` with `force_reindex` after those restores. Ignore-rule changes have a separate fingerprint check and block queries until reconciliation succeeds.
- **Module Not Found Error**: If you see an error like `Cannot find module '@lancedb/lancedb'` in the Claude Code plugin, run `/plugin update obsidian-vault-mcp@obsidian-vault-mcp` to retry the dependency install. On other hosts, launch through `npx -y @jabez007/obsidian-vault-mcp@2.4.4` so npm installs runtime dependencies. For local development, run `npm install && npm run build`.
- **Logs**: Since this runs as an MCP server, errors are typically output to stderr.

If the session hook reports `RAG index refresh failed`, open the log path included in its message. The hook keeps the five newest failure logs, each limited to the last 64 KiB of diagnostics, under `${CLAUDE_PLUGIN_DATA}/logs`. Other hosts use `${XDG_STATE_HOME}/obsidian-vault-mcp/logs`, or `~/.local/state/obsidian-vault-mcp/logs` when `XDG_STATE_HOME` is unset. Logs include stderr, the CLI response, and exit status. Successful runs do not retain a log.

Search indexes lowercase `.md` files outside hidden files and directories. This rule applies to vault scans, individual writes, and moves. Tools can still create text configuration files such as `.base` or `.yaml`; those files are excluded from search. Rewriting an excluded file removes any old rows for that path. A vault scan also reconciles old excluded entries and deleted files.

### Exclude notes from discovery and indexing

An optional `.obsidian-mcpignore` file at the vault root excludes visible notes and folders from default discovery and search. For example:

```gitignore
# Keep these folders visible in Obsidian and tracked in Git.
/drafts/
/templates/
sources/**/raw*.md
```

Rules use the `ignore` library's gitignore matching semantics, with case-sensitive matching on every platform. On a case-insensitive volume, the default on macOS and Windows, an explicit write or move checks and indexes a note under the spelling stored on disk. A write to `Drafts/x.md` therefore can't index a note stored as `drafts/x.md` past a `/drafts/` rule. They support blank lines, comments starting with `#`, leading `/` anchors, trailing `/` directory rules, `*`, and `**`. Candidate paths use `/` separators. Backslashes in patterns retain their escaping meaning. Escape a literal leading `!` or `#` as `\!` or `\#`. Unescaped leading `!` negation is unsupported. Patterns that match nothing are valid. Hidden paths and files without a lowercase `.md` suffix always remain excluded.

The rules apply to `obsidian_list_notes`, `obsidian_search_notes`, `obsidian_get_backlinks`, `obsidian_get_broken_links`, RAG indexing, and snapshot preparation. An ignored note still counts as an existing wikilink target. Explicit reads and edits by path continue to work, and ignored notes remain excluded from the index after edits. Moving a note into an ignored folder removes its indexed rows. Moving it out indexes the destination.

Match symlinked notes by the vault-relative path used to address or discover them. Ignoring one path does not exclude another alias to the same file. Existing real-path boundary checks still apply. Rules are loaded separately for each vault and each operation.

Edit `.obsidian-mcpignore` directly. Note tools refuse to create, edit, overwrite, or move it, including through symlink aliases and differently cased names such as `.OBSIDIAN-MCPIGNORE`. A missing file means no additional exclusions. Unreadable files, dangling policy symlinks, invalid UTF-8, NUL characters, and unsupported negation cause indexing and discovery to fail. Errors identify the file and, for invalid rule lines, the line number. Invalid rules do not change index rows. Explicit note edits still save, with a warning that indexing failed.

### Reconcile rule changes and upgrade existing indexes

`index-metadata.json` format version 2 records `rulesFingerprint` and `policyReconciled` for row eligibility. It also records `pendingPaths` for interrupted row writes and `failedPaths` for content that could not be indexed. The SHA-256 fingerprint covers the ordered rule lines and a version for matching semantics and built-in exclusions. Normalization removes an optional UTF-8 BOM, normalizes line endings, and discards comments and blank lines. It preserves meaningful whitespace and escapes. Missing, empty, and comment-only ignore files have the same fingerprint.

After changing rules, run a whole-vault scan:

```sh
node dist/index.js obsidian_rag_index
```

Queries return an error requesting this scan when the fingerprint is missing or different, or reconciliation is incomplete. MCP sets `isError: true`, and CLI exits nonzero. Single-note updates and moves cannot certify a whole index under new rules. A successful scan removes newly excluded paths and indexes newly included notes even when their contents and mtimes did not change.

Each operation captures one ruleset. Queries and discovery recheck the rules before returning content, and snapshot preparation rechecks before publishing. If rules change during the operation, it fails with a retry message. A whole-vault sweep removes excluded and orphaned rows, then records the reconciled rules even if some notes cannot be read or embedded. An unfinished eligibility sweep blocks queries. Content failures and interrupted row writes produce a stale-index notice while queries remain available for eligible rows. Before changing rows, the indexer saves the affected paths in `pendingPaths`. It clears each completed path only after saving its matching file hash. Recovery re-embeds pending paths and notes whose contents changed, while unchanged notes keep their embeddings. Snapshot export refuses pending or failed updates until a scan or a successful note update resolves them.

Existing indexes require one normal whole-vault scan after this upgrade, even without an ignore file. The scan reuses unchanged embeddings, including after an MCP note edit during the upgrade. The notes table schema remains version 3. Old snapshots without rule metadata cannot satisfy the new query and export checks. Reconcile the source index and prepare a new snapshot before sharing it. Receiving-side snapshot activation remains part of issue #24.

Ignore rules affect discovery and indexing only. They do not control access by explicit path, Git tracking, or shell access. They do not remove content from earlier snapshots or Git and Git LFS history.

## Prepare an index for sharing

Run `obsidian_prepare_index_snapshot` after indexing your edits. From a built checkout:

```bash
node dist/index.js obsidian_prepare_index_snapshot \
	--vault_path /absolute/path/to/vault \
	--workspace_path /absolute/path/to/workspace \
	--vault_id shared-vault
```

You can omit these arguments to use the configured vault, workspace, and vault ID. The MCP tool accepts the same arguments and applies the same path boundaries. Preparation checks note contents against the recorded hashes, including changes that preserve timestamps. If the index is stale, run `obsidian_rag_index` and retry. Preparation does not index notes, generate embeddings, or download a model.

### Snapshot contract

The command returns JSON with `success`, `snapshotPath`, `sourceFingerprint`, `rulesFingerprint`, `sourceVersion`, and `reused`. The output directory is `<vault-storage>/snapshots/<sourceFingerprint>/`. It contains `lancedb/`, `file-hashes.json`, `schema-version.json`, `index-metadata.json`, and `snapshot.json`. Snapshot manifest policy version 4 records `rulesFingerprint`, payload file hashes, and validation results. `sourceFingerprint` includes the rules fingerprint and snapshot policy version. Preparation checks every exported row against the current rules. Locks and unfinished metadata writes are excluded.

The optional `rules_text` argument checks a caller-supplied ruleset against both the current vault rules and the reconciled index. Run the hook from the vault root, including when the vault is a repository subfolder. Replace the server path below with your built checkout:

```sh
staged_entry=$(git ls-files --stage -- .obsidian-mcpignore) || exit 1
if [ -n "$staged_entry" ]; then
	staged_rules=$(git show :./.obsidian-mcpignore) || exit 1
else
	staged_rules=
fi
node /absolute/path/to/obsidian-vault-mcp/dist/index.js obsidian_prepare_index_snapshot --rules_text="$staged_rules"
```

The index lookup returns an empty string when the ignore file is not staged, and Git errors stop the hook. `:./` resolves the staged path relative to the vault root. The `--rules_text=...` form preserves empty text and rules beginning with `--`; CLI options that require values reject missing values. Unstaged or partly staged rule changes that alter the fingerprint cause preparation to fail. Comments and line-ending differences do not change the fingerprint. Existing exports with an older manifest policy version must be regenerated from a reconciled index.

Preparation holds the shared index lock while it copies and validates the index. It maintains the private copy and publishes the final directory only after validation succeeds. Queries wait for preparation to release the lock. Preparation does not prune the live database. A live local process's lock never expires solely because it is old. On Linux, the lock records the boot ID and process start time so a reused PID cannot retain a dead owner's lock. When this identity is unavailable, including on other platforms and in older locks, the existing process-liveness check remains in effect. A lock from another host requires explicit resolution after confirming that its owner has stopped. `OBSIDIAN_INDEX_LOCK_WAIT_MS` controls the wait, with a default of 30 seconds.

Published exports remain unchanged when the live database changes or undergoes maintenance. An unchanged source reuses the same export after checking its file hashes. A modified export causes an error instead of being overwritten. The command never automatically deletes older published exports. Remove them only after all staging or copying operations using them have finished. A killed process can leave an unpublished `.preparing-*` directory. The next valid preparation removes abandoned staging directories under the index locks, even when it reuses an existing export. This cleanup skips symlinks and unrelated entries.

### Maintenance and compatibility

Each new source state gets up to five `optimize()` calls on its private copy with `deleteUnverified: true`. Preparation stops when a pass adds or removes no data files. That final pass removes versions that still reference data replaced by earlier compaction passes. Each cutoff includes every version present before that pass. If compaction still changes data files on the fifth pass, preparation fails without publishing an export.

Before maintenance, preparation dates the copied data, index, deletion, and transaction files to before the oldest manifest. This makes orphan files eligible for Lance cleanup even if an abandoned write created them after the latest manifest. Lance decides which files to delete based on retained references. Manifest and companion JSON timestamps are preserved during copying. Aggressive cleanup is confined to the unpublished copy, which has no concurrent readers or writers. Reusing an export does not call maintenance or rewrite files. Live-index maintenance retains its existing seven-day policy.

Snapshot policy version 4 creates a new export instead of reusing a generation prepared under an older policy. Older published exports remain unchanged. LanceDB 0.27.2 optimizes indexes after pruning versions, so multiple versions and index files can still remain. This policy removes duplicated pre-compaction data but does not promise exactly one version or the smallest possible export. Compaction can create new LFS objects, so reduced directory size does not guarantee fewer upload bytes for every workload. Preparation cannot reclaim objects already uploaded to GitHub LFS.

The MVP supports ordinary local indexes created by this application, with the current notes schema and an existing full-text index. Tagged tables, shallow clones, externally stored data, and custom database layouts are unsupported. Tagged tables fail with the retained tag names; preparation never deletes tags. Validation checks all current rows and vectors, executes stored-vector and full-text queries, and reopens the maintained database without rebuilding its indexes. An empty indexed vault is supported.

The result records `compatibility.notesTableSchemaVersion` and `compatibility.lanceDbVersion`. Preparation requires LanceDB 0.27.2 because its manifest field map is version-specific. Other installed versions fail before manifest parsing. Use the same application and compatible LanceDB runtime on the receiving machine. A read-only manifest check rejects external references and unfamiliar formats before maintenance. All cleanup uses the supported database API.

To install an export, stop the receiving MCP processes and replace the target's `lancedb/` directory and three companion JSON files together. Do not merge the exported database with an existing one. Keep the corresponding vault notes at the same relative paths. Normal semantic queries still require the query embedding model; preparation and stored-vector validation do not.

`before` and `after` report payload bytes and file counts, excluding `snapshot.json`. `versionsBefore`, `versionsRemoved`, and `versionsRetained` report database history. `retention`, `compaction`, and `validation` describe the applied policy and checks. `retention.olderThan` records the final pass cutoff. `compaction: "once-per-source-state"` describes one maintenance sequence per source state, which can contain multiple passes. Failures return `success: false` with an `error.code` and actionable `error.message`. The CLI writes failures to stderr and exits nonzero; MCP returns `isError: true`.

### Template hook handoff

Capture the successful JSON response before selecting files to stage. For example, with `jq` installed:

```bash
set -e
snapshot_result_file="$(mktemp)"
trap 'rm -f "$snapshot_result_file"' EXIT
node dist/index.js obsidian_prepare_index_snapshot > "$snapshot_result_file"
snapshot_path="$(jq -er '.snapshotPath' "$snapshot_result_file")"
```

The template hook then stages or copies the contents of `snapshot_path`. It must use that exact generation through completion. Keep the local `snapshots/` cache out of Git; publishing every generation would retain unnecessary copies. If the template uses a fixed tracked export directory, the hook owns replacing its contents and coordinating staging there. Keep that tracked directory separate from the live database.

The template owns hook installation, staged-change detection, partial-staging policy, Git staging, and optional size limits. The MCP command does not invoke Git. Commit the vault notes corresponding to the snapshot, and reject or reconcile partial note staging in the hook.

## Indexing Performance Tuning

Individual writes and moves update searchable content immediately without optimizing the whole table. A vault scan that changes the index runs maintenance once at the end. An unchanged scan skips maintenance, including session-start scans.

After a batch of edits, call `obsidian_rag_index` with `maintenance: true` to compact fragments and update search indexes even when all note hashes already match. From a built local checkout:

```bash
node dist/index.js obsidian_rag_index --maintenance true
```

Explicit maintenance uses the same per-vault index lock as writes and reports `maintenancePerformed: true` on success. It cannot be combined with `file_path`. Full-text and semantic queries include rows added since the last maintenance run, but querying many unindexed fragments can take longer.

Maintenance retains seven days of table history and leaves unverified-file deletion disabled. Compaction can temporarily increase retained bytes because recent versions still reference older files. It does not remove objects from existing Git LFS history. For repeatable storage and latency measurements, see [the maintenance benchmark](docs/index-maintenance-benchmark.md).

> [!WARNING]
> Initial semantic indexing can be time- and resource-intensive, especially on large vaults.
> For first-time indexing on larger vaults, prefer running indexing directly:
> `npx -y @jabez007/obsidian-vault-mcp@2.4.4 obsidian_rag_index`

For large vaults, you can tune indexing throughput and chunk size with environment variables. Neutral names are preferred, but the Gemini-prefixed names still work:

- `OBSIDIAN_EMBED_BATCH_SIZE`, `CODEX_OBSIDIAN_EMBED_BATCH_SIZE`, or `GEMINI_OBSIDIAN_EMBED_BATCH_SIZE` (default: `48`)
- `OBSIDIAN_MIN_CHUNK_CHARS`, `CODEX_OBSIDIAN_MIN_CHUNK_CHARS`, or `GEMINI_OBSIDIAN_MIN_CHUNK_CHARS` (default: `40`)
- `OBSIDIAN_MAX_CHUNK_CHARS`, `CODEX_OBSIDIAN_MAX_CHUNK_CHARS`, or `GEMINI_OBSIDIAN_MAX_CHUNK_CHARS` (default: `1800`)
- `OBSIDIAN_TARGET_CHUNK_CHARS`, `CODEX_OBSIDIAN_TARGET_CHUNK_CHARS`, or `GEMINI_OBSIDIAN_TARGET_CHUNK_CHARS` (default: `700`)

Example preset for very large vaults:

```bash
OBSIDIAN_EMBED_BATCH_SIZE=48 \
OBSIDIAN_TARGET_CHUNK_CHARS=900 \
OBSIDIAN_MIN_CHUNK_CHARS=60 \
npx -y @jabez007/obsidian-vault-mcp@2.4.4 obsidian_rag_index
```

## Host files

Plugin hosts install from the repository root. Edit these files directly. Only `dist/index.js` is generated.

| File | Used by |
|---|---|
| `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` | Claude Code. The manifest runs `node ${CLAUDE_PLUGIN_ROOT}/dist/index.js`, which replaces the `npx` entry of the same name in `.mcp.json`. It also turns off the `commands/` and `agents/` folders, which use Gemini formats. |
| `.codex-plugin/plugin.json`, `.agents/plugins/marketplace.json`, `.mcp.json` | Codex. `.mcp.json` runs the npm package. |
| `gemini-extension.json`, `commands/`, `agents/` | Gemini CLI. |
| `hooks/hooks.json`, `scripts/session-init.sh`, `scripts/session-index.mjs` | The session-start hook for Claude Code, Codex, and Gemini CLI. Claude Code and Codex set `CLAUDE_PLUGIN_ROOT`. Gemini CLI doesn't, so the command first copies `${extensionPath}`, which Gemini CLI substitutes, into a shell variable. |
| `skills/` | Claude Code, Codex, and Gemini CLI. |
| `dist/index.js` | Built by `npm run build` and committed, because Claude Code installs the plugin from Git. CI fails when it doesn't match the source. |

All hosts expose the same MCP tools, and note-writing tools reindex the changed note inside the server.

## Versioning

`package.json` is the version source of truth. `npm version` runs `scripts/sync-version.mjs`, which copies the version into the host manifests and the `npx` commands in `gemini-extension.json`, `.mcp.json`, `scripts/session-init.sh`, and this README. Run `npm run sync-version` after editing the version by hand. CI fails when these files disagree with `package.json`.

## Available Tools

Tool arguments are validated before vault access, configuration changes, or handler execution. Missing required arguments return an error naming the tool and argument. Note paths, the required vault path, headings, and queries must contain non-whitespace text. Replacement search text must not be empty, but it can be whitespace only, such as a run of blank lines. Required note content can be empty, and empty replacement text deletes the matched text. Frontmatter updates require either an `updates` object or both `key` and `value`.

MCP arguments retain their declared types. Validation errors return `isError: true` with code `INVALID_TOOL_ARGUMENTS`. The CLI parses booleans, finite numbers, comma-separated filters, and JSON objects before the same validation, and exits nonzero on invalid input. Unknown CLI options are rejected. Existing `obsidian_set_vault` aliases `vault_path` and `id`, plus the indexing `--force` and `--hook` options, remain supported.

Show a tool's arguments without running it:

```sh
node dist/index.js obsidian_create_note --help
```

Pass frontmatter batch updates as JSON on the CLI:

```sh
node dist/index.js obsidian_update_frontmatter --file_path note.md --updates='{"status":"reviewed","priority":3}'
```

The following tools are exposed through the MCP server for either host:

### Retrieval & Search
- `obsidian_rag_index`: Index the vault for semantic search.
- `obsidian_prepare_index_snapshot`: Export a stable, validated index for sharing without generating embeddings.
- `obsidian_rag_query`: Perform a semantic search query. Results carry clean note content plus a heading breadcrumb; optional `entities`/`communities` parameters (exact, case-sensitive frontmatter labels; comma-separated on the CLI) restrict results to chunks tagged with those labels.
- `obsidian_search_notes`: Simple text/filename search.
- `obsidian_list_notes`: List files in a folder.
- `obsidian_read_note`: Read the full content of a note.

### Graph & Connections
- `obsidian_get_backlinks`: Find all notes that link TO a specific note, with or without its folder in the link. Links in code are skipped. A link is marked as ambiguous when several notes share its name and none is at the vault root.
- `obsidian_get_links`: Find all notes linked FROM a specific note.
- `obsidian_get_broken_links`: Find wikilinks that point to a missing note or attachment. Links in code are skipped.

### Management & Journaling
- `obsidian_create_note`: Create a new markdown note; refuses to replace an existing note unless `overwrite` is true.
- `obsidian_append_note`: Append text to the end of a note.
- `obsidian_move_note`: Rename or move a note.
- `obsidian_update_frontmatter`: Safely update YAML frontmatter keys in single-key or batch mode.
- `obsidian_replace_section`: Replace the body of a heading without touching the rest of the file.
- `obsidian_insert_at_heading`: Insert content at the beginning or end of a heading section.
- `obsidian_replace_in_note`: Replace the first exact text match in a note for surgical inline edits.
- `obsidian_get_daily_note`: Get or create today's daily note.

## Skills

- `obsidian-companion`: Tool selection and vault workflow guidance.
- `research`: Multi-pass synthesis using RAG and graph traversal.
- `index`: RAG index management.
- `search`: Keyword and filename search.
- `links`: Note connection graph exploration.
- `vault`: Vault and workspace configuration.

## Development

```bash
# Build changes
npm run build
# Lint
npm run lint
# Type check
npm run type-check
# Run tests
npm test
```

## License

ISC
