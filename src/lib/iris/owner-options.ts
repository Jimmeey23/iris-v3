import { EMPLOYEES, type Employee } from "./types";
import { allowedSentence, isAboutTrainer, trainerRouteFor } from "./trainer-routing";

type Subject = { category?: string | null; title?: string | null; description?: string | null; studioCode?: string | null; collectedInfo?: unknown };

/** Who can be picked as an owner. A ticket about a trainer only offers their managers and admins. */
export function ownerOptions(t: Subject): { people: Employee[]; limited: string | null } {
  if (!isAboutTrainer(t)) return { people: EMPLOYEES, limited: null };
  const route = trainerRouteFor(t, EMPLOYEES);
  return {
    people: route.allowed.map((id) => EMPLOYEES.find((e) => e.id === id)).filter((e): e is Employee => Boolean(e)),
    limited: `This is about a trainer, so it can only go to ${allowedSentence(route, EMPLOYEES)}.`,
  };
}
