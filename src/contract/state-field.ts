/** One field of the items that an app keeps. */
export interface StateField {
  readonly name: string;
  /** For a list, the type of what is in it. */
  readonly type: 'string' | 'number' | 'boolean';
  readonly list: boolean;
  readonly optional: boolean;
}
