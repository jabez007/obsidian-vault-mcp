import matter from 'gray-matter';

// Every note must be parsed here. Without an options argument, gray-matter
// caches each result by note content and returns the same `data` object to
// later callers. A change made for one note then reaches every note with
// identical content, and a parse that threw returns empty data the next time.
const PARSE_OPTIONS = {};

/** Split a note into its frontmatter data and body. Throws if the frontmatter is invalid. */
export function parseFrontmatter(noteContent: string): { data: Record<string, unknown>; body: string } {
  const { data, content } = matter(noteContent, PARSE_OPTIONS);
  return { data, body: content };
}
