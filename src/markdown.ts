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

// One list level counts as two, and one quote level as one.
const MAX_NESTING = 100;

// Only two passes are needed: one finds blocks, and the other finds wikilinks
// in the text of a block. The second also reads code spans, HTML tags, and link
// URLs, so that a backtick in a tag or URL doesn't start a code span.
const parser = new MarkdownIt('commonmark', { maxNesting: MAX_NESTING });
parser.core.ruler.enableOnly(['normalize', 'block']);
// A link reference definition has no output, and `[^1]: [[Note]]` looks like
// one. In Obsidian that line is a footnote with a link in it.
parser.block.ruler.disable('reference');
parser.inline.ruler.enableOnly(['text', 'escape', 'backticks', 'link', 'autolink', 'html_inline']);
parser.inline.ruler2.enableOnly([]);
// This comes before `link`, which would read `[[Note]](text)` as a normal link.
parser.inline.ruler.before('link', 'wikilink', (state, silent) => {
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

// At its nesting limit, the parser drops the rest of the note, so an edit to a
// section with a very deep list would overwrite every section after it. This
// rule runs just before that point and reads each line as plain text instead.
parser.block.ruler.before('table', 'deep_line', (state, startLine, _endLine, silent) => {
  if (silent || state.level + 2 < MAX_NESTING) return false;
  const token = state.push('inline', '', 0);
  token.map = [startLine, startLine + 1];
  token.content = state.getLines(startLine, startLine + 1, state.blkIndent, false).trim();
  state.line = startLine + 1;
  return true;
});

function matchWikilinks(text: string): string[] {
  return Array.from(text.matchAll(WIKILINK), match => match[1]);
}

/** Find the wikilinks in an HTML comment. Other HTML, such as `<pre>`, gives none. */
function linksInComment(html: string): string[] {
  return html.startsWith('<!--') ? matchWikilinks(html) : [];
}

/**
 * Find the target of each wikilink in a note, in order. `[[Note|alias]]` gives
 * `Note`. Links in code blocks and code spans are left out.
 */
export function findWikilinks(noteContent: string): string[] {
  const bodyStart = frontmatterEnd(noteContent);
  const frontmatterLinks = matchWikilinks(noteContent.slice(0, bodyStart));

  const bodyLinks = parser.parse(noteContent.slice(bodyStart), {})
    .flatMap(({ type, content }) => {
      if (type === 'html_block') return linksInComment(content);
      if (type !== 'inline') return [];
      // A list shared between blocks makes the parser slower with each block.
      const tokens: Token[] = [];
      parser.inline.parse(content, parser, {}, tokens);
      return tokens.flatMap(token => {
        if (token.type === 'html_inline') return linksInComment(token.content);
        return token.type === 'wikilink' ? [token.content] : [];
      });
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
