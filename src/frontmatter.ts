import { isDeepStrictEqual } from 'node:util';
import matter from 'gray-matter';
import { isMap, isNode, isScalar, parseDocument } from 'yaml';

function refuseJavaScript(): never {
  throw new Error('JavaScript frontmatter is not supported. Use YAML.');
}

// Every note must be parsed here. gray-matter passes frontmatter that opens
// with `---js` to eval, and note content is untrusted. This engine entry also
// covers the `js` alias and other letter cases.
//
// Without an options argument, gray-matter caches each result by note content
// and returns the same `data` object to later callers. A change made for one
// note then reaches every note with identical content, and a parse that threw
// returns empty data the next time.
const PARSE_OPTIONS = { engines: { javascript: refuseJavaScript } };

/**
 * Split a note into its frontmatter data and body. Throws if the frontmatter is invalid.
 *
 * At runtime, `data` can be a list or a string, because a note can open with
 * any text between two `---` rules. Such notes must still be indexed, so
 * callers that write `data` back have to check it.
 */
export function parseFrontmatter(noteContent: string): { data: Record<string, unknown>; body: string } {
  const { data, content, language } = matter(noteContent, PARSE_OPTIONS);
  // gray-matter skips the engine when the block is empty or has only comments.
  if (/^(js|javascript)$/i.test(language)) refuseJavaScript();
  return { data, body: content };
}

/** Format one key and its value as YAML lines, without a final newline. */
function formatEntry(key: string, value: unknown): string {
  return matter.stringify({ content: '' }, { [key]: value }).replace(/^---\n/, '').replace(/\n---\n*$/, '');
}

/** Replace one key's text in a YAML block, or add the key at the end. */
function setKeyInBlock(block: string, key: string, entry: string, eol: string): string {
  // The failsafe schema reads every key as the text in the note.
  const { contents } = parseDocument(block, { schema: 'failsafe' });
  const pair = isMap(contents) ? contents.items.find(({ key: k }) => isScalar(k) && k.value === key) : undefined;
  const keyRange = isNode(pair?.key) ? pair.key.range : undefined;
  if (!keyRange) return block + eol + entry;

  const valueEnd = isNode(pair?.value) && pair.value.range ? pair.value.range[1] : keyRange[1];
  const oldEntry = block.slice(keyRange[0], valueEnd).trimEnd();
  return block.slice(0, keyRange[0]) + entry + block.slice(keyRange[0] + oldEntry.length);
}

/**
 * Change only the text of the given keys. Returns null when the note has no
 * closed frontmatter block, or when the edited text does not parse to
 * `expected` with the same body. That happens when another key uses an alias
 * to the old value, or when the block is indented or written in braces.
 */
function editInPlace(
  noteContent: string,
  changes: [key: string, value: unknown][],
  expected: { data: Record<string, unknown>; body: string },
): string | null {
  const start = /^\uFEFF?---(?!-).*/.exec(noteContent)?.[0].length;
  const end = start === undefined ? -1 : noteContent.indexOf('\n---', start);
  if (end === -1) return null;

  const eol = noteContent.startsWith('\r\n', start) ? '\r\n' : '\n';
  const blockEnd = noteContent[end - 1] === '\r' ? end - 1 : end;
  let block = noteContent.slice(start, blockEnd);
  for (const [key, value] of changes) {
    block = setKeyInBlock(block, key, formatEntry(key, value).replace(/\n/g, eol), eol);
  }

  const edited = noteContent.slice(0, start) + block + noteContent.slice(blockEnd);
  try {
    return isDeepStrictEqual(parseFrontmatter(edited), expected) ? edited : null;
  } catch {
    return null;
  }
}

/**
 * Set frontmatter keys in a note and return the new note text. Throws if the
 * frontmatter is invalid or is not key-value pairs.
 *
 * Other keys keep their text when possible. The fallback rewrites the whole
 * block, which keeps the values but changes formatting and writes dates as
 * timestamps.
 */
export function updateFrontmatter(noteContent: string, changes: [key: string, value: unknown][]): string {
  const { data, body } = parseFrontmatter(noteContent);
  if (Object.prototype.toString.call(data) !== '[object Object]') {
    throw new Error('Frontmatter must be key-value pairs to be updated.');
  }
  const changed = changes.filter(([key, value]) => !isDeepStrictEqual(data[key], value));
  for (const [key, value] of changed) data[key] = value;

  const edited = editInPlace(noteContent, changed, { data, body });
  if (edited !== null) return edited;

  // The body goes in as an object because gray-matter parses a string argument
  // as a whole note, with its default engines, and merges any leading block
  // into the frontmatter.
  return matter.stringify({ content: body }, data);
}
