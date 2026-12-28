import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { once } from 'node:events';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as lancedb from '@lancedb/lancedb';
import { NotePolicy, IGNORE_FILE_NAME, resolveStoredNotePath } from '../src/note-policy';
import { VaultIndexer, STORAGE_DIR_NAME } from '../src/rag/store';
import { Embedder } from '../src/rag/embedder';
import { createToolContext } from '../src/index';
import { dispatchCliTool, dispatchMcpTool } from '../src/tools/dispatch';

vi.mock('../src/rag/embedder', () => ({
  Embedder: { getInstance: vi.fn(() => ({
    embed: vi.fn(async () => new Array(384).fill(0.1)),
    embedBatch: vi.fn(async (texts: string[]) => texts.map(() => new Array(384).fill(0.1))),
  })) },
}));

describe('vault ignore policy', () => {
  let tmp: string;
  let vault: string;
  let store: string;
  let indexer: VaultIndexer;
  const text = 'Policyuniquemarker records enough information about tomato gardening to produce a searchable note.';
  const policyFile = () => path.join(vault, IGNORE_FILE_NAME);
  const scan = () => indexer.indexVault(vault, false, tmp, 'policy');
  const query = () => indexer.search('Policyuniquemarker', vault, 20, tmp, 'policy');
  const prepare = (rulesText?: string) => indexer.prepareIndexSnapshot(vault, tmp, 'policy', rulesText);
  const context = () => createToolContext(indexer, { vault_path: vault, workspace_path: tmp, vault_id: 'policy' });
  const metadataPath = () => path.join(store, 'index-metadata.json');
  const metadata = async () => JSON.parse(await fs.readFile(metadataPath(), 'utf8'));
  const env = () => ({ ...process.env, OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_WORKSPACE_PATH: tmp,
    OBSIDIAN_VAULT_ID: 'policy', OBSIDIAN_ALLOWED_VAULTS: tmp, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' });

  async function write(relative: string, content = text) {
    await fs.mkdir(path.dirname(path.join(vault, relative)), { recursive: true });
    await fs.writeFile(path.join(vault, relative), content);
  }

  async function backlinks(file_name: string) {
    const { content } = await dispatchMcpTool('obsidian_get_backlinks', { file_name }, context());
    return Array.from(content[0].text.matchAll(/^- (.*)$/gm), match => match[1]).sort();
  }

  async function rows() {
    const db = await lancedb.connect(path.join(store, 'lancedb'));
    const table = await db.openTable('notes');
    try { return JSON.parse(JSON.stringify(await table.query().toArray())); } finally { table.close(); db.close(); }
  }

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-ignore-'));
    vault = path.join(tmp, 'vault');
    store = path.join(tmp, STORAGE_DIR_NAME, 'vaults', 'policy');
    await fs.mkdir(vault);
    indexer = new VaultIndexer();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await indexer.reset();
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('uses portable, case-sensitive gitignore matching without widening built-in exclusions', () => {
    const policy = new NotePolicy('/drafts/\n*.tmp.md\nsources/**/raw*.md\n\\!literal.md\n\\#literal.md');
    for (const file of ['drafts/a.md', 'drafts\\nested\\a.md', 'a.tmp.md', 'nested/a.tmp.md',
      'sources/raw.md', 'sources/a/raw1.md', '!literal.md', '#literal.md', '.hidden.md', 'a/.hidden/n.md', 'UPPER.MD']) {
      expect(policy.includes(file), file).toBe(false);
    }
    for (const file of ['Drafts/a.md', 'nested/drafts/a.md', 'note.md']) expect(policy.includes(file), file).toBe(true);
  });

  it('normalizes BOM, line endings, comments, and blank lines while preserving meaningful escapes and whitespace', () => {
    expect(new NotePolicy('').fingerprint).toBe(new NotePolicy('# comment\r\n \t\r\n').fingerprint);
    expect(new NotePolicy('\uFEFF# comment\r\n/drafts/\r\n').fingerprint).toBe(new NotePolicy('/drafts/').fingerprint);
    expect(new NotePolicy('name\\ ').fingerprint).not.toBe(new NotePolicy('name ').fingerprint);
    expect(new NotePolicy('a\nb').fingerprint).not.toBe(new NotePolicy('b\na').fingerprint);
    expect(() => new NotePolicy('# comment\n!drafts/')).toThrow(`${IGNORE_FILE_NAME}:2`);
    expect(() => new NotePolicy('a\0b')).toThrow(`${IGNORE_FILE_NAME}:1`);
  });

  it('finds the notes with a real link to a note', async () => {
    await write('plain.md', 'See [[Target]].');
    await write('case.md', 'See [[target]].');
    await write('alias.md', 'See [[Target|the note]].');
    await write('heading.md', 'See [[Target#Plan]].');
    await write('embed.md', '![[Target]]');
    await write('frontmatter.md', '---\nup: "[[Target]]"\n---\n');
    await write('table.md', '| Note |\n| - |\n| [[Target\\|the note]] |');
    await write('span.md', 'Write `[[Target]]` to link to it.');
    await write('fence.md', '```bash\nif [[Target]]; then\n```');
    await write('unclosed.md', 'See [[Target| for more.');
    await write('longer.md', 'See [[Target two]] and [[My Target]].');
    const linking = ['alias.md', 'case.md', 'embed.md', 'frontmatter.md', 'heading.md', 'plain.md', 'table.md'];
    expect(await backlinks('Target')).toEqual(linking);
    expect(await backlinks('Target.md')).toEqual(linking);
    expect(await backlinks('Target#Plan')).toEqual(['heading.md']);
  });

  it('finds links to a note with or without its folder and extension', async () => {
    await write('Projects/Note.md');
    await write('name.md', '[[Note]]');
    await write('name and extension.md', '[[Note.md#Plan]]');
    await write('path.md', '[[projects/note|the note]]');
    await write('path and extension.md', '[[Projects/Note.md]]');
    await write('other folder.md', '[[Archive/Note]]');

    const linking = ['name and extension.md', 'name.md', 'path and extension.md', 'path.md'];
    expect(await backlinks('Projects/Note')).toEqual(linking);
    expect(await backlinks('Projects/Note.md')).toEqual(linking);
    expect(await backlinks('Note')).toEqual(linking);
    expect(await backlinks('Projects/Note#Plan')).toEqual(['name and extension.md']);
  });

  it('marks a link as ambiguous when several notes share its name', async () => {
    await write('Projects/Note.md');
    await write('Archive/Note.md');
    await write('name.md', '[[Note]]');
    await write('path.md', '[[Projects/Note]]');
    await write('both.md', '[[Note]] [[Projects/Note]]');
    await write('archive.md', '[[Archive/Note]]');

    const ambiguousName = 'name.md (ambiguous: 2 notes share this name)';
    expect(await backlinks('Projects/Note')).toEqual(['both.md', ambiguousName, 'path.md']);
    expect(await backlinks('Note')).toEqual(['archive.md', 'both.md', ambiguousName, 'path.md']);
  });

  it('reads a link without a folder as the note at the vault root when there is one', async () => {
    await write('Note.md');
    await write('Projects/Note.md');
    await write('name.md', '[[Note]]');
    await write('Projects/sibling.md', '[[Note]]');
    await write('path.md', '[[Projects/Note]]');

    expect(await backlinks('Note')).toEqual(['Projects/sibling.md', 'name.md']);
    expect(await backlinks('Projects/Note')).toEqual(['path.md']);
  });

  it('ignores symbolic links whose file is missing when it works out what a link means', async () => {
    await write('Projects/Note.md');
    await write('name.md', '[[Note]]');
    await fs.mkdir(path.join(vault, 'Archive'));
    await fs.symlink('gone.md', path.join(vault, 'Archive/Note.md'));
    expect(await backlinks('Projects/Note')).toEqual(['name.md']);

    await fs.symlink('gone.md', path.join(vault, 'Note.md'));
    expect(await backlinks('Projects/Note')).toEqual(['name.md']);
  });

  it('keeps notes named Note.md and Note.md.md apart', async () => {
    await write('Note.md');
    await write('Note.md.md');
    await write('name.md', '[[Note]]');

    expect(await backlinks('Note.md')).toEqual(['name.md']);
    expect(await backlinks('Note.md.md')).toEqual([]);
  });

  it('finds a note with a very large number of links', async () => {
    await write('many.md', Array.from({ length: 150_000 }, (_, i) => `[[Note#${i}]]`).join('\n\n'));

    expect(await backlinks('Note')).toEqual(['many.md']);
  });

  it('finds links to a note that does not exist', async () => {
    await write('name.md', '[[Idea]]');
    await write('path.md', '[[Projects/Idea]]');

    expect(await backlinks('Idea')).toEqual(['name.md']);
    expect(await backlinks('Projects/Idea')).toEqual(['path.md']);
  });

  it('accepts links to existing files of any type and reports only missing ones', async () => {
    await write('files/Guide.PDF');
    await write('files/image.png');
    await write('board.canvas');
    await write('private/scan.pdf');
    await write('.obsidian/hidden.pdf');
    await write('Release 1.2.md');
    await write(IGNORE_FILE_NAME, '/private/');
    await write('note.md', [
      '[[Guide.pdf]] [[files/Guide.pdf#page=3|the guide]] ![[image.png|100]] [[board.canvas]] [[scan.pdf]]',
      '[[note.md]] [[Release 1.2]] [[Release 1.2.md]]',
      '[[gone.pdf]] [[other/image.png]] [[image]] [[hidden.pdf]]',
    ].join('\n'));

    const { content } = await dispatchMcpTool('obsidian_get_broken_links', {}, context());

    expect(content[0].text.match(/\[\[.*?\]\]/g)).toEqual([
      '[[gone.pdf]]', '[[other/image.png]]', '[[image]]', '[[hidden.pdf]]',
    ]);
  });

  it('reports links to symbolic links whose file is missing', async () => {
    await write('files/real.pdf');
    await fs.symlink('files/real.pdf', path.join(vault, 'working.pdf'));
    await fs.symlink('files/gone.pdf', path.join(vault, 'dangling.pdf'));
    await fs.symlink('files/gone.md', path.join(vault, 'dangling note.md'));
    await write('note.md', '[[working.pdf]] [[dangling.pdf]] [[dangling note]]');

    const { content } = await dispatchMcpTool('obsidian_get_broken_links', {}, context());

    expect(content[0].text.match(/\[\[.*?\]\]/g)).toEqual(['[[dangling.pdf]]', '[[dangling note]]']);
  });

  it('excludes notes from every discovery tool and RAG while retaining them as existing link targets', async () => {
    await write('note.md', text + ' [[drafts/target]] [[missing]]');
    await write('drafts/target.md', text + ' [[note]]');
    await write('linked.md', text + ' [[note]]');
    await write(IGNORE_FILE_NAME, '/drafts/');
    await scan();
    expect((await query()).map(row => row.path).sort()).toEqual(['linked.md', 'note.md']);
    for (const [name, args] of [
      ['obsidian_list_notes', {}], ['obsidian_search_notes', { query: 'Policyuniquemarker' }],
      ['obsidian_get_backlinks', { file_name: 'note' }],
    ] as const) {
      const result = await dispatchMcpTool(name, args, context());
      expect(result.content[0].text).not.toContain('drafts/target.md');
      expect(result.isError).not.toBe(true);
    }
    const broken = await dispatchMcpTool('obsidian_get_broken_links', {}, context());
    expect(broken.content[0].text).toContain('[[missing]]');
    expect(broken.content[0].text).not.toContain('[[drafts/target]]');
    const before = await rows();
    const read = await dispatchMcpTool('obsidian_read_note', { file_path: 'drafts/target.md' }, context());
    expect(read.content[0].text).toContain(text);
    expect(await rows()).toEqual(before);
  });

  it('blocks changed rules before returning content and reconciles both ways without note mtime changes', async () => {
    await write('note.md'); await write('drafts/target.md'); await scan();
    const before = await fs.stat(path.join(vault, 'drafts/target.md'));
    await write(IGNORE_FILE_NAME, '/drafts/');
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    const mcp = await dispatchMcpTool('obsidian_rag_query', { query: 'Policyuniquemarker' }, context());
    expect(mcp.isError).toBe(true);
    expect(mcp.content[0].text).not.toContain(text);
    expect((await dispatchCliTool(['obsidian_rag_query', '--query', 'Policyuniquemarker'], context(), async () => '')).exitCode).toBe(1);
    await scan();
    expect((await rows()).map(row => row.path)).toEqual(['note.md']);
    await write(IGNORE_FILE_NAME, '');
    await scan();
    expect((await rows()).map(row => row.path).sort()).toEqual(['drafts/target.md', 'note.md']);
    expect((await fs.stat(path.join(vault, 'drafts/target.md'))).mtimeMs).toBe(before.mtimeMs);
  });

  it('never lets a single-note edit or move certify changed rules', async () => {
    await write('note.md'); await write('drafts/target.md'); await scan();
    await write(IGNORE_FILE_NAME, '/drafts/');
    await indexer.indexFile(vault, 'note.md', tmp, 'policy');
    expect((await metadata()).policyReconciled).toBe(false);
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    await fs.rename(path.join(vault, 'note.md'), path.join(vault, 'moved.md'));
    await indexer.moveFile(vault, 'note.md', 'moved.md', tmp, 'policy');
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    await scan();
    expect((await query()).map(row => row.path)).toEqual(['moved.md']);
  });

  it('excludes explicit creates and edits, removes moves into ignored folders, and indexes moves out', async () => {
    await write(IGNORE_FILE_NAME, '/drafts/');
    await write('note.md'); await scan();
    await dispatchMcpTool('obsidian_create_note', { file_path: 'drafts/new.md', content: text }, context());
    await dispatchMcpTool('obsidian_append_note', { file_path: 'drafts/new.md', content: text }, context());
    expect((await rows()).map(row => row.path)).toEqual(['note.md']);
    await dispatchMcpTool('obsidian_move_note', { source_path: 'note.md', dest_path: 'drafts/moved.md' }, context());
    expect(await rows()).toEqual([]);
    await dispatchMcpTool('obsidian_move_note', { source_path: 'drafts/moved.md', dest_path: 'restored.md' }, context());
    expect((await query()).map(row => row.path)).toEqual(['restored.md']);
  });

  it.each(['!drafts/', 'bad\0pattern', Buffer.from([0xff]), 'directory', 'dangling symlink'])(
    'rejects invalid or unreadable rules without changing rows and keeps explicit edits usable: %j', async rules => {
      await write('note.md'); await scan();
      const before = await rows();
      const beforeMetadata = await fs.readFile(metadataPath(), 'utf8');
      if (rules === 'directory') await fs.mkdir(policyFile());
      else if (rules === 'dangling symlink') await fs.symlink(path.join(vault, 'missing-policy'), policyFile());
      else await fs.writeFile(policyFile(), rules);
      await expect(scan()).rejects.toThrow(IGNORE_FILE_NAME);
      const indexed = await indexer.indexFile(vault, 'note.md', tmp, 'policy');
      expect(indexed.success).toBe(false);
      for (const [name, args] of [['obsidian_list_notes', {}], ['obsidian_search_notes', { query: 'Policy' }],
        ['obsidian_get_backlinks', { file_name: 'note' }], ['obsidian_get_broken_links', {}],
        ['obsidian_rag_query', { query: 'Policy' }]] as const) {
        expect((await dispatchMcpTool(name, args, context())).isError).toBe(true);
      }
      const edited = await dispatchMcpTool('obsidian_append_note', { file_path: 'note.md', content: 'Saved edit.' }, context());
      expect(edited.isError).not.toBe(true);
      expect(edited.content[0].text).toContain('indexing failed');
      expect(await fs.readFile(path.join(vault, 'note.md'), 'utf8')).toContain('Saved edit.');
      const moved = await dispatchMcpTool('obsidian_move_note', { source_path: 'note.md', dest_path: 'moved.md' }, context());
      expect(moved.isError).not.toBe(true);
      expect(moved.content[0].text).toContain('Note moved, but indexing failed');
      expect(await fs.readFile(path.join(vault, 'moved.md'), 'utf8')).toContain('Saved edit.');
      expect(await rows()).toEqual(before);
      expect(await fs.readFile(metadataPath(), 'utf8')).toBe(beforeMetadata);
    });

  it.each(['obsidian_create_note', 'obsidian_append_note', 'obsidian_update_frontmatter',
    'obsidian_replace_section', 'obsidian_insert_at_heading', 'obsidian_replace_in_note'])(
    'protects the ignore file and symlink aliases through %s', async name => {
      await write(IGNORE_FILE_NAME, '# protected');
      await fs.symlink(policyFile(), path.join(vault, 'alias.md'));
      for (const file_path of [IGNORE_FILE_NAME, 'alias.md']) {
        const response = await dispatchMcpTool(name, { file_path, content: 'changed', overwrite: true,
          heading: 'Heading', old_text: '# protected', new_text: 'changed', updates: { a: 'b' } }, context());
        expect(response.isError).toBe(true);
        expect(response.content[0].text).toContain('Edit it directly');
      }
      expect(await fs.readFile(policyFile(), 'utf8')).toBe('# protected');
    });

  it('rejects moves of the ignore file, overwrites, and aliases before changing any files', async () => {
    await write(IGNORE_FILE_NAME, '# protected'); await write('note.md');
    await fs.symlink(policyFile(), path.join(vault, 'alias.md'));
    for (const [source_path, dest_path] of [[IGNORE_FILE_NAME, 'moved.md'], ['note.md', IGNORE_FILE_NAME],
      ['alias.md', 'moved.md'], ['note.md', 'alias.md']]) {
      const result = await dispatchMcpTool('obsidian_move_note', { source_path, dest_path, overwrite: true }, context());
      expect(result.isError).toBe(true);
    }
    expect(await fs.readFile(path.join(vault, 'note.md'), 'utf8')).toBe(text);
    expect(await fs.readFile(policyFile(), 'utf8')).toBe('# protected');
  });

  it('rejects every case variant of the ignore file name at the vault root', async () => {
    // Case-insensitive volumes (default macOS and Windows) would create the
    // policy file through these names, so no volume accepts them.
    for (const file_path of ['.OBSIDIAN-MCPIGNORE', '.Obsidian-McpIgnore']) {
      const created = await dispatchMcpTool('obsidian_create_note', { file_path, content: '/drafts/' }, context());
      expect(created.isError).toBe(true);
      expect(created.content[0].text).toContain('Edit it directly');
    }
    await write('note.md');
    const moved = await dispatchMcpTool('obsidian_move_note', { source_path: 'note.md', dest_path: '.OBSIDIAN-MCPIGNORE' }, context());
    expect(moved.isError).toBe(true);
    expect((await fs.readdir(vault)).sort()).toEqual(['note.md']);
    const nested = await dispatchMcpTool('obsidian_create_note', { file_path: 'sub/.OBSIDIAN-MCPIGNORE', content: 'x' }, context());
    expect(nested.isError).not.toBe(true);
  });

  it('resolves the stored spelling of existing path components on a case-insensitive volume', async () => {
    // A fake case-insensitive tree. Each entry's identity is its stored path.
    const tree: Record<string, string[]> = { '': ['drafts', 'Notes'], 'drafts': ['Secret.md'], 'Notes': [] };
    const stored = (relative: string) => {
      let current = '';
      for (const segment of relative.split('/').filter(Boolean)) {
        const entry = tree[current]?.find(name => name.toLowerCase() === segment.toLowerCase());
        if (!entry) return null;
        current = current ? `${current}/${entry}` : entry;
      }
      return current;
    };
    const root = '/vault';
    const fileSystem = {
      readdir: async (directory: string) => tree[stored(path.relative(root, directory)) ?? ''] ?? [],
      lstat: async (file: string) => {
        const identity = stored(path.relative(root, file));
        if (identity === null) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return { dev: 1n, ino: BigInt(Object.keys(tree).indexOf(identity) + 1000 + identity.length) };
      },
    };
    expect(await resolveStoredNotePath(root, 'DRAFTS/secret.md', fileSystem)).toBe('drafts/Secret.md');
    expect(await resolveStoredNotePath(root, 'notes/new.md', fileSystem)).toBe('Notes/new.md');
    expect(await resolveStoredNotePath(root, 'missing/Note.md', fileSystem)).toBe('missing/Note.md');
    expect(await resolveStoredNotePath(root, 'drafts/Secret.md', fileSystem)).toBe('drafts/Secret.md');
  });

  it('keeps the addressed spelling of symlinks and of distinct entries', async () => {
    await write('drafts/target.md'); await write('Drafts/target.md');
    // A case-insensitive volume stores one drafts directory, so Drafts resolves to it.
    const distinctEntries = (await fs.readdir(vault)).filter(name => name.toLowerCase() === 'drafts').length === 2;
    await fs.symlink(path.join(vault, 'drafts'), path.join(vault, 'alias'));
    expect(await resolveStoredNotePath(vault, 'alias/target.md')).toBe('alias/target.md');
    expect(await resolveStoredNotePath(vault, 'Drafts/target.md')).toBe(distinctEntries ? 'Drafts/target.md' : 'drafts/target.md');
    expect(await resolveStoredNotePath(vault, 'drafts/new.md')).toBe('drafts/new.md');
  });

  it('matches symlinks by the addressed path and keeps independent vault rules isolated', async () => {
    await write('drafts/target.md');
    await write(IGNORE_FILE_NAME, '/drafts/');
    await fs.symlink(path.join(vault, 'drafts'), path.join(vault, 'alias'));
    await scan();
    expect((await rows()).map(row => row.path)).toEqual(['alias/target.md']);
    const otherVault = path.join(tmp, 'other'); await fs.mkdir(otherVault);
    await fs.writeFile(path.join(otherVault, 'note.md'), text);
    await indexer.indexVault(otherVault, false, tmp, 'other');
    expect((await indexer.search('Policy', otherVault, 5, tmp, 'other')).map(row => row.path)).toEqual(['note.md']);
    expect((await query()).map(row => row.path)).toEqual(['alias/target.md']);
  });

  it('upgrades legacy metadata with one reconciliation and reuses unchanged embeddings', async () => {
    await write('note.md'); await scan();
    const legacy = await metadata(); delete legacy.metadataVersion; delete legacy.rulesFingerprint; delete legacy.policyReconciled;
    await fs.writeFile(metadataPath(), JSON.stringify(legacy));
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    await expect(prepare()).rejects.toThrow('obsidian_rag_index');
    vi.clearAllMocks();
    expect(await scan()).toMatchObject({ success: true, chunks: 0 });
    expect(vi.mocked(Embedder.getInstance).mock.results.flatMap(r => r.value?.embedBatch?.mock?.calls ?? [])).toEqual([]);
    expect((await query()).length).toBe(1);
  });

  it('keeps queries available and skips unchanged notes across repeated unreadable-file scans', async () => {
    for (const name of ['a.md', 'b.md', 'unreadable.md']) await write(name);
    await scan();
    const db = await lancedb.connect(path.join(store, 'lancedb'));
    const table = await db.openTable('notes');
    const optimize = vi.spyOn(Object.getPrototypeOf(table), 'optimize'); table.close(); db.close();
    await fs.chmod(path.join(vault, 'unreadable.md'), 0);
    vi.clearAllMocks();
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await scan()).toMatchObject({ success: false });
      const embeddingCalls = vi.mocked(Embedder.getInstance).mock.results.flatMap(r => r.value?.embedBatch?.mock?.calls ?? []);
      expect(embeddingCalls).toEqual([]);
      const response = await dispatchMcpTool('obsidian_rag_query', { query: 'Policyuniquemarker' }, context());
      expect(response.isError).not.toBe(true);
      expect(response.content[0].text).toContain('Index may be stale');
    }
    expect(optimize).not.toHaveBeenCalled();
    await fs.chmod(path.join(vault, 'unreadable.md'), 0o600);
    expect(await scan()).toMatchObject({ success: true, chunks: 0 });
    expect(await indexer.checkIndexStaleness(vault, tmp, 'policy')).toEqual({ stale: false });
    expect(vi.mocked(Embedder.getInstance).mock.results.flatMap(r => r.value?.embedBatch?.mock?.calls ?? [])).toEqual([]);
  });

  it.each(['single-note update', 'move'])(
    'recovers only the affected paths after a failed %s row write', async operation => {
      for (const name of ['note.md', 'other.md', 'third.md']) await write(name);
      await scan();
      const db = await lancedb.connect(path.join(store, 'lancedb'));
      const table = await db.openTable('notes');
      const add = vi.spyOn(Object.getPrototypeOf(table), 'add').mockRejectedValueOnce(new Error('Write failed'));
      table.close(); db.close();
      if (operation === 'move') await fs.rename(path.join(vault, 'note.md'), path.join(vault, 'moved.md'));
      else await write('note.md', text + ' Changed.');
      const result = operation === 'move'
        ? await indexer.moveFile(vault, 'note.md', 'moved.md', tmp, 'policy')
        : await indexer.indexFile(vault, 'note.md', tmp, 'policy');
      expect(result.success).toBe(false);
      expect(await metadata()).toMatchObject({ policyReconciled: true,
        pendingPaths: operation === 'move' ? ['moved.md', 'note.md'] : ['note.md'] });
      expect((await query()).map(row => row.path).sort()).toEqual(['other.md', 'third.md']);
      expect(await indexer.checkIndexStaleness(vault, tmp, 'policy')).toMatchObject({ stale: true });
      if (operation === 'single-note update') await write('note.md');
      add.mockRestore(); vi.clearAllMocks();
      expect(await scan()).toMatchObject({ success: true, chunks: 1 });
      expect(await metadata()).toMatchObject({ pendingPaths: [], failedPaths: [] });
      expect((await query()).length).toBe(3);
    });

  it('keeps completed batches checkpointed when a later batch fails', async () => {
    for (let i = 0; i < 6; i++) await write(`${i}.md`);
    await scan();
    for (let i = 0; i < 6; i++) await write(`${i}.md`, text + ' Changed.');
    vi.stubEnv('OBSIDIAN_EMBED_BATCH_SIZE', '1');
    const db = await lancedb.connect(path.join(store, 'lancedb')); const table = await db.openTable('notes');
    const prototype = Object.getPrototypeOf(table); const originalAdd = prototype.add;
    const add = vi.spyOn(prototype, 'add').mockImplementationOnce(function(this: any, ...args: any[]) {
      return originalAdd.apply(this, args);
    }).mockRejectedValueOnce(new Error('Later batch failed'));
    table.close(); db.close();
    await expect(scan()).rejects.toThrow('Later batch failed');
    const state = await metadata();
    expect(state.policyReconciled).toBe(true);
    expect(state.pendingPaths).toHaveLength(1);
    expect((await query()).length).toBe(5);
    await write(state.pendingPaths[0]);
    add.mockRestore(); vi.clearAllMocks();
    expect(await scan()).toMatchObject({ success: true, chunks: 1 });
    const inputs = vi.mocked(Embedder.getInstance).mock.results.flatMap(r =>
      (r.value?.embedBatch?.mock?.calls ?? []).flatMap((args: [string[]]) => args[0]));
    expect(inputs).toHaveLength(1);
    expect((await query()).length).toBe(6);
  });

  it('recovers an interrupted missing-table rebuild when old file hashes survive', async () => {
    for (const name of ['a.md', 'b.md', 'c.md']) await write(name);
    await scan();
    const hashesPath = path.join(store, 'file-hashes.json');
    const oldHashes = await fs.readFile(hashesPath, 'utf8');
    await indexer.reset();
    await fs.rm(path.join(store, 'lancedb'), { recursive: true });

    const assertUnchanged = NotePolicy.prototype.assertUnchanged;
    let checks = 0;
    const interrupted = vi.spyOn(NotePolicy.prototype, 'assertUnchanged').mockImplementation(async function(this: NotePolicy, vaultPath: string) {
      await assertUnchanged.call(this, vaultPath);
      if (++checks === 2) throw new Error('Rebuild interrupted after reading notes');
    });
    await expect(scan()).rejects.toThrow('Rebuild interrupted after reading notes');
    expect(await rows()).toHaveLength(0);
    expect(await fs.readFile(hashesPath, 'utf8')).toBe(oldHashes);
    interrupted.mockRestore();
    const freshness = await indexer.checkIndexStaleness(vault, tmp, 'policy');
    await indexer.reset();
    vi.clearAllMocks();

    expect(await scan()).toMatchObject({ success: true, chunks: 3 });
    expect(freshness.stale).toBe(true);
    expect((await rows()).map(row => row.path).sort()).toEqual(['a.md', 'b.md', 'c.md']);
    expect((await query()).length).toBe(3);
    expect(await indexer.checkIndexStaleness(vault, tmp, 'policy')).toEqual({ stale: false });
    const inputs = vi.mocked(Embedder.getInstance).mock.results.flatMap(r =>
      (r.value?.embedBatch?.mock?.calls ?? []).flatMap((args: [string[]]) => args[0]));
    expect(inputs).toHaveLength(3);
  });

  it('blocks an unfinished eligibility sweep and retries it without re-embedding unaffected notes', async () => {
    await write('note.md'); await write('drafts/ignored.md'); await scan();
    await write(IGNORE_FILE_NAME, '/drafts/');
    const db = await lancedb.connect(path.join(store, 'lancedb')); const table = await db.openTable('notes');
    const remove = vi.spyOn(Object.getPrototypeOf(table), 'delete').mockRejectedValueOnce(new Error('Sweep interrupted'));
    table.close(); db.close();
    await expect(scan()).rejects.toThrow('Sweep interrupted');
    expect(await metadata()).toMatchObject({ policyReconciled: false, pendingPaths: ['drafts/ignored.md'] });
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    remove.mockRestore(); vi.clearAllMocks();
    expect(await scan()).toMatchObject({ success: true, chunks: 0 });
    expect(vi.mocked(Embedder.getInstance).mock.results.flatMap(r => r.value?.embedBatch?.mock?.calls ?? [])).toEqual([]);
    expect((await query()).map(row => row.path)).toEqual(['note.md']);
    expect(await metadata()).toMatchObject({ policyReconciled: true, pendingPaths: [], failedPaths: [] });
  });

  it.each(['legacy metadata', 'nonexcluding rules'])(
    'reuses unaffected embeddings after an MCP edit with %s', async scenario => {
      for (const name of ['a.md', 'b.md', 'c.md']) await write(name);
      await scan();
      if (scenario === 'legacy metadata') {
        const legacy = await metadata();
        delete legacy.metadataVersion; delete legacy.rulesFingerprint; delete legacy.policyReconciled;
        await fs.writeFile(metadataPath(), JSON.stringify(legacy));
      } else await write(IGNORE_FILE_NAME, '/no-matching-folder/');
      vi.clearAllMocks();
      await dispatchMcpTool('obsidian_append_note', { file_path: 'a.md', content: 'An MCP edit.' }, context());
      expect(await scan()).toMatchObject({ success: true, chunks: 0 });
      const embeddingInputs = vi.mocked(Embedder.getInstance).mock.results.flatMap(r =>
        (r.value?.embedBatch?.mock?.calls ?? []).flatMap((args: [string[]]) => args[0]));
      expect(embeddingInputs).toHaveLength(1);
      expect((await query()).length).toBe(3);
    });

  it('rejects changed rules but preserves the completed policy sweep for the captured rules', async () => {
    await write('note.md'); await scan();
    await write('note.md', text + ' changed');
    vi.mocked(Embedder.getInstance).mockImplementationOnce(() => ({
      embedBatch: async (texts: string[]) => { await write(IGNORE_FILE_NAME, '/drafts/'); return texts.map(() => Array(384).fill(0.1)); },
    }) as any);
    await expect(scan()).rejects.toThrow('changed during');
    expect((await metadata()).policyReconciled).toBe(true);
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    await write(IGNORE_FILE_NAME, '');
    expect((await query()).length).toBe(1);
    await scan();
    expect((await query()).length).toBe(1);
  });

  it('rejects query results if rules change during embedding', async () => {
    await write('note.md'); await scan();
    vi.mocked(Embedder.getInstance).mockImplementationOnce(() => ({
      embed: async () => { await write(IGNORE_FILE_NAME, '/drafts/'); return Array(384).fill(0.1); },
    }) as any);
    await expect(query()).rejects.toThrow('changed during');
  });

  it('discards discovery results if rules change while note contents are read', async () => {
    await write('note.md');
    const assertUnchanged = NotePolicy.prototype.assertUnchanged;
    vi.spyOn(NotePolicy.prototype, 'assertUnchanged').mockImplementationOnce(async function(this: NotePolicy, vaultPath: string) {
      await write(IGNORE_FILE_NAME, '/drafts/');
      return assertUnchanged.call(this, vaultPath);
    });
    const result = await dispatchMcpTool('obsidian_search_notes', { query: 'Policyuniquemarker' }, context());
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('changed during');
    expect(result.content[0].text).not.toContain(text);
  });

  it('completes the policy sweep even when a note fails to embed', async () => {
    await write('note.md'); await write('drafts/excluded.md'); await scan();
    await write(IGNORE_FILE_NAME, '/drafts/');
    await write('new.md');
    vi.mocked(Embedder.getInstance).mockImplementationOnce(() => ({
      embedBatch: async () => { throw new Error('Embedding failed'); },
      embed: async () => { throw new Error('Embedding failed'); },
    }) as any);
    expect(await scan()).toMatchObject({ success: false });
    expect((await metadata()).policyReconciled).toBe(true);
    const response = await dispatchMcpTool('obsidian_rag_query', { query: 'Policyuniquemarker' }, context());
    expect(response.isError).not.toBe(true);
    expect(response.content[0].text).toContain('Index may be stale');
    expect(response.content[0].text).not.toContain('drafts/excluded.md');
    await expect(prepare()).rejects.toThrow('stale');
    await write(IGNORE_FILE_NAME, '');
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    await scan();
    expect((await query()).map(row => row.path).sort()).toEqual(['drafts/excluded.md', 'new.md', 'note.md']);
  });

  it('blocks a rule mismatch during final metadata publication without discarding a completed sweep', async () => {
    await write('note.md'); await scan();
    const later = new Date(Date.now() + 10000);
    await fs.utimes(path.join(vault, 'note.md'), later, later);
    const cli = path.resolve('dist/index.js');
    await expect(promisify(execFile)(process.execPath, ['-e', `
      const fs = require('node:fs/promises');
      const rename = fs.rename;
      let changed = false;
      fs.rename = async (from, to) => {
        await rename(from, to);
        if (!changed && String(to).endsWith('index-metadata.json') && JSON.parse(await fs.readFile(to, 'utf8')).policyReconciled === true) {
          changed = true;
          await fs.writeFile(${JSON.stringify(policyFile())}, '/drafts/');
        }
      };
      process.argv = [process.execPath, ${JSON.stringify(cli)}, 'obsidian_rag_index'];
      require(${JSON.stringify(cli)}).main();
    `], { env: env() })).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('changed during') });
    expect((await metadata()).policyReconciled).toBe(true);
    await expect(query()).rejects.toThrow('obsidian_rag_index');
    await write(IGNORE_FILE_NAME, '');
    expect((await query()).length).toBe(1);
  });

  it('exports fingerprinted snapshots, validates staged text, and reuses equivalent rules', async () => {
    await write('note.md'); await write(IGNORE_FILE_NAME, '/drafts/'); await scan();
    const first = await prepare('# staged\r\n/drafts/\r\n');
    expect(first.rulesFingerprint).toBe((await metadata()).rulesFingerprint);
    const manifest = JSON.parse(await fs.readFile(path.join(first.snapshotPath, 'snapshot.json'), 'utf8'));
    expect(manifest).toMatchObject({ policyVersion: 4, rulesFingerprint: first.rulesFingerprint });
    await expect(prepare('')).rejects.toThrow('Supplied ignore rules');
    await write(IGNORE_FILE_NAME, '# edited comments\n/drafts/\n');
    expect(await prepare()).toMatchObject({ sourceFingerprint: first.sourceFingerprint, reused: true });
    await write(IGNORE_FILE_NAME, '/other/');
    await expect(prepare()).rejects.toThrow('obsidian_rag_index');
    await scan();
    expect((await prepare()).sourceFingerprint).not.toBe(first.sourceFingerprint);
  });

  it('checks every snapshot row against policy even when the recorded hashes look valid', async () => {
    await write('note.md'); await write(IGNORE_FILE_NAME, '/drafts/'); await scan();
    const db = await lancedb.connect(path.join(store, 'lancedb'));
    const table = await db.openTable('notes');
    await table.update({ where: "path = 'note.md'", values: { path: 'drafts/leaked.md' } });
    table.close(); db.close();
    await expect(prepare()).rejects.toThrow('excluded path');
    await scan();
    expect((await rows()).some(row => row.path === 'drafts/leaked.md')).toBe(false);
  });

  it('refuses snapshots if rules change during maintenance and never publishes incomplete output', async () => {
    await write('note.md'); await scan();
    const db = await lancedb.connect(path.join(store, 'lancedb')); const table = await db.openTable('notes');
    const prototype = Object.getPrototypeOf(table); table.close(); db.close();
    const optimize = prototype.optimize;
    vi.spyOn(prototype, 'optimize').mockImplementationOnce(async function(this: any, ...args: any[]) {
      await write(IGNORE_FILE_NAME, '/drafts/');
      return optimize.apply(this, args);
    });
    await expect(prepare()).rejects.toThrow('changed during');
    expect(await fs.readdir(path.join(store, 'snapshots'))).toEqual([]);
  });

  it('returns real CLI errors before loading embeddings for mismatched query and staged export rules', async () => {
    await write('note.md'); await scan();
    const cli = path.resolve('dist/index.js');
    await expect(promisify(execFile)(process.execPath, [cli, 'obsidian_prepare_index_snapshot', '--rules_text', '/drafts/'], { env: env() }))
      .rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('Supplied ignore rules') });
    await write(IGNORE_FILE_NAME, '/drafts/');
    await expect(promisify(execFile)(process.execPath, [cli, 'obsidian_rag_query', '--query', 'Policy'], { env: env() }))
      .rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('obsidian_rag_index') });
  });

  it.each([
    { folder: '.', rules: null },
    { folder: 'workspace/vaults/personal', rules: null },
    { folder: 'workspace/vaults/personal', rules: '--drafts/\nnotes=archive.md\n' },
  ])('runs the documented staged-rule hook from $folder with rules $rules', async ({ folder, rules }) => {
    const run = promisify(execFile);
    await run('git', ['init', '--quiet', tmp]);
    vault = path.join(tmp, folder);
    await fs.mkdir(vault, { recursive: true });
    if (folder !== '.') {
      await fs.writeFile(path.join(tmp, IGNORE_FILE_NAME), '/repository-root-only/');
      await run('git', ['-C', tmp, 'add', '--', IGNORE_FILE_NAME]);
    }
    if (rules !== null) {
      await write(IGNORE_FILE_NAME, rules);
      await run('git', ['-C', vault, 'add', '--', IGNORE_FILE_NAME]);
    }
    await write('note.md'); await scan();
    const readme = await fs.readFile(path.resolve('README.md'), 'utf8');
    const example = readme.slice(readme.indexOf('The optional `rules_text`')).match(/```sh\n([\s\S]*?)```/)?.[1];
    expect(example).toBeTruthy();
    const script = example!.replace('/absolute/path/to/obsidian-vault-mcp/dist/index.js', '"$OBSIDIAN_TEST_CLI"');
    const options = { cwd: vault, env: { ...env(), OBSIDIAN_TEST_CLI: path.resolve('dist/index.js') } };
    const result = await run('sh', ['-c', script], options);
    expect(JSON.parse(result.stdout)).toMatchObject({ success: true, rulesFingerprint: new NotePolicy(rules ?? '').fingerprint });
    if (rules !== null) {
      // The index now matches the working-tree rules, so only a hook that
      // checks the staged rules still fails.
      await write(IGNORE_FILE_NAME, '/unstaged-only/\n');
      await scan();
      await expect(run('sh', ['-c', script], options)).rejects.toMatchObject({ code: 1 });
    }
    // A broken Git index must fail rather than being treated as an absent file.
    await fs.writeFile(path.join(tmp, '.git', 'index'), 'invalid Git index');
    await expect(run('sh', ['-c', script], options)).rejects.toMatchObject({ code: 1 });
  });

  it('recovers only an interrupted write path after a real indexing process is killed', async () => {
    for (const name of ['note.md', 'other.md', 'third.md']) await write(name);
    await scan();
    await write('note.md', text + ' An external edit.');
    const cli = path.resolve('dist/index.js');
    // Kill after the real delete. The old file hash still exists, so restoring
    // the old content makes recovery depend on the persisted path journal.
    const child = spawn(process.execPath, ['-e', `
      const lance = require(${JSON.stringify(require.resolve('@lancedb/lancedb'))});
      (async () => {
        const db = await lance.connect(${JSON.stringify(path.join(store, 'lancedb'))});
        const table = await db.openTable('notes');
        const prototype = Object.getPrototypeOf(table);
        const remove = prototype.delete;
        prototype.delete = async function(...args) {
          await remove.apply(this, args);
          process.send('deleted'); setInterval(() => {}, 1000); await new Promise(() => {});
        };
        process.argv = [process.execPath, ${JSON.stringify(cli)}, 'obsidian_rag_index'];
        await require(${JSON.stringify(cli)}).main();
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `], { env: env(), stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    const exited = once(child, 'exit');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      expect(await Promise.race([once(child, 'message').then(([msg]) => msg),
        exited.then(() => { throw new Error('Index process exited before deleting rows'); }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Index pause timed out')), 5000); }),
      ])).toBe('deleted');
    } finally { clearTimeout(timer); child.kill('SIGKILL'); await exited; }
    expect(await metadata()).toMatchObject({ policyReconciled: true, pendingPaths: ['note.md'] });
    await write('note.md');
    const response = await dispatchMcpTool('obsidian_rag_query', { query: 'Policyuniquemarker' }, context());
    expect(response.isError).not.toBe(true);
    expect(response.content[0].text).toContain('Index may be stale');
    await expect(prepare()).rejects.toThrow('stale');
    vi.clearAllMocks();
    expect(await scan()).toMatchObject({ success: true, chunks: 1 });
    const inputs = vi.mocked(Embedder.getInstance).mock.results.flatMap(r =>
      (r.value?.embedBatch?.mock?.calls ?? []).flatMap((args: [string[]]) => args[0]));
    expect(inputs).toHaveLength(1);
    expect((await query()).length).toBe(3);
    expect(await metadata()).toMatchObject({ pendingPaths: [], failedPaths: [] });
  });
});
