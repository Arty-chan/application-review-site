/**
 * Single source of truth for what's known about a company's hiring process, and
 * who gets to see it:
 *
 * - companyAttributes: tri-state facts about the company itself (Yes / No /
 *   Unknown), set on the add/edit company form.
 * - reviewReports: things reviewers report by ticking a box on their review,
 *   shown on each company as the number of reviewers who reported it.
 * - reviewsSetting: who can read the reviews themselves.
 * - companyNotesSetting: who can read each company's free-text notes.
 * - addCompaniesSetting: who can add companies.
 * - memberNamesSetting: who can see members' names, on reviews and on who last
 *   updated each company.
 * - invitingSetting: who can invite people.
 * - importPageSetting, exportSetting: who can use the Import page, and export
 *   companies from it.
 *
 * The company page, the search results, the search filters, and the forms all
 * loop over these lists rather than naming fields individually.
 *
 * Who can see each one is set by admins on the Admin page (stored in the
 * database — see src/lib/visibility.ts). The `defaultVisibility` here applies
 * only until an admin first saves those settings.
 *
 * IMPORTANT: visibility has to be enforced server-side too, not just in what the
 * UI renders. The search route checks it before honoring a filter param, so a
 * hidden item can't be filtered on by typing the param into the URL; and the
 * company form only shows and saves the attributes its editor can see.
 */

import { roles } from '../db/schema.js';

export type Role = typeof roles[number];

/** Who can see something, as offered on the Admin page: everyone, or the lowest
 * role that can — every role after it in `roles` can too. In that order, from
 * the most people to the fewest. */
export const visibilityLevels = [
  { value: 'public', label: 'Everyone' },
  { value: 'contributor', label: 'Contributor' },
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
] as const satisfies readonly { value: 'public' | Role; label: string }[];

export type Visibility = typeof visibilityLevels[number]['value'];

/** The signed-in user, or null/undefined for an anonymous visitor. */
export type Viewer = { role: Role } | null | undefined;

/** Whether the viewer is signed in with this role or a higher one. */
export function hasRole(viewer: Viewer, role: Role): boolean {
  return !!viewer && roles.indexOf(viewer.role) >= roles.indexOf(role);
}

export function isAdmin(viewer: Viewer): boolean {
  return hasRole(viewer, 'admin');
}

export function canView(visibility: Visibility, viewer: Viewer): boolean {
  return visibility === 'public' || hasRole(viewer, visibility);
}

/** Whether visibility a lets in nobody that b doesn't: the same level, or a
 * later one in visibilityLevels. */
export function isAtLeast(a: Visibility, b: Visibility): boolean {
  const order: Visibility[] = visibilityLevels.map((l) => l.value);
  return order.indexOf(a) >= order.indexOf(b);
}

/** Anything whose visibility admins can set. Every key is unique across all of them. */
export interface VisibilitySettingDef {
  key: string;
  label: string;
  /** Optional helper text shown next to the label — e.g. clarifying criteria */
  helpText?: string;
  defaultVisibility: Visibility;
  /** The choices the Admin page offers for it, when not all of them. */
  levels?: Visibility[];
}

// ---------- Company attributes ----------

export interface CompanyAttributeDef extends VisibilitySettingDef {
  /** Matches the corresponding column name on companies in src/db/schema.ts.
   * The company form and the Import page only show and save it for people who
   * can see it. */
  key:
    | 'hiresRemote'
    | 'listsSalary'
    | 'requiresTakeHome'
    | 'requires5PlusCalls'
    | 'requiresWorkTrial'
    | 'activelyHiring'
    | 'publicHiringProcess'
    | 'postsGhostJobs';
  /** How the search can filter on it: 'require' shows only companies where it's
   * Yes; 'exclude' hides companies where it's Yes. */
  filter: 'require' | 'exclude' | null;
}

export const companyAttributes: CompanyAttributeDef[] = [
  { key: 'hiresRemote', label: 'Hires remote', defaultVisibility: 'public', filter: 'require' },
  { key: 'listsSalary', label: 'Lists salary', defaultVisibility: 'public', filter: 'require' },
  { key: 'requiresTakeHome', label: 'Requires take-home', defaultVisibility: 'public', filter: 'exclude' },
  { key: 'requires5PlusCalls', label: 'Requires 5+ calls', defaultVisibility: 'public', filter: 'exclude' },
  { key: 'requiresWorkTrial', label: 'Requires work trial', defaultVisibility: 'public', filter: 'exclude' },
  {
    key: 'activelyHiring',
    label: 'Actively hiring',
    helpText: 'Criteria: Yes: 5+ roles open, No: 0 open',
    defaultVisibility: 'public',
    filter: 'require',
  },
  {
    key: 'publicHiringProcess',
    label: 'Publishes hiring process',
    helpText: 'Stages are listed on the job description or website',
    defaultVisibility: 'public',
    filter: 'require',
  },
  {
    key: 'postsGhostJobs',
    label: 'Posts ghost jobs',
    helpText: 'Job listings for roles that aren\'t actually being filled',
    defaultVisibility: 'public',
    filter: 'exclude',
  },
];

// ---------- Review reports ----------

export interface ReviewReportDef extends VisibilitySettingDef {
  /** Matches the corresponding boolean column on reviews in src/db/schema.ts.
   * Its visibility covers how many reviewers reported it for a company, and the
   * report on individual reviews (which also need the reviews' own visibility).
   * Any reviewer can still report it — this only limits who sees it. */
  key: 'noReplyAfterApplication' | 'noReplyAfterCall';
}

export const reviewReports: ReviewReportDef[] = [
  { key: 'noReplyAfterApplication', label: 'No reply after application', defaultVisibility: 'public' },
  { key: 'noReplyAfterCall', label: 'No reply after a call', defaultVisibility: 'public' },
];

// ---------- Company notes ----------

/** Who can read each company's free-text notes. The company form and the
 * Import page only show and save them for people who can see them. */
export const companyNotesSetting: VisibilitySettingDef = {
  key: 'generalNotes', // the notes' column on companies in src/db/schema.ts
  label: 'Notes',
  helpText: "The notes on each company's page. People who can add or edit companies can only write or change notes if they can see them.",
  defaultVisibility: 'contributor',
};

/** The levels offered for something only signed-in people can do. */
const signedInLevels: Visibility[] = ['contributor', 'editor', 'admin'];

/** Who can add a company, with the Add company form. Editing a company is
 * always for editors and up, whatever this is set to. */
export const addCompaniesSetting: VisibilitySettingDef = {
  key: 'addCompanies',
  label: 'Adding companies',
  helpText: 'Adding a company with the Add company form. Editing companies is always for editors and admins.',
  defaultVisibility: 'editor',
  levels: signedInLevels,
};

// ---------- Members ----------

/** Who can send invites. Whoever can chooses the new member's role: their own,
 * or a lower one (see src/routes/invites.ts). */
export const invitingSetting: VisibilitySettingDef = {
  key: 'inviting',
  label: 'Inviting people',
  helpText: 'Sending invites from the Invite page. Whoever can invite chooses the new member\'s role: their own, or a lower one.',
  defaultVisibility: 'contributor',
  levels: signedInLevels,
};

// ---------- Import and export ----------

/** Who can use the Import page, to bulk-add companies from CSV — so it can't be
 * set to more people than adding companies is (checked when the Admin page saves). */
export const importPageSetting: VisibilitySettingDef = {
  key: 'importPage',
  label: 'Import page',
  helpText: 'Bulk-adding companies from CSV (so it can\'t be open to more people than Adding companies). Filling in the details of companies already listed is always for editors and admins.',
  defaultVisibility: 'admin',
  levels: signedInLevels,
};

/** Who can export every company as CSV, from the Import page — so it can't be
 * set to more people than that page is (checked when the Admin page saves).
 * Each person's export leaves out what they can't see. */
export const exportSetting: VisibilitySettingDef = {
  key: 'exportCompanies',
  label: 'Export companies',
  helpText: 'Downloading every company as CSV, from the Import page (so it can\'t be open to more people than that page). Leaves out what the person exporting can\'t see.',
  defaultVisibility: 'admin',
  levels: signedInLevels,
};

// ---------- Reviews ----------

/** Who can read reviews: their text and star ratings, each company's average
 * rating, and sorting the search by rating. Anyone signed in can still write one,
 * and always sees their own (to edit or delete it) — this only limits who reads
 * other people's. Reviewers' display names have their own setting:
 * memberNamesSetting. */
export const reviewsSetting: VisibilitySettingDef = {
  key: 'reviews',
  label: 'Reviews and ratings',
  helpText: 'Review text and stars, company averages, and sorting by rating. Everyone always sees their own review. Reviewers\' names have their own setting: Names.',
  defaultVisibility: 'public',
};

/** Who can see members' display names: reviewers' names on their reviews, and
 * who last updated each company. Anyone else sees MASKED_NAME in place of a
 * reviewer's name, and no name at all for the company — except that everyone
 * always sees their own name. */
export const memberNamesSetting: VisibilitySettingDef = {
  key: 'memberNames',
  label: 'Names',
  helpText: `Reviewers' names on their reviews, and who last updated each company. Anyone else sees "[Masked]" in place of a reviewer's name. Everyone always sees their own name.`,
  defaultVisibility: 'contributor',
};

/** Shown in place of a reviewer's display name to anyone memberNamesSetting
 * doesn't let see it, other than the reviewer. */
export const MASKED_NAME = '[Masked]';
