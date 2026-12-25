import { staffDomains } from "@/lib/iris/email-intake";

/**
 * Who IRIS may email: staff, never members. Checked when mail is queued and again when it is
 * sent, so a wrong address on an employee record can't take ticket mail outside the company.
 *
 * Allowed: the staff domains (STAFF_EMAIL_DOMAINS, else the built-in ones), the sign-in domains
 * (ALLOWED_EMAIL_DOMAINS), and individual addresses in ALLOWED_EMAILS or
 * FEEDBACK_DEVELOPER_EMAIL. Add a staff member's personal address to ALLOWED_EMAILS.
 */
const list = (v: string | undefined) =>
  (v ?? "").split(",").map((x) => x.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);

/** One bare address: nothing that could add a header, a recipient or an SMTP command. */
const PLAIN = /^[^\s<>(),;:"\\@\x00-\x1f]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export function isStaffRecipient(address: string | null | undefined): boolean {
  const a = (address ?? "").toLowerCase();
  if (!PLAIN.test(a)) return false;
  const domain = a.slice(a.lastIndexOf("@") + 1);
  if (staffDomains().includes(domain) || list(process.env.ALLOWED_EMAIL_DOMAINS).includes(domain)) return true;
  return [...list(process.env.ALLOWED_EMAILS), ...list(process.env.FEEDBACK_DEVELOPER_EMAIL)].includes(a);
}

export function assertPlainAddress(address: string): void {
  if (!PLAIN.test(address)) throw new Error("Not sent: the recipient is not a valid email address");
}

export function assertStaffRecipient(address: string): void {
  if (!isStaffRecipient(address)) throw new Error("Not sent: the recipient is not a staff address (see ALLOWED_EMAILS)");
}
