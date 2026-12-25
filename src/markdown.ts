import MarkdownIt from 'markdown-it';
import { frontmatterEnd } from './frontmatter.js';

// Only the pass that finds blocks is needed. Skipping inline text keeps large notes fast.
const blockParser = new MarkdownIt('commonmark');
blockParser.core.ruler.enableOnly(['normalize', 'block']);

/**
 * Find the `#` headings of a note, in order. `start` is the offset of the
 * heading's line.
 *
 * A line that only looks like a heading is left out: one in frontmatter, a
 * code block, or an HTML comment. Headings inside lists and quotes are left out
 * too, because they don't divide the note. So are headings underlined with
 * `---`, which is often meant as a horizontal rule.
 */
export function findHeadings(noteContent: string): { start: number; level: number }[] {
  const bodyStart = frontmatterEnd(noteContent);
  const body = noteContent.slice(bodyStart);
  // The parser counts a line at each of these line endings.
  const lineStarts = [0, ...Array.from(body.matchAll(/\r\n?|\n/g), match => match.index + match[0].length)];

  return blockParser.parse(body, {})
    .filter(token => token.type === 'heading_open' && token.level === 0 && token.markup.startsWith('#'))
    .map(token => ({ start: bodyStart + lineStarts[token.map![0]], level: token.markup.length }));
}
