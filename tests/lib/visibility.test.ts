import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from '../helpers/db.js';
import { companyAttributes, reviewsSetting } from '../../src/config/company-attributes.js';
import {
  currentVisibility, saveVisibility, visibleAttributes, canViewSetting,
} from '../../src/lib/visibility.js';

const anonymous = undefined;
const contributor = { role: 'contributor' as const };
const admin = { role: 'admin' as const };

before(async () => {
  await applyMigrations();
});

describe('visibility settings', () => {
  test('until an admin saves them, each setting uses its default', () => {
    const visibility = currentVisibility();
    for (const attr of companyAttributes) assert.equal(visibility.get(attr.key), attr.defaultVisibility);
  });

  test("an admin's choice replaces the default, and can be changed again", () => {
    saveVisibility({ hiresRemote: 'contributor', reviews: 'admin' });
    assert.ok(!visibleAttributes(anonymous).some((a) => a.key === 'hiresRemote'));
    assert.ok(visibleAttributes(contributor).some((a) => a.key === 'hiresRemote'));
    assert.deepEqual([anonymous, contributor, admin].map((v) => canViewSetting(reviewsSetting, v)), [false, false, true]);

    saveVisibility({ hiresRemote: 'public', reviews: 'public' });
    assert.ok(visibleAttributes(anonymous).some((a) => a.key === 'hiresRemote'));
    assert.ok(canViewSetting(reviewsSetting, anonymous));
  });
});
