# Release v2.4.5

## Summary

Version 2.4.5 finds the backlinks that earlier versions missed. `obsidian_get_backlinks` only found links written exactly like the name it was given. The links skill looks up a note by its path, such as `Projects/Note`, but Obsidian writes `[[Note]]` by default when the name is unique. The skill therefore missed most backlinks to notes in folders.

## Highlights

- `obsidian_get_backlinks` finds a link with or without the folder and the `.md` extension.
- When several notes share a name, a link such as `[[Note]]` counts as the note at the vault root, as it does in Obsidian. If none is at the root, the tool lists the link and marks it as ambiguous.
- `obsidian_get_backlinks` skips `[[...]]` in code, and reads `[[note\|alias]]` in a table as a link to `note`.
- `obsidian_get_broken_links` reports links to a symbolic link in the vault whose file is missing.

## Upgrade

Update the plugin or extension, then restart your MCP host. If you configured the server by hand with `npx`, change the version in the host's configuration to `@2.4.5` before you restart. Existing indexes need no rebuild or rescan.

---

# Release v2.4.4

## Summary

Version 2.4.4 fixes section edits that could damage a note, and false reports of broken links. `obsidian_replace_section` and `obsidian_insert_at_heading` treated `#` lines in code blocks, HTML comments, and frontmatter as headings. An edit could cut a code block in half, put text in a code example, or overwrite the end of the frontmatter.

## Highlights

- Section edits find only real headings. If a heading appears only in code, a comment, or frontmatter, `obsidian_replace_section` returns an error and `obsidian_insert_at_heading` adds a new section at the end of the note.
- `obsidian_get_links` and `obsidian_get_broken_links` skip `[[...]]` in code, such as Bash conditions and Mermaid nodes. They also read `[[note\|alias]]` in a table as a link to `note`.
- `obsidian_get_broken_links` accepts links to any file that exists in the vault, such as PDFs, images, and canvases.
- A note with a long line of unclosed `[[` links no longer makes the server stop responding when either of those tools reads it.
- Search results show the right heading path in notes with a code block in a list item.

## Upgrade

Update the plugin or extension, then restart your MCP host. If you configured the server by hand with `npx`, change the version in the host's configuration to `@2.4.4` before you restart.

Existing indexes keep working. Notes that are already indexed keep their old heading paths until they change. To update all of them, run `obsidian_rag_index` with `force_reindex`.

---

# Release v2.4.3

## Summary

Version 2.4.3 fixes two problems. `obsidian_update_frontmatter` now changes only the keys you update. Before, it rewrote the whole block, which turned dates into timestamps, removed quotes and comments, and reformatted lists. The Codex plugin, the Gemini CLI extension, and the documented `npx` commands now launch an exact version, so older npm versions no longer keep running an outdated server.

## Highlights

- Other frontmatter keys, comments, and line endings stay as written when you update a key. The tool still rewrites the whole block in rare cases, for example when another key uses an alias to the changed one. A rewrite removes comments and changes layout and some quotes. It keeps every value, dates and times as written, and the note body.
- Dates that you set, such as `2026-11-10`, are written without quotes. Long text stays on one line.
- The bundled `js-yaml` is now 3.15.3, which fixes two high-severity denial-of-service advisories.

## Upgrade

Update the plugin or extension, then restart your MCP host. Existing indexes need no rebuild or rescan.

If you configured the server by hand with `npx`, change `@2` to `@2.4.3` in the host's configuration before you restart. Change this version again for each later update. A range such as `@2` isn't reliable, because npm before 11.2.0 keeps running the first matching version it installed. You don't need to delete the npm cache.

The fix does not restore dates that an earlier version already changed to timestamps.

---

# Release v2.4.2

## Summary

Version 2.4.2 fixes a code execution vulnerability. Earlier versions ran frontmatter that opened with `---js` or `---javascript` as code when they indexed the note or updated its frontmatter. Anyone who could put a note in your vault, for example through a shared vault or a downloaded note, could run code with your permissions. Upgrade from any earlier version.

## Highlights

- JavaScript frontmatter is refused and never runs. Use YAML frontmatter instead.
- `obsidian_update_frontmatter` no longer copies updates between notes with identical content.
- Updating a note with invalid YAML fails every time and leaves the file unchanged. Before, a second attempt reported success and wrote another frontmatter block above the invalid one.
- Updating a note whose frontmatter is a list or plain text returns an error. Before, a list was rewritten as numbered keys.
- A `---` block at the start of a note body stays in the body when the frontmatter is updated.

## Upgrade

Restart your MCP host after upgrading. Existing indexes need no rebuild or rescan.

If your host starts the server with `npx` and `npm --version` is below 11.2.0, also delete the cached copy before you restart. Older npm versions keep running the first 2.x version they installed, so you could stay on a vulnerable version. This affects the Codex plugin, the Gemini CLI extension, and manual `npx` setups. The Claude Code plugin isn't affected.

```sh
for dir in "$(npm config get cache)"/_npx/*/node_modules/@jabez007/obsidian-vault-mcp; do
  rm -rf "${dir%/node_modules/*}"
done
```

On Windows, open the `_npx` folder inside the directory that `npm config get cache` prints. Delete each folder in it that contains `node_modules\@jabez007\obsidian-vault-mcp`.

A new or changed note with JavaScript frontmatter or invalid YAML now fails on every index attempt, and `obsidian_rag_index` reports `success: false` until you fix the note. Other notes are still indexed. Notes that an earlier version already indexed are not checked again until they change or you rebuild the index with `force_reindex`.

---

# Release v2.4.1

Snapshot preparation now removes duplicated data left by compaction. Maintenance runs for up to five passes and finishes only when a pass adds or removes no data files. If compaction does not settle, preparation fails without publishing an export.

Snapshot policy version 4 regenerates exports prepared under older policies. Consumers that enforce an allowed policy version must accept version 4 before using these exports. Existing indexes need no rebuild or rescan. The live index and previously published exports remain unchanged.

This addresses the duplicated note data in #33. LanceDB 0.27.2 optimizes indexes after version cleanup, so exports can still retain multiple versions and FTS index files. The issue's single-version requirement remains open.

---

# Release v2.4.0

## Summary

Version 2.4.0 removes files from index snapshot exports when no retained version references them. In 2.3.0, editing or deleting notes could leave a week of obsolete data and index files in the next export. In one vault, archiving 76 notes grew an export from 47.5 MB to 121.4 MB, past the 100 MB `obsidian.snapshotMaxBytes` limit that the template's docs suggest.

## Highlights

- `obsidian_prepare_index_snapshot` cleans its private copy with `deleteUnverified: true`. Lance deletes only files that no retained version references.
- Before cleanup, preparation sets the copy's data, index, deletion, and transaction files to a time before the oldest manifest. Lance then also removes orphans from writes that were abandoned after the last commit.
- The live index is never changed. It keeps its seven-day retention, and exports that were already published stay as they are.

## Upgrade

The snapshot manifest's `policyVersion` is now 3, and the result's `retention.deleteUnverified` is `true`. Callers that check either value need an update. The `johnny-decimal-zettelkasten` template accepts only policy 2 until it updates its snapshot script.

The first preparation after upgrading writes a new export instead of reusing one prepared by 2.3.0. Commit that export as usual. Existing indexes need no rebuild or rescan.

---

# Release v2.3.0

## Summary

Version 2.3.0 checks every tool call against the tool's input schema before the call reaches the vault. Unchanged index scans no longer rewrite the index metadata file.

## Highlights

- A tool call with a missing required argument or a value of the wrong type returns an error that names the tool and the argument. The check runs over MCP and the CLI, before any vault, configuration, or index access. In 2.2.0, a note tool called without `file_path` read or wrote a file named `undefined` at the vault root. Over MCP, these errors set `isError: true` with code `INVALID_TOOL_ARGUMENTS`.
- Note paths, the vault path, headings, and queries must contain non-whitespace text. Note content and `new_text` can be empty. `old_text` can't be empty, but it can be whitespace only, so `obsidian_replace_in_note` can collapse a run of blank lines.
- `obsidian_update_frontmatter` requires either `updates` or both `key` and `value`. The CLI accepts `updates` as a JSON object.
- Print a tool's options without running it with `--help` or `-h`.
- An unchanged vault scan leaves `index-metadata.json` alone, including pretty-printed metadata installed from a shared snapshot. The scan still repairs the file when it is missing, has an old `metadataVersion`, or has stale file stats.
- The published tool schemas now list values the handlers already accepted. These are comma-separated strings for `entities` and `communities`, and `null` for `workspace_path` and `vault_id` in `obsidian_set_vault`.

## Upgrade

This release keeps the version 2 tool API and the version 3 index schema. Existing indexes need no rebuild or rescan.

These changes can affect scripts:

- The CLI rejects unknown options and positional arguments, which 2.2.0 ignored. Check scripts for options that a tool doesn't define. For example, `obsidian_rag_index` takes `--vault_path`, not `--path`. The `obsidian_set_vault` aliases `vault_path` and `id`, and the indexing `--force` and `--hook` options, still work.
- Calls that leave out a required argument fail over the CLI and MCP instead of running. The CLI exits nonzero.
- MCP calls still ignore unknown arguments.

---

# Release v2.2.0

## Summary

Version 2.2.0 adds an optional per-vault ignore file for discovery and search. The index now records which rules built it.

## Highlights

- Exclude notes and folders from default discovery and RAG search with an optional `.obsidian-mcpignore` file at the vault root. Rules use gitignore syntax and apply to note listing, keyword search, backlinks, broken links, indexing, and snapshot preparation. Explicit reads and edits by path still work.
- `obsidian_rag_query` and `obsidian_prepare_index_snapshot` return an error after the rules change until a whole-vault scan reconciles the index. Newly ignored notes can't appear in query results or exports in the meantime.
- Check staged ignore rules before sharing an index with the new `rules_text` argument to `obsidian_prepare_index_snapshot`.
- The index records notes whose updates were interrupted or failed. They produce a stale-index notice, and the next scan re-embeds only those notes.
- `obsidian_get_broken_links` resolves full-path links such as `[[folder/note]]`.
- The Claude Code plugin no longer needs Bash `flock` or `sha256sum` to start its server. Claude Code installs the plugin's dependencies when it installs or updates the plugin, and the server runs from that copy. The Claude Code and Codex plugins now install from the repository root.

## Upgrade

This release keeps the version 2 tool API and the version 3 index schema. No full rebuild is needed. Existing indexes need one normal vault scan before `obsidian_rag_query` works again, and the scan reuses unchanged embeddings. The Claude Code plugin runs this scan at session start. On other hosts, run:

```sh
npx -y @jabez007/obsidian-vault-mcp@2 obsidian_rag_index
```

Snapshots prepared by 2.1.0 have no rule metadata. Prepare a new snapshot after the scan before sharing the index.

Claude Code plugin users update with `/plugin marketplace update obsidian-vault-mcp` and then `/plugin update obsidian-vault-mcp@obsidian-vault-mcp`. The 2.1.0 launcher left its own dependency copy in `~/.claude/plugins/data/obsidian-vault-mcp-obsidian-vault-mcp/`. You can delete its `node_modules/`, `dist/`, `package.json`, `package-lock.json`, `.install-stamp`, and `.install.lock` to free about 1 GB. Keep `logs/`.

The Codex repo marketplace now points at the repository root instead of `plugins/obsidian-vault-mcp/`. If Codex keeps loading the old copy, remove the plugin and add it again.

These changes can affect scripts:

- `obsidian_rag_index` exits nonzero from the CLI and sets `isError: true` over MCP when it reports `success: false`.
- CLI options that take a value reject a missing value. Use `--key=value` for values that are empty or begin with `--`.
- A failed reindex after a note write or move adds a warning to the tool result. A move no longer reports an error after the file has moved.
- Queries wait for indexing and snapshot preparation to release the cross-process index lock, up to `OBSIDIAN_INDEX_LOCK_WAIT_MS`.

## Known issues

- Ignore rules match case-sensitively on every platform. Note tools reject differently cased names for the ignore file, and explicit writes and moves use the spelling stored on disk. Unit tests cover the stored-spelling lookup with a simulated case-insensitive volume. No test runs on macOS or Windows.
- Ignore rules don't control access by explicit path, Git tracking, or shell access. They don't remove content from earlier snapshots or from Git history.

---

# Release v2.1.0

## Summary

Version 2.1.0 adds local index snapshots for sharing and fixes indexing consistency, Claude plugin startup, and unnecessary database maintenance.

## Highlights

- Prepare a validated copy of an existing index with `obsidian_prepare_index_snapshot` through CLI or MCP, without generating embeddings. Unchanged source indexes reuse the existing export, including after an unchanged vault scan.
- Recover abandoned snapshot staging directories and support successfully indexed empty notes. Snapshot preparation reports stale input and validation failures explicitly.
- Apply consistent markdown eligibility rules across scans, writes, and moves, and remove old excluded entries from the index.
- Serialize Claude plugin dependency installation and retain bounded session-hook failure logs.
- Move database optimization out of individual note writes. Run maintenance after a changed vault scan or request it explicitly with `obsidian_rag_index --maintenance true`.

## Upgrade

This release preserves the version 2 API and version 3 index schema. Existing version 2.0.0 indexes do not require a full rebuild. Run a normal vault scan to reconcile entries created under the previous indexing rules.

Snapshot preparation currently supports local, untagged indexes using LanceDB 0.27.2. It creates a local export; Git tracking and synchronization remain the caller's responsibility. Claude plugin startup requires `flock`.

---

# Release v2.0.0

## Summary

Version 2.0.0 renames the project to Obsidian Vault MCP, adds first-class support for Claude Code, Codex, OpenCode, Gemini CLI, and generic MCP hosts, and strengthens the local RAG pipeline for reliable multi-host use.

## Highlights

- Published as `@jabez007/obsidian-vault-mcp`, with host manifests pinned to major version 2.
- Consolidated all 18 MCP tools into one registry shared by MCP and one-shot CLI dispatch.
- Added graph-aware hybrid retrieval with heading breadcrumbs and exact entity/community filters.
- Added an explicit LanceDB schema, schema-version migrations, cross-process index locking, and stale-index notices.
- Added Claude Code marketplace packaging and OpenCode configuration while retaining Codex and Gemini support.
- Added vault-boundary enforcement that resolves symlinks before allowing per-call path overrides.
- Protected create and move operations from replacing notes unless `overwrite: true` is explicit.
- Added automatic synchronization for host metadata, generated plugin assets, package versions, and license declarations.

## Breaking Changes

- The project and MCP server key changed from `gemini-obsidian` to `obsidian-vault-mcp`.
- New configuration writes use `~/.obsidian-mcp.config.json`; the legacy Gemini-named file remains a read-only fallback.
- Existing local RAG indexes must be rebuilt for the version 3 schema.

## Upgrade

Reinstall host integrations that reference the old project name, then rebuild the local index:

```sh
npx -y @jabez007/obsidian-vault-mcp@2 obsidian_rag_index --force_reindex true
```

The first embedding request may download the local model from Hugging Face if it is not already cached.

## Known Dependency Advisories

Four high-severity transitive advisories remain in `adm-zip` and `sharp` through `@huggingface/transformers`. `adm-zip` has no fixed release. The `sharp` issues are fixed in 0.35.0, but Transformers 4.2.0 still constrains installations to the vulnerable 0.34.x line. The affected ZIP extraction and image-processing paths are not exposed by the text-only MCP tools; see `SECURITY.md` for details.

---

# Release v1.8.0

## Summary
This release introduces robust workspace isolation and enhanced vault configuration, enabling better project-level management of your Obsidian knowledge base. Building on the foundation of v1.7.0, we have added advanced storage isolation and a new configuration API to provide users with more control over where and how their AI metadata is stored.

## New Features
- **Workspace-Aware Isolation**:
  - Specify a `workspace_path` to store vector indices and file hashes in a dedicated project folder.
  - Automatically defaults to a **Hashed Global Cache** when no workspace is provided, ensuring unique indices for every vault.
  - Track AI metadata in Git alongside your notes for better portability.
  - Configure a custom `workspace_path` or `vault_id` for granular storage control via `obsidian_set_vault`.
  - Native integration with Obsidian's core **Daily Notes** plugin configuration.

- **New Configuration Tool**:
  - `obsidian_get_config`: Retrieve the current session configuration, returning `vault_path`, `workspace_path`, and `vault_id`.

## Reliability & Performance
- **Atomic Indexing**: Precise chunk tracking and atomic hash updates ensure consistency even during partial failures.
- **Cross-Platform Hardening**: Harden path validation to support Windows separators and Unicode filenames.
- **Stability**: Ensure stale database connections are cleared when switching vaults and implement thread-safe locking for database operations.

---

# Release v1.7.0

## Summary
This release adds 10 new skills and 2 new agents ported from obsidian-rag, fixes a LanceDB stale fragment bug that broke incremental reindexing, and updates all dependencies to their latest versions.

## New Features
- **New AI Skills & Agents**:
  - **Skills**: compound, cross-linker, index, journal, links, research, search, vault, vault-lint, wiki-ingest.
  - **Agents**: researcher (deep vault research with semantic search chaining), librarian (vault organization and maintenance).
  - **Existing Skills Updated**: knowledge (promotion to global vaults), link-audit (broken links/orphans), moc-update (MOC suggestions).

- **LanceDB Optimization**:
  - Fixed stale fragment error by calling `table.optimize()` after indexing, ensuring the database remains in a consistent state during incremental reindexing.

## Infrastructure
- Updated dependencies: @lancedb/lancedb 0.27, sharp 0.34, esbuild 0.28, TypeScript 6.0, @modelcontextprotocol/sdk 1.29.
- Added SECURITY.md, CODE_OF_CONDUCT.md, PR template.
- Added repository metadata to package.json.

---

# Release v1.6.1

## Summary
Routine maintenance release. Bumps the `picomatch` dev-dependency from 4.0.3 to 4.0.4 (security/patch update via Dependabot). No functional changes.

## Build & Maintenance
- **picomatch** upgraded from 4.0.3 → 4.0.4 (dev dependency)

---

# Release v1.6.0

## Summary
This release introduces advanced vault management capabilities, including broken link detection, surgical inline text replacement, and automated workspace hooks. We have also added three new specialized skills to enhance long-term knowledge management and vault health.

## New Features
- **Vault Health & Repair**:
  - `obsidian_get_broken_links`: Automatically identifies all wikilinks in the vault that point to non-existent notes.
  - `obsidian_replace_in_note`: Enables targeted, surgical text replacement for repairing broken links without rewriting entire files.
  - Upgraded `obsidian_update_frontmatter` to support single-key and batch updates.

- **Automated Lifecycle Hooks**:
  - **Session Initialization**: Automatically reports vault status and refreshes the RAG index when a Gemini session starts.
  - **Frontmatter Validation**: Prevents the creation of notes with missing required metadata fields via configurable schema rules.
  - **Note Re-indexing**: Specialized re-indexing script for more efficient single-note updates.

- **New AI Skills**:
  - `knowledge`: Tools for promoting cross-project findings to the global engineering vault.
  - `link-audit`: Comprehensive audit of broken links, orphaned notes, and semantic clusters.
  - `moc-update`: Automated suggestions for updating Maps of Content (MOCs) after note creation.

## Developer Experience
- **Expanded Test Coverage**: New tests for batch frontmatter updates, surgical replacement logic, and recursive note listing.
- **Improved Utilities**: Refactored internal file handling to support robust recursive path patterns.

---

# Release v1.5.0

## Summary
This release introduces workspace-aware metadata storage, providing better isolation for multiple vaults and allowing users to store indexing data within project directories. We have also hardened path validation and improved the reliability of incremental indexing.

## New Features
- **Workspace-Aware Isolation**:
  - Implement workspace-aware metadata storage for RAG index and hashes.
  - Add support for multiple isolated vaults using a hashed global cache.
  - Persist vault and workspace paths, with environment variable overrides at load time.
  - Follow symlinks to support indexing external files.

## Fixed
- **Incremental Indexing**: Atomic hash updates prevent stale indices on partial failures.
- **Cross-Platform Support**: Harden path validation for Windows separators and Unicode filenames.
- **Stability**: Ensure stale database connections are cleared when switching vaults.

## Refactor
- **Thread Safety**: Implement thread-safe locking for database operations.
- **Architecture**: Decouple storage path resolution from singleton state.

---

# Release v1.4.0

## Summary
This release is a major step forward for `obsidian-vault-mcp`, focusing on security, architecture, and developer productivity. We have implemented critical security hardening to prevent path traversal vulnerabilities, refactored the RAG (Retrieval-Augmented Generation) engine for better maintainability, and introduced powerful new tools for surgical manipulation of Markdown sections. Additionally, a full testing suite and CI/CD pipeline have been established to ensure ongoing stability.

## New Features
- **Surgical Section Tools**:
  - `obsidian_replace_section`: Replace the body of a heading without touching the rest of the file.
  - `obsidian_insert_at_heading`: Insert content at the beginning or end of a specific section.
  - Enhanced `obsidian_append_daily_log`: Now uses the new section range logic for more robust appending under headings.

- **RAG Refactor**:
  - Extracted the chunking and embedding logic into a dedicated standalone module (`src/rag/chunking.ts`).
  - Improved text splitting and segment merging algorithms for more efficient embedding.

## Security Hardening
- **Path Traversal Protection**: Implemented strict path validation (`getSafeFilePath`) across all tool handlers. This prevents accidental or malicious access to files outside of the defined Obsidian vault boundary.

## Developer Experience & Quality
- **Testing Suite**: Added a comprehensive unit testing suite using `vitest`, covering chunking, utility functions, and vault operations.
- **CI/CD**: Integrated GitHub Actions for automated verification of every commit.

## Operational Notes
- The vault path is now strictly enforced. Ensure your `OBSIDIAN_VAULT_PATH` or the path passed via `obsidian_set_vault` is a valid absolute path.

# Release v1.3.0

## Summary
This release focuses on improving the robustness and efficiency of the RAG (Retrieval-Augmented Generation) system. It introduces a significant overhaul to the vault processing engine, enabling true incremental indexing. This means only modified files are processed, drastically reducing the time and resources needed to keep your vault index up to date. Additionally, strict runtime checks and dependency pinning have been added to ensure stability across different environments.

## New Features
- **Incremental Indexing & Vault Overhaul**:
  - The indexing engine now tracks file hashes to identify changed content.
  - Only modified or new files are re-embedded and updated in the vector database.
  - This overhaul improves performance for large vaults and reduces API usage for embedding models.

## Bug Fixes
- **Runtime Compatibility**:
  - Pinned `onnxruntime-node` to version `1.14.0` to ensure compatibility with `@xenova/transformers`.
  - Added a startup check that verifies the installed `onnxruntime-node` version matches requirements, preventing obscure runtime crashes.

## Operational Notes
- If you encounter errors related to `onnxruntime-node` after upgrading, please ensure you run `npm install` in the extension directory to apply the pinned version.

# Release v1.2.0

## Summary
This release introduces significant improvements to the indexing engine for better reliability and performance with large vaults. It also refines the CLI and hook integration for a smoother experience.

## New Features
- **Large Vault Indexing**: Overhauled the indexing process to handle large volumes of notes more reliably, with better error recovery and progress reporting.

## Bug Fixes
- **CLI Flags**: Correctly handle boolean flags in CLI.
- **Hook Integration**: Prevent full re-indexing during hook execution to improve performance and avoid redundant work.
- **Input Handling**: Use stdin for hook input to avoid issues with shell substitution and large payloads.

## Operational Notes
- The `dist/` directory is no longer ignored by git, ensuring that built assets are available for distribution.
- `package-lock.json` has been updated to reflect current dependency states.
