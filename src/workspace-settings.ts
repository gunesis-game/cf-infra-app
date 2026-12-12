import { join } from 'node:path';
import type { TextFiles } from './text-files.ts';
import type { WorkspacePart } from './workspace-part.ts';

/**
 * This package's pnpm workspace file, which is the authority for every setting it contains.
 * Node has no YAML parser, so any layout that could hide a setting is rejected.
 */
export class WorkspaceSettings {
  readonly #files: TextFiles;
  readonly #sourceDir: string;
  readonly #fileName: string;
  /** Settings a project must not have, because they would override this package's .npmrc. */
  readonly #forbidden: string[];

  constructor(files: TextFiles, sourceDir: string, fileName: string, forbidden: string[]) {
    this.#files = files;
    this.#sourceDir = sourceDir;
    this.#fileName = fileName;
    this.#forbidden = forbidden;
  }

  keys(): string[] {
    return this.#split(this.#authority()).flatMap(({ key }) => key ?? []);
  }

  values(): Record<string, unknown> {
    return this.parse(this.#authority());
  }

  /** Brings the project's workspace file in line with this package's. */
  apply(dir: string, dropped: string[]): void {
    const path = join(dir, this.#fileName);
    const project = this.#files.exists(path) ? this.#files.read(path) : '';
    this.#files.write(path, this.merge(project, this.#authority(), dropped));
  }

  /** Removes dropped and forbidden settings, then replaces or adds each authority setting; the rest is kept as it is. */
  merge(project: string, authority: string, dropped: string[] = []): string {
    const settings = new Map<string, string>();
    for (const { key, text } of this.#split(authority)) if (key !== undefined) settings.set(key, text);
    const removed = [...dropped, ...this.#forbidden].filter((key) => !settings.has(key));
    const kept = this.#split(project).filter(({ key }) => key === undefined || !removed.includes(key));
    const merged = kept.map(({ key, text }) => {
      const replacement = key === undefined ? undefined : settings.get(key);
      if (key === undefined || replacement === undefined) return text;
      settings.delete(key);
      return replacement;
    });
    return [...merged, ...settings.values()].join('');
  }

  /** Reads this package's own settings: scalars, lists of scalars and empty maps. */
  parse(yaml: string): Record<string, unknown> {
    const settings: Record<string, unknown> = {};
    for (const { key, text } of this.#split(yaml)) {
      if (key === undefined) continue;
      const lines = text.split('\n').map((line) => line.replace(/(?:^|\s)#.*$/, '')).filter((line) => line.trim());
      const inline = lines[0].slice(lines[0].indexOf(':') + 1).trim();
      if (inline && lines.length > 1) throw new Error(`cf-infra-app: unsupported value for "${key}" in ${this.#fileName}`);
      settings[key] = inline
        ? this.#scalar(inline)
        : lines.slice(1).map((line) => this.#scalar(line.replace(/^\s*-\s+/, '')));
    }
    return settings;
  }

  #authority(): string {
    return this.#files.read(join(this.#sourceDir, this.#fileName));
  }

  #split(yaml: string): WorkspacePart[] {
    const parts: { key?: string; text: string }[] = [];
    const seen = new Set<string>();
    let between = '';
    for (const line of yaml.replace(/^\uFEFF/, '').replace(/\n$/, '').split('\n')) {
      const text = `${line}\n`;
      const last = parts.at(-1);
      const key = /^(?:'([^']+)'|"([^"\\]+)"|([A-Za-z_$][\w$.-]*))\s*:(?=\s|$)/.exec(line);
      if (/^\s*(?:#|$)/.test(line) || (line.trim() === '---' && parts.length === 0)) {
        between += text;
      } else if (key) {
        const name = key[1] ?? key[2] ?? key[3];
        if (seen.has(name)) throw new Error(`cf-infra-app: ${this.#fileName} sets "${name}" twice`);
        seen.add(name);
        if (between) parts.push({ text: between });
        parts.push({ key: name, text });
        between = '';
      } else if (last?.key !== undefined && /^(?: |- |-$|[\]}])/.test(line)) {
        last.text += between + text;
        between = '';
      } else {
        throw new Error(`cf-infra-app: cannot read this line of ${this.#fileName}: ${line}`);
      }
    }
    if (between.trim()) parts.push({ text: between });
    return parts;
  }

  #scalar(text: string): unknown {
    const value = text.trim();
    const quoted = /^(?:'([^']*)'|"([^"\\]*)")$/.exec(value);
    if (quoted) return quoted[1] ?? quoted[2];
    if (value === '{}') return {};
    if (value === '[]') return [];
    if (value === 'true' || value === 'false') return value === 'true';
    if (/^\d+$/.test(value)) return Number(value);
    if (/^[A-Za-z][\w./-]*$/.test(value)) return value;
    throw new Error(`cf-infra-app: unsupported value in ${this.#fileName}: ${text}`);
  }
}
