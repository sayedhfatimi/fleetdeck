/** Create Reserved IP needs a chosen account and location (none while loading). */
export function canCreateReservedIp(form: {
  account: string;
  location: string;
}): boolean {
  return form.account !== "" && form.location.trim() !== "";
}
