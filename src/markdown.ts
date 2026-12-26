import MarkdownIt from 'markdown-it';
import { frontmatterEnd } from './frontmatter.js';

// Only the pass that finds blocks is needed. Skipping inline text keeps large notes fast.
const blockParser = new MarkdownIt('commonmark');
blockParser.core.ruler.enableOnly(['normalize', 'block']);

// In CommonMark, a tag such as `</details>` turns every line up to the next blank
// line into HTML, even a heading. Obsidian's editor still shows that heading, so
// an edit to the section above must not overwrite it. This rule replaces the
// default one, and only skips HTML whose content is never Markdown.
blockParser.block.ruler.at('html_block', (state, startLine, endLine, silent) => {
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
