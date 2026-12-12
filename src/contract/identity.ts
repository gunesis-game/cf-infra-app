// configured node app needs to implement this
export interface Identity {
  readonly user: string;
  readonly email: string;
}
