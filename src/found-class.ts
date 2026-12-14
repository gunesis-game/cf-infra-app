import type { ConstructorParameter } from './constructor-parameter.ts';
import type { FoundChannel } from './found-channel.ts';

/** The exported class of a project that implements an entry interface. */
export interface FoundClass {
  /** Empty if the class has no name. */
  readonly name: string;
  /** Relative to the project, with forward slashes, such as "src/app.ts". */
  readonly file: string;
  /** The entry interfaces that it implements. A valid app has one. */
  readonly implemented: string[];
  /** Undefined if it implements no channel. The name is empty if it is not valid. */
  readonly channel: FoundChannel | undefined;
  readonly parameters: ConstructorParameter[];
}
