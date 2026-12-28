import * as path from 'path';
import { normalizeNotePath } from './note-policy.js';
import { extractWikilinks } from './utils.js';

const EXTENSION = /\.md$/;

/** Split a lowercase link into the note's name, without the extension, and the heading. */
function parseLink(link: string): { name: string; heading: string } {
  const [notePart, ...headings] = link.split('#');
  return { name: notePart.replace(EXTENSION, ''), heading: headings.join('#') };
}

/**
 * Build a function that checks a note's content for links to `noteName`, which
 * can have a folder, an extension, and a heading. It returns the number of notes
 * the clearest link could mean: 0 without a link, 1 for a link to this note
 * only, and more when several notes share the name in the link.
 *
 * `notePaths` lists every note in the vault, because the meaning of a link
 * without a folder depends on them.
 */
export function createBacklinkMatcher(noteName: string, notePaths: string[]): (content: string) => number {
  const wanted = parseLink(noteName.toLowerCase());
  const baseName = path.posix.basename(wanted.name);
  const sameName = notePaths
    .map(notePath => normalizeNotePath(notePath).toLowerCase().replace(EXTENSION, ''))
    .filter(name => path.posix.basename(name) === baseName);

  // Obsidian opens `Note.md` at the vault root for `[[Note]]`, even when the
  // linking note has a `Note.md` beside it. A missing note means itself.
  const notesMeantBy = (name: string): string[] => {
    if (name !== baseName || sameName.includes(name) || sameName.length === 0) return [name];
    return sameName;
  };
  const targets = notesMeantBy(wanted.name);
  const hasWantedHeading = (heading: string) =>
    !wanted.heading || heading === wanted.heading || heading.startsWith(`${wanted.heading}#`);

  return content => {
    const text = content.toLowerCase();
    // Parsing is slow, and most notes never mention the target.
    if (!text.includes(`[[${baseName}`) && !text.includes(`/${baseName}`)) return 0;

    let fewestNotes = 0;
    for (const { name, heading } of extractWikilinks(text).map(parseLink)) {
      const notes = notesMeantBy(name);
      if (!hasWantedHeading(heading) || !notes.some(note => targets.includes(note))) continue;
      if (fewestNotes === 0 || notes.length < fewestNotes) fewestNotes = notes.length;
    }
    return fewestNotes;
  };
}
