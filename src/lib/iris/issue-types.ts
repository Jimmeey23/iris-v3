import { CATEGORY_MAP } from "./constants";

/**
 * The short list staff pick from when reporting an issue.
 *
 * Tickets keep the full category and sub-category they always had, so history, reports,
 * routing and templates are unchanged. Each type here files under one of those pairs
 * (`category` / `subcategory`) and also stands for the near-duplicates listed in `covers`:
 * a ticket the AI files as "Mic Not Working" is shown as "Sound, mic or music" and keeps its
 * exact sub-category.
 *
 * Every pair in CATEGORY_MAP belongs to exactly one type (checked by scripts/unit/issue-types.test.ts).
 */
export type IssueType = {
  id: string;
  group: string;
  label: string;
  category: string;
  subcategory: string;
  /** Other "Category|Subcategory" pairs this type stands for. */
  covers: string[];
};

const C = {
  SC: "Scheduling", CE: "Class Experience", TF: "Trainer Feedback", RM: "Repair and Maintenance",
  SA: "Studio Amenities and Facilities", OS: "Operating Systems", TI: "Tech Issues", PM: "Pricing and Memberships",
  CS: "Customer Service and Communication", BF: "Brand Feedback", SS: "Safety and Security", TL: "Theft and Lost Items",
  MI: "Miscellaneous", IO: "Internal Operations & Admin",
} as const;
type Pair = `${keyof typeof C}:${string}`;

/** label, the pair new tickets are filed under, then the pairs it also stands for. */
type Row = [label: string, files: Pair, ...covers: Pair[]];

const GROUPS: Array<[group: string, rows: Row[]]> = [
  ["Repairs and equipment", [
    ["Bike or cycle shoes", "RM:PowerCycle Bike Malfunction & Repairs", "RM:Cycle Shoes & Cleats"],
    ["Weights, bands or other equipment", "RM:Strength Studio Equipment Repairs", "RM:Resistance Bands & Small Equipment Repairs", "RM:TFA Malfunction", "MI:Misplaced Equipment", "SA:Equipment Layout / Weights Arrangement", "SA:Availability of Gym Accessories"],
    ["Sound, mic or music", "RM:Audio, Mic & Headphone Malfunction", "CE:Audio Issues", "RM:Music System Too Loud/Low", "TI:Speakers Static Noise", "TI:Mic Not Working", "TI:Studio Music Preferences", "MI:Music Volume Issues", "MI:Background Music Selection"],
    ["AC, heat or ventilation", "RM:AC & Ventilation Repairs", "CE:Studio Temperature Too Hot/Cold", "SA:Ventilation Poor", "SA:Air Quality Poor", "SA:Ventilation and Air Quality", "MI:Temperature Control Inconsistency", "MI:Cold Air Drafts"],
    ["Lights, power or electrics", "RM:Electrical & Power Issues", "RM:DG / Generator Service", "MI:Mobile Charging Stations", "RM:Studio Lighting Malfunction & Repairs", "MI:Lighting Preferences"],
    ["Washroom, plumbing or water", "RM:Washroom & Plumbing Repairs", "RM:Water Dispenser Issues", "SA:Shower Water Pressure", "SA:Steam Room Not Working"],
    ["Doors, locks, glass or fixtures", "RM:Doors, Locks & Fixture Repairs", "RM:Glass, Window & Mirror Damage"],
    ["Walls, floors or building work", "RM:Wall Seepage, Paint & Civil Work", "RM:Flooring Damage & Replacement", "RM:Damage Caused by Vendor / Third Party", "RM:Planned Studio Closure for Repairs / Renovation", "MI:Construction Noise Nearby"],
    ["Something else is broken", "RM:General Studio Repairs & Maintenance", "RM:Vending Machine Out of Stock", "RM:Pantry & Laundry Appliances"],
  ]],
  ["Cleanliness and comfort", [
    ["Cleaning, hygiene or bad smell", "RM:Housekeeping & Cleaning Issues", "SA:Cleanliness and Hygiene", "SA:Member Lounge Cleanliness", "RM:Staff Uniforms Not Clean", "SA:Studio Odour and Aroma", "CE:Bad Odour", "RM:Air Fresheners Too Strong", "MI:Scent Sensitivities"],
    ["Pests", "RM:Pest Control Needed"],
    ["Towels, toiletries or supplies", "RM:Toiletries and Supplies Low", "RM:Towel Availability Issues", "TL:Missing Towels"],
    ["Lockers or storage", "SA:Locker Availability", "MI:Personal Storage Lockers Needed", "TL:Safe Storage for Client Bags"],
    ["Valet, parking, lift or access", "SA:Valet Issues", "MI:Building Lift, Access & Parking", "MI:Road Works / Traffic Affecting Arrivals", "MI:Outdoor Signage Visibility"],
    ["Lounge, lobby or refreshments", "SA:Smoothie Bar and Refreshments", "RM:Additional Waiting Area Seating", "RM:Uncomfortable Lounge Seating", "TL:Coffee and Refreshments Options", "MI:Overcrowding in Lobby", "MI:Studio Decor and Ambience", "MI:Child-Friendly Facilities", "MI:Customer Flow Management", "SA:Sustainable and Eco-Friendly Practices"],
    ["Noise complaint from neighbours", "MI:Noise Complaints from Neighbors"],
  ]],
  ["Class experience", [
    ["Class too crowded", "CE:Overcrowding in Class"],
    ["Class level, pace or format", "CE:Class Flow and Pacing", "CE:Class Format Satisfaction", "CE:Class Duration Suitability", "CE:Adjustments for Different Fitness Levels", "CE:Challenges in Following Instructor", "CE:Class Frequency and Format Preference", "CE:Class Variety and Themes", "CE:Attendance for Workshops"],
    ["Teaching or cueing in a class", "CE:Demonstration and Visual Cues", "CE:Modifications in Routine", "CE:Engagement with Clients", "CE:Hands-on Adjustments", "CE:Knowledge and Competence", "CE:Brand Language Usage", "CE:Grooming and Appearance", "CE:Instructor Energy and Motivation"],
  ]],
  ["Trainer feedback", [
    ["Trainer late or did not show", "TF:Trainer No-Show / Late Arrival", "TF:Trainer Punctuality Issues", "TF:Trainer Reporting-Time Breach (arrived inside buffer)", "TF:Trainer No-Show – Cover Arranged", "TF:Class Ending on Time"],
    ["Trainer behaviour", "TF:Trainer Behaviour", "TF:Trainer Hygiene", "TF:Trainer Forgot Names", "TF:Feedback Handling"],
    ["Coaching, cueing or knowledge", "TF:Trainer Focus on Individual Needs", "TF:Modifications in Routine", "TF:Engagement with Clients", "TF:Hands-on Adjustments", "TF:Too Many Corrections vs. Too Few", "TF:Trainer Encouragement", "TF:Injury Prevention and Safety", "TF:Pre and Post-Class Outreach", "TF:Emergency Preparedness", "TF:Knowledge and Competence", "TF:Demonstration and Visual Cues", "TF:Brand Language Usage"],
    ["Trainer's intensity or music", "TF:Class Intensity Too High/Low", "TF:Instructor Music Balance & Schedule Fit", "TF:Trainer Experience and Intensity Consistency"],
    ["Trainer assessment or availability", "TF:Trainer Assessment / Evaluation Submission", "TF:Trainer Availability"],
  ]],
  ["Schedule and booking", [
    ["Class timing or studio hours", "SC:Time Change", "SC:Studio Timings", "SC:Session Length", "SC:Early Morning/Late Night Class Availability", "SC:Weekend vs. Weekday Class Balance", "SC:Holiday and Festival Class Planning", "SA:Holiday-Themed Classes", "SC:Class Schedule Delay / Internal Follow-up", "SC:Class Capacity & Schedule Gaps"],
    ["More or different classes wanted", "SC:Additional Classes", "SC:Level Change", "SC:Trainer Preferences"],
    ["Class full or waitlist", "SC:Class Capacity Issues", "SC:Waitlist Concerns", "SC:Class Overbooking / Unregistered Attendance"],
    ["Class or trainer changed", "SC:Trainer Substitutions", "SC:Class Substitutions"],
    ["Class cancelled at short notice", "SC:Last-minute Cancellations"],
    ["Booking, cancelling or late-arrival rules", "SC:Cancellation Policy", "SC:Booking Restrictions", "SC:Late Arrival Policy", "SC:Rescheduling Flexibility", "SC:Special Request Accommodations", "CS:Class Restriction / Eligibility Complaint"],
    ["Booking missing or wrong", "SC:Booking Confirmation Issues", "TI:Wrong Class Bookings"],
    ["Private, group or event booking", "SC:Private Group Booking / Guestlist Management", "SC:Workshop / Event Capacity & Planning", "CS:Group / Friends Booking Complaint"],
  ]],
  ["Payments and pricing", [
    ["Wrong charge or failed payment", "TI:Incorrect Charges on Account", "TI:Auto-Debit Incorrect Charges", "TI:Payment Processing Delays", "OS:Stripe and Razorpay", "PM:Auto-Renewal Concerns"],
    ["Refund request", "PM:Refund and Cancellation Policy Issue"],
    ["Invoice or receipt", "TI:Digital Receipts and Invoices"],
    ["Price, offer or terms question", "PM:Price Transparency", "PM:Discounts and Offers Confusion", "PM:Add-on Services Pricing Clarity", "PM:Private Session Pricing", "PM:Lack of Payment Plan Options", "PM:Referral Discount Issues", "PM:Holiday and Special Pricing Clarity", "PM:Corporate Wellness Program Pricing", "PM:Pricing for International Clients", "PM:Special Group Discounts", "PM:Loyalty Program Issues", "PM:Studio Location & Pricing Preference", "PM:Transparency in TandC/", "BF:Perception of Pricing Value"],
    ["Cash, deposit or till", "IO:Cash Deposit Discrepancy / Reconciliation", "IO:Client Payment Held by Staff / Not Deposited", "IO:Petty Cash Request", "OS:Cash Counting Machine Issues", "OS:POS System Malfunctions"],
    ["Vendor bill to approve or pay", "IO:Vendor Bill / Invoice Approval Query"],
    ["Refund or discount given against policy", "PM:Policy Non-Compliance / Unauthorised Refunds"],
  ]],
  ["Memberships and packages", [
    ["Freeze or pause a membership", "PM:Membership Pause and Freeze Policy"],
    ["Extend or start a package", "PM:Package / Membership Extension Request", "PM:Medical / Injury Extension Request", "PM:Class Pack Expiry Confusion", "PM:Package Start Date / Activation Request"],
    ["Upgrade, downgrade or custom plan", "PM:Membership Upgrade/Downgrade", "PM:Custom Package / Plan Request", "PM:Membership Flexibility", "PM:Barter / Content-Creator Package Request"],
    ["Transfer to another person or city", "PM:Package / Membership Transfer to Another Person", "PM:Inter-City / Studio Membership Transfer (Relocation)"],
    ["Cancel a membership", "PM:Membership Cancellation / Discontinuation Request"],
    ["Credits or free classes missing", "PM:Complimentary / Bonus Classes Not Added", "PM:Class Credit Carry-over Between Packages", "PM:Money Credit Conversion / Calculation"],
  ]],
  ["App, website and devices", [
    ["App, website or login problem", "TI:App Performance Bugs", "OS:Website Glitches", "OS:Software Bugs", "OS:System Delays", "OS:Mobile App UI/UX Issues", "OS:Mobile App Freezing", "OS:Technical Assistance", "TI:Website Navigation Difficulties", "SA:Integration Issues", "TI:Password and Login Issues"],
    ["Can't book online", "TI:Booking System Errors", "OS:Error in Class Listings", "OS:Moments Notice"],
    ["Attendance or class count wrong", "OS:Attendance Record Discrepancies", "OS:Difficulty Tracking Sessions", "OS:Missed Sessions Not Recorded", "RM:Attendance / Check-in Discrepancy"],
    ["Messages or notifications", "TI:Notifications Not Received", "OS:Delayed Notifications", "OS:Yellow Messenger"],
    ["Wi-Fi or internet", "TI:Studio Wi-Fi Not Working", "SA:Wi-Fi Slow", "OS:Router Connectivity"],
    ["Laptop, iPad or phone", "TI:Laptops Not Functioning", "OS:iPad Functionality", "TI:Phones Not Working"],
    ["Online class quality", "TI:Online Class Streaming Buffering", "TI:Virtual Class Video Quality"],
    ["Staff system or access", "IO:System / Tool Access Request", "IO:HRIS & Shift Tooling Access (Zoho Shift)", "OS:CRM System Errors"],
  ]],
  ["Service and communication", [
    ["Slow or no reply", "CS:Delay in Response", "CS:Response Time to Queries", "CS:Follow-up Post Inquiry", "CS:Late Response to Complaints", "MI:Social Media Response Time"],
    ["Staff attitude or service", "CS:Front Desk Attitude", "CS:Friendliness and Approachability", "CS:Call Handling Etiquette", "CS:Tone & Clarity of Written Communication", "CS:Training of Customer Service Team"],
    ["Wrong or unclear information", "CS:Miscommunication on Offers", "CS:Clarity in Policies", "CS:Over-promising and Under-delivery", "CS:Knowledge of Membership Policies"],
    ["Complaint not resolved", "CS:Unresolved Complaints", "CS:Handling of Complaints", "CS:Feedback Follow-up Process", "CS:Compensation for Service Issues", "MI:Feedback Fatigue"],
    ["Bad review", "CS:Response to Negative Reviews"],
    ["Difficult member behaviour", "CS:Disruptive / Abusive Member Behaviour", "CS:Competitor Solicitation / Client Poaching"],
    ["Lead or sales follow-up", "CS:Lead Follow-up / Missing Contact Details", "CS:Lead Conversion / Engagement Strategy", "CS:Lead Management / Sales Tracking", "CS:Training of Sales Team", "CS:Customer Retention Strategies", "CS:Proactive Client Engagement"],
  ]],
  ["Marketing and events", [
    ["Hosted class feedback", "BF:Hosted Class Feedback"],
    ["Hosted class or event leads", "IO:Hosted Class / Event Lead Capture & Tracking", "BF:Post-Event Lead Reporting"],
    ["Advert, social post or brand message", "BF:Marketing Message Accuracy", "BF:Social Media Engagement", "BF:Advertising Consistency", "BF:Brand Positioning", "BF:Brand Identity Consistency", "BF:Brand Tone Consistency", "BF:Newsletter Effectiveness", "BF:Brand Perception in Market", "BF:Branded Content Guidelines", "TI:Social Media Glitches"],
    ["Posters, print or branding", "BF:Marketing Collateral Production & Review", "BF:Staff Wearing Incorrect Branding"],
    ["Partnership, corporate or influencer", "BF:Partnership / Collab Approval", "BF:Collaborations and Partnerships", "BF:Influencer Engagement", "IO:B2B / Corporate Wellness Ops Feedback"],
    ["Events, perks or member recognition", "BF:Member Recognition Efforts", "BF:Member Recognition Events", "BF:Brand Event Participation", "BF:Client Testimonials Management", "BF:Client Loyalty Recognition", "SA:Community Events and Social Engagement", "SA:Fitness Challenges and Rewards", "SA:Additional Membership Perks"],
    ["Boutique or merchandise", "RM:Retail & Boutique Stock Replenishment", "SA:Boutique Availability Issues", "BF:Merchandise Quality", "BF:Merchandise Display Issues"],
  ]],
  ["Safety and lost items", [
    ["Injury, illness or medical emergency", "SS:Handling of Medical Emergencies", "SS:First Aid Kit Availability", "CE:Member Injury During Class", "CE:Physical Discomfort During Class (cramping / dizziness)"],
    ["Harassment", "SS:Client Harassment Reports", "SS:Harassment Reports"],
    ["Feeling unsafe or a suspicious person", "SS:Personal Safety Concerns", "SS:Suspicious Individuals Inside Studio", "SS:Reporting Suspicious Activity", "SS:Trespassing Concerns", "SS:Staff Security Concerns", "SS:Security Guard Issues", "MI:Late-Night Class Safety"],
    ["Fire, exits or alarms", "RM:Fire Safety Compliance", "SS:Emergency Exits Blocked", "SS:Panic Button Malfunction", "SS:Fire Drills Not Conducted"],
    ["CCTV, entry or ID checks", "SS:CCTV Malfunction", "SS:Unlocked Doors", "SS:Front Desk Not Checking IDs", "SS:Unregistered Walk-ins", "SS:Employee Security Training", "SS:Unauthorized Use of Equipment", "TI:Camera Surveillance Issues"],
    ["Data or privacy", "SS:Data Breach Concerns", "OS:Data Security Issues"],
    ["Theft", "TL:Stolen Personal Items", "TL:Locker Theft", "TL:Items Taken from Boutique", "TL:Staff Theft", "TL:Reporting Stolen Items", "TL:Theft Prevention Measures", "TL:Theft Investigation Process", "TL:Personal Items Taken from Trainer Area", "TL:Issues with Valet Theft", "TL:Theft by Other Members", "TL:Theft During Busy Hours", "TL:Members Taking Extra Equipment"],
    ["Lost property", "TL:Misplaced Valuables", "TL:Items Left Behind by Clients", "TL:Studio Lost and Found Management", "TL:Lost Shoes/Workout Gear", "TL:Clients Forgetting Items in Studio", "SA:Lost and Found Disorganization"],
  ]],
  ["Team and operations", [
    ["Handover or internal communication", "IO:Handover / Shift Reporting Gap", "IO:Internal Communication Gap / Workflow Approval", "IO:Internal Operations Memo / Escalation", "IO:Meeting Notes / Decisions Not Documented", "IO:Marketing ↔ Ops Handoff (schedules, launches, themes)"],
    ["Checklist, audit or procedure", "IO:Quality Assurance Audit / Checklist Sign-off", "IO:SOP & Policy Governance (issue, version, publish)", "RM:Standard Operating Procedure (SOP) - create / update", "SC:Studio Operations / Class Feedback (grid review)", "IO:Post-Class Session Reporting & Feedback Loop"],
    ["Payroll, leave or staff attendance", "IO:Performance Review / Payroll / Leave (HR-Admin)", "IO:Support Staff Punctuality & Attendance", "IO:Staff Welfare & Refreshments", "CE:Attendance for Meetings"],
    ["Report or data request", "IO:Business Intelligence & Report Request"],
    ["Vendor or maintenance contract", "RM:Vendor / AMC Management"],
  ]],
];

const expand = (p: Pair): [string, string] => [C[p.slice(0, 2) as keyof typeof C], p.slice(3)];
const keyOf = (category: string, subcategory: string) => `${category}|${subcategory}`;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const ISSUE_GROUPS: Array<{ group: string; types: IssueType[] }> = GROUPS.map(([group, rows]) => ({
  group,
  types: rows.map(([label, files, ...covers]) => {
    const [category, subcategory] = expand(files);
    return { id: slug(label), group, label, category, subcategory, covers: covers.map((c) => keyOf(...expand(c))) };
  }),
}));
export const ISSUE_TYPES: IssueType[] = ISSUE_GROUPS.flatMap((g) => g.types);

const BY_PAIR = new Map<string, IssueType>();
for (const t of ISSUE_TYPES) for (const k of [keyOf(t.category, t.subcategory), ...t.covers]) BY_PAIR.set(k, t);

/** The type a ticket is shown as. Null for sub-categories outside the built-in list. */
export function issueTypeFor(category: string | null | undefined, subcategory: string | null | undefined): IssueType | null {
  return category && subcategory ? BY_PAIR.get(keyOf(category, subcategory)) ?? null : null;
}

/** Types matching what someone typed: their own words or any older sub-category name. */
export function searchIssueTypes(query: string): IssueType[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return ISSUE_TYPES;
  const scored = ISSUE_TYPES.map((t) => {
    const label = t.label.toLowerCase();
    const all = [label, t.group, t.subcategory, ...t.covers.map((c) => c.split("|")[1])].join(" ").toLowerCase();
    const starts = (text: string, w: string) => (` ${text.replace(/[^a-z0-9]+/g, " ")}`).includes(` ${w}`);
    if (!words.every((w) => starts(all, w))) return null;
    return { t, score: words.filter((w) => starts(label, w)).length };
  }).filter((x): x is { t: IssueType; score: number } => !!x);
  return scored.sort((a, b) => b.score - a.score).map((x) => x.t);
}

/** Pairs no type stands for, and pairs claimed twice. Both should be empty. */
export function issueTypeGaps() {
  const seen = new Map<string, number>();
  for (const t of ISSUE_TYPES) for (const k of [keyOf(t.category, t.subcategory), ...t.covers]) seen.set(k, (seen.get(k) ?? 0) + 1);
  const known = new Set(Object.entries(CATEGORY_MAP).flatMap(([c, subs]) => subs.map((s) => keyOf(c, s))));
  return {
    missing: [...known].filter((k) => !seen.has(k)),
    unknown: [...seen.keys()].filter((k) => !known.has(k)),
    repeated: [...seen].filter(([, n]) => n > 1).map(([k]) => k),
  };
}
