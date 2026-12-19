import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/client.js';
import { companies, reviews, users } from '../../src/db/schema.js';
import { startServer, TestClient, createUser, TEST_PASSWORD } from '../helpers/http.js';
import { saveVisibility } from '../../src/lib/visibility.js';
import type { Role } from '../../src/config/company-attributes.js';

// What each role can do that the others can't: adding, editing and importing
// companies, seeing members' names, and inviting people. (Reviews by
// contributors are covered in reviews.test.ts.)

let baseUrl: string;
let close: () => Promise<void>;
let contributor: TestClient;
let editor: TestClient;
let admin: TestClient;

before(async () => {
  ({ baseUrl, close } = await startServer());
  // One signed-in client per role, shared across tests (the login rate limiter
  // allows 10 attempts per window, so tests don't each log in from scratch).
  [contributor, editor, admin] = await Promise.all([signIn('contributor'), signIn('editor'), signIn('admin')]);
});

after(async () => {
  await close();
});

async function signIn(role: Role) {
  const user = await createUser({ role });
  const client = new TestClient(baseUrl);
  await client.login(user.email, TEST_PASSWORD);
  return client;
}

async function roleOf(email: string) {
  return (await db.query.users.findFirst({ where: eq(users.email, email) }))?.role;
}

describe('companies', () => {
  test("a contributor can't add a company until the Admin page allows it", async () => {
    const res = await contributor.get('/companies/new');
    assert.equal(res.status, 403);
    assert.doesNotMatch((await contributor.get('/')).text, /href="\/companies\/new"/, 'no Add company link');
    assert.equal((await editor.get('/companies/new')).status, 200, 'editors can, by default');

    saveVisibility({ addCompanies: 'contributor' });
    try {
      assert.equal((await contributor.get('/companies/new')).status, 200);
      assert.match((await contributor.get('/')).text, /href="\/companies\/new"/);
    } finally {
      saveVisibility({ addCompanies: 'editor' });
    }
  });

  test('only editors and admins can edit a company', async () => {
    const [company] = await db.insert(companies).values({
      name: 'Role Co', websiteUrl: 'https://role.example', websiteDomain: 'role.example', updatedAt: new Date(),
    }).returning();

    assert.equal((await contributor.get(`/companies/${company.id}/edit`)).status, 403);
    const res = await contributor.post(`/companies/${company.id}`, { name: 'Renamed', websiteUrl: 'role.example' });
    assert.equal(res.status, 403);
    assert.equal((await db.query.companies.findFirst({ where: eq(companies.id, company.id) }))?.name, 'Role Co');
    assert.doesNotMatch((await contributor.get(`/companies/${company.id}`)).text, /Edit company/);

    assert.equal((await editor.get(`/companies/${company.id}/edit`)).status, 200);
    assert.match((await editor.get(`/companies/${company.id}`)).text, /Edit company/);
  });

  test("a contributor's import adds new companies but leaves ones already here alone", async () => {
    const [company] = await db.insert(companies).values({
      name: 'Listed Co', websiteUrl: 'https://listed.example', websiteDomain: 'listed.example', updatedAt: new Date(),
    }).returning();

    saveVisibility({ addCompanies: 'contributor', importPage: 'contributor' });
    try {
      assert.match((await contributor.get('/import')).text, /only editors and admins can fill in/);
      const res = await contributor.post('/import', {
        csv: 'name,websiteUrl,careersUrl\nBrand New Co,brandnew.example,\nListed Co,listed.example,listed.example/jobs',
      });
      assert.match(res.text, /Added 1 and updated 0, of 2 rows\./);
      assert.match(res.text, /Already here, and only editors and admins can fill in its details\./);
      assert.ok(await db.query.companies.findFirst({ where: eq(companies.name, 'Brand New Co') }));
      assert.equal((await db.query.companies.findFirst({ where: eq(companies.id, company.id) }))?.careersUrl, null);
    } finally {
      saveVisibility({ addCompanies: 'editor', importPage: 'admin' });
    }
  });
});

describe("members' names", () => {
  test('follow their own setting, on reviews, on who last updated a company, and in the review form\'s note', async () => {
    const author = await createUser({ role: 'editor', displayName: 'Named Reviewer' });
    const [company] = await db.insert(companies).values({
      name: 'Names Co', websiteUrl: 'https://names.example', websiteDomain: 'names.example',
      updatedBy: author.id, updatedAt: new Date(),
    }).returning();
    await db.insert(reviews).values({
      companyId: company.id, userId: author.id, rating: 8, comment: 'Named review', jobProcessDate: new Date(), createdAt: new Date(),
    });

    const page = async (client: TestClient) => (await client.get(`/companies/${company.id}`)).text;
    assert.match(await page(contributor), /Named Reviewer/, 'signed-in members, by default');
    assert.match(await page(contributor), /Your review will be public, but only signed-in members can see your display name\./);

    saveVisibility({ memberNames: 'editor' });
    try {
      const seen = await page(contributor);
      assert.doesNotMatch(seen, /Named Reviewer/, 'neither on the review nor as who last updated it');
      assert.match(seen, /\[Masked\]/);
      assert.match(seen, /Your review will be public, but only you, editors and admins can see your display name\./);
      assert.match(await page(editor), /by Named Reviewer/);

      // Reviewers always see their own name on their own review.
      const me = await createUser({ role: 'contributor', displayName: 'Contributor Me' });
      await db.insert(reviews).values({
        companyId: company.id, userId: me.id, rating: 6, comment: 'My own review', jobProcessDate: new Date(), createdAt: new Date(),
      });
      const myClient = new TestClient(baseUrl);
      await myClient.login(me.email, TEST_PASSWORD);
      const mine = await page(myClient);
      assert.match(mine, /Contributor Me/);
      assert.doesNotMatch(mine, /Named Reviewer/, "but still not anyone else's");

      // And as who last updated a company.
      const [updated] = await db.insert(companies).values({
        name: 'Updated By Me Co', websiteUrl: 'https://updated-by-me.example', websiteDomain: 'updated-by-me.example',
        updatedBy: me.id, updatedAt: new Date(),
      }).returning();
      assert.match((await myClient.get(`/companies/${updated.id}`)).text, /by Contributor Me/);
      assert.doesNotMatch((await contributor.get(`/companies/${updated.id}`)).text, /Contributor Me/);
    } finally {
      saveVisibility({ memberNames: 'contributor' });
    }
  });
});

describe('reviews', () => {
  test("someone who can't see reviews still sees their own, and only theirs", async () => {
    const other = await createUser({ role: 'editor' });
    const me = await createUser({ role: 'contributor' });
    const [company] = await db.insert(companies).values({
      name: 'Hidden Reviews Co', websiteUrl: 'https://hidden-reviews.example', websiteDomain: 'hidden-reviews.example', updatedAt: new Date(),
    }).returning();
    for (const [user, comment, rating] of [[other, 'Somebody else wrote this', 2], [me, 'I wrote this one', 10]] as const) {
      await db.insert(reviews).values({ companyId: company.id, userId: user.id, rating, comment, jobProcessDate: new Date(), createdAt: new Date() });
    }
    const myClient = new TestClient(baseUrl);
    await myClient.login(me.email, TEST_PASSWORD);

    saveVisibility({ reviews: 'editor' });
    try {
      const mine = (await myClient.get(`/companies/${company.id}`)).text;
      assert.match(mine, /I wrote this one/);
      assert.match(mine, new RegExp(`/companies/${company.id}/reviews/\\d+/edit`), 'to edit it');
      assert.doesNotMatch(mine, /Somebody else wrote this/);
      assert.doesNotMatch(mine, /\(\d+ ratings?\)/, 'no average rating');
      assert.doesNotMatch(mine, /Submit review/, 'and no form for a second review');

      const someoneElse = (await contributor.get(`/companies/${company.id}`)).text;
      assert.doesNotMatch(someoneElse, /I wrote this one|Somebody else wrote this|No reviews yet/);
      const editorSees = (await editor.get(`/companies/${company.id}`)).text;
      assert.ok(editorSees.includes('Somebody else wrote this') && editorSees.includes('I wrote this one'), 'editors see them all');
    } finally {
      saveVisibility({ reviews: 'public' });
    }
  });
});

describe('invites', () => {
  test("a contributor can't invite anyone if the Admin page says so", async () => {
    saveVisibility({ inviting: 'editor' });
    try {
      assert.equal((await contributor.get('/invites')).status, 403);
      assert.equal((await contributor.post('/invites', { email: 'not-allowed@example.test' })).status, 403);
      assert.equal(await roleOf('not-allowed@example.test'), undefined);
      assert.doesNotMatch((await contributor.get('/')).text, /href="\/invites"/, 'no Invite link');
      assert.equal((await editor.get('/invites')).status, 200);
    } finally {
      saveVisibility({ inviting: 'contributor' });
    }
  });

  test('a contributor has no choice of role, and invites a contributor', async () => {
    assert.doesNotMatch((await contributor.get('/invites')).text, /name="role"/);
    await contributor.post('/invites', { email: 'from-contributor@example.test' });
    assert.equal(await roleOf('from-contributor@example.test'), 'contributor');

    const res = await contributor.post('/invites', { email: 'sneaky@example.test', role: 'editor' });
    assert.equal(res.status, 400);
    assert.equal(await roleOf('sneaky@example.test'), undefined);
  });

  test('an editor can invite a contributor or an editor, but not an admin', async () => {
    const page = (await editor.get('/invites')).text;
    assert.match(page, /<option value="contributor">/);
    assert.match(page, /<option value="editor">/);
    assert.doesNotMatch(page, /<option value="admin">/);

    await editor.post('/invites', { email: 'new-editor@example.test', role: 'editor' });
    assert.equal(await roleOf('new-editor@example.test'), 'editor');

    assert.equal((await editor.post('/invites', { email: 'new-admin@example.test', role: 'admin' })).status, 400);
    assert.equal(await roleOf('new-admin@example.test'), undefined);
  });

  test('an admin can invite any role, and an invite sent again takes the new role', async () => {
    assert.match((await admin.get('/invites')).text, /<option value="admin">/);

    await admin.post('/invites', { email: 'invited-admin@example.test', role: 'contributor' });
    assert.equal(await roleOf('invited-admin@example.test'), 'contributor');
    await admin.post('/invites', { email: 'invited-admin@example.test', role: 'admin' });
    assert.equal(await roleOf('invited-admin@example.test'), 'admin');
  });
});
