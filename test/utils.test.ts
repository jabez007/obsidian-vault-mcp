import { afterEach, describe, it, expect, vi } from 'vitest';
import * as path from 'path';
import matter from 'gray-matter';
import {
  extractWikilinks,
  findSectionRange,
  replaceSection,
  insertAtHeading,
  getSafeFilePath,
  listNotesPattern,
  replaceInNote,
  stripHeadingFromLink,
  applyFrontmatterUpdate,
  splitMarkdownByHeadingBreadcrumbs,
} from '../src/utils';

describe('extractWikilinks', () => {
  it('extracts simple wikilinks', () => {
    expect(extractWikilinks('See [[Note]].')).toEqual(['Note']);
  });

  it('extracts aliased wikilinks', () => {
    expect(extractWikilinks('See [[Note|display text]].')).toEqual(['Note']);
  });

  it('extracts multiple links', () => {
    const content = '[[A]] and [[B]] and [[C]]';
    expect(extractWikilinks(content)).toEqual(['A', 'B', 'C']);
  });

  it('deduplicates links', () => {
    const content = '[[A]] then [[A]] again';
    expect(extractWikilinks(content)).toEqual(['A']);
  });

  it('returns empty array when no links', () => {
    expect(extractWikilinks('No links here.')).toEqual([]);
  });

  it('handles links with paths', () => {
    expect(extractWikilinks('[[folder/Note]]')).toEqual(['folder/Note']);
  });

  it('handles links with heading anchors', () => {
    expect(extractWikilinks('[[Note#Section]]')).toEqual(['Note#Section']);
  });

  it.each([
    ['a fenced code block', '```bash\nif [[ -z "$password" ]]; then\n```\n\n[[Real]]'],
    ['a tilde fence', '~~~mermaid\nB[[Broker Adapter]]\n~~~\n\n[[Real]]'],
    ['a code block in a list item', '- ```bash\n  [[ -f x ]]\n  ```\n- [[Real]]'],
    ['a code block in a quote', '> ```\n> [[ -f x ]]\n> ```\n\n[[Real]]'],
    ['an indented code block', 'Run:\n\n    [[ -f x ]]\n\n[[Real]]'],
    ['a code block that is never closed', '[[Real]]\n\n```\n[[ -f x ]]\n'],
    ['a code block with Windows line endings', '```\r\n[[ -f x ]]\r\n```\r\n\r\n[[Real]]'],
    ['a code span', 'Use `[[ -f x ]]` or [[Real]].'],
    ['a code span with backticks in it', 'Use `` a ` [[ -f x ]] `` or [[Real]].'],
    ['a code span with an HTML comment in it', 'Use `<!-- [[ -f x ]] -->` or [[Real]].'],
    ['a pre element', '<pre><code>\n[[ -f x ]]\n\n[[ -f y ]]\n</code></pre>\n\n[[Real]]'],
    ['a code span over two lines', 'Use `a\n[[ -f x ]]` or [[Real]].'],
  ])('skips %s', (_name, content) => {
    expect(extractWikilinks(content)).toEqual(['Real']);
  });

  it.each([
    ['frontmatter', '---\nup: "[[Real]]"\n---\nText'],
    ['a footnote that is only a link', 'Text[^1]\n\n[^1]: [[Real]]'],
    ['a heading', '## [[Real]]'],
    ['a table', '| a | b |\n| - | - |\n| 1 | [[Real]] |'],
    ['a table, with an alias', '| a |\n| - |\n| [[Real\\|alias]] |'],
    ['a table, with an image size', '| a |\n| - |\n| ![[Real\\|100]] |'],
    ['a nested list', '- a\n    - b\n        - [[Real]]'],
    ['a callout', '> [!note]\n> [[Real]]'],
    ['an HTML block', '<details>\n[[Real]]\n</details>'],
    ['a comment', '%% [[Real]] %%'],
    ['an embed', '![[Real]]'],
    ['text after a backtick that is never closed', 'A ` and [[Real]]'],
    ['text between escaped backticks', 'A \\`[[Real]]\\`'],
    ['text between backticks in separate paragraphs', 'A ` b\n\n[[Real]]\n\nc ` d'],
    ['text after a URL with a backtick', '[x](https://example.com/`) [[Real]] `code`'],
    ['text after an HTML attribute with a backtick', 'a <span title="`">[[Real]]</span> `code`'],
    ['the text of a Markdown link', '[see [[Real]]](https://example.com)'],
    ['front of parentheses', '[[Real]](text)'],
    ['an HTML comment in a line', 'a <!-- [[Real]] --> b'],
    ['an HTML comment', '<!--\n[[Real]]\n-->'],
    ['a list 200 levels deep', Array.from({ length: 200 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n') + ' [[Real]]'],
    ['text after a list 200 levels deep', Array.from({ length: 200 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n') + '\n\n[[Real]]'],
    ['text after a link that is never closed', 'A [[ b and [[Real]]'],
  ])('finds a link in %s', (_name, content) => {
    expect(extractWikilinks(content)).toEqual(['Real']);
  });

  it.each([
    ['links that are never closed', '[[a|'.repeat(2000)],
    ['many paragraphs', 'Some text with `code` here.\n\n'.repeat(35_000)],
  ])('reads %s in under two seconds', (_name, content) => {
    const start = performance.now();
    expect(extractWikilinks(content)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('replaceSection', () => {
  it('replaces body between heading and next same-level heading', () => {
    const content = '## Status\n\nOld body\n\n## Notes\n\nKeep this';
    const range = findSectionRange(content, 'Status')!;
    const result = replaceSection(content, range, 'New body');
    expect(result).toContain('New body');
    expect(result).not.toContain('Old body');
    expect(result).toContain('## Notes');
    expect(result).toContain('Keep this');
  });

  it('replaces section that extends to EOF', () => {
    const content = '## Only\n\nOld content';
    const range = findSectionRange(content, 'Only')!;
    const result = replaceSection(content, range, 'Replaced');
    expect(result).toContain('## Only');
    expect(result).toContain('Replaced');
    expect(result).not.toContain('Old content');
  });
});

describe('splitMarkdownByHeadingBreadcrumbs', () => {
  it('annotates paragraph blocks with active heading breadcrumbs', () => {
    const blocks = splitMarkdownByHeadingBreadcrumbs([
      'Preface paragraph.',
      '',
      '# Project',
      '',
      'Top-level project paragraph.',
      '',
      '## Risks',
      '',
      'Risk paragraph.',
      '',
      '### Detail',
      '',
      'Detail paragraph.',
      '',
      '## Mitigations',
      '',
      'Mitigation paragraph.',
    ].join('\n'));

    expect(blocks).toEqual([
      { text: 'Preface paragraph.', headingPath: '' },
      { text: 'Top-level project paragraph.', headingPath: 'Project' },
      { text: 'Risk paragraph.', headingPath: 'Project > Risks' },
      { text: 'Detail paragraph.', headingPath: 'Project > Risks > Detail' },
      { text: 'Mitigation paragraph.', headingPath: 'Project > Mitigations' },
    ]);
  });

  it('treats fenced code block contents as content, not headings or breaks', () => {
    const blocks = splitMarkdownByHeadingBreadcrumbs([
      '# Setup',
      '',
      '```bash',
      '# install deps',
      '',
      'npm ci',
      '```',
      '',
      'After the fence.',
    ].join('\n'));

    expect(blocks).toEqual([
      { text: '```bash\n# install deps\n\nnpm ci\n```', headingPath: 'Setup' },
      { text: 'After the fence.', headingPath: 'Setup' },
    ]);
  });

  it.each([
    ['a code block in a list item', '- ```bash\n  # comment\n\n  npm ci\n  ```'],
    ['a code block in a nested list item', '- a\n    - b\n\n        ```bash\n        # comment\n\n        npm ci\n        ```'],
    ['a code block that shows an opening fence', '````md\n```js\n# comment\n\nnpm ci\n```\n````'],
    ['a code block whose content looks like another opening fence', '```md\n```js\n# comment\n\nnpm ci\n```'],
    ['a line that starts with inline code', '```# comment``` is inline'],
    ['an HTML comment', '<!--\n# comment\n-->'],
  ])('keeps %s together and finds the next heading', (_name, block) => {
    for (const eol of ['\n', '\r\n']) {
      const blocks = splitMarkdownByHeadingBreadcrumbs(`# Setup\n\n${block}\n\n## Next\n\nText.\n`.replace(/\n/g, eol));
      expect(blocks.at(-1)).toEqual({ text: 'Text.', headingPath: 'Setup > Next' });
      expect(blocks.filter(({ text }) => text.includes('comment'))).toEqual([
        { text: expect.stringContaining(block.includes('npm ci') ? 'npm ci' : 'comment'), headingPath: 'Setup' },
      ]);
    }
  });

  it('reads a body that opens with a rule as text, not frontmatter', () => {
    expect(splitMarkdownByHeadingBreadcrumbs('---\n\n# One\n\nFirst.\n\n---\n\nSecond.')).toEqual([
      { text: '---', headingPath: '' },
      { text: 'First.', headingPath: 'One' },
      { text: '---', headingPath: 'One' },
      { text: 'Second.', headingPath: 'One' },
    ]);
  });
});

describe('insertAtHeading', () => {
  it('inserts at end of section', () => {
    const content = '## Log\n\nExisting\n\n## Other';
    const range = findSectionRange(content, 'Log');
    const result = insertAtHeading(content, 'Log', 'Added', 'end', range);
    expect(result).toContain('Existing');
    expect(result).toContain('Added');
    expect(result).toContain('## Other');
  });

  it('inserts at beginning of section', () => {
    const content = '## Log\n\nExisting\n\n## Other';
    const range = findSectionRange(content, 'Log');
    const result = insertAtHeading(content, 'Log', 'First', 'beginning', range);
    expect(result).toContain('First');
    expect(result).toContain('Existing');
    // "First" should appear before "Existing"
    expect(result.indexOf('First')).toBeLessThan(result.indexOf('Existing'));
  });

  it('creates new section when heading not found', () => {
    const content = '## Existing\n\nBody';
    const result = insertAtHeading(content, 'NewSection', 'New content', 'end', null);
    expect(result).toContain('## NewSection\nNew content');
    expect(result).toContain('## Existing');
  });

  it('handles section ending at EOF without trailing newline', () => {
    const content = '## Log\n\nEntry without trailing newline';
    const range = findSectionRange(content, 'Log');
    const result = insertAtHeading(content, 'Log', 'Appended', 'end', range);
    expect(result).toContain('Entry without trailing newline');
    expect(result).toContain('Appended');
    // Should have a newline separator before "Appended" since content doesn't end with one
    expect(result).toContain('\nAppended');
  });

  it('handles section at EOF with trailing newline', () => {
    const content = '## Log\n\nEntry with trailing newline\n';
    const range = findSectionRange(content, 'Log');
    const result = insertAtHeading(content, 'Log', 'Appended', 'end', range);
    expect(result).toContain('Entry with trailing newline');
    expect(result).toContain('Appended');
    // Should not double up newlines
    expect(result).not.toContain('\n\nAppended');
  });

  it('handles empty file content with missing heading', () => {
    const result = insertAtHeading('', 'Tasks', 'First task', 'end', null);
    expect(result).toContain('## Tasks\nFirst task');
  });
});

describe('getSafeFilePath', () => {
  const vault = '/home/user/vault';

  it('resolves a normal relative path', () => {
    const result = getSafeFilePath(vault, 'notes/hello.md');
    expect(result).toBe(path.resolve(vault, 'notes/hello.md'));
  });

  it('allows path equal to vault root', () => {
    const result = getSafeFilePath(vault, '.');
    expect(result).toBe(path.resolve(vault));
  });

  it('throws on ../ traversal', () => {
    expect(() => getSafeFilePath(vault, '../secret.md')).toThrow('Path traversal detected');
  });

  it('throws on deep traversal (../../etc/passwd)', () => {
    expect(() => getSafeFilePath(vault, '../../etc/passwd')).toThrow('Path traversal detected');
  });

  it('throws on absolute path outside vault', () => {
    expect(() => getSafeFilePath(vault, '/etc/passwd')).toThrow('Path traversal detected');
  });

  it('allows absolute path inside vault', () => {
    const inside = path.join(vault, 'notes', 'file.md');
    const result = getSafeFilePath(vault, inside);
    expect(result).toBe(inside);
  });

  it('ignores malformed OBSIDIAN_ALLOWED_VAULTS entries while checking the vault root', () => {
    const originalAllowedVaults = process.env.OBSIDIAN_ALLOWED_VAULTS;
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.OBSIDIAN_ALLOWED_VAULTS = ['relative-vault', vault].join(path.delimiter);

    try {
      const result = getSafeFilePath(vault, 'notes/hello.md');

      expect(result).toBe(path.resolve(vault, 'notes/hello.md'));
      expect(warnSpy).toHaveBeenCalledWith(
        'Ignoring non-absolute OBSIDIAN_ALLOWED_VAULTS entry: relative-vault',
      );
    } finally {
      warnSpy.mockRestore();
      if (originalAllowedVaults === undefined) {
        delete process.env.OBSIDIAN_ALLOWED_VAULTS;
      } else {
        process.env.OBSIDIAN_ALLOWED_VAULTS = originalAllowedVaults;
      }
    }
  });
});

describe('listNotesPattern', () => {
  it('uses full-vault recursion by default', () => {
    expect(listNotesPattern()).toBe('**/*.md');
  });

  it('uses recursive subfolder glob when subfolder is provided', () => {
    expect(listNotesPattern('projects/app')).toBe(path.join('projects/app', '**', '*.md'));
  });
});

describe('replaceInNote', () => {
  it('replaces only the first matching occurrence', () => {
    const result = replaceInNote('alpha beta alpha', 'alpha', 'gamma');
    expect(result).toBe('gamma beta alpha');
  });

  it('throws when target text is missing', () => {
    expect(() => replaceInNote('alpha beta', 'delta', 'gamma')).toThrow('Text not found');
  });
});

describe('stripHeadingFromLink', () => {
  it('removes heading fragments', () => {
    expect(stripHeadingFromLink('Note#Section')).toBe('Note');
  });

  it('returns unchanged link when no heading fragment exists', () => {
    expect(stripHeadingFromLink('Note')).toBe('Note');
  });
});

describe('applyFrontmatterUpdate', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies a single parsed JSON value', () => {
    const updated = applyFrontmatterUpdate('---\ntags: []\n---\nBody\n', { key: 'done', value: 'true' });
    const parsed = matter(updated);
    expect(parsed.data.done).toBe(true);
    expect(parsed.data.tags).toEqual([]);
  });

  it('applies batch updates', () => {
    const updated = applyFrontmatterUpdate('---\nstatus: todo\n---\nBody\n', {
      updates: { status: 'done', priority: 2 },
    });
    const parsed = matter(updated);
    expect(parsed.data.status).toBe('done');
    expect(parsed.data.priority).toBe(2);
  });

  it('ignores prototype pollution keys during batch updates', () => {
    const updated = applyFrontmatterUpdate('---\nstatus: todo\n---\nBody\n', {
      updates: { ['__proto__']: { polluted: true }, constructor: 'bad', prototype: 'bad', status: 'done' },
    });
    const parsed = matter(updated);
    expect(parsed.data.status).toBe('done');
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(parsed.data).not.toHaveProperty('constructor');
    expect(parsed.data).not.toHaveProperty('prototype');
  });

  it.each(['text', '{"polluted": true}'])('refuses a single update to the __proto__ key with value %s', (value) => {
    expect(() => applyFrontmatterUpdate('---\nstatus: todo\n---\nBody\n', { key: '__proto__', value }))
      .toThrow('Frontmatter key "__proto__" is not allowed');
  });

  describe('leaves the rest of the note as written', () => {
    const lines = [
      'entities: [Odoo, Model Context Protocol]',
      'communities: []',
      'aliases:',
      '- "MCP authority"',
      '# reviewed monthly',
      "title:   'Quoted: title'  # keep",
      'status: distilled # manual',
      'date: 2026-11-10',
      `summary: ${'long line '.repeat(15)}end`,
    ];
    const note = (block: string[], eol = '\n', body = '\nBody without a final newline') =>
      ['---', ...block, '---'].join(eol) + eol + body;
    const replaced = (from: string, ...to: string[]) => lines.flatMap(line => line === from ? to : [line]);

    it.each([['LF', '\n'], ['CRLF', '\r\n']])('when a key changes in a note with %s line endings', (_name, eol) => {
      const updated = applyFrontmatterUpdate(note(lines, eol), { key: 'communities', value: '["Agent Authority"]' });
      expect(updated).toBe(note(replaced('communities: []', 'communities:', '  - Agent Authority'), eol));
    });

    it('when a key with a comment changes', () => {
      const updated = applyFrontmatterUpdate(note(lines), { key: 'status', value: 'done' });
      expect(updated).toBe(note(replaced('status: distilled # manual', 'status: done # manual')));
    });

    it.each([['LF', '\n'], ['CRLF', '\r\n']])('when a key is added to a note with %s line endings', (_name, eol) => {
      const updated = applyFrontmatterUpdate(note(lines, eol), { key: 'priority', value: '2' });
      expect(updated).toBe(note([...lines, 'priority: 2'], eol));
    });

    it('when a batch changes, adds, and repeats keys', () => {
      const updated = applyFrontmatterUpdate(note(lines), {
        updates: { status: 'done', entities: ['Odoo', 'Model Context Protocol'], priority: 2 },
      });
      expect(updated).toBe(note([...replaced('status: distilled # manual', 'status: done # manual'), 'priority: 2']));
    });

    it.each([
      ['a list', ['tags:', '- a', '- b']],
      ['a text block', ['tags: |', '  first', '  second']],
      ['no value', ['tags:']],
    ])('when the old value is %s', (_kind, old) => {
      const updated = applyFrontmatterUpdate(note([...old, 'date: 2026-11-10']), { key: 'tags', value: 'x' });
      expect(updated).toBe(note(['tags: x', 'date: 2026-11-10']));
    });

    it('when a date is set', () => {
      const updated = applyFrontmatterUpdate(note(lines), { key: 'date', value: '2026-11-11' });
      expect(updated).toBe(note(replaced('date: 2026-11-10', 'date: 2026-11-11')));
    });

    it('when dates are set inside a list and an object', () => {
      const updated = applyFrontmatterUpdate(note(lines), { updates: { seen: ['2026-11-11'], due: { by: '2026-11-12T10:00:00Z' } } });
      expect(updated).toBe(note([...lines, 'seen:', '  - 2026-11-11', 'due:', '  by: 2026-11-12T10:00:00Z']));
    });

    // Comparing every path through these aliases would double the time at each level.
    it('when another key has nested aliases', () => {
      const levels = Array.from({ length: 40 }, (_, index) => `v${index + 1}: &v${index + 1} [*v${index}, *v${index}]`);
      const block = ['v0: &v0 [a, b]', ...levels];
      const updated = applyFrontmatterUpdate(note(['status: todo', ...block]), { key: 'status', value: 'done' });
      expect(updated).toBe(note(['status: done', ...block]));
    });

    it.each([
      ['a long line ending in a space', `${'long line '.repeat(15)}end `],
      ['lines ending in a space', 'first \nsecond '],
      ['lines ending in blank lines', 'first\nsecond\n\n'],
    ])('when the new value is %s', (_kind, value) => {
      const updated = applyFrontmatterUpdate(note(['status: todo', 'date: 2026-11-10']), { updates: { status: value } });
      expect(matter(updated, {}).data.status).toBe(value);
      expect(updated.endsWith(note(['date: 2026-11-10']).replace('---', ''))).toBe(true);
    });

    it('when a value ending in blank lines is added last', () => {
      const updated = applyFrontmatterUpdate(note(lines), { updates: { summary2: 'first\n\n' } });
      expect(updated).toBe(note([...lines, 'summary2: |+', '  first', '']));
    });

    // Parsing the block again for every key took 7 seconds here, past the test timeout.
    it('when a batch changes hundreds of keys', () => {
      const keys = Array.from({ length: 800 }, (_, index) => `key${index}`);
      const updated = applyFrontmatterUpdate(note(keys.map(key => `${key}: old # keep`)), {
        updates: Object.fromEntries(keys.map(key => [key, 'new'])),
      });
      expect(updated).toBe(note(keys.map(key => `${key}: new # keep`)));
    });

    it('when the frontmatter is empty or has only a comment', () => {
      expect(applyFrontmatterUpdate(note([]), { key: 'status', value: 'done' })).toBe(note(['status: done']));
      expect(applyFrontmatterUpdate(note(['# todo']), { key: 'status', value: 'done' })).toBe(note(['# todo', 'status: done']));
    });
  });

  it.each([
    ['another key refers to the changed one', 'status: &state todo\nprevious: *state', { status: 'done', previous: 'todo' }],
    ['the block is written in braces', '{status: todo, previous: todo}', { status: 'done', previous: 'todo' }],
    ['the keys are indented', '  status: todo\n  previous: todo', { status: 'done', previous: 'todo', owner: 'sam' }],
  ])('keeps every value when %s', (_case, block, expected) => {
    const { status, ...rest } = expected as Record<string, string>;
    const updates = rest.owner ? { status, owner: rest.owner } : { status };
    const updated = applyFrontmatterUpdate(`---\n${block}\n---\nBody\n`, { updates });
    expect(matter(updated, {}).data).toEqual(expected);
    expect(updated.endsWith('\n---\nBody\n')).toBe(true);
  });

  it('keeps dates and merged keys when it rewrites the whole block', () => {
    const block = 'status: &state todo\nprevious: *state\ndate: 2026-11-10\nquoted: \'2026-11-10\'\ntime: 2026-11-10T09:30:00\nowner:\n  <<: {name: sam}\n  due: 2026-12-01';
    const updated = applyFrontmatterUpdate(`---\n${block}\n---\nBody\n`, { key: 'status', value: 'done' });
    expect(updated).toBe(
      '---\nstatus: done\nprevious: todo\ndate: 2026-11-10\nquoted: \'2026-11-10\'\ntime: 2026-11-10T09:30:00\nowner:\n  name: sam\n  due: 2026-12-01\n---\nBody\n',
    );
  });

  it.each([['LF', '\n'], ['CRLF', '\r\n']])('keeps %s line endings and the body when it rewrites the whole block', (_name, eol) => {
    const note = ['---', 'status: &state todo', 'previous: *state', '---', 'Body without a final newline'].join(eol);
    expect(applyFrontmatterUpdate(note, { key: 'status', value: 'done' }))
      .toBe(['---', 'status: done', 'previous: todo', '---', 'Body without a final newline'].join(eol));
  });

  it('accepts dates with an explicit timestamp tag', () => {
    const update = (block: string) => applyFrontmatterUpdate(`---\n${block}\n---\nBody\n`, { key: 'status', value: 'done' });
    expect(update('status: todo\ndate: !!timestamp 2026-11-10')).toBe('---\nstatus: done\ndate: !!timestamp 2026-11-10\n---\nBody\n');
    expect(update('status: &state todo\nprevious: *state\ndate: !!timestamp 2026-11-10'))
      .toBe('---\nstatus: done\nprevious: todo\ndate: 2026-11-10\n---\nBody\n');
  });

  it('does not carry updates over to another note with identical content', () => {
    const template = '---\ntype: meeting\n---\nShared template body.\n';
    applyFrontmatterUpdate(template, { key: 'status', value: 'confidential' });
    const second = applyFrontmatterUpdate(template, { key: 'owner', value: 'sam' });
    expect(second).toBe('---\ntype: meeting\nowner: sam\n---\nShared template body.\n');
  });

  it('rejects invalid YAML on every attempt', () => {
    const invalid = '---\ntitle: a: b\n---\nInvalid YAML body.\n';
    const update = () => applyFrontmatterUpdate(invalid, { key: 'status', value: 'done' });
    expect(update).toThrow();
    expect(update).toThrow();
  });

  it.each([['a list', '- a\n- b'], ['plain text', 'just a string']])('refuses to update frontmatter that is %s', (_kind, block) => {
    expect(() => applyFrontmatterUpdate(`---\n${block}\n---\nBody\n`, { key: 'status', value: 'done' }))
      .toThrow('Frontmatter must be key-value pairs');
  });

  it.each(['js', 'javascript', 'JavaScript'])('refuses %s frontmatter without running it', (language) => {
    const executed = vi.fn(() => ({}));
    vi.stubGlobal('frontmatterProbe', executed);
    const note = `---${language}\nfrontmatterProbe()\n---\nBody\n`;
    expect(() => applyFrontmatterUpdate(note, { key: 'status', value: 'done' }))
      .toThrow('JavaScript frontmatter is not supported');
    expect(executed).not.toHaveBeenCalled();
  });

  it.each([['js', ''], ['JavaScript', '# only a comment']])('refuses %s frontmatter that has no code', (language, block) => {
    expect(() => applyFrontmatterUpdate(`---${language}\n${block}\n---\nBody\n`, { key: 'status', value: 'done' }))
      .toThrow('JavaScript frontmatter is not supported');
  });

  it('does not run a JavaScript block at the start of the note body', () => {
    const executed = vi.fn(() => ({}));
    vi.stubGlobal('frontmatterProbe', executed);
    const body = '---js\nfrontmatterProbe()\n---\nBody\n';
    const updated = applyFrontmatterUpdate(`---\nstatus: todo\n---\n${body}`, { key: 'status', value: 'done' });
    expect(executed).not.toHaveBeenCalled();
    expect(updated).toBe(`---\nstatus: done\n---\n${body}`);
  });

  it('keeps a body that starts with text between horizontal rules', () => {
    const body = '---\nreviewer: ana\n---\nBody\n';
    const updated = applyFrontmatterUpdate(`---\nstatus: todo\n---\n${body}`, { key: 'status', value: 'done' });
    expect(updated).toBe(`---\nstatus: done\n---\n${body}`);
  });
});
