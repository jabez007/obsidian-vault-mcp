import { describe, it, expect } from 'vitest';
import { findSectionRange } from '../src/utils';

describe('findSectionRange', () => {
  it('finds a level-2 heading', () => {
    const content = '# Title\n\n## Section\n\nBody text here.\n\n## Next';
    const result = findSectionRange(content, 'Section');
    expect(result).not.toBeNull();
    expect(result!.level).toBe(2);
    // bodyStart is right after the heading text; body includes the newlines between heading and content
    const body = content.slice(result!.bodyStart, result!.bodyEnd);
    expect(body).toContain('Body text here.');
    expect(body).not.toContain('## Next');
  });

  it('finds a level-1 heading', () => {
    const content = '# Main\n\nSome content.';
    const result = findSectionRange(content, 'Main');
    expect(result).not.toBeNull();
    expect(result!.level).toBe(1);
  });

  it('finds heading at start of file', () => {
    const content = '## Start\n\nContent here.';
    const result = findSectionRange(content, 'Start');
    expect(result).not.toBeNull();
    expect(result!.headingStart).toBe(0);
  });

  it('extends section to EOF when no next heading', () => {
    const content = '## Only\n\nBody all the way to the end.';
    const result = findSectionRange(content, 'Only');
    expect(result).not.toBeNull();
    expect(result!.bodyEnd).toBe(content.length);
  });

  it('terminates at same-level heading', () => {
    const content = '## A\n\nBody A\n\n## B\n\nBody B';
    const result = findSectionRange(content, 'A');
    expect(result).not.toBeNull();
    const body = content.slice(result!.bodyStart, result!.bodyEnd);
    expect(body).toContain('Body A');
    expect(body).not.toContain('Body B');
  });

  it('terminates at higher-level heading', () => {
    const content = '## Sub\n\nSub content\n\n# Top\n\nTop content';
    const result = findSectionRange(content, 'Sub');
    expect(result).not.toBeNull();
    const body = content.slice(result!.bodyStart, result!.bodyEnd);
    expect(body).toContain('Sub content');
    expect(body).not.toContain('Top content');
  });

  it('includes lower-level sub-headings in section', () => {
    const content = '## Parent\n\n### Child\n\nChild content\n\n## Sibling';
    const result = findSectionRange(content, 'Parent');
    expect(result).not.toBeNull();
    const body = content.slice(result!.bodyStart, result!.bodyEnd);
    expect(body).toContain('### Child');
    expect(body).toContain('Child content');
  });

  it('returns null when heading not found', () => {
    const content = '## Exists\n\nContent';
    expect(findSectionRange(content, 'Missing')).toBeNull();
  });

  it('handles special regex characters in heading text', () => {
    const content = '## What (is) this?\n\nAnswer here.\n\n## Next';
    const result = findSectionRange(content, 'What (is) this?');
    expect(result).not.toBeNull();
    const body = content.slice(result!.bodyStart, result!.bodyEnd);
    expect(body).toContain('Answer here.');
  });

  it('handles level-6 heading', () => {
    const content = '###### Deep\n\nDeep content';
    const result = findSectionRange(content, 'Deep');
    expect(result).not.toBeNull();
    expect(result!.level).toBe(6);
  });

  it('handles heading in middle of file', () => {
    const content = '# Top\n\nIntro\n\n## Middle\n\nMiddle content\n\n## End';
    const result = findSectionRange(content, 'Middle');
    expect(result).not.toBeNull();
    expect(result!.headingStart).toBeGreaterThan(0);
  });

  const sectionText = (content: string, heading: string) => {
    const range = findSectionRange(content, heading);
    return range && content.slice(range.headingStart, range.bodyEnd);
  };

  it.each([
    ['a fenced block', '```bash\n# comment\n```'],
    ['a tilde fence', '~~~\n# comment\n~~~'],
    ['a longer fence that contains a shorter one', '````md\n```\n# comment\n```\n## Log\n````'],
    ['a fence whose content looks like another opening fence', '```md\n```js\n# comment\n```'],
    ['a fence in a list item', '- ```bash\n  # comment\n  ```'],
    ['a fence in a numbered list item', '10. ```bash\n    # comment\n    ```'],
    ['a fence indented with a tab', '- item\n\t```bash\n\t# comment\n\t```'],
    ['an HTML comment', '<!--\n# comment\n-->'],
    ['a line that starts with inline code', '```# comment``` is inline'],
    ['a code block right after an HTML tag', '<details>\n```bash\n# comment\n```\n</details>'],
    ['a pre element', '<pre>\n# comment\n\n# comment\n</pre>'],
    ['an HTML comment with blank lines', '<!-- a\n\n# comment\n\n-->'],
    ['an HTML comment on one line', '<!-- # comment -->'],
  ])('keeps the whole section when it has %s', (_kind, block) => {
    for (const eol of ['\n', '\r\n']) {
      const section = `## Log\n\n${block}\n\nafter\n\n`.replace(/\n/g, eol);
      expect(sectionText(`${section}## Next${eol}`, 'Log')).toBe(section);
    }
  });

  it.each([
    ['a code block', '```md\n## Log\nexample\n```\n\n'],
    ['a code block in a list item', '- ```md\n  x\n  ```\n\n'],
    ['a frontmatter comment', '---\n## Log\ntags: [a]\n---\n\n'],
    ['a comment in frontmatter that names its language', '---yaml\n## Log\ntags: [a]\n---\n\n'],
    ['a comment in frontmatter that opens with extra spaces', '---  \r\n## Log\r\ntags: [a]\r\n---\r\n\r\n'],
  ])('finds the heading after %s', (_kind, before) => {
    expect(sectionText(`${before}## Log\n\nreal\n`, 'Log')).toBe('## Log\n\nreal\n');
  });

  it.each(['</details>', '<a name="next" />', '<br>'])('ends the section at a heading right after %s', tag => {
    expect(sectionText(`## Log\n\n${tag}\n## Next\n\nkeep\n`, 'Log')).toBe(`## Log\n\n${tag}\n`);
  });

  it.each([
    ['a list 12 levels deep', Array.from({ length: 12 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n')],
    ['a list 200 levels deep', Array.from({ length: 200 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n')],
    ['quotes 200 levels deep', `${'> '.repeat(200)}x`],
    ['200 list markers on one line', `${'- '.repeat(200)}x`],
  ])('ends the section at the next heading after %s', (_kind, block) => {
    expect(sectionText(`## Log\n\n${block}\n\n## Next\n\nkeep\n`, 'Log')).toBe(`## Log\n\n${block}\n\n`);
  });

  it('finds a heading between a first line that only starts with dashes and a later rule', () => {
    expect(sectionText('--- intro\n\n## Log\n\nbody\n\n---\n\n## End\n', 'Log')).toBe('## Log\n\nbody\n\n---\n\n');
  });

  it.each([
    ['code', '```md\n## Log\n```\n'],
    ['an unclosed code block', '```md\ntext\n\n## Log\n'],
    ['frontmatter', '---\n# Log\ntags: [a]\n---\nBody\n'],
  ])('returns null when the heading is only in %s', (_kind, content) => {
    expect(findSectionRange(content, 'Log')).toBeNull();
  });

  it('does not join an empty heading with the text below it', () => {
    expect(findSectionRange('##\n\nLog\n', 'Log')).toBeNull();
  });
});
