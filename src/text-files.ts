import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Text is always LF in memory: Git may check files out with CRLF, which must not count as a change. */
export class TextFiles {
  exists(path: string): boolean {
    return existsSync(path);
  }

  list(dir: string): string[] {
    return readdirSync(dir).sort();
  }

  /** Lists files in all subfolders too, with forward slashes; a missing folder is empty. */
  listAll(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((name) => name.replaceAll('\\', '/')).sort();
  }

  read(path: string): string {
    return readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  }

  /** Leaves the file alone if its text is the same, and keeps its line endings if not. */
  write(path: string, text: string): void {
    const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
    if (current?.replaceAll('\r\n', '\n') === text) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, current?.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text);
  }

  remove(path: string): void {
    rmSync(path, { force: true });
  }

  removeDir(dir: string): void {
    rmSync(dir, { recursive: true, force: true });
  }

  hash(text: string): string {
    return createHash('sha256').update(text).digest('hex');
  }
}
