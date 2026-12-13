/** A type that a class or interface extends or implements. */
export interface HeritageType {
  readonly name: string;
  /** What is between its angle brackets, if it has them. */
  readonly argument: string | undefined;
  /** Where the argument starts in the source. */
  readonly argumentStart: number;
}
