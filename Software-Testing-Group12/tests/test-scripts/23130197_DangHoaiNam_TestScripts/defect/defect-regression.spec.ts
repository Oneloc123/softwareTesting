import { test, expect } from '../Preconditions/fixtures/auth.fixture';
import { candidateData, localDate, meetingDate } from '../Preconditions/utils/data-generator';
import { cleanupOwned } from '../Preconditions/utils/owned-cleanup';
import type { TestInfo, Page, Locator } from '@playwright/test';
import type { CandidatesPage } from '../Preconditions/pages/candidates.page';
import type { PerformancePage } from '../Preconditions/pages/performance.page';

async function attachEvidence(info: TestInfo, page: Page, observation: unknown) {
  await info.attach('observation', {
    body: JSON.stringify(observation, null, 2),
    contentType: 'application/json',
  });
  await info.attach('defect-evidence', {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
}

async function chooseFirstSelect2(page: Page, form: Locator, name: string, preferredText?: string) {
  const select = form.locator(`select[name="${name}"]`).first();
  const container = select.locator('xpath=following-sibling::span[contains(@class,"select2-container")]').first();
  await container.click();
  const search = page.locator('.select2-container--open .select2-search__field').last();
  if (await search.isVisible()) await search.fill(preferredText ? preferredText.split(' ')[0] : 'a');
  let option = page.locator('.select2-container--open [role="option"]')
    .filter({ hasNotText: /Searching|Loading|No results found|Please enter/i });
  if (preferredText) option = option.filter({ hasText: preferredText });
  const selected = option.first();
  await expect(selected, `Có lựa chọn hợp lệ cho ${name}`).toBeVisible();
  const text = (await selected.innerText()).replace(/\s+/g, ' ').trim();
  await selected.click();
  if (await page.locator('.select2-container--open').count()) await page.keyboard.press('Escape');
  return text;
}

async function createOwnedMeeting(
  page: Page,
  meetings: PerformancePage,
  title: string,
  date: string,
  preferred?: { employee?: string; manager?: string },
) {
  await meetings.openCreate();
  await meetings.meetingForm.locator('[name="title"]').fill(title);
  await meetings.meetingForm.locator('[name="date"]').fill(date);
  const employee = await chooseFirstSelect2(page, meetings.meetingForm, 'employee_id', preferred?.employee);
  const manager = await chooseFirstSelect2(page, meetings.meetingForm, 'manager', preferred?.manager);
  await meetings.submit(meetings.meetingForm);
  await meetings.goto();
  await meetings.search(title);
  const created = await meetings.row(title).count() === 1;
  const id = created ? (await meetings.row(title).getAttribute('data-instance-id')) || undefined : undefined;
  return { title, date, employee, manager, created, id };
}

async function probeCandidate(
  info: TestInfo,
  page: Page,
  candidates: CandidatesPage,
  token: string,
  suffix: string,
  overrides: Partial<ReturnType<typeof candidateData>>,
) {
  const record = candidateData(`${token}${suffix}`, overrides);
  let id: string | undefined;
  let created = false;
  try {
    await candidates.openCreate();
    await candidates.fill(record);
    await candidates.submit(candidates.candidateForm);
    await candidates.findEmail(record.email);
    created = await candidates.row(record.email).count() === 1;
    if (created) id = (await candidates.row(record.email).getAttribute('data-instance-id')) || undefined;
    await attachEvidence(info, page, { record, created, id });
    return { record, created, id };
  } finally {
    if (created) await cleanupOwned(page, 'candidate', { id, email: record.email }, token);
  }
}

test.describe('Recruitment Candidates — 5 defects', () => {
  test('DEF-CAN-001 @write - Future Date of Birth must be rejected', async ({ candidatesPage, page, token }, info) => {
    const result = await probeCandidate(info, page, candidatesPage, token, 'DOB', { dob: '2099-12-31' });
    expect(result.created, 'Ngày sinh tương lai phải bị từ chối').toBe(false);
  });

  test('DEF-CAN-002 @write - Mobile containing alphabetic characters must be rejected', async ({ candidatesPage, page, token }, info) => {
    const result = await probeCandidate(info, page, candidatesPage, token, 'MOB', { mobile: 'ABC-INVALID' });
    expect(result.created, 'Mobile chứa chữ không phải dữ liệu số điện thoại hợp lệ').toBe(false);
  });

  test('DEF-CAN-003 - Reversed Candidate date range must show validation', async ({ candidatesPage, page }, info) => {
    await candidatesPage.goto();
    await candidatesPage.openFilter();
    const start = '2030-12-31';
    const end = '2020-01-01';
    await candidatesPage.filter.locator('input[name="start_date"]').fill(start);
    await candidatesPage.filter.locator('input[name="end_date"]').fill(end);
    await candidatesPage.apply();
    const validation = await page.locator('#filterForm .errorlist,#filterForm [id$="_error"]')
      .filter({ visible: true }).allInnerTexts();
    await attachEvidence(info, page, { start, end, validation, url: page.url() });
    expect(validation.join(' '), 'Start Date lớn hơn End Date phải có cảnh báo validation').not.toBe('');
  });

  test('DEF-CAN-004 - Clear All must restore Active=True', async ({ candidatesPage, page }, info) => {
    await candidatesPage.goto();
    await candidatesPage.openFilter();
    const active = candidatesPage.filter.locator('select[name="is_active"]');
    const initial = await active.inputValue();
    expect(initial, 'Candidates mặc định phải lọc Active=True').toBe('true');
    await candidatesPage.select2(candidatesPage.filter, 'is_active', 'No');
    await candidatesPage.apply();
    await candidatesPage.openFilter();
    await candidatesPage.update(
      () => page.locator('#modernFilterPanel .oh-filter-panel__clear').click(),
      /\/(list-candidate|card-candidate)\//,
    );
    await candidatesPage.openFilter();
    const afterClear = await active.inputValue();
    await attachEvidence(info, page, { initial, selected: 'false', afterClear, url: page.url() });
    expect(afterClear, 'Clear All phải khôi phục Active=True').toBe('true');
  });

  test('DEF-CAN-005 @write - Canceled checkbox must persist after Edit', async ({ data, candidatesPage, page }, info) => {
    const candidate = await data.candidate();
    await candidatesPage.edit(candidate.email);
    await candidatesPage.candidateForm.locator('[name="canceled"]').check();
    await candidatesPage.submit(candidatesPage.candidateForm);
    await candidatesPage.edit(candidate.email);
    const persisted = await candidatesPage.candidateForm.locator('[name="canceled"]').isChecked();
    await attachEvidence(info, page, { email: candidate.email, requested: true, persisted });
    expect(persisted, 'Canceled phải vẫn được chọn sau khi Save và mở lại Edit').toBe(true);
  });
});

test.describe('Assets — 5 defects', () => {
  test('DEF-AST-001 @write - Negative Purchase Cost must be rejected', async ({ data, assetsPage, page }, info) => {
    const item = await data.asset();
    await assetsPage.edit(item);
    await assetsPage.assetForm.locator('[name="asset_purchase_cost"]').fill('-1');
    await assetsPage.submit(assetsPage.assetForm);
    await assetsPage.edit(item);
    const persisted = await assetsPage.assetForm.locator('[name="asset_purchase_cost"]').inputValue();
    await attachEvidence(info, page, { serial: item.serial, input: '-1', persisted });
    expect(Number(persisted), 'Purchase Cost âm không được tồn tại sau Save').toBeGreaterThanOrEqual(0);
  });

  test('DEF-AST-002 @write - Quantity=0 must be rejected', async ({ data, assetsPage, page }, info) => {
    const item = await data.asset();
    await assetsPage.edit(item);
    await assetsPage.assetForm.locator('[name="quantity"]').fill('0');
    await assetsPage.submit(assetsPage.assetForm);
    await assetsPage.edit(item);
    const persisted = await assetsPage.assetForm.locator('[name="quantity"]').inputValue();
    await attachEvidence(info, page, { serial: item.serial, input: '0', persisted });
    expect(Number(persisted), 'Quantity phải lớn hơn 0').toBeGreaterThan(0);
  });

  test('DEF-AST-003 @write - Warranty Expiry before Purchase Date must be rejected', async ({ data, assetsPage, page }, info) => {
    const item = await data.asset({ expiry: localDate(30) });
    await assetsPage.edit(item);
    const invalidExpiry = '2020-01-01';
    await assetsPage.assetForm.locator('[name="expiry_date"]').fill(invalidExpiry);
    await assetsPage.submit(assetsPage.assetForm);
    await assetsPage.edit(item);
    const persisted = await assetsPage.assetForm.locator('[name="expiry_date"]').inputValue();
    await attachEvidence(info, page, {
      serial: item.serial,
      purchaseDate: item.purchaseDate,
      inputExpiry: invalidExpiry,
      persisted,
    });
    expect(persisted, 'Warranty Expiry không được sớm hơn Purchase Date').not.toBe(invalidExpiry);
  });

  test('DEF-AST-004 @write - Not-Available status must persist', async ({ data, page }, info) => {
    let creationFailed = false;
    let message = '';
    try {
      await data.asset({ status: 'Not-Available' });
    } catch (error) {
      creationFailed = true;
      message = String(error);
    }
    await attachEvidence(info, page, { requestedStatus: 'Not-Available', creationFailed, message });
    expect(creationFailed, 'Asset tạo với Not-Available phải hiển thị lại đúng trạng thái').toBe(false);
  });

  test('DEF-AST-005 @write - Delete Asset must remove the selected record', async ({ data, assetsPage, page }, info) => {
    const item = await data.asset();
    let actionError = '';
    try {
      await assetsPage.delete(item);
    } catch (error) {
      actionError = String(error);
    }
    await assetsPage.goto();
    await assetsPage.search(item.name);
    const remaining = await assetsPage.row(item.serial).count();
    await attachEvidence(info, page, { serial: item.serial, actionError, remaining });
    expect(remaining, 'Delete thành công phải làm bản ghi biến mất').toBe(0);
  });
});

test.describe('Performance Meetings — 4 defects', () => {
  test('DEF-MTG-001 - Reversed Meeting date range must show validation', async ({ meetingsPage, page }, info) => {
    await meetingsPage.goto();
    await meetingsPage.openFilter();
    const from = localDate(10);
    const to = localDate(1);
    await meetingsPage.filter.locator('#id_date_greater').fill(from);
    await meetingsPage.filter.locator('#id_date_less').fill(to);
    await meetingsPage.apply();
    const validation = await meetingsPage.filter.locator('.errorlist,[id$="_error"]').allInnerTexts();
    await attachEvidence(info, page, { from, to, validation, rows: await meetingsPage.rows.count() });
    expect(validation.join(' '), 'From lớn hơn To phải có cảnh báo validation').not.toBe('');
  });

  test('DEF-MTG-002 @write - New Meeting in the past must be rejected', async ({ meetingsPage, page, token }, info) => {
    const title = `CK Meeting ${token} past`;
    let result: Awaited<ReturnType<typeof createOwnedMeeting>> | undefined;
    try {
      result = await createOwnedMeeting(page, meetingsPage, title, '2020-01-01T10:00');
      await attachEvidence(info, page, result);
      expect(result.created, 'Meeting mới trong quá khứ phải bị từ chối').toBe(false);
    } finally {
      if (result?.created) await cleanupOwned(page, 'meeting', { id: result.id, title }, token);
    }
  });

  test('DEF-MTG-003 @write - Duplicate Employee, Manager and Date must be rejected', async ({ meetingsPage, page, token }, info) => {
    const date = meetingDate(2, 11);
    const firstTitle = `CK Meeting ${token} conflict A`;
    const secondTitle = `CK Meeting ${token} conflict B`;
    let first: Awaited<ReturnType<typeof createOwnedMeeting>> | undefined;
    let second: Awaited<ReturnType<typeof createOwnedMeeting>> | undefined;
    try {
      first = await createOwnedMeeting(page, meetingsPage, firstTitle, date);
      expect(first.created, 'Meeting thứ nhất dùng làm fixture phải được tạo').toBe(true);
      second = await createOwnedMeeting(page, meetingsPage, secondTitle, date, {
        employee: first.employee,
        manager: first.manager,
      });
      await attachEvidence(info, page, { first, second });
      expect(second.created, 'Meeting thứ hai trùng Employee, Manager và Date phải bị từ chối').toBe(false);
    } finally {
      if (second?.created) await cleanupOwned(page, 'meeting', { id: second.id, title: secondTitle }, token);
      if (first?.created) await cleanupOwned(page, 'meeting', { id: first.id, title: firstTitle }, token);
    }
  });

  test('DEF-MTG-004 - Clear All must restore the default Active value', async ({ meetingsPage, page }, info) => {
    await meetingsPage.goto();
    await meetingsPage.openFilter();
    const active = meetingsPage.filter.locator('select[name="is_active"]');
    const initial = await active.inputValue();
    await meetingsPage.select2(meetingsPage.filter, 'is_active', 'No');
    await meetingsPage.apply();
    await meetingsPage.openFilter();
    await meetingsPage.update(
      () => page.locator('#modernFilterPanel .oh-filter-panel__clear').click(),
      /\/pms\/meetings-list\//,
    );
    await meetingsPage.openFilter();
    const afterClear = await active.inputValue();
    await attachEvidence(info, page, { initial, selected: 'false', afterClear });
    expect(afterClear, 'Clear All phải khôi phục Active mặc định').toBe(initial);
  });
});
