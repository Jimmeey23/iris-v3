/**
 * Who may own a ticket about a trainer.
 *
 * It goes to the trainer's own reporting manager (with the other Mumbai head trainer as
 * co-owner for Mumbai), then Anisha, then Mitali. Any admin may also be given one. Nobody
 * else ever is: not the trainer it is about, not another trainer, not other staff.
 *
 * Pure: no I/O.
 */
import { PEOPLE as P } from "./people";

export type StaffMember = {
  id: string;
  name: string;
  departmentCode: string;
  /** The manager's full name, as stored on the employee record. */
  reportingManager?: string | null;
  isAdmin?: boolean;
};

const MUMBAI_HEADS: string[] = [P.mrigakshi, P.vivaran];
const BENGALURU_HEADS: string[] = [P.pushyank];
/** Head trainers and the master trainer: the only people here without an admin login. */
export const TRAINING_LEADS: string[] = [...MUMBAI_HEADS, ...BENGALURU_HEADS, P.anisha];
/** Admins the pickers offer. The server also accepts anyone whose login is an admin. */
export const DEFAULT_ADMINS: string[] = [P.mitali, P.saachi, P.jimmeey];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Training staff named in a text, by full name or first name. */
export function trainersNamed(text: string, staff: readonly StaffMember[]): string[] {
  if (!text.trim()) return [];
  return staff
    .filter((e) => e.departmentCode === "TRN")
    .filter((e) => {
      const first = e.name.trim().split(/\s+/)[0];
      return first.length > 2 && new RegExp(`(?<![\\p{L}])${esc(first)}(?![\\p{L}])`, "iu").test(text);
    })
    .map((e) => e.id);
}

/**
 * The trainer(s) the ticket is about. The answer to "which trainer" wins, then a
 * "Trainer: …" line, then names in the text. A head trainer mentioned next to one of
 * their trainers is taken as the person who was told, not the subject.
 */
export function trainerSubjects(i: { trainerName?: string | null; title?: string | null; description?: string | null }, staff: readonly StaffMember[]): string[] {
  const stated = trainersNamed(i.trainerName ?? "", staff);
  if (stated.length) return stated;
  const line = /^\s*(?:trainer|instructor)(?: name)?\s*:\s*(.+)$/im.exec(i.description ?? "")?.[1];
  const written = trainersNamed(line ?? "", staff);
  if (written.length) return written;
  const named = trainersNamed(`${i.title ?? ""}\n${i.description ?? ""}`, staff);
  const others = named.filter((id) => !TRAINING_LEADS.includes(id));
  return others.length ? others : named;
}

export type TrainerRoute = {
  /** Lead owner first. */
  owners: string[];
  /** Who it moves to when it runs late, in order. */
  chain: string[];
  /** The trainer(s) it is about: never an owner. */
  subjects: string[];
  /** Everyone who may own it, admins included. */
  allowed: string[];
};

export function trainerRoute(i: { subjects: string[]; city: "Mumbai" | "Bengaluru" | null; staff: readonly StaffMember[] }): TrainerRoute {
  const free = (id: string) => !i.subjects.includes(id);
  const managers = [
    ...new Set(
      i.subjects
        .map((id) => i.staff.find((e) => e.id === id)?.reportingManager)
        .map((name) => i.staff.find((e) => name && e.name === name)?.id)
        .filter((id): id is string => Boolean(id) && TRAINING_LEADS.includes(id!) && id !== P.anisha),
    ),
  ];
  // The subject runs a team themself: it goes over their head, not to a fellow head trainer.
  const aboutLead = i.subjects.some((id) => TRAINING_LEADS.includes(id));
  const byCity = i.city === "Bengaluru" ? BENGALURU_HEADS : MUMBAI_HEADS;
  const heads = aboutLead
    ? []
    : managers.length
      ? [...new Set([...managers, ...(managers.some((m) => MUMBAI_HEADS.includes(m)) ? MUMBAI_HEADS : [])])]
      : byCity;
  const ladder = [P.anisha, P.mitali].filter(free);
  const owners = heads.length ? heads : ladder.slice(0, 1);
  const chain = ladder.filter((id) => !owners.includes(id));
  // Neither the trainer nor the studio is known yet: any head trainer may be the right one.
  const open = !aboutLead && !managers.length && !i.city ? [...MUMBAI_HEADS, ...BENGALURU_HEADS] : [];
  const admins = [...DEFAULT_ADMINS, ...i.staff.filter((e) => e.isAdmin).map((e) => e.id)].filter(free);
  return { owners, chain, subjects: i.subjects, allowed: [...new Set([...owners, ...open, ...chain, ...admins])] };
}

/** Is this ticket about a trainer, whatever team ends up handling it? */
export function isAboutTrainer(t: { category?: string | null; collectedInfo?: unknown }): boolean {
  if (t.category === "Trainer Feedback") return true;
  const routing = (t.collectedInfo as { _routing?: { rule?: string } } | null | undefined)?._routing;
  return routing?.rule === "trainer";
}

/** The trainer named in the intake answers or template form. */
export function statedTrainer(collected: unknown): string | null {
  const c = (collected ?? {}) as { intake?: { trainer?: { name?: string } | null; details?: Record<string, unknown> }; templateValues?: Record<string, unknown> };
  const v = c.intake?.trainer?.name ?? c.intake?.details?.trainer ?? c.templateValues?.trainer ?? c.templateValues?.trainerName ?? c.templateValues?.instructor;
  return typeof v === "string" && v.trim() ? v : null;
}

const BENGALURU = new Set(["KHB", "CCB"]);
const MUMBAI = new Set(["KH", "SHQ", "CTS", "PU"]);
export function studioCityOf(code?: string | null, city?: string | null): "Mumbai" | "Bengaluru" | null {
  if (code && BENGALURU.has(code)) return "Bengaluru";
  if (code && MUMBAI.has(code)) return "Mumbai";
  if (city) return /beng|bangal/i.test(city) ? "Bengaluru" : /mumbai|bombay/i.test(city) ? "Mumbai" : null;
  return null;
}

/** The route for a ticket already described by its fields. */
export function trainerRouteFor(
  t: { title?: string | null; description?: string | null; studioCode?: string | null; studioCity?: string | null; collectedInfo?: unknown },
  staff: readonly StaffMember[],
): TrainerRoute {
  const subjects = trainerSubjects({ trainerName: statedTrainer(t.collectedInfo), title: t.title, description: t.description }, staff);
  return trainerRoute({ subjects, city: studioCityOf(t.studioCode, t.studioCity), staff });
}

/** "Mrigakshi, Vivaran, Anisha or an admin" */
export function allowedSentence(route: TrainerRoute, staff: readonly StaffMember[]): string {
  const admins = new Set([...DEFAULT_ADMINS, ...staff.filter((e) => e.isAdmin).map((e) => e.id)]);
  const names = route.allowed.filter((id) => !admins.has(id)).map((id) => staff.find((e) => e.id === id)?.name ?? id);
  return names.length ? `${names.join(", ")} or an admin` : "an admin";
}
