// Where a family's own Family Buddy runs. Railway for the pilot; another host (such as agent37)
// only needs to do these three things, and nothing else in the sign-up changes.

export type NewFamily = {
  /** Short, safe name for the family's box, like "rao-7f3a". Also used for their web address. */
  slug: string;
  /** What the family called themselves on the form. */
  familyName: string;
  /** Settings the family's Family Buddy server starts with (such as ADMIN_SETUP_CODE). */
  serverSettings: Record<string, string>;
};

export type MadeFamily = {
  /** The host's own name for it (on Railway: the project id), used to remove it later. */
  ref: string;
  /** Where the family opens their Family Buddy, like https://rao-7f3a.up.railway.app */
  url: string;
};

export interface Host {
  /** Shown on the operator page. */
  readonly name: string;
  /**
   * Make a new, separate Family Buddy (server, bot, database and disk) and give back its address
   * once `ready(url)` says it answers there.
   * If it fails part-way, `onRef` has already been told the ref, so it can be removed.
   */
  create(family: NewFamily, onRef: (ref: string) => Promise<void>, ready: (url: string) => Promise<boolean>): Promise<MadeFamily>;
  /**
   * Change one of the family's server settings (such as a new ADMIN_SETUP_CODE when their admin
   * forgot their password), restart it, and resolve once `ready(url)` says it answers again.
   */
  changeServerSetting(ref: string, url: string, key: string, value: string, ready: (url: string) => Promise<boolean>): Promise<void>;
  /** Remove a family's Family Buddy and everything in it, for good. */
  remove(ref: string, slug: string): Promise<void>;
}
