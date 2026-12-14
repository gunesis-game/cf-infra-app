/** Reads the name of a channel, such as "notes" in "GroupChannel<'notes'>". */
export class ChannelNameReader {
  /**
   * Takes what is between the angle brackets with its literals masked, where it starts, and the whole source.
   * Returns undefined if it is not one fixed text. A text with a backslash is refused, because it is not what it looks like.
   */
  read(argument: string | undefined, start: number, source: string): string | undefined {
    const match = /^\s*(['"])([^'"\n]+)\1\s*$/d.exec(argument ?? '');
    if (!match?.indices) return undefined;
    const [from, to] = match.indices[2];
    const name = source.slice(start + from, start + to);
    return name.trim() === '' || name.includes('\\') ? undefined : name;
  }
}
