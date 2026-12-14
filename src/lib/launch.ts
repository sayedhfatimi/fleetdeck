/**
 * Whether the launch form has the account it needs: a direct launch needs
 * one (none is chosen while credential status loads); a region launch takes
 * its accounts from the region.
 */
export function launchAccountChosen(form: {
  mode: "direct" | "region";
  account: string;
}): boolean {
  return form.mode === "region" || form.account !== "";
}

/** `readCatalog`'s arguments for the launch form, or "skip" with no account (an empty one reads every account's catalog). */
export function catalogArgsFor(account: string): { account: string } | "skip" {
  return account ? { account } : "skip";
}
