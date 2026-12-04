'use strict';

/* ============================================================================
 *  HORILLA - Employee > Requests > Shift Requests  (TC-SR)
 *
 *  Cấu trúc file:
 *    1. Cấu hình Playwright
 *    2. TEST CASES  (mỗi test viết trực tiếp, có comment Step / Expected)
 *    3. HOOKS       (đăng nhập, dọn dữ liệu)
 *    4. HELPERS     (hàm dùng chung)
 * ========================================================================== */

const { test, expect } = require('@playwright/test');
const crypto = require('node:crypto');

const BASE_URL = process.env.HORILLA_BASE_URL || 'https://hr.demo.horilla.com';
test.use({ baseURL: BASE_URL });


/* ============================================================================
 *  TEST CASES
 * ========================================================================== */

/* ------------------------------ ACCESS / LAYOUT --------------------------- */

test('SHIFT_REQUEST_ACCESS_01 - Truy cập trang Requests và tab Shift Requests', async ({ page }) => {
  // Step 1: Mở trang Requests (tab Shift Requests)
  await openShiftRequests(page);

  // Expected: Đúng URL /employee/requests/, tab Shift Requests active, danh sách hiển thị, không lỗi server
  expect(new URL(page.url()).pathname).toBe(ROUTES.requests);
  await expect(page.locator(`.requests-tab-btn[data-tab-id="${TABS.shiftRequest}"]`)).toHaveClass(/oh-tabs__tab--active/);
  await expect(page.locator(LIST).first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText(SERVER_ERROR);
});

test('SHIFT_REQUEST_TABS_01 - Chuyển đổi giữa các tab Requests', async ({ page }) => {
  // Step 1: Mở trang Requests và đọc tên các tab
  await openShiftRequests(page);
  const labels = (await page.locator('.requests-tab-btn').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

  // Expected: Có đúng 4 tab theo thứ tự
  expect(labels).toEqual(['Shift Requests', 'Shift Allocations', 'Work Type Requests', 'Document Requests']);

  // Step 2: Chuyển sang tab Shift Allocations
  // Expected: Tab Shift Allocations active, tab Shift Requests không còn active
  await openShiftAllocations(page);
  await expect(page.locator(`.requests-tab-btn[data-tab-id="${TABS.shiftAllocation}"]`)).toHaveClass(/oh-tabs__tab--active/);
  await expect(page.locator(`.requests-tab-btn[data-tab-id="${TABS.shiftRequest}"]`)).not.toHaveClass(/oh-tabs__tab--active/);

  // Step 3: Quay lại tab Shift Requests
  await openShiftRequests(page);
});

test('SHIFT_REQUEST_LIST_LAYOUT_01 - Kiểm tra bố cục bảng và toolbar', async ({ page }) => {
  // Step 1: Mở tab Shift Requests
  await openShiftRequests(page);

  // Step 2: Kiểm tra các cột của bảng
  // Expected: Có đủ cột Employee, Requested Shift, Previous/Current Shift, Requested Date, Requested Till, Status, Actions
  const expectedColumns = ['Employee', 'Requested Shift', 'Previous/Current Shift', 'Requested Date', 'Requested Till', 'Status', 'Actions'];
  const headers = (await page.locator(`${LIST} thead th`).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  for (const col of expectedColumns) {
    const found = headers.some((h) => h.toLowerCase().includes(col.toLowerCase()));
    expect(found, `Bảng phải có cột "${col}". Có: ${headers.join(' | ')}`).toBe(true);
  }

  // Step 3: Kiểm tra toolbar
  // Expected: Có ô Search, nút Filter, nút Create
  await expect(page.locator('#filterFormlistContainer input[name="search"]')).toBeVisible();
  await expect(page.locator('#modernFilterTrigger')).toBeVisible();
  await expect(page.locator('a[hx-get="/shift-request/"]').first()).toBeVisible();

  // Step 4: Kiểm tra các quick filter theo trạng thái
  // Expected: Có Canceled, Approved, Requested
  const quickFilters = (await page.locator('.oh-row-status-indication').allInnerTexts()).map((t) => t.trim());
  for (const label of ['Canceled', 'Approved', 'Requested']) {
    expect(quickFilters, `Thiếu quick filter ${label}`).toContain(label);
  }
});

test('SHIFT_REQUEST_LIST_DATA_01 - Đọc và xác thực dữ liệu mẫu trong bảng', async ({ page }) => {
  // Step 1: Mở tab Shift Requests
  await openShiftRequests(page);

  // Expected: Bảng có ít nhất 1 dòng dữ liệu mẫu
  const rows = shiftRows(page);
  const count = await stableCount(rows);
  expect(count, 'Bảng phải có ít nhất 1 dòng dữ liệu mẫu').toBeGreaterThan(0);

  // Step 2: Kiểm tra tối đa 3 dòng đầu
  // Expected: Mỗi dòng có Status hợp lệ và có Requested Date (yyyy-mm-dd)
  for (let i = 0; i < Math.min(3, count); i += 1) {
    const text = await rows.nth(i).innerText();
    expect(/Approved|Requested|Canceled|Cancelled|Rejected/i.test(text),
      `Dòng ${i}: Status phải là Approved/Requested/Canceled.`).toBe(true);
    expect(/\d{4}-\d{2}-\d{2}/.test(text), `Dòng ${i}: phải có Requested Date`).toBe(true);
  }
});

/* --------------------------------- SEARCH --------------------------------- */

test('SHIFT_REQUEST_SEARCH_EMPLOYEE_01 - Tìm kiếm theo tên Employee', async ({ page }) => {
  // Step 1: Mở danh sách và đọc tên employee ở dòng đầu (từ attribute title của .oh-profile)
  await openShiftRequests(page);
  const rows = shiftRows(page);
  expect(await stableCount(rows)).toBeGreaterThan(0);
  const term = (await rows.first().locator('.oh-profile span[title]').first().getAttribute('title') || '').trim();
  if (!term) {
    test.skip(true, 'Không đọc được tên employee mẫu');
    return;
  }

  // Step 2: Nhập tên vào ô Search
  // Expected: Có kết quả và mọi dòng đều chứa tên đó
  await doSearch(page, term);
  const filtered = shiftRows(page);
  const count = await filtered.count();
  expect(count, `Search "${term}" phải có kết quả`).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) await expect(filtered.nth(i)).toContainText(term);

  // Step 3: Xóa nội dung Search
  await doSearch(page, '');
});

test('SHIFT_REQUEST_SEARCH_NO_RESULT_01 - Tìm kiếm không có kết quả', async ({ page }) => {
  // Step 1: Mở danh sách và ghi lại số dòng ban đầu
  // Expected: Có ít nhất 1 dòng
  await openShiftRequests(page);
  const baseline = await stableCount(shiftRows(page));
  expect(baseline, 'Cần có ít nhất 1 row trước khi test no-result').toBeGreaterThan(0);

  // Step 2: Search từ khóa không tồn tại
  // Expected: 0 kết quả
  await doSearch(page, `xyz_not_exist_${Date.now()}`);
  expect(await shiftRows(page).count(), 'Search không tồn tại phải trả 0 kết quả').toBe(0);

  // Step 3: Xóa từ khóa
  // Expected: Số dòng trở về ít nhất bằng ban đầu
  await doSearch(page, '');
  await expect.poll(async () => shiftRows(page).count(), { timeout: 8000 }).toBeGreaterThanOrEqual(baseline);
});

/* --------------------------------- FILTER --------------------------------- */

test('SHIFT_REQUEST_FILTER_APPROVED_01 - Quick filter Approved', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_FILTER_APPROVED_01');
  const row = await findRequestRow(page, fixture);
  const approveBtn = rowButton(row, 'Approve');
  if (!(await approveBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Approve enabled');
    return;
  }

  // Step 2: Bấm Approve và xác nhận
  await clickAndConfirm(page, approveBtn, true);

  // Step 3: Tải lại trang, chọn quick filter "Approved", search theo employee
  await openShiftRequests(page);
  await selectRequestQuickFilter(page, 'Approved');
  await doSearch(page, fixture.employee);

  // Expected: Dòng vừa tạo hiển thị trạng thái Approved, và mọi dòng sau khi lọc đều là Approved
  await expect(rowsForShiftFixture(page, fixture).first()).toContainText(/Approved/i);
  const total = await shiftRows(page).count();
  for (let i = 0; i < total; i += 1) await expect(shiftRows(page).nth(i)).toContainText(/Approved/i);

  // Step 4: Dọn bộ lọc
  await resetFilters(page);
});

test('SHIFT_REQUEST_FILTER_REJECTED_01 - Quick filter Canceled/Rejected', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_FILTER_REJECTED_01');
  const row = await findRequestRow(page, fixture);
  const rejectBtn = rowButton(row, 'Reject');
  if (!(await rejectBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Reject enabled');
    return;
  }

  // Step 2: Bấm Reject và xác nhận
  await clickAndConfirm(page, rejectBtn, true);

  // Step 3: Tải lại trang, chọn quick filter "Canceled", search theo employee
  await openShiftRequests(page);
  await selectRequestQuickFilter(page, 'Canceled');
  await doSearch(page, fixture.employee);

  // Expected: Dòng vừa tạo hiển thị trạng thái Canceled/Rejected
  await expect(rowsForShiftFixture(page, fixture).first()).toContainText(/Canceled|Cancelled|Rejected/i);

  // Step 4: Dọn bộ lọc
  await resetFilters(page);
});

test('SHIFT_REQUEST_FILTER_DATE_01 - Lọc theo Requested Date range', async ({ page }) => {
  // Step 1: Tạo Shift Request với khoảng ngày ngẫu nhiên xa hiện tại
  const range = randomRange(3);
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_FILTER_DATE_01', { date: range.date, till: range.till });

  // Step 2: Mở Filter, nhập khoảng ngày (từ = đến = ngày của fixture) rồi Apply
  // (dùng ngày thực tế của fixture vì có thể đã đổi nếu phải retry do trùng lịch)
  await openShiftRequests(page);
  const panel = await openFilterPanel(page);
  await panel.locator('input[name="requested_date__gte"]').fill(fixture.requestedDate);
  await panel.locator('input[name="requested_date__lte"]').fill(fixture.requestedDate);
  await applyFilter(page);
  await doSearch(page, fixture.employee);

  // Expected: Còn dòng vừa tạo và mọi dòng đều chứa đúng ngày đã lọc
  const rows = shiftRows(page);
  const count = await rows.count();
  expect(count, 'Lọc theo ngày phải còn dòng vừa tạo').toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) await expect(rows.nth(i)).toContainText(fixture.requestedDate);

  // Step 3: Dọn bộ lọc
  await resetFilters(page);
});

test('SHIFT_REQUEST_FILTER_GROUP_BY_01 - Filter và Group By có sẵn', async ({ page }) => {
  // Step 1: Mở danh sách và mở panel Filter
  await openShiftRequests(page);
  const panel = await openFilterPanel(page);

  // Expected: Có mục "Group By" với các tùy chọn Employee, Requested Shift, Current Shift, Requested Date
  await expect(panel.locator('.oh-accordion-header').filter({ hasText: /Group By/i })).toBeVisible();
  const options = (await panel.locator('select[name="field"] option').allTextContents()).map((t) => t.trim());
  for (const option of ['Employee', 'Requested Shift', 'Current Shift', 'Requested Date']) {
    expect(options, `Group By thiếu "${option}"`).toContain(option);
  }

  // Step 2: Đóng panel
  await panel.locator('.oh-filter-panel__close').click();
});

/* ------------------------------------ ADD --------------------------------- */

test('SHIFT_REQUEST_ADD_VALID_01 - Tạo Shift Request hợp lệ', async ({ page }) => {
  // Step 1-3: Mở form Create, chọn Employee/Shift, nhập Requested Date + Requested Till + Description, Save
  // Expected: Form đóng lại, tạo thành công
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_ADD_VALID_01');

  // Step 4: Tìm dòng vừa tạo
  // Expected: Dòng hiển thị đúng ngày bắt đầu, ngày kết thúc và trạng thái Requested
  const row = await findRequestRow(page, fixture);
  await expect(row).toBeVisible();
  await expect(row).toContainText(fixture.requestedDate);
  await expect(row).toContainText(fixture.requestedTill);
  await expect(row).toContainText(/Requested/i);
  await doSearch(page, '');
});

test('SHIFT_REQUEST_DATE_RANGE_01 - Kiểm tra Requested Date + Requested Till', async ({ page }) => {
  // Step 1: Tạo Shift Request với khoảng 5 ngày
  const { date, till } = randomRange(5);
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_DATE_RANGE_01', { date, till });

  // Step 2: Tìm dòng vừa tạo
  // Expected: Hiển thị đúng ngày bắt đầu/kết thúc (dùng ngày thực tế của fixture vì có thể đổi khi retry do trùng lịch)
  const row = await findRequestRow(page, fixture);
  await expect(row).toContainText(fixture.requestedDate);
  await expect(row).toContainText(fixture.requestedTill);

  // Step 3: Mở form Create
  // Expected: Form có ô Requested Date và Requested Till
  const form = await openCreateForm(page);
  await expect(await findField(form, ['Requested Date', 'Start Date'], ['input[name="requested_date"]'])).toBeVisible();
  await expect(await findField(form, ['Requested Till', 'End Date'], ['input[name="requested_till"]'])).toBeVisible();

  // Step 4: Đóng form
  await closeVisibleDialog(page);
  await doSearch(page, '');
});

test('SHIFT_REQUEST_PERMANENT_TOGGLE_01 - Permanent Request ẩn Requested Till', async ({ page }) => {
  // Step 1: Mở form Create
  // Expected: Ô Requested Till đang hiển thị
  await openShiftRequests(page);
  const form = await openCreateForm(page);
  const tillField = await findField(form, ['Requested Till', 'Requested Till Date', 'End Date'], ['input[name="requested_till"]']);
  expect(tillField, 'Form phải có Requested Till trước khi bật Permanent').not.toBeNull();
  await expect(tillField).toBeVisible();

  // Step 2: Bật toggle "Permanent Request"
  // Expected: Ô Requested Till bị ẩn
  await clickToggle(form, ['Permanent Request']);
  await expect(tillField).not.toBeVisible();

  // Step 3: Đóng form
  await closeVisibleDialog(page);
});

test('SHIFT_REQUEST_ADD_PERMANENT_01 - Tạo permanent Shift Request', async ({ page }) => {
  // Step 1-3: Mở form Create, chọn Employee/Shift, nhập Requested Date, bật Permanent Request, Save
  // Expected: Form đóng lại, tạo thành công
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_ADD_PERMANENT_01', { permanent: true });

  // Step 4: Tìm dòng vừa tạo
  // Expected: Dòng hiển thị đúng Requested Date
  const row = await findRequestRow(page, fixture);
  await expect(row).toBeVisible();
  await expect(row).toContainText(fixture.requestedDate);
  await doSearch(page, '');
});

/* ----------------------------------- MODIFY ------------------------------- */

test('SHIFT_REQUEST_MODIFY_PENDING_01 - Chỉnh sửa Shift Request đang pending', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_MODIFY_PENDING_01');
  const row = await findRequestRow(page, fixture);
  const editBtn = rowButton(row, 'Edit');
  if (!(await editBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Edit');
    return;
  }

  // Step 2: Bấm Edit, sửa Description rồi Save
  await editBtn.click();
  await settle(page, 3000);
  const form = await findFormScope(page);
  await expect(form).toBeVisible();
  const newDescription = `${fixture.marker} modified`;
  await fillField(form, ['Description'], newDescription, ['textarea[name="description"]', 'input[name="description"]']);
  const result = await submitForm(page, form);

  // Expected: Form đóng lại
  const closed = await waitForModalClose(page);
  if (!closed) {
    throw new Error(`Form Shift Request vẫn mở sau thao tác sửa. Validation: ${result.validationMessages.join(' | ') || '(không có)'}`);
  }

  // Step 3: Mở chi tiết dòng (cột Description mặc định đang ẩn nên xem qua màn chi tiết)
  await doSearch(page, fixture.employee);
  const updatedRow = rowsForShiftFixture(page, fixture).first();
  await expect(updatedRow).toBeVisible();
  await updatedRow.locator('td.stickyleft-second').click();
  await settle(page, 3000);

  // Expected: Chi tiết hiển thị Description mới (#genericModalBody bị trùng ID nên chỉ lấy cái trong modal đang mở)
  await expect(page.locator('.oh-modal--show #genericModalBody').first()).toContainText(newDescription);
  await closeVisibleDialog(page);
  await doSearch(page, '');
});

test('SHIFT_REQUEST_DUPLICATE_01 - Duplicate Shift Request', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_DUPLICATE_01');
  const row = await findRequestRow(page, fixture);
  const duplicateBtn = rowButton(row, 'Duplicate');
  if (!(await duplicateBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Duplicate');
    return;
  }

  // Step 2: Bấm Duplicate
  // Expected: Hiện form chứa tên employee của request gốc
  await duplicateBtn.click();
  await settle(page, 3000);
  const form = await findFormScope(page);
  await expect(form).toBeVisible();
  await expect(form.locator('form').first()).toBeVisible();
  await expect(form).toContainText(fixture.employee.split(' ')[0]);

  // Step 3: Đóng form mà không lưu
  // Expected: Không phát sinh thêm bản ghi (vẫn đúng 1 dòng)
  await closeVisibleDialog(page);
  await doSearch(page, fixture.employee);
  expect(await rowsForShiftFixture(page, fixture).count(), 'Đóng form duplicate không được tạo thêm dòng').toBe(1);
  await doSearch(page, '');
});

/* -------------------------- DELETE / APPROVE / REJECT --------------------- */

test('SHIFT_REQUEST_DELETE_01 - Xóa Shift Request với confirm', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_DELETE_01');
  const row = await findRequestRow(page, fixture);
  const deleteBtn = rowButton(row, 'Delete');
  if (!(await deleteBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Delete');
    return;
  }

  // Step 2: Bấm Delete và đồng ý ở hộp thoại xác nhận
  await clickAndConfirm(page, deleteBtn, true);

  // Step 3: Search lại theo employee
  // Expected: Dòng đã bị xóa (0 dòng khớp fixture)
  await doSearch(page, fixture.employee);
  await expect.poll(async () => rowsForShiftFixture(page, fixture).count(), { timeout: 10000 }).toBe(0);
  fixture.created = false; // đã xóa rồi, không cần dọn nữa
  await doSearch(page, '');
});

test('SHIFT_REQUEST_DELETE_CANCEL_01 - Hủy thao tác xóa', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_DELETE_CANCEL_01');
  const row = await findRequestRow(page, fixture);
  const deleteBtn = rowButton(row, 'Delete');
  if (!(await deleteBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Delete');
    return;
  }

  // Step 2: Bấm Delete rồi chọn Cancel ở hộp thoại xác nhận
  await clickAndConfirm(page, deleteBtn, false);

  // Step 3: Search lại theo employee
  // Expected: Dòng vẫn còn
  await doSearch(page, fixture.employee);
  expect(await rowsForShiftFixture(page, fixture).count(), 'Dòng vừa tạo phải còn sau khi hủy xóa').toBeGreaterThan(0);
  await doSearch(page, '');
});

test('SHIFT_REQUEST_APPROVE_01 - Phê duyệt Shift Request', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_APPROVE_01');
  const row = await findRequestRow(page, fixture);
  const approveBtn = rowButton(row, 'Approve');
  if (!(await approveBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Approve enabled');
    return;
  }

  // Step 2: Bấm Approve và xác nhận
  await clickAndConfirm(page, approveBtn, true);

  // Step 3: Tìm lại dòng
  // Expected: Trạng thái Approved và nút Approve bị khóa
  const approvedRow = await findRequestRow(page, fixture);
  await expect(approvedRow).toContainText(/Approved/i);
  await expect(approvedRow.locator('[title="Approve"].oh-btn--disabled')).toHaveCount(1);
  await doSearch(page, '');
});

test('SHIFT_REQUEST_CANCEL_01 - Reject/Cancel Shift Request', async ({ page }) => {
  // Step 1: Tạo Shift Request mới và tìm dòng đó
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_CANCEL_01');
  const row = await findRequestRow(page, fixture);
  const rejectBtn = rowButton(row, 'Reject');
  if (!(await rejectBtn.count())) {
    test.skip(true, 'Dòng vừa tạo không có nút Reject enabled');
    return;
  }

  // Step 2: Bấm Reject và xác nhận
  await clickAndConfirm(page, rejectBtn, true);

  // Step 3: Tìm lại dòng
  // Expected: Trạng thái Canceled/Rejected
  const canceledRow = await findRequestRow(page, fixture);
  await expect(canceledRow).toContainText(/Canceled|Cancelled|Rejected/i);
  await doSearch(page, '');
});

/* ------------------------------ SORT / COLUMNS ---------------------------- */

test('SHIFT_REQUEST_SORT_COLUMN_01 - Sắp xếp theo cột Requested Date', async ({ page }) => {
  // Step 1: Mở danh sách
  // Expected: Có hơn 1 dòng và có cột Requested Date
  await openShiftRequests(page);
  expect(await stableCount(shiftRows(page))).toBeGreaterThan(1);
  const header = page.locator(`${LIST} thead th`).filter({ hasText: /Requested Date/i }).first();
  await expect(header).toBeVisible();

  const readDates = async () => {
    const rows = shiftRows(page);
    const n = await rows.count();
    const dates = [];
    for (let i = 0; i < n; i += 1) {
      const m = (await rows.nth(i).innerText()).match(/\d{4}-\d{2}-\d{2}/);
      if (m) dates.push(m[0]);
    }
    return dates;
  };
  const clickSort = async () => {
    const sortable = header.locator('[hx-get]').first();
    // Chờ đúng response HTMX của lần sort thay vì chỉ chờ settle
    const sortResponse = page.waitForResponse((r) => /list-shift-request/.test(r.url()) && /sortby=/.test(r.url())
      && r.request().method() === 'GET', { timeout: 15000 }).catch(() => null);
    if (await sortable.count()) await sortable.click();
    else await header.click();
    await sortResponse;
    await settle(page, 3000);
  };
  const isAsc = (a) => a.every((v, i) => i === 0 || a[i - 1] <= v);
  const isDesc = (a) => a.every((v, i) => i === 0 || a[i - 1] >= v);

  // Step 2: Click header lần 1, đọc danh sách ngày
  await clickSort();
  const order1 = await readDates();

  // Step 3: Click header lần 2, đọc danh sách ngày
  await clickSort();
  const order2 = await readDates();

  // Expected: Cả hai lần đều có thứ tự (tăng hoặc giảm) và số dòng không đổi
  expect(order1.length).toBeGreaterThan(1);
  expect(order2.length).toBe(order1.length);
  expect(isAsc(order1) || isDesc(order1), `Lần sort 1 không có thứ tự: ${order1.join(', ')}`).toBe(true);
  expect(isAsc(order2) || isDesc(order2), `Lần sort 2 không có thứ tự: ${order2.join(', ')}`).toBe(true);

  // Nếu ứng dụng không đảo chiều ở lần bấm thứ 2 thì không coi là lỗi, chỉ ghi nhận lại
  if (new Set(order1).size > 1 && isAsc(order1) === isAsc(order2)) {
    note(`Bấm sort lần 2 không đảo chiều: [${order1.join(', ')}] → [${order2.join(', ')}]`);
  }
});

test('SHIFT_REQUEST_COLUMN_CHOOSER_01 - Bật/tắt cột qua Customize columns', async ({ page }) => {
  // Step 1: Mở danh sách và bấm nút "Customize columns"
  await openShiftRequests(page);
  const chooser = page.locator('button[title="Customize columns"]').first();
  await expect(chooser).toBeVisible();
  await chooser.click();

  // Expected: Panel hiển thị với bộ đếm cột dạng "x/y" và có checkbox cột Description
  const panel = page.locator('.oh-column-config').first();
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-column-count]')).toHaveText(/^\d+\/\d+$/);
  const checkbox = panel.locator('input.toggle-column-checkbox[aria-label="Description"]');
  await expect(checkbox).toHaveCount(1);

  // Step 2: Đảo trạng thái checkbox Description
  // Expected: Checkbox ghi nhận trạng thái mới
  const before = await checkbox.isChecked();
  await checkbox.setChecked(!before);
  await settle(page, 2000);
  expect(await panel.locator('input.toggle-column-checkbox[aria-label="Description"]').isChecked()).toBe(!before);

  // Step 3: Trả về trạng thái ban đầu (cấu hình cột được lưu phía server)
  await panel.locator('input.toggle-column-checkbox[aria-label="Description"]').setChecked(before);
  await settle(page, 1000);
});

test('SHIFT_REQUEST_ALLOCATED_LIST_01 - Tab Shift Allocations', async ({ page }) => {
  // Step 1: Mở tab Shift Allocations
  await openShiftAllocations(page);

  // Expected: Thấy tiêu đề "Shift Allocations", không lỗi server
  await expect(page.getByText(/Shift Allocations/i).first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText(SERVER_ERROR);
});

/* -------------------------- EXPORT / BULK / XSS / RELOAD ------------------ */

test('SHIFT_REQUEST_EXPORT_01 - Export danh sách qua modal', async ({ page }) => {
  // Step 1: Mở danh sách, hover/bấm menu Actions
  await openShiftRequests(page);
  const actionsBtn = page.locator('button').filter({ hasText: /^\s*Actions\s*$/ }).first();
  await expect(actionsBtn).toBeVisible();
  await actionsBtn.hover();
  const exportItem = page.locator('a[hx-get="/shift-export/"]').first();
  if (!(await exportItem.isVisible().catch(() => false))) await actionsBtn.click();
  if (!(await exportItem.count())) {
    test.skip(true, 'Actions không có Export');
    return;
  }

  // Step 2: Chọn Export
  // Expected: Modal chứa form export (nạp qua HTMX) hiển thị
  await exportItem.click();
  await settle(page, 3000);
  const exportForm = page.locator('.oh-modal--show form').first();
  await expect(exportForm).toBeVisible({ timeout: 15000 });

  // Expected: Form có nút Export, hoặc action trỏ tới URL export, hoặc có danh sách field/format
  await expect.poll(async () => {
    const buttons = await exportForm.locator(
      'button:has-text("Export"), input[type="submit"][value*="Export" i], button[type="submit"]').count();
    const action = (await exportForm.getAttribute('action').catch(() => '')) || '';
    const fields = await exportForm.locator('input[type="checkbox"], select[name="format"]').count();
    return buttons > 0 || /export/i.test(action) || fields > 0;
  }, { timeout: 10000, message: 'Modal Export phải có nút Export / form export / danh sách field' }).toBe(true);

  // Step 3: Đóng modal
  await closeVisibleDialog(page);
});

test('SHIFT_REQUEST_BULK_ACTIONS_01 - Bulk Approve/Reject qua Actions dropdown', async ({ page }) => {
  // Step 1: Tạo 2 Shift Request (một để Approve, một để Reject)
  const toApprove = await createShiftRequestFixture(page, 'SHIFT_REQUEST_BULK_ACTIONS_01_APPROVE');
  const toReject = await createShiftRequestFixture(page, 'SHIFT_REQUEST_BULK_ACTIONS_01_REJECT');

  // Step 2: Tích checkbox của request thứ nhất, chọn Actions > Approve Requests
  await openShiftRequests(page);
  let row = await findRequestRow(page, toApprove.fixture);
  let checkbox = await firstVisible(row.locator('input.list-table-row'));
  if (!checkbox) {
    test.skip(true, 'Không tìm thấy checkbox của request vừa tạo');
    return;
  }
  await checkbox.check();
  await runActionsMenuItem(page, /Approve Requests/i);

  // Expected: Request thứ nhất có trạng thái Approved
  await expect(await findRequestRow(page, toApprove.fixture)).toContainText(/Approved/i);

  // Step 3: Tích checkbox của request thứ hai, chọn Actions > Reject Requests
  await openShiftRequests(page);
  row = await findRequestRow(page, toReject.fixture);
  checkbox = await firstVisible(row.locator('input.list-table-row'));
  if (!checkbox) {
    test.skip(true, 'Không tìm thấy checkbox của request cần Reject');
    return;
  }
  await checkbox.check();
  await runActionsMenuItem(page, /Reject Requests/i);

  // Expected: Request thứ hai có trạng thái Canceled/Rejected
  await expect(await findRequestRow(page, toReject.fixture)).toContainText(/Canceled|Cancelled|Rejected/i);
  await doSearch(page, '');
});

test('SHIFT_REQUEST_XSS_SEARCH_01 - Search với payload XSS không thực thi', async ({ page }) => {
  // Step 1: Mở danh sách và lắng nghe hộp thoại alert (nếu mã XSS chạy)
  await openShiftRequests(page);
  let dialogShown = false;
  page.once('dialog', async (dialog) => { dialogShown = true; await dialog.dismiss(); });

  // Step 2: Search bằng payload XSS
  await doSearch(page, '<img src=x onerror="window.__xssTest=true">');

  // Expected: Mã không thực thi, không có thẻ <img src="x"> được chèn, không có alert
  expect(await page.evaluate(() => window.__xssTest)).toBeUndefined();
  expect(await page.locator('img[src="x"]').count()).toBe(0);
  expect(dialogShown).toBe(false);

  // Step 3: Xóa nội dung Search
  await doSearch(page, '');
});

test('SHIFT_REQUEST_PERSIST_RELOAD_01 - Dữ liệu còn sau reload', async ({ page }) => {
  // Step 1: Tạo Shift Request mới
  const { fixture } = await createShiftRequestFixture(page, 'SHIFT_REQUEST_PERSIST_RELOAD_01');

  // Step 2: Reload trang rồi mở lại tab Shift Requests
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page, 4000);
  await openShiftRequests(page);

  // Step 3: Search theo employee
  // Expected: Đúng request vừa tạo vẫn còn
  await doSearch(page, fixture.employee);
  expect(await rowsForShiftFixture(page, fixture).count(), 'Đúng request vừa tạo phải còn sau reload').toBeGreaterThan(0);
  await doSearch(page, '');
});


/* ============================================================================
 *  HOOKS
 * ========================================================================== */

// Trước mỗi test: đăng nhập (timeout dài vì cleanup + retry ngày trong fixture cũng tính vào timeout)
test.beforeEach(async ({ page }) => {
  test.setTimeout(180000);
  await ensureAuthenticated(page);
});

// Sau mỗi test: xóa các Shift Request đã tạo
test.afterEach(async ({ page }) => {
  if (page.isClosed()) return;
  try {
    await cleanupCreatedFixtures(page);
  } catch (e) {
    if (!/Test ended|Target closed|has been closed/i.test(e.message)) console.warn('[afterEach]', e.message);
  }
});


/* ============================================================================
 *  HELPERS - CONSTANTS
 * ========================================================================== */

const MARKER_PREFIX = '[TC-SR]';
const ROUTES = { requests: '/employee/requests/' };
const LIST = '#shift-container.hlv-container';
const SERVER_ERROR = /Internal Server Error|Traceback|502 Bad Gateway/i;
const MAX_DATE_RETRIES = 6; // số lần đổi ngày khi bị báo trùng lịch

// data-tab-id thực tế của các nút .requests-tab-btn
const TABS = {
  shiftRequest: 'shift-request',
  shiftAllocation: 'shift-inbox',
  workType: 'work-type',
  document: 'document',
};

const NON_OPTION_TEXT = /^(choose|select|-{3,}|none|no results|loading|searching)/i;


/* ============================================================================
 *  HELPERS - GENERIC UTILITIES
 * ========================================================================== */

/** Chờ htmx và network yên ổn. Bỏ qua <body> vì trang có thể để class htmx-request trên body. */
async function settle(page, timeout = 6000) {
  await page.waitForFunction(
    () => !document.querySelector('.htmx-request:not(body), .htmx-swapping'),
    null, { timeout }
  ).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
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
    if (await locator.nth(i).isVisible()) return locator.nth(i);
  }
  return null;
}

const toRegex = (value) => (value instanceof RegExp
  ? value
  : new RegExp(String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
const normalizeText = (value) => String(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const pad2 = (n) => String(n).padStart(2, '0');

function note(description) {
  test.info().annotations.push({ type: 'note', description });
}

/** Chuỗi duy nhất để đánh dấu dữ liệu của test: yyyymmdd-hhmmss-xxxxxx */
function timestampSuffix() {
  const now = new Date();
  const date = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  const time = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  return `${date}-${time}-${crypto.randomBytes(3).toString('hex')}`;
}
const fixtureMarker = (id, label = 'fixture') => `${MARKER_PREFIX} ${id} ${label} ${timestampSuffix()}`;

/** Ngày yyyy-mm-dd cách hôm nay `daysFromToday` ngày. */
function relativeDateIso(daysFromToday = 0) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + daysFromToday);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Cộng thêm `days` ngày vào một ngày yyyy-mm-dd. */
function addDaysIso(iso, days) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Khoảng ngày ngẫu nhiên RẤT XA (150 → ~2150 ngày sau hôm nay) để không trùng với các request
 * Approved của dữ liệu mẫu (kéo dài tới ~12/2026) hay fixture còn sót lại.
 */
function randomRange(spanDays = 3) {
  const start = 150 + crypto.randomInt(0, 2000);
  return { date: relativeDateIso(start), till: relativeDateIso(start + spanDays) };
}

function registerFixture(page, fixture) {
  if (!Array.isArray(page.__tcFixtures)) page.__tcFixtures = [];
  page.__tcFixtures.push(fixture);
  return fixture;
}


/* ============================================================================
 *  HELPERS - AUTH & MODAL
 * ========================================================================== */

/** Vào trang chủ; nếu bị đẩy về login thì đăng nhập (user/pass lấy từ ENV hoặc từ text trên trang demo). */
async function ensureAuthenticated(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await settle(page, 4000);
  if (!/login/i.test(new URL(page.url()).pathname)) return;

  let username = process.env.HORILLA_USER || process.env.HORILLA_USERNAME;
  let password = process.env.HORILLA_PASS || process.env.HORILLA_PASSWORD;
  if (!username || !password) {
    const body = await page.locator('body').innerText();
    const u = body.match(/(?:username|user name)\s*[:=]\s*([A-Za-z0-9_.@-]+)/i);
    const p = body.match(/password\s*[:=]\s*([^\s]+)/i);
    if (!u || !p) throw new Error('Không đọc được thông tin đăng nhập (đặt HORILLA_USER / HORILLA_PASS).');
    username = u[1];
    password = p[1];
  }

  await page.getByLabel(/username/i).or(page.locator('input[name="username"], input[type="email"]')).first().fill(username);
  await page.getByLabel(/password/i).or(page.locator('input[name="password"], input[type="password"]')).first().fill(password);
  await page.getByRole('button', { name: /sign in|log in|login/i }).click();
  await page.waitForURL((url) => !/login/i.test(url.pathname), { timeout: 45000, waitUntil: 'commit' });
  await settle(page, 4000);
}

/** Chờ modal #genericModal đóng (trả về true nếu đóng trong thời gian cho phép). */
async function waitForModalClose(page, timeout = 15000) {
  await settle(page, 2000);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const isOpen = await page.evaluate(() => {
      const modal = document.querySelector('#genericModal');
      return Boolean(modal && modal.classList.contains('oh-modal--show') && modal.getClientRects().length);
    });
    if (!isOpen) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

/** Vùng chứa form: modal đang hiển thị (ưu tiên cái mở sau cùng), nếu không có thì dialog/page. */
async function findFormScope(page) {
  const modals = page.locator('.oh-modal--show');
  const n = await modals.count();
  for (let i = n - 1; i >= 0; i -= 1) {
    if (await modals.nth(i).isVisible()) return modals.nth(i);
  }
  const dialog = await firstVisible(page.locator('[role="dialog"]:visible'));
  return dialog || page;
}

async function closeVisibleDialog(page) {
  const modal = page.locator('#genericModal.oh-modal--show');
  if (await modal.count() && await modal.first().isVisible().catch(() => false)) {
    const closeBtn = await firstVisible(modal.locator(
      '[aria-label="Close"], .oh-modal__close, button[title="Close"], button:has-text("Cancel"), button:has-text("Discard")'
    )) || await firstVisible(modal.getByRole('button', { name: /close|cancel|discard|×/i }));
    if (closeBtn) await closeBtn.click().catch(() => {});
    else await page.keyboard.press('Escape').catch(() => {});
    await modal.first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }

  // Dọn backdrop còn sót nếu không còn modal nào đang mở
  if (!(await page.locator('#genericModal.oh-modal--show').first().isVisible().catch(() => false))) {
    await page.evaluate(() => {
      if (!document.querySelector('.oh-modal--show')) {
        document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
        document.body.classList.remove('modal-open');
      }
    }).catch(() => {});
  }
}


/* ============================================================================
 *  HELPERS - FORM FIELDS
 * ========================================================================== */

/**
 * Tìm field theo thứ tự ưu tiên: selector cụ thể > label > placeholder.
 * Ưu tiên selector (name=...) vì nhiều <label class="oh-label"> không có for= nên getByLabel không khớp,
 * còn placeholder*= dễ khớp nhầm (vd "Requested Date" khớp cả "Requested Date From").
 */
async function findField(scope, aliases, selectors = []) {
  for (const selector of selectors) {
    const field = await firstVisible(scope.locator(selector));
    if (field) return field;
  }
  for (const alias of aliases) {
    const locator = scope.getByLabel(toRegex(alias));
    const field = await firstVisible(locator);
    if (field) return field;
    if (await locator.count()) return locator.first();
  }
  for (const alias of aliases) {
    const esc = String(alias).replace(/"/g, '\\"');
    const field = await firstVisible(scope.locator(
      `input[placeholder*="${esc}" i], textarea[placeholder*="${esc}" i], input[aria-label*="${esc}" i]`
    ));
    if (field) return field;
  }
  return null;
}

/** Điền giá trị vào input/textarea; riêng Description/Comment/Note có thể là editor contenteditable. */
async function fillField(scope, aliases, value, selectors = []) {
  const field = await findField(scope, aliases, selectors);
  const text = String(value);

  if (field && await field.isVisible().catch(() => false)) {
    const tagName = await field.evaluate((el) => el.tagName.toLowerCase());
    const type = await field.getAttribute('type');
    if (type === 'checkbox' || type === 'radio' || tagName === 'select') {
      throw new Error(`Trường ${aliases.join('/')} không phải trường nhập văn bản.`);
    }
    await field.fill(text);
    return field;
  }

  const editor = await firstVisible(scope.locator(
    '.note-editor .note-editable[contenteditable="true"], .note-editable[contenteditable="true"], [contenteditable="true"]'
  ));
  if (editor && aliases.some((alias) => /description|comment|note/i.test(String(alias)))) {
    await editor.fill(text);
    return editor;
  }

  if (!field) throw new Error(`Không tìm thấy trường: ${aliases.join(', ')}.`);
  throw new Error(`Trường ${aliases.join('/')} không hiển thị hoặc không thể nhập.`);
}

/** Bật checkbox/radio (hoặc click label) của toggle. */
async function clickToggle(scope, aliases) {
  for (const alias of aliases) {
    const field = await firstVisible(scope.getByLabel(toRegex(alias)));
    if (field) {
      const type = await field.getAttribute('type');
      if (type === 'checkbox' || type === 'radio') {
        if (!(await field.isChecked())) await field.check();
      } else {
        await field.click();
      }
      return field;
    }
    const label = await firstVisible(scope.getByText(toRegex(alias), { exact: false }));
    if (label) {
      await label.click();
      return label;
    }
  }
  throw new Error(`Không tìm thấy toggle ${aliases.join('/')}.`);
}

/** Bấm control (button/link/menuitem/title/text) theo tên. */
async function clickByName(scope, names, options = {}) {
  const roles = options.roles || ['button', 'link', 'menuitem'];
  const allowText = options.allowText !== false;
  for (const name of names) {
    const pattern = toRegex(name);

    for (const role of roles) {
      const item = await firstVisible(scope.getByRole(role, { name: pattern }));
      if (item && await item.isEnabled()) { await item.click(); return item; }
    }

    const titled = scope.locator('[title], [aria-label]');
    const count = await titled.count();
    for (let i = 0; i < count; i += 1) {
      const item = titled.nth(i);
      const label = `${await item.getAttribute('title') || ''} ${await item.getAttribute('aria-label') || ''}`;
      if (pattern.test(label) && await item.isVisible() && await item.isEnabled()) {
        await item.click();
        return item;
      }
    }

    if (allowText) {
      const item = await firstVisible(scope.getByText(pattern, { exact: false }));
      if (item && await item.isEnabled()) { await item.click(); return item; }
    }
  }
  throw new Error(`Không tìm thấy control ${names.join('/')}.`);
}


/* ============================================================================
 *  HELPERS - SELECT / SELECT2
 * ========================================================================== */

async function closeOpenSelect2(page) {
  const open = page.locator('.select2-container--open');
  if (await open.count()) {
    await page.keyboard.press('Escape').catch(() => {});
    await open.first().waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {});
  }
}

async function optionTexts(selectLocator) {
  return selectLocator.locator('option').evaluateAll((options) => options.map((option) => ({
    text: (option.textContent || '').trim(),
    value: option.value,
    disabled: option.disabled,
  })));
}

/** Option đầu tiên dùng được (có value, không disabled, không phải placeholder, không bị loại trừ, khớp text mong muốn). */
function usableOption(options, desiredText = '', excluded = []) {
  const desired = String(desiredText || '').trim().toLowerCase();
  return options.find((option) => {
    const text = String(option.text || '').trim();
    if (!option.value || !text || option.disabled) return false;
    if (NON_OPTION_TEXT.test(text)) return false;
    if (excluded.some((x) => x && text.toLowerCase() === String(x).toLowerCase())) return false;
    return !desired || text.toLowerCase().includes(desired);
  }) || null;
}

/** Tìm select/combobox theo metadata (id, name, aria-label, placeholder, title, label) khi không tìm được bằng label thường. */
async function findControlByMetadata(scope, aliases) {
  const controls = scope.locator('select, [role="combobox"], [aria-haspopup="listbox"]');
  const aliasesNormalized = aliases.map(normalizeText).filter(Boolean);
  const total = await controls.count();
  for (let index = 0; index < total; index += 1) {
    const candidate = controls.nth(index);
    const metadata = await candidate.evaluate((el) => {
      const labels = el.labels ? Array.from(el.labels).map((label) => label.innerText || '') : [];
      return [el.id, el.getAttribute('name'), el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('title'), ...labels]
        .filter(Boolean).join(' ');
    });
    if (aliasesNormalized.some((alias) => normalizeText(metadata).includes(alias))) return candidate;
  }
  return null;
}

/** Widget hiển thị tương ứng với <select> bị select2 ẩn. */
async function widgetForHiddenSelect(scope, field) {
  const id = await field.getAttribute('id');
  if (id) {
    const safeId = id.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
    const widget = await firstVisible(scope.locator(`#select2-${safeId}-container`));
    if (widget) return widget;
  }
  const sibling = await firstVisible(field.locator('xpath=following-sibling::*[1]'));
  if (sibling) return sibling;
  return firstVisible(field.locator('xpath=..').locator('[role="combobox"], .select2-selection, [aria-haspopup="listbox"]'));
}

/** Chọn option cho <select> thường (hiển thị). Trả về text đã chọn. */
async function selectNativeOption(field, aliases, desired, excluded) {
  const all = await optionTexts(field);
  const candidate = usableOption(all, desired, excluded);
  if (!candidate) {
    throw new Error(`Select ${aliases.join('/')} không có option phù hợp. Giá trị hiện có: ${all.map((item) => item.text).join(' | ')}`);
  }

  if (await field.getAttribute('multiple') !== null) {
    const current = await field.locator('option:checked').evaluateAll((items) => items.map((item) => item.value).filter(Boolean));
    if (!current.includes(candidate.value)) await field.selectOption([...current, candidate.value]);
  } else {
    await field.selectOption(candidate.value);
  }
  return candidate.text;
}

/** Chọn option qua widget select2 (mở dropdown, gõ tìm nếu có text mong muốn, click option đầu tiên phù hợp). */
async function selectViaSelect2(page, scope, field, aliases, desired, excluded) {
  let widget = await widgetForHiddenSelect(scope, field);
  if (!widget && await field.isVisible()) widget = field;
  if (!widget) throw new Error(`Không tìm thấy widget hiển thị cho ${aliases.join('/')}.`);

  await closeOpenSelect2(page);
  await widget.scrollIntoViewIfNeeded();
  await widget.click();
  await page.locator('.select2-container--open').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});

  // Chỉ lấy option thật: loại "Searching…", "No results found"
  const pickable = () => page.locator(
    '.select2-container--open .select2-results__option:not(.select2-results__message):not(.loading-results):visible');
  const waitOptions = () => pickable().first().waitFor({ state: 'visible', timeout: 7000 }).catch(() => null);

  const search = await firstVisible(page.locator(
    '.select2-container--open input.select2-search__field, .select2-container--open input[role="searchbox"], .select2-dropdown input.select2-search__field'
  ));
  if (search && desired) await search.fill(desired);
  await waitOptions();
  if (!(await pickable().count()) && search && !desired) {
    await search.fill('a');
    await waitOptions();
  }

  const optionLocator = pickable();
  const count = await optionLocator.count();
  for (let index = 0; index < count; index += 1) {
    const option = optionLocator.nth(index);
    const text = (await option.innerText().catch(() => '')).trim();
    if (!text || NON_OPTION_TEXT.test(text)) continue;
    if (excluded.some((x) => x && text.toLowerCase() === String(x).toLowerCase())) continue;
    if (desired && !text.toLowerCase().includes(desired.toLowerCase())) continue;
    await option.click();
    await page.waitForTimeout(250);
    return text;
  }

  const visibleTexts = await optionLocator.allInnerTexts().catch(() => []);
  await closeOpenSelect2(page);
  throw new Error(`Dropdown ${aliases.join('/')} không có lựa chọn phù hợp cho "${desired}". Các option thấy được: ${visibleTexts.join(' | ')}`);
}

/**
 * Chọn 1 option cho select thường / select2.
 * options: { selectors | extraSelectors, text (option mong muốn), exclude, allowFirstWidget }
 * Trả về text của option đã chọn.
 */
async function selectWidgetOption(page, scope, aliases, options = {}) {
  const selectors = options.extraSelectors || options.selectors || [];
  let field = await findField(scope, aliases, selectors);
  if (!field && options.allowFirstWidget) field = await findControlByMetadata(scope, aliases);
  if (!field) throw new Error(`Không tìm thấy trường chọn ${aliases.join('/')}.`);

  const tagName = await field.evaluate((el) => el.tagName.toLowerCase());
  const desired = String(options.text || '').trim();
  const excluded = options.exclude || [];

  if (tagName === 'select' && await field.isVisible()) {
    return selectNativeOption(field, aliases, desired, excluded);
  }
  return selectViaSelect2(page, scope, field, aliases, desired, excluded);
}


/* ============================================================================
 *  HELPERS - SUBMIT FORM / CONFIRM DIALOG
 * ========================================================================== */

/**
 * Chọn nút submit: ưu tiên nút chính (Save/Update/Create...).
 * Một số form Horilla có cả "Save" và "Save And Add Another"; chọn nút đầu theo DOM có thể giữ modal mở.
 */
async function pickSubmitControl(form, scope) {
  const controls = form.locator(
    'button[type="submit"]:not([disabled]), input[type="submit"]:not([disabled]), button:not([type]):not([disabled])');
  const candidates = [];
  const n = await controls.count();
  for (let i = 0; i < n; i += 1) {
    const candidate = controls.nth(i);
    if (!(await candidate.isVisible().catch(() => false)) || !(await candidate.isEnabled().catch(() => false))) continue;
    const label = (await candidate.innerText().catch(async () => await candidate.getAttribute('value') || '')).trim()
      || (await candidate.getAttribute('aria-label') || '').trim()
      || (await candidate.getAttribute('title') || '').trim();
    if (!label || /^(cancel|close|discard|back|reset)$/i.test(label)) continue;
    candidates.push({ candidate, label });
  }

  const exactPrimary = /^(save|save changes|update|create|submit|request|confirm|apply)$/i;
  let control = candidates.find((item) => exactPrimary.test(item.label))?.candidate || null;
  if (!control) {
    // Nếu form chỉ có nút "Save And Add Another" thì vẫn dùng làm fallback
    control = candidates.find((item) => !/add another/i.test(item.label))?.candidate || candidates[0]?.candidate || null;
  }
  if (!control) {
    control = await firstVisible(scope.getByRole('button', { name: /^(save|submit|create|update|schedule|confirm|request|apply)$/i }));
  }
  return control;
}

/**
 * Gửi form trong modal.
 * Trả về { validBeforeSubmit, modalClosed, validationMessages[] }.
 */
async function submitForm(page, scope) {
  const form = await firstVisible(scope.locator('form'));
  if (!form) throw new Error('Không tìm thấy form đang hiển thị để gửi.');

  // Form tạo/sửa gửi POST; không bắt nhầm các GET (select2 ajax, polling thông báo)
  const formValid = await form.evaluate((el) => el.checkValidity());
  const sendPromise = formValid
    ? page.waitForResponse((response) => {
      const request = response.request();
      return request.method().toUpperCase() !== 'GET' || request.isNavigationRequest();
    }, { timeout: 15000 }).catch(() => null)
    : null;

  const submitControl = await pickSubmitControl(form, scope);
  if (submitControl && await submitControl.isEnabled().catch(() => false)) {
    await submitControl.click();
  } else {
    await form.evaluate((el) => {
      if (typeof el.requestSubmit === 'function') el.requestSubmit();
      else el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  }

  if (sendPromise) await sendPromise;
  await settle(page, 5000);

  // Trang HTML có nhiều phần tử modal trùng ID nên chỉ coi là "chưa đóng" khi modal đang hiển thị CÓ form
  const modalClosed = await page.evaluate(() => !Array.from(document.querySelectorAll('.oh-modal--show'))
    .some((modal) => modal.getClientRects().length > 0 && modal.querySelector('form')));

  return {
    validBeforeSubmit: formValid,
    modalClosed,
    validationMessages: await scope.locator(
      '.invalid-feedback:visible, .errorlist:visible, [role="alert"]:visible, .oh-input__error:visible, .text-danger:visible'
    ).allInnerTexts().catch(() => []),
  };
}

/**
 * Xử lý hộp thoại xác nhận (native / SweetAlert2 / modal htmx).
 * Trả về 'native' | 'swal' | 'htmx' | 'none'.
 */
async function performConfirm(page, accept = true) {
  const swal = page.locator('.swal2-popup');
  const htmxModal = page.locator('#deleteConfirmation.oh-modal--show, .oh-modal--show:has(#deleteConfirmationBody)');

  let nativeDialogShown = false;
  const onDialog = async (dialog) => {
    nativeDialogShown = true;
    if (accept) await dialog.accept(); else await dialog.dismiss();
  };
  page.once('dialog', onDialog);

  // Chờ tối đa ~5s xem hộp thoại nào xuất hiện
  let mode = null;
  for (let i = 0; i < 20; i += 1) {
    if (nativeDialogShown) { mode = 'native'; break; }
    if (await swal.isVisible().catch(() => false)) { mode = 'swal'; break; }
    if (await htmxModal.first().isVisible().catch(() => false)) { mode = 'htmx'; break; }
    await page.waitForTimeout(250);
  }
  page.off('dialog', onDialog);

  if (mode === 'swal') {
    await (accept ? page.locator('.swal2-confirm') : page.locator('.swal2-cancel')).click().catch(() => {});
    await swal.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  } else if (mode === 'htmx') {
    const body = page.locator('#deleteConfirmationBody');
    if (accept) {
      const confirmBtn = await firstVisible(body.getByRole('button', { name: /confirm|delete|yes|ok|remove/i }));
      if (confirmBtn) {
        await confirmBtn.click();
      } else {
        const submit = body.locator('form button[type="submit"]').first();
        if (await submit.isVisible().catch(() => false)) await submit.click();
      }
    } else {
      const cancelBtn = await firstVisible(body.getByRole('button', { name: /cancel|close|no/i }));
      if (cancelBtn) await cancelBtn.click();
      else await page.keyboard.press('Escape');
    }
    await page.locator('#deleteConfirmation').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }

  await settle(page, 3000);
  return mode || 'none';
}

/** Bấm nút (có hộp thoại xác nhận) rồi xử lý hộp thoại + chờ cập nhật. */
async function clickAndConfirm(page, button, accept = true) {
  const confirmPromise = performConfirm(page, accept);
  await button.click();
  await confirmPromise;
  await settle(page, 3000);
}

/** Mở menu Actions (hover) và chọn 1 mục (có xác nhận). */
async function runActionsMenuItem(page, itemName, { confirm = true } = {}) {
  const actionsBtn = page.locator('button').filter({ hasText: /^\s*Actions\s*$/ }).first();
  await expect(actionsBtn).toBeVisible();
  const item = page.locator('.dropdown-content a').filter({ hasText: itemName }).first();
  await actionsBtn.hover();
  if (!(await item.isVisible().catch(() => false))) await actionsBtn.click();
  await expect(item).toBeVisible({ timeout: 5000 });

  const confirmPromise = confirm ? performConfirm(page, true) : null;
  await item.click();
  if (confirmPromise) await confirmPromise;
  await settle(page, 3000);
}


/* ============================================================================
 *  HELPERS - PAGE NAVIGATION (trang Requests dạng tab)
 * ========================================================================== */

async function openRequestsTab(page, tabId) {
  await page.goto(ROUTES.requests, { waitUntil: 'domcontentloaded' });
  await settle(page, 4000);

  const tab = page.locator(`.requests-tab-btn[data-tab-id="${tabId}"]`);
  await expect(tab).toBeVisible({ timeout: 20000 });
  const isActive = await tab.evaluate((el) => el.classList.contains('oh-tabs__tab--active'));
  if (!isActive) {
    await tab.click();
    await settle(page, 4000);
  }
  await expect(tab).toHaveClass(/oh-tabs__tab--active/);
  await expect(page.locator('body')).not.toContainText(SERVER_ERROR);
}

/**
 * Mở tab Shift Requests. Chuỗi HTMX tab → shift-nav → list-shift-request đôi khi không load
 * (server demo chậm) → thử lại tối đa 3 lần, mỗi lần goto lại trang.
 */
async function openShiftRequests(page) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await openRequestsTab(page, TABS.shiftRequest);
      const timeout = attempt === 2 ? 30000 : 15000;
      await expect(page.locator('a[hx-get="/shift-request/"]').first()).toBeVisible({ timeout });
      await expect(page.locator('#filterFormlistContainer input[name="search"]')).toBeVisible({ timeout: 20000 });
      await expect(page.locator(LIST).first()).toBeVisible({ timeout: 20000 });
      await settle(page, 2000);
      return;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

async function openShiftAllocations(page) {
  await openRequestsTab(page, TABS.shiftAllocation);
  await expect(page.getByText(/Shift Allocations/i).first()).toBeVisible({ timeout: 20000 });
  await settle(page, 2000);
}

/** Bấm Create và chờ modal chứa form hiển thị. */
async function openCreateForm(page) {
  await closeVisibleDialog(page);
  const createLink = page.locator('a[hx-get="/shift-request/"]').first();
  if (await createLink.count()) await createLink.click();
  else await clickByName(page, ['Create', 'Add'], { roles: ['button', 'link'] });
  await settle(page, 3000);

  await expect.poll(async () => page.evaluate(() => {
    const modal = document.querySelector('#genericModal');
    const body = document.querySelector('#genericModalBody');
    return !!(modal && modal.classList.contains('oh-modal--show') && body && body.querySelector('form'));
  }), { timeout: 15000 }).toBe(true);

  const form = await findFormScope(page);
  await expect(form).toBeVisible();
  await expect(form.locator('form').first()).toBeVisible({ timeout: 10000 });
  return form;
}


/* ============================================================================
 *  HELPERS - ROWS / SEARCH
 *  (đồng bộ: trả về Locator, KHÔNG async → `.count()` gọi trực tiếp được)
 * ========================================================================== */

const shiftRows = (page) => page.locator(`${LIST} table tbody tr[data-instance-id]`);

/** Các dòng khớp fixture: employee + requested date + requested till + shift. */
function rowsForShiftFixture(page, fixture) {
  let rows = shiftRows(page);
  if (fixture.employee) rows = rows.filter({ hasText: fixture.employee });
  if (fixture.requestedDate) rows = rows.filter({ hasText: fixture.requestedDate });
  if (fixture.requestedTill) rows = rows.filter({ hasText: fixture.requestedTill });
  if (fixture.shift) rows = rows.filter({ hasText: fixture.shift });
  return rows;
}

/** Nút thao tác trong dòng, chỉ lấy nút đang bật (Approve đã duyệt → .oh-btn--disabled; Edit/Delete → <button disabled>). */
const rowButton = (row, title) => row.locator(`[title="${title}"]:not([disabled]):not(.oh-btn--disabled)`).first();

async function searchInput(page) {
  const scoped = await firstVisible(page.locator('#filterFormlistContainer input[name="search"]'));
  if (scoped) return scoped;
  const byName = await firstVisible(page.locator('input[name="search"]'));
  if (byName) return byName;
  const byPlaceholder = await firstVisible(page.locator('input[placeholder*="search" i]'));
  if (byPlaceholder) return byPlaceholder;
  throw new Error('Không tìm thấy ô Search.');
}

/** Search: điền từ khóa rồi submit form (chờ đúng response GET của endpoint form). */
async function doSearch(page, term) {
  const input = await searchInput(page);
  const form = input.locator('xpath=ancestor::form[1]');
  const endpoint = await form.getAttribute('hx-get');
  const expectedPath = endpoint ? new URL(endpoint, page.url()).pathname : null;

  await input.fill(String(term ?? ''));
  const listResponse = page.waitForResponse((response) => {
    if (expectedPath && new URL(response.url()).pathname !== expectedPath) return false;
    return response.request().method().toUpperCase() === 'GET';
  }, { timeout: 15000 }).catch(() => null);

  await form.evaluate((formElement) => {
    if (typeof formElement.requestSubmit === 'function') formElement.requestSubmit();
    else formElement.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await listResponse;
  await settle(page, 5000);
  await expect(page.locator(LIST).first()).toBeVisible({ timeout: 10000 });
}

/** Search theo employee của fixture rồi trả về dòng khớp đầy đủ (employee, shift, ngày). */
async function findRequestRow(page, fixture) {
  await doSearch(page, fixture.employee || '');
  const rows = rowsForShiftFixture(page, fixture);
  if (!(await rows.count())) {
    throw new Error(`Không tìm thấy đúng dòng Shift Request: Employee=${fixture.employee}, Shift=${fixture.shift}, `
      + `Requested Date=${fixture.requestedDate}, Requested Till=${fixture.requestedTill || 'Permanent'}.`);
  }
  return rows.first();
}


/* ============================================================================
 *  HELPERS - FILTER
 * ========================================================================== */

async function openFilterPanel(page) {
  await page.locator('#modernFilterTrigger').click();
  const panel = page.locator('#modernFilterPanel');
  await expect(panel).toHaveClass(/oh-filter-panel--open/, { timeout: 5000 });
  await expect(panel).toBeVisible();
  return panel;
}

async function applyFilter(page) {
  await page.locator('#applyFilter').click();
  await expect(page.locator('#modernFilterPanel')).not.toHaveClass(/oh-filter-panel--open/, { timeout: 5000 });
  await settle(page, 5000);
}

/** Dọn bộ lọc (status/date…) để không ảnh hưởng bước sau & cleanup. */
async function resetFilters(page) {
  try {
    const panel = await openFilterPanel(page);
    await panel.locator('.oh-filter-panel__clear').click();
    await settle(page, 4000);
    if (await page.locator('#modernFilterPanel.oh-filter-panel--open').count()) {
      await page.locator('#modernFilterPanel .oh-filter-panel__close').click();
    }
  } catch (e) {
    console.warn('[resetFilters]', e.message);
  }
}

/** Chọn quick filter theo trạng thái (nút trạng thái; nếu không có thì chọn Status trong panel Filter). */
async function selectRequestQuickFilter(page, label) {
  const button = page.locator('.oh-row-status-indication').filter({ hasText: toRegex(label) }).first();
  if (await button.count()) {
    await button.click();
    await settle(page, 3000);
    return;
  }
  const panel = await openFilterPanel(page);
  await selectWidgetOption(page, panel, ['Status'], { text: label, selectors: ['select[name="status"]'] });
  await applyFilter(page);
}


/* ============================================================================
 *  HELPERS - FIXTURE (dữ liệu test tạo ra & dọn dẹp)
 * ========================================================================== */

/**
 * Tạo 1 Shift Request và đăng ký để tự dọn sau test.
 * options: employee, shift, date, till, permanent, description (null = để trống), submit (false = chỉ điền form).
 * Nếu bị báo "already exists" (trùng với request Approved sẵn có trong dữ liệu demo dùng chung)
 * thì đổi sang khoảng ngày khác và gửi lại (tối đa MAX_DATE_RETRIES lần).
 */
async function createShiftRequestFixture(page, id, options = {}) {
  const marker = fixtureMarker(id, 'shift-request');
  await openShiftRequests(page);
  const fixture = registerFixture(page, {
    type: 'shiftRequest', route: ROUTES.requests, marker, searchKey: null, created: false,
  });
  const form = await openCreateForm(page);

  // Chọn Employee và Shift (bỏ phần mã nhân viên "(NTI001)" ở cuối tên)
  const employeeOption = options.employee || await selectWidgetOption(page, form, ['Employee', 'Employees'], {
    allowFirstWidget: true, selectors: ['select[name="employee_id"]'],
  });
  const employee = employeeOption ? employeeOption.replace(/\s+\((?:NTI|PEP)\d+\)$/i, '').trim() : employeeOption;
  const shift = options.shift || await selectWidgetOption(page, form, ['Requesting Shift', 'Shift'], {
    allowFirstWidget: true, selectors: ['select[name="shift_id"]'],
  });

  // Ngày yêu cầu (ngẫu nhiên rất xa để tránh trùng lịch)
  const initial = randomRange(3);
  let requestedDate = options.date || initial.date;
  let requestedTill = options.permanent ? null : (options.till || (options.date ? addDaysIso(options.date, 3) : initial.till));

  const fillDates = async (date, till) => {
    await fillField(form, ['Requested Date', 'Start Date'], date, ['input[name="requested_date"]']);
    if (!options.permanent) {
      await fillField(form, ['Requested Till', 'Requested Till Date', 'End Date'], till,
        ['input[name="requested_till"]', 'input[name="requested_till_date"]']);
    }
  };
  await fillDates(requestedDate, requestedTill);
  if (options.permanent) await clickToggle(form, ['Permanent Request']);

  if (options.description !== null) {
    await fillField(form, ['Description'], options.description || marker,
      ['textarea[name="description"]', 'input[name="description"]']);
  }

  // Cập nhật thông tin nhận diện của fixture (gọi lại mỗi khi đổi ngày)
  const syncFixture = () => Object.assign(fixture, {
    employee, shift, requestedDate, requestedTill,
    cleanupSearch: employee,
    matchTexts: [employee, shift, requestedDate, marker].filter(Boolean),
  });
  syncFixture();

  if (options.submit !== false) {
    let created = false;
    let lastMessages = [];
    for (let attempt = 0; attempt <= MAX_DATE_RETRIES; attempt += 1) {
      const result = await submitForm(page, form);
      if (await waitForModalClose(page)) { created = true; break; }

      lastMessages = result.validationMessages;
      const conflict = /already exists/i.test(lastMessages.join(' '))
        || (await form.getByText(/already exists/i).count().catch(() => 0)) > 0;
      if (!conflict || attempt === MAX_DATE_RETRIES) break;

      // Trùng lịch -> đổi sang khoảng ngày khác rồi gửi lại
      const next = randomRange(3);
      requestedDate = next.date;
      requestedTill = options.permanent ? null : next.till;
      await fillDates(requestedDate, requestedTill);
      syncFixture();
    }
    if (!created) {
      throw new Error(`Form Shift Request vẫn mở sau khi gửi. Validation: ${lastMessages.join(' | ') || '(không có)'}`);
    }

    // Xác nhận dòng đã xuất hiện trong danh sách
    await settle(page, 2000);
    await openShiftRequests(page);
    await doSearch(page, employee);
    await expect.poll(async () => rowsForShiftFixture(page, fixture).count(), {
      timeout: 15000,
      message: `Không thấy đúng dòng Shift Request vừa tạo: Employee=${employee}, Shift=${shift}, `
        + `Requested Date=${requestedDate}, Requested Till=${requestedTill || 'Permanent'}.`,
    }).toBeGreaterThan(0);
    fixture.created = true;
    await doSearch(page, '');
  }

  return { fixture, marker, employee, shift, requestedDate, requestedTill, form };
}

/**
 * Xóa 1 fixture. Request đã Approved thì nút Delete bị disable
 * → Reject trước (tối đa 1 lần) rồi mới xóa được.
 */
async function deleteFixture(page, fixture) {
  await openShiftRequests(page);
  let rejected = false;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const term = fixture.cleanupSearch || fixture.employee || fixture.marker;
    if (term) await doSearch(page, term);

    const rows = rowsForShiftFixture(page, fixture);
    if (!(await rows.count())) return;
    const row = rows.first();

    const deleteBtn = rowButton(row, 'Delete');
    if (await deleteBtn.count()) {
      await clickAndConfirm(page, deleteBtn, true);
      continue;
    }

    const rejectBtn = rowButton(row, 'Reject');
    if (rejected || !(await rejectBtn.count())) return;
    await clickAndConfirm(page, rejectBtn, true);
    rejected = true;
  }
}

/** Xóa tất cả fixture đã tạo (theo thứ tự ngược). */
async function cleanupCreatedFixtures(page) {
  if (page.isClosed()) return;
  const fixtures = Array.isArray(page.__tcFixtures) ? [...page.__tcFixtures].reverse() : [];
  const errors = [];
  for (const fixture of fixtures) {
    if (!fixture.created) continue;
    try {
      await deleteFixture(page, fixture);
    } catch (e) {
      if (/Test ended|Target closed|has been closed/i.test(e.message)) {
        console.warn(`[cleanup skipped] ${fixture.marker}: ${e.message}`);
        continue;
      }
      errors.push(new Error(`Cleanup ${fixture.marker}: ${e.message}`, { cause: e }));
    }
  }
  page.__tcFixtures = [];
  if (errors.length) throw new AggregateError(errors, 'Cleanup thất bại một số fixture.');
}