import MarkdownIt from 'markdown-it';
import { frontmatterEnd } from './frontmatter.js';

// A match stops at the next `[[` or line end. Without that limit, a line with
// many unclosed links takes minutes to search. Inside a table, the `|` before an
// alias is written `\|`.
const WIKILINK = /\[\[((?:(?!\[\[)[^|\r\n])*?)(?:\\?\|(?:(?!\[\[).)*?)?\]\]/g;
const WIKILINK_HERE = new RegExp(WIKILINK.source, 'y');

type Token = ReturnType<typeof parser.parse>[number];

// The parser counts a line at each of these line endings.
const LINE_ENDING = /\r\n?|\n/g;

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

// In CommonMark, a tag such as `</details>` turns every line up to the next blank
// line into HTML, even a heading. Obsidian's editor still shows that heading, so
// an edit to the section above must not overwrite it. This rule replaces the
// default one, and only skips HTML whose content is never Markdown.
parser.block.ruler.at('html_block', (state, startLine, endLine, silent) => {
  const lineText = (line: number) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
  const isIndentedCode = state.sCount[startLine] - state.blkIndent >= 4;
  const opening = /^<(!--|(script|pre|style|textarea)(?=[ \t>]|$))/i.exec(lineText(startLine));
  if (isIndentedCode || !opening) return false;
  if (silent) return true;

  const closing = opening[1] === '!--' ? /-->/ : /<\/(script|pre|style|textarea)>/i;
  const leavesContainer = (line: number) => state.sCount[line] < state.blkIndent && !state.isEmpty(line);
  let line = startLine;
  while (line < endLine && !leavesContainer(line) && !closing.test(lineText(line))) line++;
  // The closing line is part of the block. A line outside the list item is not.
  state.line = line < endLine && !leavesContainer(line) ? line + 1 : line;

  const token = state.push('html_block', '', 0);
  token.map = [startLine, state.line];
  token.content = state.getLines(startLine, state.line, state.blkIndent, true);
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote'] });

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
      const tokens: Token[] = [];
      parser.inline.parse(content, parser, {}, tokens);
      return tokens.filter(({ type }) => type === 'wikilink').map(token => token.content);
    });
  return [...frontmatterLinks, ...bodyLinks];
}

/** Check for a `#` heading that isn't inside a list or quote. */
function dividesNote(token: Token): boolean {
  return token.type === 'heading_open' && token.level === 0 && token.markup.startsWith('#');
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
  const lineStarts = [0, ...Array.from(body.matchAll(LINE_ENDING), match => match.index + match[0].length)];

  return parser.parse(body, {})
    .filter(dividesNote)
    .map(token => ({ start: bodyStart + lineStarts[token.map![0]], level: token.markup.length }));
}

/**
 * Split a note body into lines, and mark each line that is a `#` heading or part
 * of a fenced code block. The body must not include frontmatter. Headings
 * follow the same rules as in `findHeadings`.
 */
export function classifyLines(body: string): { text: string; kind: 'heading' | 'code' | 'other' }[] {
  const lines = body.split(LINE_ENDING).map(text => ({ text, kind: 'other' as 'heading' | 'code' | 'other' }));
  for (const token of parser.parse(body, {})) {
    if (dividesNote(token)) lines[token.map![0]].kind = 'heading';
    if (token.type === 'fence') for (const line of lines.slice(...token.map!)) line.kind = 'code';
  }
  return lines;
}
