/** Something outside itself that an app needs to keep the data of all apps. */
export interface FoundNeed {
  /** Identifies it, also for later versions of the app. */
  readonly name: string;
  /** The interface of the contract that the root gives for it, such as "Folder". */
  readonly kind: string;
}
