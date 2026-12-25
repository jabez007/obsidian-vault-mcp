import matter from 'gray-matter';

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

/**
 * Set frontmatter keys in a note and return the new note text. Throws if the
 * frontmatter is invalid or is not key-value pairs.
 */
export function updateFrontmatter(noteContent: string, changes: [key: string, value: unknown][]): string {
  const { data, body } = parseFrontmatter(noteContent);
  if (Object.prototype.toString.call(data) !== '[object Object]') {
    throw new Error('Frontmatter must be key-value pairs to be updated.');
  }
  for (const [key, value] of changes) data[key] = value;
  // The body goes in as an object because gray-matter parses a string argument
  // as a whole note, with its default engines, and merges any leading block
  // into the frontmatter.
  return matter.stringify({ content: body }, data);
}
