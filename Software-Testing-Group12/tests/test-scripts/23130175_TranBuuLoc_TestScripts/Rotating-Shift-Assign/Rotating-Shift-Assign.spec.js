'use strict';

/* ============================================================================
 *  HORILLA - Work Schedules > Rotating Shift Assign  (TC-RSA)
 *
 *  Cấu trúc file:
 *    1. Cấu hình Playwright
 *    2. TEST CASES  (mỗi test viết trực tiếp, có comment Step / Expected)
 *    3. HOOKS       (đăng nhập, dọn dữ liệu)
 *    4. HELPERS     (hàm dùng chung)
 *
 *  Lưu ý khi chạy song song nhiều worker trên cùng server:
 *    - KHÔNG so sánh tổng số dòng của toàn danh sách (worker khác có thể tạo/xóa).
 *    - Chỉ assert trên dữ liệu của chính test (data-instance-id / badge employee riêng)
 *      hoặc "danh sách còn dữ liệu (> 0)".
 * ========================================================================== */

const { test, expect: baseExpect } = require('@playwright/test');
const crypto = require('node:crypto');

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 240_000 });

const BASE_URL = process.env.HORILLA_BASE_URL || 'https://hr.demo.horilla.com';
test.use({ baseURL: BASE_URL });


/* ============================================================================
 *  TEST CASES
 * ========================================================================== */

/* ------------------------------ ACCESS / LAYOUT --------------------------- */

test('ROTATING_SHIFT_ACCESS_01 - Truy cập trang Work Schedules và tab Rotating Shift Assign', async ({ page }) => {
  // Step 1: Mở trang Work Schedules (tự chuyển sang tab Rotating Shift)
  await openRotatingShiftPage(page);

  // Expected: Tab "rotating-shift" đang active, thấy tiêu đề "Rotating Shift Assigns" và vùng danh sách
  await expect(page.locator('.work-schedules-tab-btn[data-tab-id="rotating-shift"]')).toHaveClass(/oh-tabs__tab--active/);
  await expect(page.getByText(/Rotating Shift Assigns/i).first()).toBeVisible();
  await expect(page.locator('#rotating-shift-container.hlv-container').first()).toBeVisible();
});

test('ROTATING_SHIFT_TAB_NAV_01 - Chuyển đổi giữa các tab Work Schedules', async ({ page }) => {
  // Step 1: Mở tab Rotating Shift
  await openRotatingShiftPage(page);

  // Step 2: Chuyển sang tab "Rotating Work Type"
  // Expected: Tab Work Type đang active
  const workTypeTab = page.locator('.work-schedules-tab-btn[data-tab-id="rotating-work-type"]');
  await workTypeTab.click();
  await settle(page, 5000);
  await expect(workTypeTab).toHaveClass(/oh-tabs__tab--active/);

  // Step 3: Quay lại tab Rotating Shift
  // Expected: Tab Rotating Shift active lại và nút Create hiển thị
  const shiftTab = page.locator('.work-schedules-tab-btn[data-tab-id="rotating-shift"]');
  await shiftTab.click();
  await settle(page, 5000);
  await expect(shiftTab).toHaveClass(/oh-tabs__tab--active/);
  await expect(page.locator(CREATE_LINK).first()).toBeVisible({ timeout: 30000 });
});

test('ROTATING_SHIFT_LIST_LAYOUT_01 - Kiểm tra bố cục bảng danh sách và toolbar', async ({ page }) => {
  // Step 1: Mở tab Rotating Shift
  await openRotatingShiftPage(page);

  // Step 2: Kiểm tra các cột của bảng
  // Expected: Có đủ các cột Employee, Rotating Shift, Based on, Rotate, Start Date, Current Shift, Next Switch, Next Shift, Actions
  const headers = (await page.locator('#rotating-shift-container.hlv-container thead th').allInnerTexts()).map(norm);
  for (const col of ['Employee', 'Rotating Shift', 'Based on', 'Rotate', 'Start Date', 'Current Shift', 'Next Switch', 'Next Shift', 'Actions']) {
    const found = headers.some((h) => new RegExp(col, 'i').test(h));
    expect(found, `Bảng phải có cột "${col}". Có: ${headers.join(' | ')}`).toBe(true);
  }

  // Step 3: Kiểm tra toolbar
  // Expected: Hiển thị ô Search, nút Filter và nút Create
  await expect(page.locator('form.navFilterForm input[name="search"]')).toBeVisible();
  await expect(page.locator('#modernFilterTrigger')).toBeVisible();
  await expect(page.locator(CREATE_LINK).first()).toBeVisible();
});

/* --------------------------------- SEARCH --------------------------------- */

test('ROTATING_SHIFT_SEARCH_EMPLOYEE_01 - Tìm kiếm theo tên Employee', async ({ page }) => {
  // Step 1: Mở danh sách và lấy tên (từ đầu tiên) của employee ở dòng đầu
  // Expected: Danh sách có dữ liệu
  await openRotatingShiftPage(page);
  const rows = rsaRows(page);
  expect(await rows.count()).toBeGreaterThan(0);
  const match = (await rows.first().innerText()).match(/([A-Z][a-z]+)/);
  if (!match) {
    test.skip(true, 'Không đọc được tên employee mẫu');
    return;
  }
  const term = match[1];

  // Step 2: Nhập tên vào ô Search
  // Expected: Có kết quả và mọi dòng đều chứa từ khóa
  await doSearch(page, term);
  const filtered = rsaRows(page);
  const count = await filtered.count();
  expect(count, `Search "${term}" phải có kết quả`).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) await expect(filtered.nth(i)).toContainText(new RegExp(term, 'i'));

  // Step 3: Xóa nội dung Search
  await doSearch(page, '');
});

test('ROTATING_SHIFT_SEARCH_NO_RESULT_01 - Tìm kiếm không có kết quả', async ({ page }) => {
  // Step 1: Mở danh sách
  // Expected: Có ít nhất 1 dòng
  await openRotatingShiftPage(page);
  expect(await rsaRows(page).count(), 'Cần có ít nhất 1 row trước khi test no-result').toBeGreaterThan(0);

  // Step 2: Search từ khóa không tồn tại
  // Expected: 0 kết quả
  await doSearch(page, `xyz_does_not_exist_${Date.now()}`);
  expect(await rsaRows(page).count(), 'Search không tồn tại phải trả 0 kết quả').toBe(0);

  // Step 3: Xóa từ khóa
  // Expected: Danh sách có dữ liệu trở lại (không so sánh số dòng ban đầu vì worker khác có thể tạo/xóa) và ô Search trống
  await doSearch(page, '');
  await expect.poll(async () => rsaRows(page).count(), { timeout: 8000 }).toBeGreaterThan(0);
  expect(await searchValue(page), 'Ô Search phải được xóa trống').toBe('');
});

/* --------------------------------- FILTER --------------------------------- */

test('ROTATING_SHIFT_FILTER_BASED_ON_01 - Lọc theo Based On = After', async ({ page }) => {
  // Step 1: Mở danh sách, cần có dữ liệu Based on = After
  await openRotatingShiftPage(page);
  if ((await rsaRows(page).filter({ hasText: 'After' }).count()) === 0) {
    test.skip(true, 'Không có dữ liệu mẫu Based on=After');
    return;
  }

  // Step 2: Mở Filter, chọn Based On = After, bấm Apply
  const panel = await openFilterPanel(page);
  await selectWidgetOption(page, panel, ['Based On'], { selectors: ['select[name="based_on"]'], text: 'after' });
  await settle(page, 3000);
  await applyFilter(page);

  // Expected: Có kết quả và mọi dòng đều là "After"
  const filtered = rsaRows(page);
  const count = await filtered.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) await expect(filtered.nth(i)).toContainText(/After/i);
});

test('ROTATING_SHIFT_FILTER_EMPLOYEE_01 - Lọc theo Employee cụ thể', async ({ page }) => {
  // Step 1: Mở danh sách và đọc tên employee (Họ Tên) ở dòng đầu
  await openRotatingShiftPage(page);
  const rows = rsaRows(page);
  expect(await rows.count()).toBeGreaterThan(0);
  const employee = (await rows.first().innerText()).match(/([A-Z][a-zA-Z'’-]+\s+[A-Z][a-zA-Z'’-]+)\s*\(/);
  if (!employee) {
    test.skip(true, 'Không đọc được tên employee');
    return;
  }

  // Step 2: Mở Filter, chọn Employee đó, bấm Apply
  const panel = await openFilterPanel(page);
  await selectWidgetOption(page, panel, ['Employee'], { selectors: ['select[name="employee_id"]'], text: employee[1] });
  await settle(page, 3000);
  await applyFilter(page);

  // Expected: Có kết quả và mọi dòng đều thuộc employee đã chọn
  const filtered = rsaRows(page);
  const count = await filtered.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) await expect(filtered.nth(i)).toContainText(employee[1]);
});

test('ROTATING_SHIFT_FILTER_ROTATING_SHIFT_01 - Lọc theo Rotating Shift', async ({ page }) => {
  // Step 1: Mở danh sách và đọc tên Rotating Shift ở dòng đầu (cột thứ 3)
  await openRotatingShiftPage(page);
  expect(await rsaRows(page).count()).toBeGreaterThan(0);
  const shiftName = norm(await rsaRows(page).first().locator('td').nth(2).innerText());

  // Step 2: Mở Filter, chọn Rotating Shift đó, bấm Apply
  const panel = await openFilterPanel(page);
  const picked = await selectWidgetOption(page, panel, ['Rotating Shift'], {
    selectors: ['select[name="rotating_shift_id"]'], text: shiftName,
  });
  await settle(page, 3000);
  await applyFilter(page);

  // Expected: Có kết quả và mọi dòng đều có Rotating Shift đã chọn
  const filtered = rsaRows(page);
  const count = await filtered.count();
  expect(count, `Lọc theo "${picked}" phải có kết quả`).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) await expect(filtered.nth(i)).toContainText(shiftName);
});

test('ROTATING_SHIFT_FILTER_COMBINED_RESET_01 - Kết hợp filter và Clear all', async ({ page }) => {
  // Step 1: Mở danh sách
  await openRotatingShiftPage(page);
  expect(await rsaRows(page).count()).toBeGreaterThan(0);

  // Step 2: Lọc Based On = After rồi Apply
  const panel = await openFilterPanel(page);
  await selectWidgetOption(page, panel, ['Based On'], { selectors: ['select[name="based_on"]'], text: 'after' });
  await settle(page, 3000);
  await applyFilter(page);

  // Step 3: Mở lại Filter, bấm Clear all
  await openFilterPanel(page);
  await clearAllFilter(page);

  // Expected: Danh sách có dữ liệu sau khi reset (không so sánh số dòng ban đầu vì worker khác có thể tạo/xóa)
  await expect.poll(async () => rsaRows(page).count(), { timeout: 10000 }).toBeGreaterThan(0);
});

/* ----------------------------- CREATE FORM / ADD -------------------------- */

test('ROTATING_SHIFT_CREATE_FORM_01 - Kiểm tra form Create có đủ trường', async ({ page }) => {
  // Step 1: Mở trang và bấm Create
  await openRotatingShiftPage(page);
  const form = await openCreateForm(page);

  // Step 2: Kiểm tra các trường của form
  // Expected: Có Employee, Rotating Shift, Based On, Start Date
  const requiredFields = [
    ['Employee', 'select[name="employee_id"]'],
    ['Rotating Shift', 'select[name="rotating_shift_id"]'],
    ['Based On', 'select[name="based_on"]'],
    ['Start Date', 'input[name="start_date"]'],
  ];
  for (const [label, selector] of requiredFields) {
    expect(await form.locator(selector).count(), `Form Create phải có trường ${label} (${selector})`).toBeGreaterThan(0);
  }

  // Step 3: Đóng form
  await closeVisibleDialog(page);
});

test('ROTATING_SHIFT_CREATE_BASED_ON_OPTIONS_01 - Kiểm tra options của Based On', async ({ page }) => {
  // Step 1: Mở form Create
  await openRotatingShiftPage(page);
  const form = await openCreateForm(page);

  // Step 2: Đọc các option của Based On
  const field = await findField(form, ['Based On'], ['select[name="based_on"]']);
  expect(field, 'Phải có Based On').not.toBeNull();
  const options = await field.evaluate((el) => Array.from(el.options).map((o) => ({ text: (o.textContent || '').trim(), value: o.value })));
  const has = (re) => options.some((o) => re.test(o.text) || re.test(o.value));

  // Expected: Có After, Weekend/Weekly và Monthly
  expect(has(/^after$/i), `Thiếu "After" (có: ${options.map((o) => o.text).join(', ')})`).toBe(true);
  expect(has(/^weekend$|^weekly$/i), 'Thiếu "Weekend/Weekly"').toBe(true);
  expect(has(/^monthly$/i), 'Thiếu "Monthly"').toBe(true);

  // Step 3: Đóng form
  await closeVisibleDialog(page);
});

test('ROTATING_SHIFT_CREATE_VALID_01 - Tạo Rotating Shift Assign hợp lệ', async ({ page }) => {
  // Step 1-3: Mở form Create, chọn Employee/Rotating Shift, Based On = After (rotate 7 ngày), Start Date = ngày mai, Save
  // Expected: Form đóng lại, tạo thành công
  const { fixture, employee } = await createRsaFixture(page, 'ROTATING_SHIFT_CREATE_VALID_01', {
    basedOn: 'after', rotate: 7, startDate: relativeDateIso(1),
  });

  // Step 4: Tìm dòng vừa tạo
  // Expected: Dòng hiển thị đúng employee và Based on = After
  const row = await locateFixtureRow(page, fixture);
  await expect(row).toBeVisible();
  await expect(row).toContainText(badgeKey(employee));
  await expect(row).toContainText(/After/i);
  await doSearch(page, '');
});

test('ROTATING_SHIFT_CREATE_MULTIPLE_01 - Tạo nhiều Rotating Shift Assign', async ({ page }) => {
  // Step 1: Tạo lịch thứ nhất (Based On = After)
  const first = await createRsaFixture(page, 'ROTATING_SHIFT_CREATE_MULTIPLE_01_A', { basedOn: 'after' });

  // Step 2: Tạo lịch thứ hai (Based On = Weekly) cho employee khác
  const second = await createRsaFixture(page, 'ROTATING_SHIFT_CREATE_MULTIPLE_01_B', {
    basedOn: 'weekly', excludeEmployees: [first.employee],
  });

  // Expected: Hai employee khác nhau và cả 2 dòng cùng hiển thị
  expect(second.employee).not.toBe(first.employee);
  await expect(await locateFixtureRow(page, first.fixture)).toBeVisible();
  await expect(await locateFixtureRow(page, second.fixture)).toBeVisible();
});

test('ROTATING_SHIFT_CREATE_REQUIRED_EMPLOYEE_01 - Bỏ trống Employee bị chặn', async ({ page }) => {
  // Step 1: Mở form Create, chọn Rotating Shift/Based On/Start Date nhưng KHÔNG chọn Employee
  // Step 2: Bấm Save (validation trình duyệt), sau đó ép server validate
  // Expected: Modal vẫn mở, không tạo bản ghi
  await verifyRsaMissingFieldRejected(page, 'ROTATING_SHIFT_CREATE_REQUIRED_EMPLOYEE_01', 'employee_id');
});

test('ROTATING_SHIFT_CREATE_REQUIRED_SHIFT_01 - Bỏ trống Rotating Shift bị chặn', async ({ page }) => {
  // Step 1: Mở form Create, chọn Employee/Based On/Start Date nhưng KHÔNG chọn Rotating Shift
  // Step 2: Bấm Save (validation trình duyệt), sau đó ép server validate
  // Expected: Modal vẫn mở, không tạo bản ghi
  await verifyRsaMissingFieldRejected(page, 'ROTATING_SHIFT_CREATE_REQUIRED_SHIFT_01', 'rotating_shift_id');
});

test('ROTATING_SHIFT_CREATE_REQUIRED_BASED_ON_01 - Bỏ trống Based On bị chặn', async ({ page }) => {
  // Step 1: Mở form Create, chọn Employee/Rotating Shift/Start Date nhưng để trống Based On
  // Step 2: Bấm Save (validation trình duyệt), sau đó ép server validate
  // Expected: Modal vẫn mở, không tạo bản ghi
  await verifyRsaMissingFieldRejected(page, 'ROTATING_SHIFT_CREATE_REQUIRED_BASED_ON_01', 'based_on');
});

test('ROTATING_SHIFT_CREATE_PAST_DATE_01 - Kiểm tra xử lý Start Date quá khứ', async ({ page }) => {
  // Step 1: Mở form Create, chọn Employee chưa có lịch, Rotating Shift, Based On = After
  await openRotatingShiftPage(page);
  const beforeIds = await collectIds(rsaRows(page));
  const existing = await employeesInList(page);
  const fixture = registerFixture(page, {
    type: 'rsa', marker: fixtureMarker('ROTATING_SHIFT_CREATE_PAST_DATE_01', 'past'), created: false, id: null, matchTexts: [],
  });
  const form = await openCreateForm(page);
  const employee = await pickEmployee(page, form, { exclude: existing });
  await pickRotatingShift(page, form);
  await fillBasedOn(page, form, 'after');
  await fillRotation(page, form, 'after', 7);

  // Step 2: Nhập Start Date là 5 ngày trước rồi Save (bỏ qua validation trình duyệt)
  await fillStartDate(form, relativeDateIso(-5));
  const outcome = await submitForm(page, form, { noValidate: true });

  // Expected: Chấp nhận cả 2 hành vi (server cho lưu hoặc chặn); chỉ ghi nhận lại, bản ghi lỡ tạo sẽ tự dọn
  note(`Start Date quá khứ: ${outcome.status === 'closed' ? 'server chấp nhận' : `bị chặn (${outcome.errors.join(' | ')})`}`);
  if (outcome.status === 'closed') await adoptNewRow(page, fixture, beforeIds, employee);
  else await closeVisibleDialog(page);
});

test('ROTATING_SHIFT_DUPLICATE_EMPLOYEE_01 - Tạo trùng Employee bị chặn hoặc cho phép', async ({ page }) => {
  // Step 1: Tạo lịch hợp lệ cho một employee
  const first = await createRsaFixture(page, 'ROTATING_SHIFT_DUPLICATE_EMPLOYEE_01_FIRST', { basedOn: 'after' });

  // Step 2: Mở form Create và cố chọn lại đúng employee đó
  await openRotatingShiftPage(page);
  const beforeIds = await collectIds(rsaRows(page));
  const duplicate = registerFixture(page, {
    type: 'rsa', marker: fixtureMarker('ROTATING_SHIFT_DUPLICATE_EMPLOYEE_01', 'dup'), created: false, id: null, matchTexts: [],
  });
  const form = await openCreateForm(page);
  let employee = null;
  try {
    employee = await pickEmployee(page, form, { text: first.employee });
  } catch (e) {
    // Expected (cách 1): Employee đã có lịch không còn trong danh sách chọn -> UI đã chặn
    note(`Employee đã có lịch xoay ca không còn trong danh sách chọn — bị chặn từ UI (${e.message}).`);
    await closeVisibleDialog(page);
    return;
  }

  // Step 3: Điền các trường còn lại và Save
  await pickRotatingShift(page, form);
  await fillBasedOn(page, form, 'after');
  await fillRotation(page, form, 'after', 7);
  await fillStartDate(form, relativeDateIso(1));
  const outcome = await submitForm(page, form);

  // Expected (cách 2): Hệ thống chặn hoặc cho phép tạo thêm; chỉ ghi nhận, bản ghi lỡ tạo sẽ tự dọn
  note(`Trùng employee: ${outcome.status === 'closed' ? 'được phép tạo thêm' : `bị chặn (${outcome.errors.join(' | ')})`}`);
  if (outcome.status === 'closed') await adoptNewRow(page, duplicate, beforeIds.filter((id) => id !== first.fixture.id), employee);
  else await closeVisibleDialog(page);
});

/* ----------------------------------- EDIT --------------------------------- */

test('ROTATING_SHIFT_EDIT_VALID_01 - Chỉnh sửa Rotating Shift Assign', async ({ page }) => {
  // Step 1: Tạo lịch mới (Based On = After)
  const { fixture } = await createRsaFixture(page, 'ROTATING_SHIFT_EDIT_VALID_01');

  // Step 2: Mở form Edit của lịch đó
  await openRotatingShiftPage(page);
  const row = await locateFixtureRow(page, fixture);
  expect(row).not.toBeNull();
  const form = await openEditForRow(page, row);

  // Step 3: Đổi Based On sang Monthly và Save
  const changed = await fillBasedOn(page, form, 'monthly').catch(() => null);
  if (!changed) {
    await closeVisibleDialog(page);
    test.skip(true, 'Form Edit không có Based On');
    return;
  }
  await fillRotation(page, form, 'monthly');
  const outcome = await submitForm(page, form);

  // Expected: Form đóng lại, dòng hiển thị Based on = Monthly
  expect(outcome.status, `Lưu chỉnh sửa thất bại: ${outcome.errors.join(' | ')}`).toBe('closed');
  await openRotatingShiftPage(page);
  await expect(await locateFixtureRow(page, fixture)).toContainText(/Monthly/i);
  await doSearch(page, '');
});

test('ROTATING_SHIFT_EDIT_CANCEL_01 - Đóng form Edit không lưu thay đổi', async ({ page }) => {
  // Step 1: Tạo lịch mới và ghi lại nội dung dòng hiện tại
  const { fixture } = await createRsaFixture(page, 'ROTATING_SHIFT_EDIT_CANCEL_01');
  await openRotatingShiftPage(page);
  const row = await locateFixtureRow(page, fixture);
  expect(row).not.toBeNull();
  const textBefore = norm(await row.innerText());

  // Step 2: Mở form Edit, đổi Based On sang Monthly nhưng KHÔNG lưu
  const form = await openEditForRow(page, row);
  await fillBasedOn(page, form, 'monthly').catch(() => {});

  // Step 3: Đóng form rồi tải lại danh sách
  await closeVisibleDialog(page);
  await openRotatingShiftPage(page);

  // Expected: Nội dung dòng không thay đổi
  const after = await locateFixtureRow(page, fixture);
  expect(norm(await after.innerText())).toBe(textBefore);
  await doSearch(page, '');
});

/* ---------------------------- DELETE / ARCHIVE ---------------------------- */

test('ROTATING_SHIFT_DELETE_CONFIRM_01 - Xóa Rotating Shift Assign với confirm', async ({ page }) => {
  // Step 1: Tạo lịch mới và tìm dòng đó
  const { fixture } = await createRsaFixture(page, 'ROTATING_SHIFT_DELETE_CONFIRM_01');
  await openRotatingShiftPage(page);
  const row = await locateFixtureRow(page, fixture);
  expect(row).not.toBeNull();

  // Step 2: Bấm Delete và đồng ý ở hộp thoại xác nhận
  // Expected: Có hộp thoại xác nhận
  const deleteBtn = await firstVisible(row.locator(ACT.del));
  expect(deleteBtn, 'Row phải có nút Delete').not.toBeNull();
  const result = await clickWithConfirm(page, deleteBtn, true);
  expect(result.mode, 'Phải có hộp thoại xác nhận').not.toBe('none');

  // Step 3: Chờ danh sách cập nhật
  // Expected: Dòng đã bị xóa
  await expect.poll(async () => (await locateFixtureRow(page, fixture)) === null, { timeout: 20000 }).toBe(true);
  fixture.created = false; // đã xóa rồi, không cần dọn nữa
  await doSearch(page, '');
});

test('ROTATING_SHIFT_DELETE_CANCEL_01 - Hủy thao tác xóa', async ({ page }) => {
  // Step 1: Tạo lịch mới và tìm dòng đó
  const { fixture } = await createRsaFixture(page, 'ROTATING_SHIFT_DELETE_CANCEL_01');
  await openRotatingShiftPage(page);
  const row = await locateFixtureRow(page, fixture);
  const deleteBtn = row && await firstVisible(row.locator(ACT.del));
  if (!deleteBtn) {
    test.skip(true, 'Không có nút Delete');
    return;
  }

  // Step 2: Bấm Delete rồi chọn Cancel
  // Expected: Có hộp thoại xác nhận
  const result = await clickWithConfirm(page, deleteBtn, false);
  expect(result.mode).not.toBe('none');

  // Step 3: Tải lại danh sách
  // Expected: Dòng vẫn còn
  await openRotatingShiftPage(page);
  await expect(await locateFixtureRow(page, fixture)).toBeVisible();
  await doSearch(page, '');
});

test('ROTATING_SHIFT_ARCHIVE_01 - Archive Rotating Shift Assign', async ({ page }) => {
  // Step 1: Tạo lịch mới và tìm dòng đó
  const { fixture } = await createRsaFixture(page, 'ROTATING_SHIFT_ARCHIVE_01');
  await openRotatingShiftPage(page);
  const row = await locateFixtureRow(page, fixture);
  const archiveBtn = row && await firstVisible(row.locator(ACT.archive));
  if (!archiveBtn) {
    test.skip(true, 'Row không có nút Archive');
    return;
  }

  // Step 2: Bấm Archive và xác nhận
  // Expected: Có hộp thoại xác nhận Archive
  const result = await clickWithConfirm(page, archiveBtn, true);
  expect(result.mode, 'Phải có hộp thoại xác nhận Archive').not.toBe('none');
  await settle(page, 4000);

  // Step 3: Tải lại danh sách và kiểm tra dòng
  await openRotatingShiftPage(page);
  const after = await locateFixtureRow(page, fixture);

  if (after) {
    // Expected (cách 1): Dòng vẫn hiển thị nhưng nút Archive biến mất; nếu có nút Un-archive thì bấm để hoàn tác
    const unarchiveBtn = await firstVisible(after.locator(ACT.unarchive));
    note(unarchiveBtn
      ? 'Sau Archive, row vẫn hiển thị với nút Un-archive.'
      : 'Sau Archive, row vẫn hiển thị (không thấy nút Un-archive).');
    expect(await firstVisible(after.locator(ACT.archive)), 'Nút Archive phải biến mất sau khi archive').toBeNull();
    if (unarchiveBtn) {
      await clickWithConfirm(page, unarchiveBtn, true);
      await settle(page, 3000);
    }
    return;
  }

  // Expected (cách 2): Dòng bị ẩn khỏi danh sách mặc định -> lọc Active?=No để thấy lại và Un-archive
  note('Sau Archive, row bị ẩn khỏi danh sách mặc định — mở filter Active?=No để un-archive.');
  const panel = await openFilterPanel(page);
  await selectWidgetOption(page, panel, ['Active?'], { selectors: ['select[name="is_active"]'], text: 'false' });
  await settle(page, 3000);
  await applyFilter(page);
  const archivedRow = await locateFixtureRow(page, fixture);
  expect(archivedRow, 'Row đã archive phải xuất hiện khi lọc Active?=No').not.toBeNull();
  const unarchiveBtn = await firstVisible(archivedRow.locator(ACT.unarchive));
  if (unarchiveBtn) {
    await clickWithConfirm(page, unarchiveBtn, true);
    await settle(page, 3000);
  }
});

/* ------------------------------ SORT / PERSIST ---------------------------- */

test('ROTATING_SHIFT_SORT_EMPLOYEE_01 - Sắp xếp theo cột Employee', async ({ page }) => {
  // Step 1: Mở danh sách
  // Expected: Có hơn 1 dòng và có cột Employee
  await openRotatingShiftPage(page);
  expect(await rsaRows(page).count()).toBeGreaterThan(1);
  const header = page.locator('#rotating-shift-container.hlv-container thead th').filter({ hasText: /Employee/i }).first();
  await expect(header).toBeVisible();

  const readNames = async () => (await page.locator(`${ROW_SEL} td.stickyleft-second`).allInnerTexts()).map(norm);
  const clickSort = async () => {
    const sortable = header.locator('[hx-get]').first();
    if (await sortable.count()) await sortable.click();
    else await header.click();
    await settle(page, 4000);
    await page.waitForTimeout(300);
  };

  // Step 2: Click header Employee lần 1, đọc danh sách tên
  await clickSort();
  const order1 = await readNames();

  // Step 3: Click header Employee lần 2, đọc danh sách tên
  await clickSort();
  const order2 = await readNames();

  // Expected: Cả hai lần đều có dữ liệu và được sắp xếp theo tên (tăng hoặc giảm).
  // Không đòi số dòng bằng nhau giữa 2 lần (worker khác có thể tạo/xóa) và không bắt buộc lần 2 phải đảo chiều
  // (HTML chỉ gửi sortby=employee_id__get_full_name, không có tham số chiều sort).
  expect(order1.length).toBeGreaterThan(0);
  expect(order2.length).toBeGreaterThan(0);
  expect(isSortedByName(order1), 'Sau lần sort đầu, Employee phải được sắp xếp theo tên').toBe(true);
  expect(isSortedByName(order2), 'Sau lần sort thứ hai, Employee vẫn phải được sắp xếp theo tên').toBe(true);
});

test('ROTATING_SHIFT_PERSIST_RELOAD_01 - Dữ liệu còn sau reload', async ({ page }) => {
  // Step 1: Tạo lịch mới
  const { fixture } = await createRsaFixture(page, 'ROTATING_SHIFT_PERSIST_RELOAD_01');

  // Step 2: Reload trang
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page, 4000);
  await expect(page.locator(CREATE_LINK).first()).toBeVisible({ timeout: 30000 });

  // Expected: Bản ghi vẫn còn
  await expect(await locateFixtureRow(page, fixture), 'Bản ghi phải còn sau reload').toBeTruthy();
  await doSearch(page, '');
});

/* ------------------------------ EXPORT / XSS ------------------------------ */

test('ROTATING_SHIFT_EXPORT_01 - Export danh sách qua modal', async ({ page }) => {
  // Step 1: Mở danh sách và mở menu Actions
  await openRotatingShiftPage(page);
  const actionsBtn = page.locator('button').filter({ hasText: /^\s*Actions\s*$/ }).first();
  await expect(actionsBtn).toBeVisible();
  await actionsBtn.hover();
  await actionsBtn.click();
  await page.waitForTimeout(500);

  // Step 2: Chọn "Export"
  const exportItem = await firstVisible(page.locator('.dropdown-content a').filter({ hasText: /^\s*Export\s*$/ }));
  if (!exportItem) {
    test.skip(true, 'Actions không có Export');
    return;
  }
  const form = await openModalFromAny(page, exportItem);

  // Expected: Modal Export hiển thị nút Export
  const submit = form.locator('button, input[type="submit"]').filter({ hasText: /Export/i })
    .or(form.locator('input[type="submit"][value*="Export" i]'));
  await expect(submit.first()).toBeVisible();

  // Step 3: Đóng modal
  await closeVisibleDialog(page);
});

test('ROTATING_SHIFT_XSS_SEARCH_01 - Search với payload XSS không thực thi', async ({ page }) => {
  // Step 1: Mở danh sách và search bằng payload XSS
  await openRotatingShiftPage(page);
  await doSearch(page, '<img src=x onerror="window.__xssTest=true">');

  // Expected: Mã không được thực thi và không có thẻ <img src="x"> nào được chèn vào trang
  expect(await page.evaluate(() => window.__xssTest)).toBeUndefined();
  expect(await page.locator('img[src="x"]').count()).toBe(0);

  // Step 2: Xóa nội dung Search
  await doSearch(page, '');
});

test('ROTATING_SHIFT_LIST_INTEGRITY_01 - Dữ liệu bảng nhất quán sau thao tác filter', async ({ page }) => {
  // Step 1: Mở danh sách
  // Expected: Có dữ liệu
  await openRotatingShiftPage(page);
  expect(await stableCount(rsaRows(page))).toBeGreaterThan(0);

  // Step 2: Bấm Clear all
  await clearAllFilter(page);

  // Expected: Danh sách vẫn có dữ liệu (không so sánh số dòng ban đầu vì worker khác có thể tạo/xóa),
  // ô Search trống và không có lỗi server
  await expect.poll(async () => rsaRows(page).count(), { timeout: 10000 }).toBeGreaterThan(0);
  expect(await searchValue(page), 'Sau Clear all, ô Search phải trống').toBe('');
  await expect(page.locator('body')).not.toContainText(/Internal Server Error|Traceback|502 Bad Gateway/i);
});


/* ============================================================================
 *  HOOKS
 * ========================================================================== */

// Trước mỗi test: đảm bảo đã đăng nhập
test.beforeEach(async ({ page }) => {
  await ensureAuthenticated(page);
});

// Sau mỗi test: đóng popup còn mở và xóa các lịch đã tạo
test.afterEach(async ({ page }) => {
  if (page.isClosed()) return;
  try { await closeVisibleDialog(page); } catch (_) { /* bỏ qua */ }
  try {
    await cleanupCreatedFixtures(page, deleteFixture);
  } catch (e) {
    if (!/Test ended|Target closed|has been closed/i.test(e.message)) console.warn('[afterEach]', e.message);
  }
});


/* ============================================================================
 *  HELPERS - CONSTANTS
 * ========================================================================== */

const MARKER_PREFIX = '[TC-RSA]';
const ROUTES = { workSchedules: '/employee/work-schedules/' };
const LIST_PATH = 'rotating-shift-request-list';
const ROW_SEL = '#rotating-shift-container.hlv-container table tbody tr[data-instance-id]';
const CREATE_LINK = 'a[hx-get*="rotating-shift-assign-add"]';

const ACT = {
  edit: '[title="Edit" i], [hx-get*="rotating-shift-assign-update"]',
  del: '[title="Delete" i], [hx-post*="rotating-shift-assign-delete"]',
  archive: '[title="Archive" i], [hx-get*="rotating-shift-assign-archive"]',
  unarchive: '[title*="Un-archive" i], [title*="Unarchive" i], [hx-get*="un-archive"], [hx-get*="unarchive"]',
};

const NAV_ERR = /Execution context was destroyed|Cannot find context|most likely because of a navigation|Frame was detached/i;
const OPEN_OPTS = '.select2-container--open .select2-results__option:not(.select2-results__message)';
const OPEN_MSG = '.select2-container--open .select2-results__message';


/* ============================================================================
 *  HELPERS - GENERIC UTILITIES
 *  Những điểm đặc thù của trang Horilla mà helper phải xử lý:
 *   1. Ô Search chỉ kích hoạt bằng sự kiện "keyup" -> fill() không đủ.
 *   2. Select2 AJAX: <select> rỗng -> phải mở widget, gõ tìm, chọn <li>.
 *   3. Dropdown của select2 phải bị giới hạn trong .select2-container--open
 *      (panel Filter off-screen cũng "visible" và chứa nhiều ô search).
 *   4. hx-confirm hiển thị SweetAlert2 (không phải confirm() native).
 *   5. Lưu thành công thường reload trang -> page.evaluate phải chịu "context destroyed".
 *   6. Filter panel nằm ngoài viewport khi đóng -> dùng el.click().
 *   7. Nhận diện bản ghi bằng data-instance-id thay vì chỉ dựa vào text.
 * ========================================================================== */

/** page.evaluate nhưng tự thử lại nếu trang đang điều hướng. */
async function safeEval(page, fn, arg) {
  for (let i = 0; i < 8; i += 1) {
    try {
      return await page.evaluate(fn, arg);
    } catch (e) {
      if (!NAV_ERR.test(String(e && e.message))) throw e;
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await page.waitForTimeout(400);
    }
  }
  return null;
}

/** Chờ htmx và network yên ổn. */
async function settle(page, timeout = 6000) {
  await page.waitForFunction(
    () => !document.querySelector('.htmx-request, .htmx-swapping, .htmx-settling'),
    null, { timeout }
  ).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
}

/** Đếm phần tử đến khi số lượng không đổi giữa 2 lần đo liên tiếp. */
async function stableCount(locator, iterations = 15, delay = 150) {
  let prev = -1;
  for (let i = 0; i < iterations; i += 1) {
    const n = await locator.count();
    if (n === prev) return n;
    prev = n;
    await new Promise((r) => setTimeout(r, delay));
  }
  return prev;
}

/** Trả về phần tử hiển thị đầu tiên trong locator (hoặc null). */
async function firstVisible(locator) {
  const count = await locator.count();
  for (let i = 0; i < count; i += 1) {
    if (await locator.nth(i).isVisible().catch(() => false)) return locator.nth(i);
  }
  return null;
}

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toRegex = (v) => (v instanceof RegExp ? v : new RegExp(escapeRegex(v), 'i'));
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const stripBadge = (t) => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim();            // "Tên (CODE)" -> "Tên"
const badgeKey = (t) => { const m = String(t || '').match(/\(([^)]+)\)\s*$/); return m ? `(${m[1]})` : stripBadge(t); }; // "Tên (CODE)" -> "(CODE)"

function note(description) {
  try { test.info().annotations.push({ type: 'note', description }); } catch (_) { /* ngoài test */ }
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Chuỗi duy nhất để đánh dấu dữ liệu của test: yyyymmdd-hhmmss-xxxxxx */
function timestampSuffix() {
  const t = new Date();
  const date = `${t.getFullYear()}${pad2(t.getMonth() + 1)}${pad2(t.getDate())}`;
  const time = `${pad2(t.getHours())}${pad2(t.getMinutes())}${pad2(t.getSeconds())}`;
  return `${date}-${time}-${crypto.randomBytes(3).toString('hex')}`;
}
const fixtureMarker = (id, detail = 'fixture') => `${MARKER_PREFIX} ${id} ${detail} ${timestampSuffix()}`;

/** Ngày yyyy-mm-dd cách hôm nay `days` ngày. */
function relativeDateIso(days = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Danh sách tên có đang được sắp xếp (tăng hoặc giảm) theo thứ tự chữ cái không. */
function isSortedByName(names) {
  const asc = [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const desc = [...asc].reverse();
  return JSON.stringify(names) === JSON.stringify(asc) || JSON.stringify(names) === JSON.stringify(desc);
}


/* ============================================================================
 *  HELPERS - AUTH
 * ========================================================================== */

/** Vào trang chủ; nếu bị đẩy về /login/ thì đăng nhập (user/pass lấy từ ENV hoặc từ text trên trang demo). */
async function ensureAuthenticated(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await settle(page, 5000);
  if (!/\/login\//i.test(new URL(page.url()).pathname)) return;

  const bodyText = await page.locator('body').innerText();
  const user = process.env.HORILLA_USERNAME || (bodyText.match(/(?:username|user name)\s*[:=\-]\s*([^\s,;|]+)/i) || [])[1];
  const pass = process.env.HORILLA_PASSWORD || (bodyText.match(/password\s*[:=\-]\s*([^\s,;|]+)/i) || [])[1];
  if (!user || !pass) throw new Error('Không đọc được thông tin đăng nhập (đặt HORILLA_USERNAME / HORILLA_PASSWORD).');

  await page.getByLabel(/username|user name/i).or(page.locator('input[name="username"], input[type="email"]')).first().fill(user);
  await page.getByLabel(/password/i).or(page.locator('input[name="password"], input[type="password"]')).first().fill(pass);
  await page.getByRole('button', { name: /sign in|log in|login/i }).click();
  await page.waitForURL((u) => !/\/login\//i.test(u.pathname), { timeout: 45000, waitUntil: 'commit' });
  await settle(page, 5000);
}


/* ============================================================================
 *  HELPERS - MODAL (#genericModal)
 *  Trang có NHIỀU phần tử trùng id="genericModal"; htmx & jQuery đều dùng phần tử ĐẦU TIÊN.
 * ========================================================================== */

async function modalState(page) {
  const state = await safeEval(page, () => {
    const modal = document.querySelector('#genericModal');
    const body = document.querySelector('#genericModalBody');
    return {
      shown: !!(modal && modal.classList.contains('oh-modal--show')),
      hasForm: !!(body && body.querySelector('form')),
    };
  });
  return state || { shown: false, hasForm: false };
}

/** Vùng chứa form: modal đang hiển thị (ưu tiên cái mở sau cùng). */
async function findFormScope(page) {
  const modals = page.locator('.oh-modal--show');
  const n = await modals.count();
  for (let i = n - 1; i >= 0; i -= 1) {
    if (await modals.nth(i).isVisible().catch(() => false)) return modals.nth(i);
  }
  return page.locator('#genericModal').first();
}

/** Gỡ mọi modal/backdrop còn sót lại. */
async function resetGenericModal(page) {
  await safeEval(page, () => {
    document.querySelectorAll('.oh-modal--show').forEach((el) => el.classList.remove('oh-modal--show'));
    document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
    document.body.classList.remove('modal-open');
    const body = document.querySelector('#genericModalBody');
    if (body) body.innerHTML = '';
  });
}

/** Đóng dropdown select2 + modal đang mở. */
async function closeVisibleDialog(page) {
  await closeOpenSelect2(page).catch(() => {});
  const modals = page.locator('.oh-modal--show');
  const n = await modals.count().catch(() => 0);
  for (let i = n - 1; i >= 0; i -= 1) {
    const modal = modals.nth(i);
    if (!(await modal.isVisible().catch(() => false))) continue;
    const closeBtn = await firstVisible(modal.locator('.oh-modal__close, button[aria-label="Close" i], .oh-modal__cancel'));
    if (closeBtn) await closeBtn.click({ timeout: 3000 }).catch(() => {});
    await modal.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    break;
  }
  await resetGenericModal(page);
}

/** Nếu modal chưa có class hiển thị (handler oh-modal-toggle chỉ gắn sau lần htmx đầu) thì tự thêm. */
async function forceShowModal(page) {
  await safeEval(page, () => {
    const modal = document.querySelector('#genericModal');
    if (modal) modal.classList.add('oh-modal--show');
  });
}

/** Bấm trigger (link Create / nút Edit) và chờ modal chứa form xuất hiện. */
async function openModalForm(page, trigger) {
  await closeVisibleDialog(page);
  await trigger.scrollIntoViewIfNeeded().catch(() => {});

  const htmxResponse = page.waitForResponse((r) => r.request().method() === 'GET'
    && String(r.request().headers()['hx-request'] || '').toLowerCase() === 'true', { timeout: 15000 }).catch(() => null);
  await trigger.click();
  await htmxResponse;

  // Chờ form được htmx nạp vào modal
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const state = await modalState(page);
    if (state.hasForm) {
      if (!state.shown) await forceShowModal(page);
      break;
    }
    await page.waitForTimeout(250);
  }

  const scope = await findFormScope(page);
  await expect(scope).toBeVisible();
  await expect(scope.locator('form').first()).toBeVisible({ timeout: 10000 });

  // Chờ select2 khởi tạo xong cho các select trong form
  await page.waitForFunction(() => {
    const body = document.querySelector('#genericModalBody');
    if (!body) return false;
    return Array.from(body.querySelectorAll('select.oh-select-2, select.oh-select-ajax'))
      .every((s) => s.classList.contains('select2-hidden-accessible'));
  }, null, { timeout: 8000 }).catch(() => {});
  await settle(page, 3000);
  return scope;
}

/** Modal mở từ link dropdown (Export): chỉ chờ nội dung form, không kiểm tra select2. */
async function openModalFromAny(page, trigger) {
  await trigger.click();
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const state = await modalState(page);
    if (state.hasForm) {
      if (!state.shown) await forceShowModal(page);
      break;
    }
    await page.waitForTimeout(250);
  }
  await settle(page, 3000);
  const scope = await findFormScope(page);
  await expect(scope).toBeVisible();
  return scope;
}


/* ============================================================================
 *  HELPERS - FORM FIELDS
 * ========================================================================== */

/** Tìm field theo thứ tự ưu tiên: selector hiển thị > label hiển thị > placeholder > selector/label bất kỳ. */
async function findField(scope, aliases = [], selectors = []) {
  for (const sel of selectors) {
    const visible = await firstVisible(scope.locator(sel));
    if (visible) return visible;
  }
  for (const alias of aliases) {
    const visible = await firstVisible(scope.getByLabel(toRegex(alias)));
    if (visible) return visible;
  }
  for (const alias of aliases) {
    const esc = String(alias).replace(/"/g, '\\"');
    const visible = await firstVisible(scope.locator(
      `input[placeholder*="${esc}" i], textarea[placeholder*="${esc}" i], input[aria-label*="${esc}" i]`));
    if (visible) return visible;
  }
  for (const sel of selectors) {
    const loc = scope.locator(sel);
    if (await loc.count()) return loc.first();
  }
  for (const alias of aliases) {
    const loc = scope.getByLabel(toRegex(alias));
    if (await loc.count()) return loc.first();
  }
  return null;
}

/** Điền giá trị vào field (fill(); nếu lỗi thì gán bằng JS và phát input/change). */
async function fillField(scope, aliases, value, selectors = []) {
  const field = await findField(scope, aliases, selectors);
  if (!field) throw new Error(`Không tìm thấy trường: ${aliases.join('/')}`);
  try {
    await field.fill(String(value), { timeout: 8000 });
  } catch (_) {
    await field.evaluate((el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, String(value));
  }
  return field;
}


/* ============================================================================
 *  HELPERS - SELECT / SELECT2
 * ========================================================================== */

const isPlaceholderText = (t) => !t || /^(-{2,})|^(choose|select)\b|no results|searching|loading/i.test(String(t).trim());

function isExcluded(text, excluded) {
  const t = String(text).toLowerCase();
  return excluded.some((x) => {
    const e = String(x).toLowerCase();
    return t === e || (e.length > 3 && t.includes(e));
  });
}

function matchesWanted(text, value, wanted) {
  if (!wanted) return true;
  const w = String(wanted).toLowerCase();
  const base = stripBadge(wanted).toLowerCase();
  const t = String(text).toLowerCase();
  return t.includes(w) || (base && t.includes(base)) || String(value).toLowerCase() === w;
}

async function closeOpenSelect2(page) {
  await safeEval(page, () => {
    if (!window.jQuery) return;
    window.jQuery('select.select2-hidden-accessible').each(function () {
      const s2 = window.jQuery(this).data('select2');
      if (s2 && s2.isOpen && s2.isOpen()) window.jQuery(this).select2('close');
    });
  });
}

/** Chọn option cho <select> thường bằng JS. */
async function setNativeSelect(field, value, multiple) {
  await field.evaluate((el, [v, multi]) => {
    if (multi) Array.from(el.options).forEach((o) => { if (o.value === v) o.selected = true; });
    else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, [value, multiple]);
}

/** Bỏ chọn toàn bộ option của select. */
async function clearSelect(field) {
  await field.evaluate((el) => {
    Array.from(el.options || []).forEach((o) => { o.selected = false; });
    if (!el.multiple) el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** Chờ kết quả select2 (đặc biệt với AJAX). Trả về số option tìm thấy. */
async function waitSelect2Results(page, timeout = 10000) {
  const deadline = Date.now() + timeout;
  await page.waitForTimeout(350);
  while (Date.now() < deadline) {
    const count = await page.locator(OPEN_OPTS).count();
    if (count > 0) return count;

    const msgLoc = page.locator(OPEN_MSG);
    const msg = (await msgLoc.count()) ? ((await msgLoc.first().innerText().catch(() => '')) || '').trim() : '';
    if (msg && !/searching|loading/i.test(msg)) return 0; // "No results found"
    await page.waitForTimeout(250);
  }
  return page.locator(OPEN_OPTS).count();
}

async function typeInSelect2Search(page, term) {
  const search = page.locator('.select2-container--open input.select2-search__field').first();
  if (!(await search.count())) return;
  await search.fill('').catch(() => {});
  if (term) await search.pressSequentially(term, { delay: 25 });
}

/** Mở dropdown select2 (thử click tối đa 2 lần). */
async function openSelect2(page, trigger, label) {
  await trigger.scrollIntoViewIfNeeded().catch(() => {});
  await closeOpenSelect2(page);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await trigger.click();
    await page.waitForSelector('.select2-container--open', { timeout: 4000 }).catch(() => {});
    if (await page.locator('.select2-container--open').count()) return;
  }
  throw new Error(`Dropdown ${label} không mở được.`);
}

/** Chọn option qua widget select2 (gõ tìm -> chọn <li> đầu tiên phù hợp). Trả về text đã chọn. */
async function pickViaSelect2(page, field, { wanted, excluded, label }) {
  const container = field.locator('xpath=following-sibling::span[contains(@class,"select2-container")][1]');
  if (!(await container.count())) throw new Error(`Không thấy widget select2 của ${label}.`);
  await openSelect2(page, container.locator('.select2-selection').first(), label);

  // Các từ khóa sẽ thử lần lượt: tên đầy đủ -> từ đầu tiên
  const base = stripBadge(wanted);
  const firstWord = base.split(/\s+/)[0];
  const terms = wanted ? [base, ...(firstWord && firstWord !== base ? [firstWord] : [])] : ['', 'a'];

  let chosen = null;
  const seen = [];
  for (let t = 0; t < terms.length && !chosen; t += 1) {
    if (terms[t] !== '' || t > 0) await typeInSelect2Search(page, terms[t]);
    await waitSelect2Results(page);

    const options = page.locator(OPEN_OPTS);
    const n = await options.count();
    for (let i = 0; i < n; i += 1) {
      const option = options.nth(i);
      // timeout ngắn: option có thể bị detach khi AJAX render lại -> bỏ qua thay vì treo cả test
      const selected = await option.getAttribute('aria-selected', { timeout: 2000 }).catch(() => null);
      const disabled = await option.getAttribute('aria-disabled', { timeout: 2000 }).catch(() => null);
      if (selected === 'true' || disabled === 'true') continue;

      const text = norm(await option.innerText({ timeout: 2000 }).catch(() => ''));
      if (seen.length < 6) seen.push(text);
      if (isPlaceholderText(text) || isExcluded(text, excluded)) continue;
      if (wanted && !matchesWanted(text, '', wanted)) continue;

      chosen = { option, text };
      break;
    }
  }

  if (!chosen) {
    await closeOpenSelect2(page);
    throw new Error(`Dropdown ${label} không có option phù hợp (wanted="${wanted}"). Thấy: ${seen.join(' | ') || '(trống)'}`);
  }

  await chosen.option.click({ timeout: 5000 });
  await page.waitForTimeout(350);
  await closeOpenSelect2(page);

  const selectedCount = await field.evaluate((el) => Array.from(el.selectedOptions || []).filter((o) => o.value).length);
  if (!selectedCount) throw new Error(`Đã click "${chosen.text}" nhưng ${label} không ghi nhận giá trị.`);
  return chosen.text;
}

/**
 * Chọn 1 option cho select thường / select2 tĩnh / select2 AJAX.
 * options: { selectors, text (option mong muốn), exclude (các option không được chọn) }
 * Trả về text của option đã chọn.
 */
async function selectWidgetOption(page, scope, aliases, options = {}) {
  const field = await findField(scope, aliases, options.selectors || []);
  if (!field) throw new Error(`Không tìm thấy trường chọn: ${aliases.join(', ')}`);
  const wanted = options.text || '';
  const excluded = (options.exclude || []).filter(Boolean);
  const label = aliases.join('/');

  const info = await field.evaluate((el) => ({
    tag: el.tagName.toLowerCase(),
    multiple: !!el.multiple,
    select2: el.classList.contains('select2-hidden-accessible') || el.hasAttribute('data-select2-id'),
    ajax: el.classList.contains('oh-select-ajax') || el.hasAttribute('data-ajax-url'),
    options: el.tagName === 'SELECT'
      ? Array.from(el.options).map((o) => ({ text: (o.textContent || '').trim(), value: o.value, disabled: o.disabled, selected: o.selected }))
      : [],
  }));

  if (info.tag === 'select') {
    // Select đã có sẵn option -> chọn thẳng bằng JS
    const real = info.options.filter((o) => o.value !== '' && !isPlaceholderText(o.text));
    const usable = real.filter((o) => !o.disabled && !isExcluded(o.text, excluded)
      && matchesWanted(o.text, o.value, wanted) && !(info.multiple && o.selected));
    if (usable.length) {
      await setNativeSelect(field, usable[0].value, info.multiple);
      await page.waitForTimeout(200);
      return usable[0].text;
    }
    if (real.length && !info.ajax) {
      throw new Error(`Select ${label} không có option phù hợp (wanted="${wanted}"). Có: ${real.map((o) => o.text).join(' | ')}`);
    }
    if (!info.select2) throw new Error(`Select ${label} không có option nào.`);
  }

  // Select2 AJAX (select rỗng) -> thao tác qua widget
  return pickViaSelect2(page, field, { wanted, excluded, label });
}


/* ============================================================================
 *  HELPERS - SUBMIT FORM / CONFIRM DIALOG
 * ========================================================================== */

/** Đọc các thông báo lỗi đang hiển thị trong modal và alert. */
async function readModalErrors(page) {
  const errors = await safeEval(page, () => {
    const result = [];
    const body = document.querySelector('#genericModalBody') || document;
    body.querySelectorAll('.errorlist li, .oh-errorlist, .invalid-feedback, .oh-form-error, .error-message, .text-danger').forEach((el) => {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length >= 3 && el.offsetParent !== null) result.push(text);
    });
    document.querySelectorAll('.oh-alert-container .oh-alert--error, .oh-alert-container .oh-alert--danger, .oh-alert-container .oh-alert--warning').forEach((el) => {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) result.push(text);
    });
    return Array.from(new Set(result));
  });
  return errors || [];
}

/** Chờ kết quả sau khi submit: 'closed' (thành công) | 'error' (có lỗi) | 'open' (form vẫn mở, không lỗi). */
async function waitSubmitOutcome(page, timeout) {
  const deadline = Date.now() + timeout;
  await page.waitForTimeout(500);
  while (Date.now() < deadline) {
    const state = await modalState(page);
    const errors = await readModalErrors(page);
    if (!state.shown) return { status: 'closed', errors };
    if (errors.length) {
      await settle(page, 2000);
      return { status: 'error', errors };
    }
    await page.waitForTimeout(400);
  }
  await settle(page, 2000);
  return { status: 'open', errors: await readModalErrors(page) };
}

/** Tìm nút đúng chữ "Save" (Horilla có thể đặt "Save And Add Another" trước "Save", bấm nút đó sẽ giữ modal mở). */
async function findExactSaveButton(form) {
  const candidates = form.locator('button[type="submit"]:not([disabled]), input[type="submit"]:not([disabled])');
  const n = await candidates.count();
  for (let i = 0; i < n; i += 1) {
    const candidate = candidates.nth(i);
    if (!(await candidate.isVisible().catch(() => false)) || !(await candidate.isEnabled().catch(() => false))) continue;
    const label = norm(
      (await candidate.innerText().catch(() => ''))
      || (await candidate.getAttribute('value'))
      || (await candidate.getAttribute('aria-label')) || ''
    );
    if (/^save$/i.test(label)) return candidate;
  }
  return null;
}

/**
 * Gửi form trong modal. Trả về { status: 'closed' | 'error' | 'open', errors[] }.
 * opts.noValidate = true: tắt validation của trình duyệt để server tự kiểm tra.
 * opts.preferSave = true: ưu tiên nút "Save" (dùng khi tạo fixture).
 */
async function submitForm(page, scope, opts = {}) {
  await closeOpenSelect2(page);
  const form = scope.locator('form').first();
  if (!(await form.count())) throw new Error('Không có <form> trong modal.');

  // Nếu validation trình duyệt không đạt thì form sẽ không gửi request
  let willSend = true;
  if (opts.noValidate) await form.evaluate((el) => { el.noValidate = true; el.setAttribute('novalidate', 'novalidate'); });
  else willSend = await form.evaluate((el) => el.checkValidity());

  const sendPromise = willSend
    ? page.waitForResponse((r) => ['POST', 'PUT', 'PATCH'].includes(r.request().method()), { timeout: 20000 }).catch(() => null)
    : Promise.resolve(null);

  // Thứ tự ưu tiên: nút "Save" (nếu preferSave) -> nút submit đầu tiên -> nút theo tên -> requestSubmit()
  const saveBtn = opts.preferSave ? await findExactSaveButton(form) : null;
  const submitBtn = saveBtn || await firstVisible(form.locator('button[type="submit"]:not([disabled]), input[type="submit"]:not([disabled])'));
  const namedBtn = submitBtn ? null : await firstVisible(scope.getByRole('button', { name: /^(save|submit|create|update|confirm|schedule)/i }));
  if (submitBtn) await submitBtn.click();
  else if (namedBtn) await namedBtn.click();
  else await form.evaluate((f) => (f.requestSubmit ? f.requestSubmit() : f.submit()));

  await sendPromise;
  return waitSubmitOutcome(page, willSend ? 20000 : 3500);
}

/**
 * Xử lý hộp thoại xác nhận (native / SweetAlert2 / modal htmx).
 * Trả về { mode: 'native' | 'swal' | 'htmx' | 'none', message }.
 */
async function performConfirm(page, accept = true) {
  let nativeShown = false;
  let nativeMsg = '';
  const onDialog = async (dialog) => {
    nativeShown = true;
    nativeMsg = dialog.message();
    try { if (accept) await dialog.accept(); else await dialog.dismiss(); } catch (_) { /* bỏ qua */ }
  };
  page.once('dialog', onDialog);

  const swal = page.locator('.swal2-popup');
  const htmxModal = page.locator('#deleteConfirmation.oh-modal--show');

  // Chờ tối đa ~6s xem hộp thoại nào xuất hiện
  let mode = null;
  for (let i = 0; i < 24; i += 1) {
    if (nativeShown) { mode = 'native'; break; }
    if (await swal.first().isVisible().catch(() => false)) { mode = 'swal'; break; }
    if (await htmxModal.first().isVisible().catch(() => false)) { mode = 'htmx'; break; }
    await page.waitForTimeout(250);
  }
  page.off('dialog', onDialog);

  let message = nativeMsg;
  if (mode === 'swal') {
    message = norm(await page.locator('#swal2-html-container').first().innerText().catch(() => ''));
    await (accept ? page.locator('.swal2-confirm') : page.locator('.swal2-cancel')).first().click().catch(() => {});
    await swal.first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  } else if (mode === 'htmx') {
    const body = page.locator('#deleteConfirmationBody');
    message = norm(await body.innerText().catch(() => ''));
    const pattern = accept ? /confirm|delete|yes|ok|remove|proceed/i : /cancel|close|no/i;
    const button = await firstVisible(body.getByRole('button', { name: pattern }));
    if (button) await button.click().catch(() => {});
    await page.locator('#deleteConfirmation').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
  await settle(page, 4000);
  return { mode: mode || 'none', message };
}

/** Bấm nút (có hộp thoại xác nhận) rồi xử lý hộp thoại. */
async function clickWithConfirm(page, button, accept = true) {
  const confirmPromise = performConfirm(page, accept);
  await button.click();
  return confirmPromise;
}


/* ============================================================================
 *  HELPERS - SEARCH & FILTER
 * ========================================================================== */

async function searchInput(page) {
  for (const sel of ['form.navFilterForm input[name="search"]', 'input[name="search"]', 'input[placeholder*="search" i]']) {
    const field = await firstVisible(page.locator(sel));
    if (field) return field;
  }
  throw new Error('Không tìm thấy ô Search.');
}

/** Search: fill() chỉ phát "input", nav Horilla lắng nghe "keyup" -> phải phát thêm keyup. */
async function doSearch(page, term) {
  const search = await searchInput(page);
  const listResponse = page.waitForResponse((r) => r.url().includes(LIST_PATH), { timeout: 10000 }).catch(() => null);
  await search.click().catch(() => {});
  await search.fill(String(term));
  await search.dispatchEvent('keyup');
  await listResponse;
  await settle(page, 4000);
  await page.waitForTimeout(300);
}

async function searchValue(page) {
  const search = await searchInput(page).catch(() => null);
  return search ? search.inputValue().catch(() => '') : '';
}

async function openFilterPanel(page) {
  const panel = page.locator('#modernFilterPanel');
  const isOpen = await panel.evaluate((el) => el.classList.contains('oh-filter-panel--open')).catch(() => false);
  if (!isOpen) await page.locator('#modernFilterTrigger').click();
  await expect(panel).toHaveClass(/oh-filter-panel--open/);
  await page.waitForTimeout(400);
  return panel;
}

/** Dùng el.click(): panel có thể đã tự đóng (nằm ngoài viewport) sau live-filter. */
async function applyFilter(page) {
  await page.locator('#applyFilter').first().evaluate((el) => el.click());
  await settle(page, 5000);
  await page.waitForTimeout(400);
}

async function clearAllFilter(page) {
  const clearBtn = page.locator('#modernFilterPanel .oh-filter-panel__clear').first();
  if (!(await clearBtn.count())) return;
  await clearBtn.evaluate((el) => el.click());
  await settle(page, 5000);
  await page.waitForTimeout(400);
}


/* ============================================================================
 *  HELPERS - FIXTURE REGISTRY (dữ liệu test tạo ra & dọn dẹp)
 * ========================================================================== */

function registerFixture(page, fixture) {
  if (!Array.isArray(page.__tcFixtures)) page.__tcFixtures = [];
  page.__tcFixtures.push(fixture);
  return fixture;
}

async function collectIds(locator) {
  const ids = await locator.evaluateAll((els) => els.map((e) => e.getAttribute('data-instance-id')));
  return ids.filter(Boolean);
}

/** Locator các dòng ứng với fixture: ưu tiên id -> searchKey -> matchTexts. */
function rowsForFixture(page, fixture) {
  if (fixture.id) return page.locator(`${ROW_SEL}[data-instance-id="${fixture.id}"]`);
  if (fixture.searchKey) return page.locator(ROW_SEL).filter({ hasText: fixture.searchKey });
  let rows = page.locator(ROW_SEL);
  for (const text of fixture.matchTexts || []) rows = rows.filter({ hasText: text });
  return rows;
}

/** Tìm dòng của fixture (nếu chưa thấy thì search theo cleanupSearch rồi tìm lại). */
async function locateFixtureRow(page, fixture) {
  let rows = rowsForFixture(page, fixture);
  if (await rows.count()) return rows.first();

  if (fixture.cleanupSearch) {
    await doSearch(page, fixture.cleanupSearch);
    rows = rowsForFixture(page, fixture);
    if (await rows.count()) return rows.first();
  }
  return null;
}

/** Xóa tất cả fixture đã tạo (theo thứ tự ngược). */
async function cleanupCreatedFixtures(page, deleteFixtureFn) {
  if (page.isClosed()) return;
  const fixtures = Array.isArray(page.__tcFixtures) ? [...page.__tcFixtures].reverse() : [];
  const errors = [];
  for (const fixture of fixtures) {
    if (!fixture.created) continue;
    try {
      await deleteFixtureFn(page, fixture);
    } catch (e) {
      if (/Test ended|Target closed|has been closed/i.test(e.message)) {
        console.warn(`[cleanup skipped] ${fixture.marker || fixture.employee}: ${e.message}`);
        continue;
      }
      errors.push(new Error(`Cleanup ${fixture.marker || fixture.employee}: ${e.message}`, { cause: e }));
    }
  }
  page.__tcFixtures = [];
  if (errors.length) throw new AggregateError(errors, 'Cleanup thất bại một số fixture.');
}


/* ============================================================================
 *  HELPERS - ROTATING SHIFT ASSIGN
 * ========================================================================== */

const rsaRows = (page) => page.locator(ROW_SEL);

/** Mở trang Work Schedules, chuyển sang tab Rotating Shift và chờ danh sách sẵn sàng. */
async function openRotatingShiftPage(page) {
  await page.goto(ROUTES.workSchedules, { waitUntil: 'domcontentloaded' });
  await settle(page, 4000);

  const tab = await firstVisible(page.locator('.work-schedules-tab-btn[data-tab-id="rotating-shift"]'));
  if (tab) {
    const active = await tab.evaluate((el) => el.classList.contains('oh-tabs__tab--active'));
    if (!active) {
      await tab.click();
      await settle(page, 4000);
    }
  }
  await expect(page.locator(CREATE_LINK).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Rotating Shift Assigns/i).first()).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#rotating-shift-container.hlv-container').first()).toBeVisible({ timeout: 20000 });
  await settle(page, 2000);
  await expect(page.locator('body')).not.toContainText(/Internal Server Error|Traceback|502 Bad Gateway/i);
}

async function openCreateForm(page) {
  return openModalForm(page, page.locator(CREATE_LINK).first());
}

async function openEditForRow(page, row) {
  const editBtn = await firstVisible(row.locator(ACT.edit));
  if (!editBtn) throw new Error('Row không có nút Edit.');
  return openModalForm(page, editBtn);
}

/** Tên các employee đang có lịch xoay ca trong danh sách (để tránh chọn trùng). */
async function employeesInList(page) {
  const cells = await page.locator(`${ROW_SEL} td.stickyleft-second`)
    .evaluateAll((els) => els.map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim()));
  return cells.filter(Boolean);
}

/* ---------- Các hàm điền trường (name thật của form RotatingShiftAssign) ---------- */

const pickEmployee = (page, scope, options = {}) => selectWidgetOption(page, scope, ['Employee'], {
  selectors: ['select[name="employee_id"]'], text: options.text || '', exclude: options.exclude || [],
});

const pickRotatingShift = (page, scope, text = '') => selectWidgetOption(page, scope, ['Rotating Shift'], {
  selectors: ['select[name="rotating_shift_id"]'], text,
});

async function fillBasedOn(page, scope, value = 'after') {
  const picked = await selectWidgetOption(page, scope, ['Based On'], { selectors: ['select[name="based_on"]'], text: value });
  await page.waitForTimeout(500); // basedOn.js ẩn/hiện các trường rotate_*
  return picked;
}

/** "Rotate" hiển thị trong bảng là cột tính toán; trong form là rotate_after_day / rotate_every_weekend / rotate_every. */
async function fillRotation(page, scope, basedOn = 'after', days = 7) {
  const kind = /week/i.test(basedOn) ? 'weekly' : /month/i.test(basedOn) ? 'monthly' : 'after';
  try {
    if (kind === 'after') {
      const field = await findField(scope, [], ['input[name="rotate_after_day"]']);
      if (field && await field.isVisible()) {
        await field.fill(String(days));
        return String(days);
      }
    } else {
      const name = kind === 'weekly' ? 'rotate_every_weekend' : 'rotate_every';
      const field = await findField(scope, [], [`select[name="${name}"]`]);
      if (field) return await selectWidgetOption(page, scope, [name], { selectors: [`select[name="${name}"]`] });
    }
  } catch (e) {
    note(`fillRotation(${kind}): ${e.message}`);
  }
  return null;
}

const fillStartDate = (scope, value) => fillField(scope, ['Start Date'], value, ['input[name="start_date"]', 'input[type="date"]']);

/* ---------- Tạo fixture ---------- */

/**
 * Tạo 1 Rotating Shift Assign và đăng ký để tự dọn sau test.
 * options: employee, employeeText, excludeEmployees, shiftText, basedOn, rotate, startDate, submit (false = chỉ điền form).
 * Employee đã có lịch sẽ bị server từ chối -> thử tối đa 3 lần với employee khác.
 */
async function createRsaFixture(page, testId, options = {}) {
  await openRotatingShiftPage(page);
  const beforeIds = await collectIds(rsaRows(page));
  const exclude = [...(await employeesInList(page)), ...(options.excludeEmployees || [])];
  const marker = fixtureMarker(testId, 'rsa');
  const fixture = registerFixture(page, {
    type: 'rsa', marker, created: false, id: null, employee: null, matchTexts: [], cleanupSearch: null,
  });
  const basedOn = options.basedOn || 'after';
  const startDate = options.startDate || relativeDateIso(1);

  let employee = null;
  let rotatingShift = null;
  let lastErrors = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const form = await openCreateForm(page);

    // Chọn employee (loại trừ những người đã có lịch; nếu hết người thì chọn lại không loại trừ)
    try {
      employee = options.employee || await pickEmployee(page, form, { text: options.employeeText, exclude });
    } catch (e) {
      if (!exclude.length) throw e;
      note(`Hết employee chưa có lịch xoay ca — chọn lại không loại trừ (${e.message}).`);
      employee = await pickEmployee(page, form, { text: options.employeeText });
    }
    await settle(page, 1500);

    rotatingShift = await pickRotatingShift(page, form, options.shiftText);
    await fillBasedOn(page, form, basedOn);
    await fillRotation(page, form, basedOn, options.rotate || 7);
    await fillStartDate(form, startDate);

    if (options.submit === false) {
      return { fixture, marker, employee, rotatingShift, basedOn, startDate, form, beforeIds };
    }

    const outcome = await submitForm(page, form, { preferSave: true });
    if (outcome.status === 'closed') { lastErrors = []; break; }

    // Lưu thất bại -> loại employee này và thử lại
    lastErrors = outcome.errors;
    exclude.push(employee);
    await closeVisibleDialog(page);
    employee = null;
    if (options.employee) break;
  }
  if (!employee) {
    throw new Error(`Tạo Rotating Shift Assign thất bại: ${lastErrors.join(' | ') || 'modal không đóng, không có thông báo lỗi'}`);
  }

  // Ghi nhận cách nhận diện dòng của fixture
  fixture.employee = employee;
  fixture.cleanupSearch = stripBadge(employee);
  fixture.matchTexts = [badgeKey(employee)];

  // Tìm dòng mới theo badge employee để lấy data-instance-id
  await openRotatingShiftPage(page);
  await doSearch(page, fixture.cleanupSearch);
  const rows = rsaRows(page).filter({ hasText: badgeKey(employee) });
  if (!(await rows.count())) throw new Error(`Không thấy row cho ${employee} sau khi tạo.`);
  const newIds = (await collectIds(rows)).filter((id) => !beforeIds.includes(id));
  fixture.id = newIds[0] || null;
  fixture.created = true;
  await doSearch(page, '');

  return { fixture, marker, employee, rotatingShift, basedOn, startDate, beforeIds };
}

/** Nếu server lỡ chấp nhận dữ liệu sai: tìm row mới để afterEach dọn. */
async function adoptNewRow(page, fixture, beforeIds, employee) {
  await openRotatingShiftPage(page);
  if (employee) await doSearch(page, stripBadge(employee));
  const rows = employee ? rsaRows(page).filter({ hasText: badgeKey(employee) }) : rsaRows(page);
  const newIds = (await collectIds(rows)).filter((id) => !beforeIds.includes(id));
  if (!newIds.length) return false;

  fixture.id = newIds[0];
  fixture.created = true;
  fixture.employee = employee || fixture.employee;
  fixture.cleanupSearch = employee ? stripBadge(employee) : null;
  return true;
}

/** Xóa 1 fixture (thử lại tối đa 5 lần vì có thể có nhiều dòng trùng). */
async function deleteFixture(page, fixture) {
  await openRotatingShiftPage(page);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const row = await locateFixtureRow(page, fixture);
    if (!row) return;
    const deleteBtn = await firstVisible(row.locator(ACT.del));
    if (!deleteBtn) return;
    await clickWithConfirm(page, deleteBtn, true);
    await settle(page, 3000);
    await openRotatingShiftPage(page);
  }
}

/**
 * Dùng chung cho 3 test "bỏ trống trường bắt buộc" (Employee / Rotating Shift / Based On).
 * target: tên field bị bỏ trống (employee_id | rotating_shift_id | based_on).
 */
async function verifyRsaMissingFieldRejected(page, testId, target) {
  // Step 1: Mở form Create
  await openRotatingShiftPage(page);
  const beforeIds = await collectIds(rsaRows(page));
  const existing = await employeesInList(page);
  const fixture = registerFixture(page, {
    type: 'rsa', marker: fixtureMarker(testId, 'neg'), created: false, id: null, matchTexts: [],
  });
  const form = await openCreateForm(page);

  // Step 2: Điền tất cả trường, trừ trường target; sau đó xóa trống target
  let employee = null;
  if (target !== 'employee_id') employee = await pickEmployee(page, form, { exclude: existing });
  if (target !== 'rotating_shift_id') await pickRotatingShift(page, form);
  if (target !== 'based_on') {
    await fillBasedOn(page, form, 'after');
    await fillRotation(page, form, 'after', 7);
  }
  await fillStartDate(form, relativeDateIso(1));
  const targetField = await findField(form, [], [`select[name="${target}"]`]);
  if (targetField) await clearSelect(targetField);

  // Nếu server lỡ lưu thì nhận dòng đó để dọn rồi báo FAIL
  const failBecauseSaved = async () => {
    if (employee) await adoptNewRow(page, fixture, beforeIds, employee);
    throw new Error(`Bỏ trống ${target} nhưng server vẫn lưu.`);
  };

  // Step 3: Bấm Save với validation trình duyệt
  // Expected: Bị chặn (modal không đóng)
  let outcome = await submitForm(page, form);
  if (outcome.status === 'closed') await failBecauseSaved();

  // Step 4: Nếu modal còn mở, Save lần nữa nhưng tắt validation trình duyệt để server tự kiểm tra
  // Expected: Server cũng phải chặn
  if ((await modalState(page)).shown) {
    outcome = await submitForm(page, form, { noValidate: true });
    if (outcome.status === 'closed') await failBecauseSaved();
  }

  // Step 5: Kiểm tra modal
  // Expected: Modal vẫn mở
  const state = await modalState(page);
  expect(state.shown, `Bỏ trống ${target} phải giữ modal mở`).toBe(true);
  await closeVisibleDialog(page);
}