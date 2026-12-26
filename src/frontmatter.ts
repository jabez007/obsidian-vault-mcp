import { isDeepStrictEqual } from 'node:util';
import matter from 'gray-matter';
import { DEFAULT_SAFE_SCHEMA, safeDump, safeLoad, Schema, Type } from 'js-yaml';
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

/** The text of a date or timestamp that is written without quotes. */
class BareDate extends String {}

// The dates and timestamps that js-yaml recognizes.
const DATE_PATTERN = /^\d{4}-(\d\d-\d\d|\d\d?-\d\d?([Tt]|[ \t]+)\d\d?:\d\d:\d\d(\.\d*)?([ \t]*(Z|[-+]\d\d?(:\d\d)?))?)$/;

// js-yaml reads a bare date as a Date and writes it back as a full timestamp.
// Updates use this schema, which keeps the text and leaves quoted dates quoted.
const DATES_AS_TEXT = new Schema({
  include: [DEFAULT_SAFE_SCHEMA],
  implicit: [new Type('tag:yaml.org,2002:timestamp', {
    kind: 'scalar',
    resolve: (text: string) => DATE_PATTERN.test(text),
    construct: (text: string) => new BareDate(text),
    predicate: value => value instanceof BareDate,
    represent: String,
  })],
});
const UPDATE_OPTIONS = {
  engines: {
    ...PARSE_OPTIONS.engines,
    // gray-matter leaves out the newline before the closing `---`. Without it,
    // a last value that ends in blank lines reads back one line short.
    yaml: (text: string) => safeLoad(`${text}\n`, { schema: DATES_AS_TEXT }) as object,
  },
};

/**
 * Split a note into its frontmatter data and body. Throws if the frontmatter is invalid.
 *
 * At runtime, `data` can be a list or a string, because a note can open with
 * any text between two `---` rules. Such notes must still be indexed, so
 * callers that write `data` back have to check it.
 */
export function parseFrontmatter(
  noteContent: string,
  options: typeof PARSE_OPTIONS = PARSE_OPTIONS,
): { data: Record<string, unknown>; body: string } {
  const { data, content, language } = matter(noteContent, options);
  // gray-matter skips the engine when the block is empty or has only comments.
  if (/^(js|javascript)$/i.test(language)) refuseJavaScript();
  return { data, body: content };
}

/**
 * Format keys and values as YAML lines, with a final newline. gray-matter's
 * own stringify trims its output, which drops a space at the end of the last
 * value, and js-yaml's default line wrapping can drop one too.
 */
function formatYaml(data: Record<string, unknown>): string {
  return safeDump(data, { schema: DATES_AS_TEXT, lineWidth: -1 });
}

/** Mark every date in a new value, so that it is written without quotes. */
function markDates(value: unknown): unknown {
  if (typeof value === 'string') return DATE_PATTERN.test(value) ? new BareDate(value) : value;
  if (Array.isArray(value)) return value.map(markDates);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, markDates(item)]));
}

/** Find the line ending of a note from its first line. */
function lineEnding(noteContent: string): string {
  return /\r?\n/.exec(noteContent)?.[0] ?? '\n';
}

/** Find where each key and its value sit in a YAML block. A comment after the value is left out. */
function findEntries(block: string): Map<unknown, { start: number; end: number }> {
  const entries = new Map<unknown, { start: number; end: number }>();
  // The failsafe schema reads every key as the text in the note.
  const { contents } = parseDocument(block, { schema: 'failsafe' });
  if (!isMap(contents)) return entries;

  for (const { key, value } of contents.items) {
    if (!isScalar(key) || !key.range) continue;
    const [start, keyEnd] = key.range;
    const valueEnd = isNode(value) && value.range ? value.range[1] : keyEnd;
    entries.set(key.value, { start, end: start + block.slice(start, valueEnd).trimEnd().length });
  }
  return entries;
}

/** Replace the text of each changed key in a YAML block, and add new keys at the end. */
function setKeysInBlock(block: string, changes: [key: string, value: unknown][], eol: string): string {
  const entries = findEntries(block);
  const edits = changes.map(([key, value]) => {
    const text = formatYaml({ [key]: value }).slice(0, -1).replace(/\n/g, eol);
    const entry = entries.get(key);
    return entry ? { ...entry, text } : { start: block.length, end: block.length, text: eol + text };
  });

  let edited = '';
  let position = 0;
  for (const { start, end, text } of edits.sort((a, b) => a.start - b.start)) {
    edited += block.slice(position, start) + text;
    position = end;
  }
  return edited + block.slice(position);
}

/** Find the text between the opening and closing `---` lines, or null if there is no closed block. */
function findBlock(noteContent: string): { start: number; end: number } | null {
  const start = /^\uFEFF?---(?!-).*/.exec(noteContent)?.[0].length;
  const end = start === undefined ? -1 : noteContent.indexOf('\n---', start);
  return start === undefined || end === -1 ? null : { start, end };
}

/**
 * Find where the frontmatter ends, just after its closing `---`. Returns 0 when there is none.
 *
 * gray-matter also accepts a first line such as `--- intro`. Obsidian shows
 * that as text, so it doesn't count as frontmatter here.
 */
export function frontmatterEnd(noteContent: string): number {
  const range = /^\uFEFF?---(ya?ml|json)?[ \t]*\r?\n/i.test(noteContent) ? findBlock(noteContent) : null;
  return range ? range.end + '\n---'.length : 0;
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
  const range = findBlock(noteContent);
  if (!range) return null;
  const { start, end } = range;

  const blockEnd = noteContent[end - 1] === '\r' ? end - 1 : end;
  const block = setKeysInBlock(noteContent.slice(start, blockEnd), changes, lineEnding(noteContent));

  const edited = noteContent.slice(0, start) + block + noteContent.slice(blockEnd);
  try {
    const { data, body } = parseFrontmatter(edited, UPDATE_OPTIONS);
    // Compare the data as YAML, which writes an aliased value once. Comparing
    // the objects follows every alias, so nested aliases can take forever.
    return body === expected.body && formatYaml(data) === formatYaml(expected.data) ? edited : null;
  } catch {
    return null;
  }
}

/**
 * Set frontmatter keys in a note and return the new note text. Throws if the
 * frontmatter is invalid or is not key-value pairs.
 *
 * Other keys keep their text when possible. The fallback rewrites the whole
 * block, which keeps the values but changes comments, layout, and some quotes.
 */
export function updateFrontmatter(noteContent: string, changes: [key: string, value: unknown][]): string {
  const { data, body } = parseFrontmatter(noteContent, UPDATE_OPTIONS);
  if (Object.prototype.toString.call(data) !== '[object Object]') {
    throw new Error('Frontmatter must be key-value pairs to be updated.');
  }
  const changed = changes
    .map(([key, value]): [string, unknown] => [key, markDates(value)])
    .filter(([key, value]) => !isDeepStrictEqual(data[key], value));
  for (const [key, value] of changed) data[key] = value;
  if (changed.length === 0) return noteContent;

  return editInPlace(noteContent, changed, { data, body })
    ?? `---\n${formatYaml(data)}---\n`.replace(/\n/g, lineEnding(noteContent)) + body;
}
