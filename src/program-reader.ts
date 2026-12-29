import type { FoundProgram } from './found-program.ts';
import type { ProgramReport } from './program-report.ts';

/** Reads the programs that an app names, such as "ChildProcesses<'package:python/python.exe' | 'folder:Builds/'>". */
export class ProgramReader {
  /** Takes what is between the angle brackets with its literals masked, where it starts, and the whole source. */
  read(argument: string, start: number, source: string): ProgramReport {
    const programs: FoundProgram[] = [];
    const unreadable: string[] = [];
    let from = 0;
    for (const [index, part] of argument.split('|').entries()) {
      const at = start + from;
      from += part.length + 1;
      // A list can start with a separator.
      if (index === 0 && part.trim() === '' && from <= argument.length) continue;
      const text = /^\s*(['"])([^'"\n]*)\1\s*$/d.exec(part)?.indices?.[2];
      const program = text && this.#program(source.slice(at + text[0], at + text[1]));
      if (program) programs.push(program);
      else unreadable.push(source.slice(at, at + part.length).trim());
    }
    return { programs, unreadable };
  }

  #program(text: string): FoundProgram | undefined {
    const [, inPackage, packagePath] = /^package:((?:@[\w.~-]+\/)?[\w~-][\w.~-]*)\/(.*)$/.exec(text) ?? [];
    if (inPackage !== undefined) return this.#isPath(packagePath) ? { from: 'package', name: inPackage, path: packagePath } : undefined;
    const [, inFolder, folderPath] = /^folder:([$\p{ID_Continue}]+)\/(.*)$/u.exec(text) ?? [];
    return inFolder !== undefined && this.#isPath(folderPath) ? { from: 'folder', name: inFolder, path: folderPath } : undefined;
  }

  /** Refuses what is not what it looks like: a way out of the folder, a "**", and what a file name on Windows cannot have. */
  #isPath(path: string): boolean {
    const parts = path.split('/');
    if (parts.at(-1) === '') parts.pop();
    return parts.every((part) => part !== '' && !/[\\<>:"|?\p{Cc}]|\*\*|[. ]$/u.test(part));
  }
}
