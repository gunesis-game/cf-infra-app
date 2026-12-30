import type { FoundCopy } from './found-copy.ts';
import type { Imported } from './imported.ts';

/**
 * Finds where a file calls `fetch` or `save` of one of its private fields. It only sees fields that are declared with
 * an imported type, such as "readonly #album: Album;", because other names could stand for something else.
 */
export class CopyReader {
  /** Takes the source without its comments and texts. */
  read(code: string, file: string, imported: Map<string, Imported>): FoundCopy[] {
    const types = new Map<string, Set<string>>();
    for (const [, field, type] of code.matchAll(/(?<![.\w$])(#[$\p{ID_Continue}]+)\s*[?!]?\s*:\s*([$\p{ID_Continue}]+)\s*(?=[;=\n}])/gu)) {
      types.set(field, (types.get(field) ?? new Set()).add(type));
    }
    const found = new Map<string, FoundCopy>();
    for (const [, field, member] of code.matchAll(/(?<![.\w$#])this\s*\.\s*(#[$\p{ID_Continue}]+)\s*[?!]?\s*\.\s*(fetch|save)\b/gu)) {
      const names = [...types.get(field) ?? []];
      const type = imported.get(names[0] ?? '');
      // Two classes in one file can have a field with the same name.
      if (names.length !== 1 || type === undefined) continue;
      const call = `this.${field}.${member}`;
      found.set(call, { file, type, call });
    }
    return [...found.values()];
  }
}
