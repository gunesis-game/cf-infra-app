import type { StateField } from './contract/state-field.ts';
import type { ItemReport } from './item-report.ts';

/** Reads the description of an item, such as "{ product: string; amount?: number }". */
export class ItemReader {
  readonly #reserved: string[];

  /** Takes the names of the fields that are added to every item. */
  constructor(reserved: string[]) {
    this.#reserved = reserved;
  }

  /** Takes the description with its literals masked, and as it was written for the explanations. */
  read(code: string, source: string): ItemReport {
    const braces = /^\s*\{(.*)\}\s*$/s.exec(code);
    if (!braces) return { problems: ['must describe its items between braces, such as "Stateful<{ product: string }>"'], fields: [] };
    const start = code.indexOf('{') + 1;
    const body = braces[1];
    const pattern = /\s*(?:readonly\s+)?([$_\p{ID_Start}][$\p{ID_Continue}]*)\s*(\?)?\s*:\s*(?:readonly\s+)?(string|number|boolean)(?![$\p{ID_Continue}])[^\S\n]*(\[\s*\])?[^\S\n]*(?:[;,\n]|$)/uy;
    const problems: string[] = [];
    const fields: StateField[] = [];
    let end = 0;
    while (body.slice(end).trim() !== '') {
      pattern.lastIndex = end;
      const match = pattern.exec(body);
      if (!match) {
        const label = source.slice(start + end, start + body.length).trim().split(/[;\n]/, 1)[0].trim();
        problems.push(`cannot have "${label}" in its items; a field can only be text, a number, a boolean or a list of those, such as "product: string", "amount?: number" or "tags: string[]"`);
        break;
      }
      const [, name, optional, type, list] = match;
      if (this.#reserved.includes(name)) problems.push(`cannot have a field "${name}" in its items, because that is added to every item`);
      if (fields.some((field) => field.name === name)) problems.push(`has the field "${name}" more than once in its items`);
      fields.push({ name, type: type as StateField['type'], list: list !== undefined, optional: optional !== undefined });
      end = pattern.lastIndex;
    }
    return { problems, fields };
  }
}
