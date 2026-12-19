import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  canView, isAtLeast, companyAttributes, reviewReports, reviewsSetting, companyNotesSetting,
  addCompaniesSetting, importPageSetting, exportSetting,
} from '../../src/config/company-attributes.js';

const anonymous = undefined;
const contributor = { role: 'contributor' as const };
const editor = { role: 'editor' as const };
const admin = { role: 'admin' as const };
const viewers = [anonymous, contributor, editor, admin];

describe('canView', () => {
  test('each visibility level admits that role and every role above it', () => {
    assert.deepEqual(viewers.map((v) => canView('public', v)), [true, true, true, true]);
    assert.deepEqual(viewers.map((v) => canView('contributor', v)), [false, true, true, true]);
    assert.deepEqual(viewers.map((v) => canView('editor', v)), [false, false, true, true]);
    assert.deepEqual(viewers.map((v) => canView('admin', v)), [false, false, false, true]);
  });

  test('isAtLeast compares levels from the most people to the fewest', () => {
    assert.ok(isAtLeast('editor', 'editor'));
    assert.ok(isAtLeast('admin', 'contributor'));
    assert.ok(!isAtLeast('contributor', 'editor'));
    assert.ok(!isAtLeast('public', 'contributor'));
  });
});

describe('registry keys', () => {
  test('every company attribute key is a real column on the companies table', async () => {
    const { companies } = await import('../../src/db/schema.js');
    for (const attr of companyAttributes) {
      assert.ok(attr.key in companies, `${attr.key} should be a real column on companies`);
    }
  });

  test('every review report key is a real column on the reviews table', async () => {
    const { reviews } = await import('../../src/db/schema.js');
    for (const report of reviewReports) {
      assert.ok(report.key in reviews, `${report.key} should be a real column on reviews`);
    }
  });

  test('every visibility setting has its own key, since that is how its choice is saved', () => {
    const keys = [
      ...companyAttributes, ...reviewReports, reviewsSetting, companyNotesSetting,
      addCompaniesSetting, importPageSetting, exportSetting,
    ].map((s) => s.key);
    assert.equal(new Set(keys).size, keys.length);
  });
});
