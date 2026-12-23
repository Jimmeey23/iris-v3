/**
 * Search boxes let staff type a name Momence doesn't have; the picker marks it with the id
 * "manual". That is not an identity: storing it made every hand-typed member look like the
 * same person, so unrelated tickets were linked as "same member".
 */
export const MANUAL_ID = "manual";
export const realMomenceId = (id: unknown): string | undefined =>
  typeof id === "string" && id.trim() && id.trim().toLowerCase() !== MANUAL_ID ? id.trim() : undefined;
