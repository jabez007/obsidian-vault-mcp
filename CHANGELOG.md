# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [2.4.5] - 2026-12-28

- Skip `[[...]]` in code blocks and code spans in `obsidian_get_backlinks`, and find links written as `[[note\|alias]]` in tables. The other two link tools got both fixes in 2.4.4.
- Find links written with or without the folder and the `.md` extension in `obsidian_get_backlinks`. A lookup of `Projects/Note` used to miss `[[Note]]`, which is how Obsidian writes the link by default, so the links skill missed most backlinks to notes in folders. When several notes share a name and none is at the vault root, a link such as `[[Note]]` is listed and marked as ambiguous.
- Report links to a symbolic link in the vault whose file is missing in `obsidian_get_broken_links`.

## [2.4.4] - 2026-12-27

- Find only real headings in `obsidian_replace_section` and `obsidian_insert_at_heading`. Earlier versions also matched `#` lines in code blocks, HTML comments, and frontmatter, so an edit could cut a code block in half or overwrite frontmatter. When a heading appears only in one of those places, `obsidian_replace_section` now returns an error and `obsidian_insert_at_heading` adds a new section.
- Skip `[[...]]` in code blocks and code spans in `obsidian_get_links` and `obsidian_get_broken_links`. Fixes #37.
- Show the right heading path for search results in notes with a code block in a list item, `#` lines in an HTML comment, or a line that starts with inline triple backticks. Notes indexed by an earlier version keep the old path until they change. To update all of them, run `obsidian_rag_index` with `force_reindex`.
- Accept links to existing files of any type in `obsidian_get_broken_links`, such as `[[file.pdf]]`, `![[image.png]]`, and `[[note.md]]`. Fixes #37.
- Read `[[note\|alias]]`, the form that Obsidian uses in tables, as a link to `note` in `obsidian_get_links` and `obsidian_get_broken_links`. Earlier versions kept the backslash and reported the link as broken.
- Read notes with many unclosed `[[` links quickly in those two tools. Earlier versions took several seconds for one 8 KB line and could stop responding on a longer one.

## [2.4.3] - 2026-12-25

- Launch the exact npm version in the Codex plugin, the Gemini CLI extension, the session hook, and the README commands. With npm before 11.2.0, the old `@2` range kept running the first 2.x version it installed, even after an update. Servers configured by hand with `@2` need their version changed once. Fixes #35.
- Change only the updated keys in `obsidian_update_frontmatter`. Earlier versions rewrote the whole block, which turned dates into timestamps, removed quotes and comments, and reformatted lists. The tool still rewrites the whole block when the changed key can't be edited alone, for example when another key uses an alias to it. A rewrite now keeps dates and times as written, the line endings, and the note body. Fixes #38.
- Write a date such as `2026-11-10` without quotes when it is set through `obsidian_update_frontmatter`.
- Write long frontmatter text on one line, and keep spaces and blank lines at the end of a value. Earlier versions wrapped long text and could drop them.
- Update the bundled `js-yaml` from 3.15.0 to 3.15.3, which fixes two high-severity denial-of-service advisories, GHSA-5p4m-2wfm-xmqj and GHSA-2883-xcg3-v3hh.

## [2.4.2] - 2026-12-24

- **Security:** Refuse frontmatter that opens with `---js` or `---javascript`. Earlier versions ran it as code when they indexed the note or updated its frontmatter. Empty blocks are refused too. Such notes now count as failed during indexing, and other notes are still indexed.
- Stop frontmatter updates from leaking between notes with identical content. Reject invalid YAML on every attempt. Previously, a retry reported success and wrote a second frontmatter block above the invalid one.
- Refuse to update frontmatter that is a list or plain text. Earlier versions rewrote a list as numbered keys.
- Reject a single frontmatter update to the `__proto__` key. Earlier versions reported success without writing it.
- Keep a block between `---` lines at the start of a note body when updating frontmatter. Earlier versions merged it into the frontmatter, and ran it as code if it opened with `---js`.

## [2.4.1] - 2026-10-29

- Remove duplicated pre-compaction data from snapshot exports with bounded maintenance passes that finish without rewriting data. Snapshot policy version 4 regenerates exports made under older policies. The live index and published exports remain unchanged. Addresses the data duplication in #33; LanceDB can still retain multiple versions and index files.

## [2.4.0] - 2026-10-27

- Normalize cleanup file timestamps in the private snapshot copy and remove orphan files, including those newer than the latest manifest. Snapshot policy version 3 regenerates exports instead of reusing older generations. Live-index retention and existing published exports remain unchanged. Fixes #31.

## [2.3.0] - 2026-10-23

- Validate required arguments, types, nonempty identifiers, array items, enum values, and frontmatter update modes before handlers or vault access. Preserve empty note content and replacement text, and accept whitespace-only replacement search text. Add read-only CLI tool help. Reject unknown CLI options and positional arguments, which 2.2.0 ignored. Normalize typed CLI values before shared validation. Fixes #29.
- Preserve the bytes and mtime of healthy index metadata during unchanged scans, including pretty-printed metadata installed from shared snapshots. Continue checking rule changes and repairing metadata versions and freshness when needed. Fixes #28.

## [2.2.0] - 2026-10-22

- Add optional per-vault `.obsidian-mcpignore` rules in gitignore syntax, matched case-sensitively with `ignore` 7.0.12. One eligibility rule now applies to `obsidian_list_notes`, `obsidian_search_notes`, `obsidian_get_backlinks`, `obsidian_get_broken_links`, RAG indexing, writes, moves, and snapshot preparation. An invalid or unreadable rule file makes discovery and indexing return errors instead of unfiltered results. Explicit reads and edits of ignored notes still work, and note tools refuse to change the ignore file, including through differently cased names. On case-insensitive volumes, explicit writes and moves check and index a note under its stored spelling. Implements #25.
- Record the rules fingerprint and reconciliation state in index metadata format version 2 and snapshot manifest policy version 2. `obsidian_rag_query` and snapshot preparation return errors until a whole-vault scan reconciles changed rules. Snapshot preparation checks every exported row against the rules and accepts `rules_text` to check staged rules. Implements the query and export portions of #26. Snapshot adoption checks remain part of #24.
- Existing indexes require one normal whole-vault `obsidian_rag_index` scan after upgrading. The scan reuses unchanged embeddings, and the session-start hook runs it.
- Record `pendingPaths` before index rows change and `failedPaths` for notes that cannot be read or embedded. Both produce a stale-index notice while queries stay available, and the next scan retries only those notes. Snapshot preparation refuses pending or failed updates. Journal full rebuilds too, so an interrupted rebuild after the database was removed no longer leaves an empty table reported as current.
- Make queries take the cross-process index lock. They wait for writers and exporters up to `OBSIDIAN_INDEX_LOCK_WAIT_MS`, which defaults to 30 seconds.
- Return `isError: true` over MCP and a nonzero CLI exit when `obsidian_rag_index` reports `success: false`.
- Accept `--key=value` CLI options so empty values and values beginning with `--` reach the tool unchanged. Options that require a value now reject a missing one.
- Resolve full-path wikilinks such as `[[folder/note]]` in `obsidian_get_broken_links`.
- Report reindex failures after note writes and moves as a warning in the tool result. A failed reindex after a move no longer returns an error once the file has moved.
- Install the Claude Code and Codex plugins from the repository root and remove the generated wrappers under `plugins/`. Claude Code now installs the plugin's npm dependencies itself and runs the committed `dist/index.js` directly, so the `claude-mcp-server.sh` launcher and its `flock`, `sha256sum`, and `OBSIDIAN_INSTALL_LOCK_WAIT_SECONDS` requirements are gone. Claude Code, Codex, and Gemini CLI share one `hooks/hooks.json`.
- Fix the Gemini CLI session hook. Gemini CLI never substituted `${extensionPath}` inside the old nested shell default, so the hook couldn't find its script outside a checkout.
- Publish only `dist/` to npm. Host manifests, skills, and hooks install from Git.
- Remove `opencode.json`, which only worked from a checkout, and the unused `scripts/reindex-note.sh`. The README shows the OpenCode `mcp` entry for the npm package.
- Replace `npm run sync-assets` with `npm run sync-version`, which `npm version` runs automatically.

## [2.1.0] - 2026-09-09

- Recover abandoned snapshot staging directories under the index locks, distinguish reused Linux PIDs from the original lock owner, and require the supported LanceDB version for manifest parsing. Build the CLI before tests and correct missing stdin callbacks in dispatch tests.
- Keep snapshot reuse stable across unchanged scans by preserving unchanged freshness metadata. Retain hashes for successfully indexed empty notes so they can be exported without a metadata mismatch.
- Add `obsidian_prepare_index_snapshot` through CLI and MCP. Export and validate a private copy without generating embeddings, maintain it once per source state, and reuse unchanged exports. Report stale input and preparation failures explicitly. Implements the local snapshot MVP for #23.
- Apply the same markdown eligibility rules to scans, writes, and moves. Non-markdown writes still succeed, and old excluded index entries are removed. Fixes #19.
- Serialize Claude dependency installation with a bounded `flock` wait. Preserve session-hook failure diagnostics in bounded logs, including failed JSON index results. Fixes #20.
- Defer per-note LanceDB optimization until a changed vault scan or an explicit `obsidian_rag_index --maintenance true` request. Search remains current between maintenance runs. Retain seven days of table history. Fixes #21.

## [2.0.0] - 2026-08-04

### Breaking Changes

- Renamed the project from `gemini-obsidian` to `obsidian-vault-mcp`. The MCP
  server key in host configs and the Codex plugin name changed accordingly —
  update any configuration referencing `gemini-obsidian` and reinstall the
  Codex plugin from the repo marketplace.
- Configuration writes now go only to `~/.obsidian-mcp.config.json`. The
  legacy `~/.gemini-obsidian.config.json` is still read as a fallback but is
  no longer updated.

### Features

- Claude Code support: the repo is now a Claude Code plugin marketplace
  (`.claude-plugin/marketplace.json`). The plugin bundles the built server
  and installs its runtime dependencies from the pinned lockfile on first
  launch, and a SessionStart hook reports vault status and refreshes the
  RAG index.
- OpenCode support: an `opencode.json` config launches the server from a
  local checkout.
- The package is published to npm as `@jabez007/obsidian-vault-mcp`. Host
  manifests now launch it via `npx -y @jabez007/obsidian-vault-mcp@2`
  (pinned to the current major) instead of a repo-relative build, so
  installed extensions and plugins no longer require an in-place
  `npm install && npm run build`.
- Storage roots migrate automatically: on first access, an existing
  `.gemini-obsidian/` storage directory (global or workspace) is renamed to
  `.obsidian-vault-mcp/`, preserving indexes and file hashes.
- The MCP server reads its name and version from `package.json` at runtime,
  and tests enforce that all host manifests match the package version.

### Security

- Added `OBSIDIAN_ALLOWED_VAULTS` plus `CODEX_` and `GEMINI_` variants to
  bound per-call `vault_path` and `workspace_path` overrides. When unset,
  overrides must resolve to the configured vault or workspace after bootstrap.
  Symlinks are resolved before enforcement so prompt-injected note content
  cannot redirect tools to arbitrary filesystem locations.
- `obsidian_move_note` now refuses to replace an existing destination unless
  callers pass `overwrite: true`.
- `obsidian_create_note` now refuses to replace an existing note unless
  callers pass `overwrite: true`.

### Refactor

- Extracted all 18 tools into a single registry (`src/tools/`) that generates
  the MCP tool list, MCP dispatch, and CLI one-shot dispatch from one source.
- Fixed CLI boolean flag parsing (`--force_reindex true` previously did
  nothing) and `obsidian_rag_query` relevance output (hybrid search returns
  `_relevance_score`, which previously printed as `undefined`).

### Dependencies

- Migrated the embedding stack from the deprecated `@xenova/transformers` 2.x
  to `@huggingface/transformers` 4.x. This unpins `onnxruntime-node` (1.14.0
  from 2023 → current), drops the direct `sharp` dependency, removes the
  runtime version-check guard, and updates the supported inference runtime.
- Updated transitive dependencies, including `protobufjs` 7.6.5. Four
  high-severity `npm audit` findings remain in `adm-zip` and `sharp` through
  `@huggingface/transformers`. `adm-zip` has no fixed release; `sharp` is fixed
  in 0.35.0, but Transformers 4.2.0 still resolves the vulnerable 0.34.5 line.
  See `SECURITY.md` for exposure details.
- Existing RAG indexes remain loadable (same model, `Xenova/all-MiniLM-L6-v2`,
  384 dimensions), but vectors produced by the new stack are not numerically
  identical to old ones. A mixed index of old and new chunks degrades ranking
  quality without any visible error. Run a one-time full rebuild after
  upgrading: `obsidian_rag_index` with `force_reindex: true`.

## [1.8.2] - 2026-05-12

### Features

- feat(rag): implement hybrid search with LanceDB native FTS
- feat(rag): gracefully fallback to pure semantic search if FTS index is missing

### Testing

- test(rag): add regression tests for hybrid search fallback

## [1.8.0] - 2026-04-13

### Features

- feat(rag): implement workspace-aware metadata storage for RAG index and hashes
- feat(obsidian): add support for multiple isolated vaults using hashed global cache
- feat(config): persist vault/workspace paths; allow environment variables to override persisted values at load time
- feat(rag): support vault_id for shared metadata across machines
- feat(obsidian): native integration with Obsidian's core **Daily Notes** plugin configuration
- feat(obsidian): enhance `obsidian_get_daily_note` to return structured path and content

### Refactor

- refactor: remove opinionated vault management skills (`wiki-ingest`, `vault-lint`, etc.) and `librarian` agent
- refactor: delete `obsidian_append_daily_log` and `validate_frontmatter` tools
- refactor: shift structured logging responsibility to agent-side skills
- refactor(rag): implement thread-safe locking for database operations
- refactor(rag): decouple storage path resolution from singleton state

## [1.7.0] - 2026-04-11

### Added

- **Skills**: compound, cross-linker, index, journal, links, research, search, vault, vault-lint, wiki-ingest
- **Agents**: researcher (deep vault research), librarian (vault organization)
- SECURITY.md, CODE_OF_CONDUCT.md, PR template
- Repository metadata in package.json

### Fixed

- LanceDB stale fragment error on incremental reindex — call `table.optimize()` after indexing

### Changed

- Updated dependencies: @lancedb/lancedb 0.27, sharp 0.34, esbuild 0.28, TypeScript 6.0, @modelcontextprotocol/sdk 1.29

## [1.6.1] - 2026-03-30

### Build & Maintenance
- build(deps-dev): bump picomatch from 4.0.3 to 4.0.4

## [1.6.0] - 2026-03-19

### Features

- feat: add inline text replacement and broken link detection tools
- feat: add session initialization and frontmatter validation hooks
- feat: add new vault management skills (knowledge, link-audit, moc-update)

### Documentation

- docs: update README and obsidian-companion skill guidelines

## [1.5.0] - 2026-03-12

### Features

- feat: follow symlinks to support indexing external files

### Build & Maintenance

- build(deps): update mcp-related dependencies and rebuild dist
- chore(deps): bump ajv, express-rate-limit, ip-address, qs, minimatch, and hono
- chore: synchronize distribution bundle with version bump

## [1.4.0] - 2026-03-08

### Features

- feat(obsidian): add obsidian_replace_section and obsidian_insert_at_heading tools
- feat(obsidian): overhaul obsidian_append_daily_log with section range awareness

### Fixed

- fix(security): implement path traversal protection with getSafeFilePath

### Refactor

- refactor(rag): extract chunking logic to standalone module
- refactor(utils): centralize shared markdown utilities

### Testing

- test: add vitest infrastructure and comprehensive unit test suite

### CI/CD

- ci: add GitHub Actions workflow for automated testing

## [1.3.0] - 2026-02-08

### Features

- feat(rag): implement incremental indexing and overhaul vault processing

### Fixed

- fix: pin onnxruntime-node to 1.14.0 and add runtime compatibility check

## [1.2.0] - 2026-02-07

### Added

- feat(rag): overhaul indexing for large vaults and reliability

### Fixed

- fix: correctly handle boolean flags in CLI and prevent full re-index in hooks
- fix: use stdin for hook input to avoid shell substitution errors

### Changed

- chore: ensure dist/ is not ignored
- chore: update package-lock.json

## [1.1.0] - 2026-02-05

### Features

- 5d36f61 FEAT: implement incremental vault indexing

## [1.0.4] - 2026-02-05

... (rest of the file)
