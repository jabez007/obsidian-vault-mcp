import MarkdownIt from 'markdown-it';
import { frontmatterEnd } from './frontmatter.js';

// A match stops at the next `[[` or line end. Without that limit, a line with
// many unclosed links takes minutes to search.
const WIKILINK = /\[\[((?:(?!\[\[)[^|\r\n])*?)(?:\|(?:(?!\[\[).)*?)?\]\]/g;
const WIKILINK_HERE = new RegExp(WIKILINK.source, 'y');

// Only two passes are needed: one finds blocks, and the other finds code spans
// and wikilinks in the text of a block. Skipping the rest keeps large notes fast.
const parser = new MarkdownIt('commonmark');
parser.core.ruler.enableOnly(['normalize', 'block']);
// A link reference definition has no output, and `[^1]: [[Note]]` looks like
// one. In Obsidian that line is a footnote with a link in it.
parser.block.ruler.disable('reference');
parser.inline.ruler.enableOnly(['text', 'escape', 'backticks']);
parser.inline.ruler2.enableOnly([]);
parser.inline.ruler.push('wikilink', (state, silent) => {
  WIKILINK_HERE.lastIndex = state.pos;
  const match = WIKILINK_HERE.exec(state.src);
  if (!match) return false;
  if (!silent) state.push('wikilink', '', 0).content = match[1];
  state.pos = WIKILINK_HERE.lastIndex;
  return true;
});

/**
 * Find the target of each wikilink in a note, in order. `[[Note|alias]]` gives
 * `Note`. Links in code blocks and code spans are left out.
 */
export function findWikilinks(noteContent: string): string[] {
  const bodyStart = frontmatterEnd(noteContent);
  const frontmatterLinks = Array.from(noteContent.slice(0, bodyStart).matchAll(WIKILINK), match => match[1]);

  const bodyLinks = parser.parse(noteContent.slice(bodyStart), {})
    .filter(({ type }) => type === 'inline' || type === 'html_block')
    .flatMap(({ content }) => {
      // A list shared between blocks makes the parser slower with each block.
      const tokens: ReturnType<typeof parser.parse> = [];
      parser.inline.parse(content, parser, {}, tokens);
      return tokens.filter(({ type }) => type === 'wikilink').map(token => token.content);
    });
  return [...frontmatterLinks, ...bodyLinks];
}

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

  return parser.parse(body, {})
    .filter(token => token.type === 'heading_open' && token.level === 0 && token.markup.startsWith('#'))
    .map(token => ({ start: bodyStart + lineStarts[token.map![0]], level: token.markup.length }));
}
