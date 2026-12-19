import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, transaction } from '../db/client.js';
import { users, roles } from '../db/schema.js';
import { requireLevel, type CurrentUser } from '../middleware/auth.js';
import { inviteLimiter } from '../middleware/rate-limit.js';
import { createToken } from '../lib/tokens.js';
import { sendInviteEmail } from '../lib/email.js';
import { emailField, roleField } from '../lib/account-fields.js';
import { invitingSetting, type Role } from '../config/company-attributes.js';
import { visibilityOf } from '../lib/visibility.js';

export const inviteRouter = Router();

// Inviting is for whoever the admin Settings allow — never anyone signed out.
const requireInviteAccess = requireLevel(() => visibilityOf(invitingSetting));

/** The roles someone can invite people as: their own, or any lower one. */
function invitableRoles(user: CurrentUser): Role[] {
  return roles.slice(0, roles.indexOf(user.role) + 1);
}

function renderInvitePage(req: Request, res: Response, outcome: { message?: string; error?: string } = {}, status = 200) {
  res.status(status).render('auth/invite', { roleChoices: invitableRoles(req.currentUser!), ...outcome });
}

// A contributor's form has no role field: they can only invite contributors.
const inviteSchema = z.object({ email: emailField, role: roleField.optional() }).strict();

inviteRouter.get('/invites', requireInviteAccess, (req, res) => {
  renderInvitePage(req, res);
});

inviteRouter.post('/invites', requireInviteAccess, inviteLimiter, async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) {
    return renderInvitePage(req, res, { error: 'Enter a valid email.' }, 400);
  }
  const role = parsed.data.role ?? 'contributor';
  if (!invitableRoles(req.currentUser!).includes(role)) {
    return renderInvitePage(req, res, { error: `You can't invite someone as ${role}.` }, 400);
  }

  // An account with a password has accepted its invite. One without is an
  // invite never accepted (perhaps expired): it's sent again, and the new invite
  // replaces the old one, role included.
  const existing = await db.query.users.findFirst({ where: eq(users.email, parsed.data.email) });
  if (existing?.passwordHash) {
    return renderInvitePage(req, res, { message: `${parsed.data.email} is already a member.` });
  }

  // A new account and its invite token together or not at all.
  const token = transaction((tx) => {
    if (existing) tx.update(users).set({ role }).where(eq(users.id, existing.id)).run();
    const userId = existing?.id ?? tx.insert(users).values({
      email: parsed.data.email,
      role,
      invitedBy: req.currentUser!.id,
      createdAt: new Date(),
    }).returning().get().id;
    return createToken(userId, 'invite_setup', tx);
  });
  // Sent only once the transaction has committed — an email can't be rolled back.
  await sendInviteEmail(parsed.data.email, token);

  renderInvitePage(req, res, { message: `Invite sent to ${parsed.data.email} as ${role}.` });
});
