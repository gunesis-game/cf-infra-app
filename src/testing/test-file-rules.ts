import type { FileHandle } from 'node:fs/promises';
import { TestUserFilesError } from './test-user-files-error.ts';

/**
 * For testing only.
 * The rules of the contract for paths, texts, sizes and revisions.
 */
export class TestFileRules {
  readonly #maxLength = 32;
  readonly #maxTextBytes = 10_000_000;
  readonly #part = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)?$/;

  isPart(part: string): boolean {
    return part.length <= this.#maxLength && this.#part.test(part);
  }

  checkPath(path: string): void {
    if (typeof path !== 'string' || !path.split('/').every((part) => this.isPart(part))) {
      throw new TypeError(`"${String(path)}" is not the path of a file: parts joined by "/", each of at most ${this.#maxLength} characters, lowercase words of letters and digits joined by single hyphens, and at most one extension, such as "holiday/meeting-notes.md"`);
    }
  }

  checkText(path: string, text: string): void {
    if (typeof text !== 'string') throw new TypeError('the text of a file must be a string');
    if (!text.isWellFormed()) throw new TypeError(`the text of "${path}" has lone surrogates, so it is not well-formed Unicode`);
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > this.#maxTextBytes) throw new RangeError(`the text of "${path}" would have ${bytes} bytes as UTF-8, and it can have at most ${this.#maxTextBytes}; use save() for a larger file`);
  }

  checkMaxBytes(maxBytes: number): void {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError(`${String(maxBytes)} is not a number of bytes`);
  }

  checkRevision(revision: string | undefined): void {
    if (revision !== undefined && typeof revision !== 'string') throw new TypeError('a revision is the text that read(), fetch(), list(), write() or save() gave');
  }

  /** Returns the content of a file that may be too large for a text. */
  async content(file: FileHandle): Promise<Buffer> {
    const { size } = await file.stat();
    if (size > this.#maxTextBytes) throw new TestUserFilesError('too-large', `the file has ${size} bytes, and a text can have at most ${this.#maxTextBytes}; use fetch()`);
    return file.readFile();
  }

  /** Returns the content as text, exactly as it is, also with a byte order mark. */
  text(path: string, content: Buffer): string {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
    } catch {
      throw new TypeError(`"${path}" is not text in UTF-8; use fetch()`);
    }
  }
}
