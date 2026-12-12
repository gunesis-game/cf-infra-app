/** An interface that configured projects can implement. */
export interface ContractInterface {
  readonly file: string;
  readonly members: string[];
}
