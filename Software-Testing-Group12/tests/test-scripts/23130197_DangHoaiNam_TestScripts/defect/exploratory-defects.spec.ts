import { test, expect } from '../Preconditions/fixtures/auth.fixture';
import { candidateData, localDate, meetingDate } from '../Preconditions/utils/data-generator';
import { cleanupOwned } from '../Preconditions/utils/owned-cleanup';

async function attachEvidence(info: import('@playwright/test').TestInfo, page: import('@playwright/test').Page, observation: unknown) {
  await info.attach('observation', { body: JSON.stringify(observation, null, 2), contentType: 'application/json' });
  await info.attach('defect-evidence', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

async function chooseFirstSelect2(
  page: import('@playwright/test').Page,
  form: import('@playwright/test').Locator,
  name: string,
  preferredText?: string,
) {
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
  page: import('@playwright/test').Page,
  p: import('../Preconditions/pages/performance.page').PerformancePage,
  title: string,
  date: string,
  preferred?: { employee?: string; manager?: string },
) {
  await p.openCreate();
  await p.meetingForm.locator('[name="title"]').fill(title);
  await p.meetingForm.locator('[name="date"]').fill(date);
  const employee = await chooseFirstSelect2(page, p.meetingForm, 'employee_id', preferred?.employee);
  const manager = await chooseFirstSelect2(page, p.meetingForm, 'manager', preferred?.manager);
  await p.submit(p.meetingForm);
  await p.goto();
  await p.search(title);
  const created = await p.row(title).count() === 1;
  const id = created ? (await p.row(title).getAttribute('data-instance-id')) || undefined : undefined;
  return { title, date, employee, manager, created, id };
}

async function probeCandidate(
  info: import('@playwright/test').TestInfo,
  page: import('@playwright/test').Page,
  p: import('../Preconditions/pages/candidates.page').CandidatesPage,
  token: string,
  suffix: string,
  overrides: Partial<ReturnType<typeof candidateData>>,
) {
  const record = candidateData(`${token}${suffix}`, overrides);
  let id: string | undefined;
  let created = false;
  try {
    await p.openCreate();
    await p.fill(record);
    await p.submit(p.candidateForm);
    await p.findEmail(record.email);
    created = await p.row(record.email).count() === 1;
    if (created) id = (await p.row(record.email).getAttribute('data-instance-id')) || undefined;
    await attachEvidence(info, page, { record, created, id });
    return { record, created, id };
  } finally {
    if (created) await cleanupOwned(page, 'candidate', { id, email: record.email }, token);
  }
}

test('PROBE-CAN-01 - Name chỉ có khoảng trắng không được tạo Candidate', async ({ candidatesPage: p, page, token }, info) => {
  const result = await probeCandidate(info, page, p, token, 'WS', { name: '   ' });
  expect(result.created, 'Name là trường bắt buộc; chuỗi chỉ có khoảng trắng không được tạo bản ghi').toBe(false);
});

test('PROBE-CAN-02 - Ngày sinh tương lai không được tạo Candidate', async ({ candidatesPage: p, page, token }, info) => {
  const result = await probeCandidate(info, page, p, token, 'DOB', { dob: '2099-12-31' });
  expect(result.created, 'Ngày sinh tương lai phải bị từ chối').toBe(false);
});

test('PROBE-CAN-03 - Mobile chứa chữ không được tạo Candidate', async ({ candidatesPage: p, page, token }, info) => {
  const result = await probeCandidate(info, page, p, token, 'MOB', { mobile: 'ABC-INVALID' });
  expect(result.created, 'Mobile chứa chữ không phải dữ liệu số điện thoại hợp lệ').toBe(false);
});

test('PROBE-AST-01 - Cost âm không được lưu', async ({ data, assetsPage: p, page }, info) => {
  const item = await data.asset();
  await p.edit(item);
  await p.assetForm.locator('[name="asset_purchase_cost"]').fill('-1');
  await p.submit(p.assetForm);
  await p.edit(item);
  const actual = await p.assetForm.locator('[name="asset_purchase_cost"]').inputValue();
  await attachEvidence(info, page, { serial: item.serial, input: '-1', persisted: actual });
  expect(Number(actual), 'Cost âm không được tồn tại sau Save').toBeGreaterThanOrEqual(0);
});

test('PROBE-AST-02 - Quantity bằng 0 không được lưu', async ({ data, assetsPage: p, page }, info) => {
  const item = await data.asset();
  await p.edit(item);
  await p.assetForm.locator('[name="quantity"]').fill('0');
  await p.submit(p.assetForm);
  await p.edit(item);
  const actual = await p.assetForm.locator('[name="quantity"]').inputValue();
  await attachEvidence(info, page, { serial: item.serial, input: '0', persisted: actual });
  expect(Number(actual), 'Quantity phải lớn hơn 0').toBeGreaterThan(0);
});

test('PROBE-AST-03 - Warranty Expiry trước Purchase Date không được lưu', async ({ data, assetsPage: p, page }, info) => {
  const item = await data.asset({ expiry: localDate(30) });
  await p.edit(item);
  const invalidExpiry = '2020-01-01';
  await p.assetForm.locator('[name="expiry_date"]').fill(invalidExpiry);
  await p.submit(p.assetForm);
  await p.edit(item);
  const actual = await p.assetForm.locator('[name="expiry_date"]').inputValue();
  await attachEvidence(info, page, { serial: item.serial, purchaseDate: item.purchaseDate, inputExpiry: invalidExpiry, persisted: actual });
  expect(actual, 'Warranty Expiry không được sớm hơn Purchase Date').not.toBe(invalidExpiry);
});

test('PROBE-AST-04 - Status Not-Available phải được lưu đúng', async ({ data, assetsPage: p, page }, info) => {
  let failed = false;
  let message = '';
  try {
    await data.asset({ status: 'Not-Available' });
  } catch (error) {
    failed = true;
    message = String(error);
  }
  await attachEvidence(info, page, { requestedStatus: 'Not-Available', failed, message });
  expect(failed, 'Asset tạo với Status Not-Available phải hiển thị lại đúng trạng thái').toBe(false);
});

test('PROBE-MTG-01 - Ngày họp trong quá khứ không được lưu', async ({ data, meetingsPage: p, page }, info) => {
  const item = await data.meeting();
  await p.edit(item.title);
  const invalidDate = '2020-01-01T10:00';
  await p.meetingForm.locator('[name="date"]').fill(invalidDate);
  await p.submit(p.meetingForm);
  await p.edit(item.title);
  const actual = await p.meetingForm.locator('[name="date"]').inputValue();
  await attachEvidence(info, page, { title: item.title, input: invalidDate, persisted: actual });
  expect(actual, 'Không được lưu lịch họp mới ở thời điểm quá khứ').not.toBe(invalidDate);
});

test('PROBE-MTG-02 - Hai cuộc họp trùng thời điểm và người tham gia không được cùng tồn tại', async ({ data, page, token }, info) => {
  const date = meetingDate(2, 10);
  const first = await data.meeting({ date, title: `CK Meeting ${token} conflict A` });
  let secondCreated = false;
  let secondTitle = `CK Meeting ${token} conflict B`;
  try {
    await data.meeting({ date, title: secondTitle });
    secondCreated = true;
  } catch {
    secondCreated = false;
  }
  await attachEvidence(info, page, { date, employees: first.employees, managers: first.managers, first: first.title, second: secondTitle, secondCreated });
  expect(secondCreated, 'Cùng Employee và Manager không nên có hai meeting trùng thời điểm').toBe(false);
});

test('PROBE-MTG-03 - Answerable Employee ngoài danh sách người họp không được lưu', async ({ data, page }, info) => {
  let created = false;
  let message = '';
  try {
    await data.meeting({
      employees: ['Daniel Nguyen (NTI0002)'],
      managers: ['Marcus Johnson (NTI0004)'],
      answerable: ['Emily Carter (NTI0001)'],
      template: 'Performance Review',
    });
    created = true;
  } catch (error) {
    message = String(error);
  }
  await attachEvidence(info, page, { created, message, employee: 'Daniel Nguyen', manager: 'Marcus Johnson', answerable: 'Emily Carter' });
  expect(created, 'Answerable Employee phải thuộc phạm vi người tham gia/quản lý của meeting').toBe(false);
});

test('PROBE-MTG-04 - Employee và Manager cùng một người không được lưu', async ({ data, page }, info) => {
  let created = false;
  let message = '';
  try {
    await data.meeting({ employees: ['Marcus Johnson (NTI0004)'], managers: ['Marcus Johnson (NTI0004)'] });
    created = true;
  } catch (error) {
    message = String(error);
  }
  await attachEvidence(info, page, { created, message, employee: 'Marcus Johnson', manager: 'Marcus Johnson' });
  expect(created, 'Một người không nên đồng thời là Employee và Manager của cùng meeting').toBe(false);
});

test('PROBE-MTG-05 - Khoảng ngày đảo ngược phải bị cảnh báo', async ({ meetingsPage: p, page }, info) => {
  await p.goto();
  await p.openFilter();
  const from = localDate(10);
  const to = localDate(1);
  await p.filter.locator('#id_date_greater').fill(from);
  await p.filter.locator('#id_date_less').fill(to);
  await p.apply();
  const errorText = await p.filter.locator('.errorlist,[id$="_error"]').allInnerTexts();
  await attachEvidence(info, page, { from, to, errorText, rows: await p.rows.count(), emptyState: await p.empty.isVisible().catch(() => false) });
  expect(errorText.join(' '), 'Start Date lớn hơn End Date phải có cảnh báo validation').not.toBe('');
});

test('PROBE-MTG-06 - Meeting mới trong quá khứ không được tạo', async ({ meetingsPage: p, page, token }, info) => {
  const title = `CK Meeting ${token} past`;
  let result: Awaited<ReturnType<typeof createOwnedMeeting>> | undefined;
  try {
    result = await createOwnedMeeting(page, p, title, '2020-01-01T10:00');
    await attachEvidence(info, page, result);
    expect(result.created, 'Meeting mới với Date trong quá khứ phải bị từ chối').toBe(false);
  } finally {
    if (result?.created) await cleanupOwned(page, 'meeting', { id: result.id, title }, token);
  }
});

test('PROBE-MTG-07 - Meeting trùng người và thời điểm không được tạo lần hai', async ({ meetingsPage: p, page, token }, info) => {
  const date = meetingDate(2, 11);
  const firstTitle = `CK Meeting ${token} conflict A`;
  const secondTitle = `CK Meeting ${token} conflict B`;
  let first: Awaited<ReturnType<typeof createOwnedMeeting>> | undefined;
  let second: Awaited<ReturnType<typeof createOwnedMeeting>> | undefined;
  try {
    first = await createOwnedMeeting(page, p, firstTitle, date);
    expect(first.created, 'Fixture meeting thứ nhất phải được tạo').toBe(true);
    second = await createOwnedMeeting(page, p, secondTitle, date, { employee: first.employee, manager: first.manager });
    await attachEvidence(info, page, { first, second });
    expect(second.created, 'Meeting thứ hai trùng Employee, Manager và Date phải bị từ chối').toBe(false);
  } finally {
    if (second?.created) await cleanupOwned(page, 'meeting', { id: second.id, title: secondTitle }, token);
    if (first?.created) await cleanupOwned(page, 'meeting', { id: first.id, title: firstTitle }, token);
  }
});

test('PROBE-MTG-08 - Clear all phải khôi phục Active mặc định', async ({ meetingsPage: p, page }, info) => {
  await p.goto();
  await p.openFilter();
  const active = p.filter.locator('select[name="is_active"]');
  const initial = await active.inputValue();
  await p.select2(p.filter, 'is_active', 'No');
  await p.apply();
  await p.openFilter();
  await p.update(() => page.locator('#modernFilterPanel .oh-filter-panel__clear').click(), /\/pms\/meetings-list\//);
  await p.openFilter();
  const afterClear = await active.inputValue();
  await attachEvidence(info, page, { initial, selected: 'false', afterClear });
  expect(afterClear, 'Clear all phải khôi phục giá trị Active mặc định').toBe(initial);
});
