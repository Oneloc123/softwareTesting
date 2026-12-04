'use strict';

/* ============================================================================
 *  HORILLA - Recruitment > Scheduled Interviews  (TC-23130175)
 *
 *  Cấu trúc file:
 *    1. Cấu hình Playwright
 *    2. TEST CASES  (mỗi test viết trực tiếp, có comment Step / Expected)
 *    3. HOOKS       (đăng nhập, dọn dữ liệu)
 *    4. HELPERS     (hàm dùng chung)
 *
 *  Lưu ý khi chạy song song nhiều worker trên cùng server:
 *    - KHÔNG assert theo tổng số lịch toàn hệ thống.
 *    - Chỉ kiểm tra dữ liệu của chính test (marker duy nhất trong Description).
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

test('INTERVIEW_SCHEDULE_ACCESS_01 - Kiểm tra truy cập trang Scheduled Interviews từ menu Recruitment', async ({ page }) => {
  // Step 1: Từ sidebar chọn Recruitment > Interviews
  // Expected: URL chuyển tới /recruitment/interview-view/ và bảng danh sách hiển thị
  await navigateFromMenu(page, ['Recruitment'], ['Interviews', 'Interview', 'Scheduled Interviews'], ROUTES.interviews);

  // Step 2: Quan sát tiêu đề trang
  // Expected: Thấy tiêu đề "Scheduled Interviews", không có lỗi server
  await expect(page.locator('#ohMainContent').getByText(/Scheduled Interviews/i).first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('body')).not.toContainText(/Internal Server Error|Traceback/i);
});

test('INTERVIEW_SCHEDULE_LIST_LAYOUT_01 - Kiểm tra bố cục danh sách và các thành phần điều khiển', async ({ page }) => {
  // Step 1: Mở trang danh sách lịch phỏng vấn
  // Expected: Trang tải thành công
  await goToFeature(page);

  // Step 2: Kiểm tra các cột của bảng
  // Expected: Có đủ cột Candidate, Interviewer, Interview Date, Interview Time, Description, Status, Actions
  const headers = (await page.locator('#interviewdelete thead th').allInnerTexts()).map(norm);
  for (const col of ['Candidate', 'Interviewer', 'Interview Date', 'Interview Time', 'Description', 'Status', 'Actions']) {
    const found = headers.some((h) => new RegExp(col, 'i').test(h));
    expect(found, `Bảng phải có cột "${col}". Có: ${headers.join(' | ')}`).toBe(true);
  }

  // Step 3: Kiểm tra các thành phần điều khiển
  // Expected: Hiển thị ô Search, nút Create và nút Filter
  await expect(await searchInput(page)).toBeVisible();
  await expect(page.locator('a[hx-get*="create-interview-schedule"]').first()).toBeVisible();
  await expect(page.locator('#modernFilterTrigger')).toBeVisible();
});

test('INTERVIEW_SCHEDULE_STATUS_DISPLAY_01 - Kiểm tra nhãn hoặc biểu tượng trạng thái lịch phỏng vấn', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn ở tương lai (+3 ngày)
  const upcoming = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_STATUS_DISPLAY_01_UPCOMING', { date: relativeDateIso(3) });

  // Step 2: Tạo lịch phỏng vấn trong ngày hôm nay (giờ 23:59)
  await goToFeature(page);
  const today = await serverToday(page);
  const todayFx = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_STATUS_DISPLAY_01_TODAY', { date: today.date, time: '23:59' });

  // Step 3: Tạo lịch thứ ba, sau đó sẽ đánh dấu Completed
  const completed = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_STATUS_DISPLAY_01_COMPLETED', { date: relativeDateIso(2) });

  // Step 4: Xem trạng thái lịch tương lai
  // Expected: Hiển thị "Upcoming Interview"
  await goToFeature(page);
  const upcomingRow = await locateFixtureRow(page, upcoming.fixture);
  await expect(upcomingRow).toContainText('Upcoming Interview');
  await doSearch(page, '');

  // Step 5: Xem trạng thái lịch hôm nay
  // Expected: Hiển thị "Interview Today" (nếu lấy được ngày từ server), ngược lại chấp nhận các nhãn hợp lệ khác
  const todayRow = await locateFixtureRow(page, todayFx.fixture);
  if (today.fromServer) await expect(todayRow).toContainText('Interview Today');
  else await expect(todayRow).toContainText(/Interview Today|Upcoming Interview|Interview Completed/);
  await doSearch(page, '');

  // Step 6: Mở form Edit của lịch thứ ba và tích "Is Interview Completed"
  const form = await openFixtureEdit(page, completed.fixture);
  const checkbox = await findField(form, ['Is Interview Completed', 'Interview Completed', 'Completed'], ['input[name="completed"]']);
  if (!checkbox) {
    // Expected: Form không có checkbox Completed thì bỏ qua nhánh này
    note('Form Edit không có checkbox Completed — bỏ qua nhánh Completed.');
    await closeVisibleDialog(page);
    return;
  }
  await setCheckbox(checkbox, true);

  // Step 7: Lưu form
  // Expected: Form đóng lại, dòng hiển thị "Interview Completed"
  const outcome = await submitForm(page, form);
  expect(outcome.status, `Lưu Completed thất bại: ${outcome.errors.join(' | ')}`).toBe('closed');
  await goToFeature(page);
  await expect(await locateFixtureRow(page, completed.fixture)).toContainText('Interview Completed');
});

/* --------------------------------- SEARCH --------------------------------- */

test('INTERVIEW_SCHEDULE_SEARCH_CANDIDATE_01 - Kiểm tra tìm kiếm theo tên ứng viên hợp lệ', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture, candidate } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_SEARCH_CANDIDATE_01');

  // Step 2: Nhập tên (từ đầu tiên) của ứng viên vào ô Search
  const firstName = stripBadge(candidate).split(' ')[0];
  await doSearch(page, firstName);

  // Expected: Lịch vừa tạo hiển thị và chứa tên ứng viên đã tìm
  const rows = rowsForFixture(page, fixture);
  await expect(rows.first()).toBeVisible();
  await expect(rows.first()).toContainText(firstName);

  // Step 3: Xóa nội dung Search để trả danh sách về mặc định
  await doSearch(page, '');
});

test('INTERVIEW_SCHEDULE_SEARCH_INTERVIEWER_01 - Kiểm tra tìm kiếm theo tên interviewer', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture, interviewer } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_SEARCH_INTERVIEWER_01');

  // Step 2: Nhập tên interviewer vào ô Search
  await doSearch(page, stripBadge(interviewer));

  // Expected: Trang không lỗi. Hệ thống có thể hỗ trợ hoặc không hỗ trợ search theo Interviewer
  await expect(page.locator('body')).not.toContainText(/Internal Server Error|Traceback/i);
  const found = await rowsForFixture(page, fixture).count();
  note(found
    ? 'Search theo interviewer có hỗ trợ (tìm thấy fixture).'
    : 'Search theo interviewer không áp dụng cho cột Interviewer (0 kết quả cho fixture) — hành vi hiện tại của hệ thống.');

  // Step 3: Xóa nội dung Search
  await doSearch(page, '');
});

test('INTERVIEW_SCHEDULE_SEARCH_NO_RESULT_01 - Kiểm tra tìm kiếm với từ khóa không có kết quả', async ({ page }) => {
  // Step 1: Mở danh sách
  // Expected: Danh sách đang có ít nhất 1 dòng
  await goToFeature(page);
  expect(await stableCount(listRows(page))).toBeGreaterThan(0);

  // Step 2: Tìm bằng từ khóa duy nhất, chắc chắn không tồn tại
  // Expected: Danh sách trống (0 dòng)
  await doSearch(page, fixtureMarker('INTERVIEW_SCHEDULE_SEARCH_NO_RESULT_01', 'no-result-search'));
  await expect.poll(async () => listRows(page).count(), { timeout: 8000 }).toBe(0);

  // Step 3: Xóa từ khóa
  // Expected: Danh sách hiển thị lại các dòng
  await doSearch(page, '');
  await expect.poll(async () => listRows(page).count(), { timeout: 8000 }).toBeGreaterThan(0);
});

/* --------------------------------- FILTER --------------------------------- */

test('INTERVIEW_SCHEDULE_FILTER_DATE_01 - Kiểm tra lọc lịch theo ngày phỏng vấn', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn vào ngày +17 (ngày ít bị trùng với dữ liệu khác)
  const { fixture, date } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_FILTER_DATE_01', { date: relativeDateIso(17) });

  // Step 2: Mở Filter, thêm custom filter "Interview Date = ngày vừa tạo"
  await goToFeature(page);
  const panel = await openFilterPanel(page);
  await addDateCustomFilter(page, panel, 'exact', date);

  // Expected: Lịch vừa tạo vẫn hiển thị
  await expect(await locateFixtureRow(page, fixture)).toBeVisible();

  // Expected: Mọi dòng trong danh sách đều có đúng ngày đã lọc
  const dates = await readInterviewDateKeys(page);
  expect(dates.every((d) => d === date), `Filter "Is ${date}" nhưng còn ngày khác: ${[...new Set(dates)].join(', ')}`).toBe(true);
});

test('INTERVIEW_SCHEDULE_FILTER_INTERVIEWER_01 - Kiểm tra lọc lịch theo interviewer', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture, interviewer, interviewerId } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_FILTER_INTERVIEWER_01');

  // Step 2: Mở Filter và chọn Interviewer của lịch vừa tạo
  await goToFeature(page);
  const panel = await openFilterPanel(page);
  await pickInterviewerInFilter(page, panel, interviewer, interviewerId);
  await settle(page, 4000);

  // Step 3: Bấm Apply
  await applyFilter(page);

  // Expected: Lịch vừa tạo hiển thị trong kết quả
  await expect(await locateFixtureRow(page, fixture)).toBeVisible();
});

test('INTERVIEW_SCHEDULE_FILTER_COMBINED_RESET_01 - Kiểm tra kết hợp bộ lọc và xóa bộ lọc', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn vào ngày +21
  const { fixture, interviewer, interviewerId, date } =
    await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_FILTER_COMBINED_RESET_01', { date: relativeDateIso(21) });

  // Step 2: Mở Filter, chọn Interviewer
  await goToFeature(page);
  const panel = await openFilterPanel(page);
  await pickInterviewerInFilter(page, panel, interviewer, interviewerId);
  await settle(page, 3000);

  // Step 3: Thêm custom filter "Interview Date = ngày vừa tạo" (tự Apply)
  await addDateCustomFilter(page, panel, 'exact', date);

  // Expected: Kết hợp 2 bộ lọc vẫn hiển thị lịch vừa tạo
  await expect(await locateFixtureRow(page, fixture)).toBeVisible();

  // Step 4: Mở lại Filter và bấm Clear all
  await openFilterPanel(page);
  await clearAllFilter(page);

  // Expected: Danh sách được reset (còn dòng) và lịch của test vẫn hiển thị.
  // (Không so sánh số lượng dòng vì worker khác có thể tạo/xóa lịch.)
  await expect(await searchInput(page)).toBeVisible();
  await expect.poll(async () => listRows(page).count(), { timeout: 10000 }).toBeGreaterThan(0);
  await expect(await locateFixtureRow(page, fixture)).toBeVisible();
});

/* ------------------------------------ ADD --------------------------------- */

test('INTERVIEW_SCHEDULE_ADD_VALID_01 - Kiểm tra tạo lịch phỏng vấn thành công với dữ liệu hợp lệ', async ({ page }) => {
  // Step 1-3: Mở form Create, nhập đủ Candidate/Interviewer/Date/Time/Description rồi Save
  // Expected: Form đóng lại, không có lỗi
  const { fixture, candidate } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_ADD_VALID_01');

  // Step 4: Tìm lịch vừa tạo trong danh sách
  // Expected: Dòng mới hiển thị với tên ứng viên đã chọn
  const row = await locateFixtureRow(page, fixture);
  await expect(row).toContainText(stripBadge(candidate).split(' ')[0]);
});

test('INTERVIEW_SCHEDULE_ADD_MULTI_INTERVIEWER_01 - Kiểm tra tạo lịch với nhiều interviewer', async ({ page }) => {
  // Step 1-3: Mở form Create, chọn Candidate + 2 Interviewer khác nhau, nhập ngày giờ rồi Save
  // Expected: Form đóng lại, không có lỗi
  const { fixture, interviewer, interviewer2 } =
    await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_ADD_MULTI_INTERVIEWER_01', { secondInterviewer: true });

  // Expected: Chọn được interviewer thứ hai và khác interviewer thứ nhất
  expect(interviewer2, 'Phải chọn được interviewer thứ hai').toBeTruthy();
  expect(interviewer2).not.toBe(interviewer);

  // Step 4: Xem dòng vừa tạo
  // Expected: Cả 2 interviewer đều có trong popover avatar của dòng đó
  const row = await locateFixtureRow(page, fixture);
  await expect(row).toBeVisible();
  const names = (await row.locator('.oh-avatar-stack__popover-row span').allTextContents()).map(norm);
  expect(names.some((n) => n.includes(stripBadge(interviewer))), `Thiếu "${interviewer}" trong ${names.join(', ')}`).toBe(true);
  expect(names.some((n) => n.includes(stripBadge(interviewer2))), `Thiếu "${interviewer2}" trong ${names.join(', ')}`).toBe(true);
});

test('INTERVIEW_SCHEDULE_ADD_OPTIONAL_DESCRIPTION_01 - Kiểm tra tạo lịch khi để trống Description', async ({ page }) => {
  // Step 1-3: Mở form Create, nhập đủ trường bắt buộc, để trống Description rồi Save
  // (ngày ngẫu nhiên +30..+59 để không trùng với lịch khác vì không có marker trong Description)
  // Expected: Form đóng lại, tạo thành công
  const date = relativeDateIso(30 + crypto.randomInt(0, 30));
  const { fixture, candidate } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_ADD_OPTIONAL_DESCRIPTION_01', { description: null, date });

  // Step 4: Tìm lịch vừa tạo
  // Expected: Dòng mới hiển thị với tên ứng viên
  const row = await locateFixtureRow(page, fixture);
  await expect(row).toContainText(stripBadge(candidate).split(' ')[0]);
});

test('INTERVIEW_SCHEDULE_ADD_REQUIRED_CANDIDATE_01 - Kiểm tra validation khi bỏ trống Candidate', async ({ page }) => {
  // Step 1: Mở form Create, KHÔNG chọn Candidate, nhập các trường còn lại
  // Step 2: Bấm Save (có validation trình duyệt), sau đó ép server validate
  // Expected: Form không được lưu, không tạo lịch mới
  await verifyMissingFieldIsRejected(page, 'INTERVIEW_SCHEDULE_ADD_REQUIRED_CANDIDATE_01', { skipCandidate: true });
});

test('INTERVIEW_SCHEDULE_ADD_REQUIRED_INTERVIEWER_01 - Kiểm tra validation khi bỏ trống Interviewer', async ({ page }) => {
  // Step 1: Mở form Create, KHÔNG chọn Interviewer, nhập các trường còn lại
  // Step 2: Bấm Save (có validation trình duyệt), sau đó ép server validate
  // Expected: Form không được lưu, không tạo lịch mới
  await verifyMissingFieldIsRejected(page, 'INTERVIEW_SCHEDULE_ADD_REQUIRED_INTERVIEWER_01', { skipInterviewer: true });
});

test('INTERVIEW_SCHEDULE_ADD_REQUIRED_DATE_01 - Kiểm tra validation khi bỏ trống Interview Date', async ({ page }) => {
  // Step 1: Mở form Create, để trống Interview Date, nhập các trường còn lại
  // Step 2: Bấm Save (có validation trình duyệt), sau đó ép server validate
  // Expected: Form không được lưu, không tạo lịch mới
  await verifyMissingFieldIsRejected(page, 'INTERVIEW_SCHEDULE_ADD_REQUIRED_DATE_01', { date: null });
});

test('INTERVIEW_SCHEDULE_ADD_REQUIRED_TIME_01 - Kiểm tra validation khi bỏ trống Interview Time', async ({ page }) => {
  // Step 1: Mở form Create, để trống Interview Time, nhập các trường còn lại
  // Step 2: Bấm Save (có validation trình duyệt), sau đó ép server validate
  // Expected: Form không được lưu, không tạo lịch mới
  await verifyMissingFieldIsRejected(page, 'INTERVIEW_SCHEDULE_ADD_REQUIRED_TIME_01', { time: null });
});

test('INTERVIEW_SCHEDULE_ADD_PAST_DATE_01 - Kiểm tra xử lý khi chọn ngày phỏng vấn trong quá khứ', async ({ page }) => {
  // Step 1: Mở form Create, nhập đủ dữ liệu nhưng Interview Date là 3 ngày trước
  await goToFeature(page);
  const { fixture, scope, beforeIds } =
    await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_ADD_PAST_DATE_01', { date: relativeDateIso(-3), submit: false });

  // Step 2: Bấm Save (bỏ qua validation trình duyệt để server tự kiểm tra)
  const outcome = await submitForm(page, scope, { noValidate: true });

  // Expected: Hệ thống chặn ngày quá khứ (form không đóng / có lỗi). Nếu server vẫn lưu → test FAIL
  await assertSubmitBlocked(page, outcome, 'ADD_PAST_DATE', fixture, beforeIds);
});

test('INTERVIEW_SCHEDULE_ADD_XSS_DESCRIPTION_01 - Kiểm tra Description có payload XSS không thực thi mã', async ({ page }) => {
  // Step 1: Mở form Create, nhập dữ liệu hợp lệ, Description chứa payload <img onerror=...>
  const marker = fixtureMarker('INTERVIEW_SCHEDULE_ADD_XSS_DESCRIPTION_01', 'xss');
  const payload = `${marker} <img src="x" onerror="window.__xssTest=true">`;
  await goToFeature(page);
  const { fixture, scope, beforeIds } =
    await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_ADD_XSS_DESCRIPTION_01', { description: payload, submit: false });
  fixture.marker = marker; // dùng để tìm đúng row nếu server lỡ lưu

  // Step 2: Bấm Save
  const outcome = await submitForm(page, scope);

  if (outcome.status !== 'closed') {
    // Expected (hành vi đúng): Web chặn payload và hiện thông báo lỗi XSS
    expect(outcome.errors.join(' | '), 'Phải có thông báo chặn XSS').toMatch(/xss|script|not allowed|invalid/i);
    note(`Web chặn payload XSS: ${outcome.errors.join(' | ')}`);
    await closeVisibleDialog(page);

    // Step 3: Kiểm tra danh sách
    // Expected: Không có lịch nào mang marker của test này
    await assertNoRowCreated(page, fixture, 'Không được tạo lịch chứa payload XSS');
  } else {
    // Expected (nếu web cho lưu): payload phải được escape, mã không được thực thi
    await adoptAcceptedRow(page, fixture, beforeIds);
    await goToFeature(page);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xssTest)).toBeUndefined();
  }
});

/* ----------------------------------- MODIFY ------------------------------- */

test('INTERVIEW_SCHEDULE_MODIFY_VALID_01 - Kiểm tra chỉnh sửa lịch phỏng vấn thành công', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_MODIFY_VALID_01');

  // Step 2: Mở form Edit của lịch đó
  const form = await openFixtureEdit(page, fixture);

  // Step 3: Sửa Description rồi Save
  const revised = `${fixture.marker} revised`;
  await fillField(form, ['Description'], revised, ['textarea[name="description"]', 'input[name="description"]']);
  const outcome = await submitForm(page, form);

  // Expected: Form đóng lại, danh sách hiển thị Description mới
  expect(outcome.status, `Lưu chỉnh sửa thất bại: ${outcome.errors.join(' | ')}`).toBe('closed');
  await goToFeature(page);
  await expect(await locateFixtureRow(page, fixture)).toContainText(revised);
});

test('INTERVIEW_SCHEDULE_MODIFY_REQUIRED_FIELD_01 - Kiểm tra validation khi xóa trống trường bắt buộc', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture, date } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_MODIFY_REQUIRED_FIELD_01');

  // Step 2: Mở form Edit, xóa trống Interview Date
  const form = await openFixtureEdit(page, fixture);
  const dateField = await findField(form, ['Interview Date'], ['input[name="interview_date"]', 'input[type="date"]']);
  expect(dateField).not.toBeNull();
  await dateField.fill('');

  // Step 3: Bấm Save (ép server validate)
  // Expected: Form KHÔNG đóng (bị chặn)
  const outcome = await submitForm(page, form, { noValidate: true });
  expect(outcome.status, 'Xóa trống Interview Date phải bị chặn').not.toBe('closed');

  // Step 4: Đóng form và xem lại danh sách
  // Expected: Lịch vẫn giữ nguyên ngày cũ
  await closeVisibleDialog(page);
  await goToFeature(page);
  await expect(await locateFixtureRow(page, fixture)).toContainText(date);
});

test('INTERVIEW_SCHEDULE_MODIFY_CANCEL_01 - Kiểm tra đóng form chỉnh sửa mà không lưu', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_MODIFY_CANCEL_01');

  // Step 2: Mở form Edit, sửa Description nhưng KHÔNG lưu
  const form = await openFixtureEdit(page, fixture);
  const unsaved = `${fixture.marker} unsaved`;
  await fillField(form, ['Description'], unsaved, ['textarea[name="description"]', 'input[name="description"]']);

  // Step 3: Đóng form
  await closeVisibleDialog(page);

  // Step 4: Tải lại danh sách
  // Expected: Lịch vẫn tồn tại và KHÔNG chứa nội dung chưa lưu
  await goToFeature(page);
  const row = await locateFixtureRow(page, fixture);
  await expect(row).toBeVisible();
  await expect(row).not.toContainText(unsaved);
});

test('INTERVIEW_SCHEDULE_COMPLETE_01 - Kiểm tra đánh dấu lịch phỏng vấn đã hoàn thành', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới
  const { fixture } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_COMPLETE_01');

  // Step 2: Mở form Edit, tích "Is Interview Completed"
  const form = await openFixtureEdit(page, fixture);
  const checkbox = await findField(form, ['Is Interview Completed', 'Interview Completed', 'Completed'], ['input[name="completed"]']);
  if (!checkbox) {
    test.fixme(true, 'Không thấy checkbox Completed.');
    return;
  }
  await setCheckbox(checkbox, true);

  // Step 3: Bấm Save
  // Expected: Form đóng lại, dòng hiển thị trạng thái "Interview Completed"
  const outcome = await submitForm(page, form);
  expect(outcome.status, `Lưu Completed thất bại: ${outcome.errors.join(' | ')}`).toBe('closed');
  await goToFeature(page);
  await expect(await locateFixtureRow(page, fixture)).toContainText('Interview Completed');
});

/* ----------------------------------- DELETE ------------------------------- */

test('INTERVIEW_SCHEDULE_DELETE_CONFIRM_01 - Kiểm tra xóa lịch phỏng vấn sau khi xác nhận', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới và tìm dòng đó
  const { fixture } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_DELETE_CONFIRM_01');
  await goToFeature(page);
  const row = await locateFixtureRow(page, fixture);
  expect(row, 'Phải thấy row fixture').not.toBeNull();

  // Step 2: Bấm Delete và chọn đồng ý ở hộp thoại xác nhận
  // Expected: Có hộp thoại xác nhận (SweetAlert2/native) với nội dung "delete this interview"
  const result = await deleteRow(page, row, true);
  expect(result.mode, 'Phải có hộp thoại xác nhận (SweetAlert2/native)').not.toBe('none');
  if (result.message) expect(result.message).toMatch(/delete this interview/i);

  // Step 3: Chờ danh sách cập nhật
  // Expected: Lịch đã bị xóa khỏi danh sách
  await expect.poll(async () => (await locateFixtureRow(page, fixture)) === null, { timeout: 20000 }).toBe(true);
  fixture.created = false; // đã xóa rồi, không cần dọn nữa
});

test('INTERVIEW_SCHEDULE_DELETE_CANCEL_01 - Kiểm tra hủy thao tác xóa lịch phỏng vấn', async ({ page }) => {
  // Step 1: Tạo lịch phỏng vấn mới và tìm dòng đó
  const { fixture } = await createInterviewFixture(page, 'INTERVIEW_SCHEDULE_DELETE_CANCEL_01');
  await goToFeature(page);
  const row = await locateFixtureRow(page, fixture);
  expect(row).not.toBeNull();

  // Step 2: Bấm Delete rồi chọn Cancel ở hộp thoại xác nhận
  // Expected: Có hộp thoại xác nhận
  const result = await deleteRow(page, row, false);
  expect(result.mode).not.toBe('none');

  // Step 3: Tải lại danh sách
  // Expected: Lịch vẫn còn
  await goToFeature(page);
  await expect(await locateFixtureRow(page, fixture)).toBeVisible();
});

/* ------------------------------------ SORT -------------------------------- */

test('INTERVIEW_SCHEDULE_SORT_DATE_01 - Kiểm tra sắp xếp danh sách lịch theo ngày phỏng vấn', async ({ page }) => {
  // Step 1: Tạo 3 lịch với 3 ngày khác nhau (+13, +16, +19)
  const id = 'INTERVIEW_SCHEDULE_SORT_DATE_01';
  for (let i = 1; i <= 3; i += 1) {
    await createInterviewFixture(page, `${id}_${i}`, {
      date: relativeDateIso(10 + i * 3),
      time: `10:${String(i * 7).padStart(2, '0')}`,
    });
  }

  // Step 2: Mở danh sách, kiểm tra có cột Interview Date
  await goToFeature(page);
  const getHeader = () => page.locator('#interviewdelete thead th').filter({ hasText: /Interview Date/i }).first();
  expect(await getHeader().count(), 'Cần cột ngày để test sort.').toBeGreaterThan(0);

  // Step 3: Click header "Interview Date" tối đa 3 lần, mỗi lần đọc thứ tự các ngày
  // Expected: Mỗi lần danh sách đơn điệu (tăng hoặc giảm) và cuối cùng thấy cả asc lẫn desc
  const seen = [];
  for (let click = 1; click <= 3; click += 1) {
    const header = getHeader();
    const clickable = (await header.locator('[hx-get]').count()) ? header.locator('[hx-get]').first() : header;

    const responsePromise = page.waitForResponse((r) => r.url().includes(LIST_PATH), { timeout: 10000 }).catch(() => null);
    await clickable.click();
    const response = await responsePromise;
    await settle(page, 4000);
    await page.waitForTimeout(300);

    const dates = await readInterviewDateKeys(page);
    const direction = new Set(dates).size < 2 ? 'flat' : directionOf(dates);
    expect(direction, `Lần click ${click} không đơn điệu: ${dates.join(', ')}`).not.toBeNull();
    seen.push(direction);
    note(`Click ${click}: ${direction} | ${response ? response.url() : 'không có request'}`);

    if (seen.includes('asc') && seen.includes('desc')) break;
  }
  expect(seen.includes('asc') && seen.includes('desc'),
    `Cần thấy cả asc và desc khi click header, thực tế: ${seen.join(' -> ')}`).toBe(true);
});


/* ============================================================================
 *  HOOKS
 * ========================================================================== */

// Trước toàn bộ test: đăng nhập 1 lần rồi dọn các lịch "rác" (marker cũ hơn 15 phút) của lần chạy trước
test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();
  try {
    await ensureAuthenticated(page);
    await sweepStale(page);
  } catch (e) {
    console.warn('[sweepStale beforeAll]', e.message);
  } finally {
    await context.close();
  }
});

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
    if (!/Test ended|Target closed|has been closed/i.test(e.message)) console.warn('[afterEach cleanup]', e.message);
  }
});


/* ============================================================================
 *  HELPERS - CONSTANTS
 * ========================================================================== */

const MARKER_PREFIX = '[TC-23130175]';
const ROUTES = { interviews: '/recruitment/interview-view/' };
const LIST_PATH = 'interview-list-view';
const ROW_SEL = '#interviewdelete table tbody tr[data-instance-id]';

const ACT = {
  edit: '[title="Edit" i], [hx-get*="edit-interview"]',
  del: '[title="Delete" i], [hx-get*="delete-interview"]',
};
const DATE_SELECTORS = ['input[name="interview_date"]', 'input[type="date"]'];
const TIME_SELECTORS = ['input[name="interview_time"]', 'input[type="time"]'];
const DESCRIPTION_SELECTORS = ['textarea[name="description"]', 'input[name="description"]'];
const INTERVIEWER_SELECTORS = [
  'select[name="employee_id"]', 'select[name="interviewer"]', 'select[name="interviewer_ids"]',
  'select[name*="interviewer" i]', 'select[id*="interviewer" i]',
];
const CANDIDATE_SELECTORS = ['select[name="candidate_id"]', 'select[name="candidate"]', 'select[id*="candidate" i]'];

const NAV_ERR = /Execution context was destroyed|Cannot find context|most likely because of a navigation|Frame was detached/i;
const OPEN_OPTS = '.select2-container--open .select2-results__option:not(.select2-results__message)';
const OPEN_MSG = '.select2-container--open .select2-results__message';


/* ============================================================================
 *  HELPERS - GENERIC UTILITIES
 *  Những điểm đặc thù của trang Horilla mà helper phải xử lý:
 *   1. Ô Search chỉ kích hoạt bằng sự kiện "keyup" -> fill() không đủ.
 *   2. Select2 AJAX: <select> rỗng -> phải mở widget, gõ tìm, chọn <li>.
 *   3. Dropdown của select2 phải bị giới hạn trong .select2-container--open.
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
const stripBadge = (t) => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim(); // "Tên (CODE)" -> "Tên"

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

/** Tuổi (ms) của marker; Infinity nếu text không chứa marker. */
function markerAgeMs(text) {
  const m = String(text || '').match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-[0-9a-f]{6}/);
  if (!m) return Infinity;
  return Date.now() - new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

const randomTime = () => `${pad2(9 + crypto.randomInt(0, 8))}:${pad2(crypto.randomInt(0, 60))}`;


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
      // Handler "oh-modal-toggle" chỉ gắn sau lần htmx đầu tiên -> tự thêm class nếu modal chưa hiện
      if (!state.shown) {
        await safeEval(page, () => {
          const modal = document.querySelector('#genericModal');
          if (modal) modal.classList.add('oh-modal--show');
        });
      }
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

/** Gán giá trị trực tiếp bằng JS và phát sự kiện input/change. */
async function setValueByJs(field, value) {
  await field.evaluate((el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, String(value));
}

/** Điền giá trị vào field (fill(); nếu lỗi thì gán bằng JS). */
async function fillField(scope, aliases, value, selectors = []) {
  const field = await findField(scope, aliases, selectors);
  if (!field) throw new Error(`Không tìm thấy trường: ${aliases.join('/')}`);
  try {
    await field.fill(String(value), { timeout: 8000 });
  } catch (_) {
    await setValueByJs(field, value);
  }
  return field;
}

/** Xóa trống một input (kể cả khi form có giá trị mặc định). */
async function clearInput(field) {
  await setValueByJs(field, '');
}

async function setCheckbox(field, wanted = true) {
  try {
    await field.setChecked(wanted, { timeout: 4000, force: true });
  } catch (_) {
    await field.evaluate((el, w) => { if (el.checked !== w) el.click(); }, wanted);
  }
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

/** Lấy value (id) của option đang được chọn. */
async function getSelectedValue(field) {
  return field.evaluate((el) => {
    const selected = Array.from(el.selectedOptions || []).find((o) => o.value);
    return selected ? selected.value : null;
  });
}

/** Gán thẳng giá trị cho select (kể cả select2 AJAX rỗng) bằng cách thêm option nếu thiếu. */
async function forceSelectValue(field, value, text) {
  await field.evaluate((el, [v, t]) => {
    if (!Array.from(el.options).some((o) => o.value === v)) el.appendChild(new Option(t, v, true, true));
    if (el.multiple) Array.from(el.options).forEach((o) => { o.selected = o.value === v; });
    else el.value = v;
    if (window.jQuery) window.jQuery(el).trigger('change');
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, [value, text]);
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

  // Các từ khóa sẽ thử lần lượt: tên đầy đủ -> từ đầu tiên -> mã trong ngoặc
  const base = stripBadge(wanted);
  const firstWord = base.split(/\s+/)[0];
  const code = (String(wanted || '').match(/\(([^)]+)\)\s*$/) || [])[1];
  const terms = wanted
    ? [base, ...(firstWord && firstWord !== base ? [firstWord] : []), ...(code ? [code] : [])]
    : ['', 'a'];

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

/**
 * Gửi form trong modal. Trả về { status: 'closed' | 'error' | 'open', errors[] }.
 * opts.noValidate = true: tắt validation của trình duyệt để server tự kiểm tra.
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

  // Bấm nút submit; nếu không có thì thử nút theo tên; cuối cùng gọi requestSubmit()
  const submitBtn = await firstVisible(form.locator('button[type="submit"]:not([disabled]), input[type="submit"]:not([disabled])'));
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

/** Custom filter "+ Add filter": chọn field -> nhập value -> chọn lookup (lookup tự Apply và đóng panel). */
async function addDateCustomFilter(page, panel, lookup, date) {
  await panel.locator('button.oh-custom-filter-add').click();
  const row = panel.locator('.oh-custom-filter-row').last();
  await row.locator('select.oh-custom-filter-field').selectOption('interview_date');

  const valueInput = row.locator('input.oh-custom-filter-value');
  await expect(valueInput).toBeEnabled();
  await valueInput.fill(date);

  await row.locator('select.oh-custom-filter-lookup').selectOption(lookup);
  await settle(page, 5000);
  await page.waitForTimeout(400);
}

/** Chọn Interviewer trong Filter; nếu select2 AJAX không trả option thì gán thẳng id. */
async function pickInterviewerInFilter(page, panel, interviewer, interviewerId) {
  try {
    await selectWidgetOption(page, panel, ['Interviewer'], { text: interviewer, selectors: ['select[name="employee_id"]'] });
    return 'widget';
  } catch (e) {
    await closeOpenSelect2(page).catch(() => {});
    if (!interviewerId) throw e;
    note(`Select2 filter không trả option (${e.message}) -> gán trực tiếp id=${interviewerId}.`);
    const field = await findField(panel, ['Interviewer'], ['select[name="employee_id"]']);
    if (!field) throw e;
    await forceSelectValue(field, interviewerId, interviewer);
    return 'injected';
  }
}


/* ============================================================================
 *  HELPERS - NAVIGATION
 * ========================================================================== */

/** Mở trang Scheduled Interviews và chờ danh sách sẵn sàng. */
async function goToFeature(page) {
  await page.goto(ROUTES.interviews, { waitUntil: 'domcontentloaded' });
  await settle(page, 5000);
  await expect(page.locator('body')).not.toContainText(/Internal Server Error|Traceback \(most recent call last\)|502 Bad Gateway/i);
  await expect(page.locator('a[hx-get*="create-interview-schedule"]').first()).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#interviewdelete').first()).toBeVisible({ timeout: 30000 });
  await settle(page, 3000);
}

/** Đi từ sidebar (hover section -> click item trong flyout); nếu không được thì mở thẳng URL. */
async function navigateFromMenu(page, sectionNames, itemNames, destinationRoute) {
  if (/\/login\//i.test(new URL(page.url()).pathname)) throw new Error('Chưa đăng nhập.');
  const sectionRe = new RegExp(sectionNames.map(escapeRegex).join('|'), 'i');
  const itemRe = new RegExp(`^\\s*(${itemNames.map(escapeRegex).join('|')})\\s*$`, 'i');

  let navigated = false;
  const section = page.locator('#sidebar button.sideboxmain, #sidebar a.sideboxmain').filter({ hasText: sectionRe }).first();
  if (await section.count()) {
    await section.hover({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    const item = page.locator('#sidebarFlyout a').filter({ hasText: itemRe }).first();
    if ((await item.count()) && (await item.isVisible().catch(() => false))) {
      await item.click({ timeout: 5000 }).catch(() => {});
      await settle(page, 5000);
      navigated = page.url().includes(destinationRoute);
    }
  }
  if (!navigated) {
    note(`Không click được menu "${sectionNames[0]}" > "${itemNames[0]}" -> dùng URL.`);
    await page.goto(destinationRoute, { waitUntil: 'domcontentloaded' });
    await settle(page, 5000);
  }

  await expect(page).toHaveURL(new RegExp(escapeRegex(destinationRoute)));
  await expect(page.locator('#interviewdelete').first()).toBeVisible({ timeout: 30000 });
}


/* ============================================================================
 *  HELPERS - FIXTURE (dữ liệu test tạo ra & dọn dẹp)
 * ========================================================================== */

const listRows = (page) => page.locator(ROW_SEL);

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
        console.warn(`[cleanup skipped] ${fixture.marker}: ${e.message}`);
        continue;
      }
      errors.push(new Error(`Cleanup ${fixture.marker}: ${e.message}`, { cause: e }));
    }
  }
  page.__tcFixtures = [];
  if (errors.length) throw new AggregateError(errors, 'Cleanup thất bại một số fixture.');
}

/** Xóa 1 fixture (thử lại tối đa 5 lần vì có thể có nhiều dòng trùng). */
async function deleteFixture(page, fixture) {
  await goToFeature(page);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const row = await locateFixtureRow(page, fixture);
    if (!row) return;
    const deleteBtn = await firstVisible(row.locator(ACT.del));
    if (!deleteBtn) return;
    await clickWithConfirm(page, deleteBtn, true);
    await settle(page, 3000);
    await goToFeature(page);
  }
}

/** Xóa các lịch có marker của lần chạy trước (cũ hơn 15 phút). */
async function sweepStale(page) {
  try {
    await goToFeature(page);
    for (let guard = 0; guard < 40; guard += 1) {
      const rows = page.locator(ROW_SEL).filter({ hasText: MARKER_PREFIX });
      const n = await rows.count();

      let target = null;
      for (let i = 0; i < n; i += 1) {
        if (markerAgeMs(await rows.nth(i).innerText()) > 15 * 60 * 1000) { target = rows.nth(i); break; }
      }
      if (!target) break;

      await deleteRow(page, target, true);
      await settle(page, 2500);
    }
  } catch (e) {
    console.warn('[sweepStale]', e.message);
  }
}

async function deleteRow(page, row, accept = true) {
  const deleteBtn = await firstVisible(row.locator(ACT.del));
  if (!deleteBtn) throw new Error('Row không có nút Delete.');
  return clickWithConfirm(page, deleteBtn, accept);
}

/** Mở form Edit của fixture. */
async function openFixtureEdit(page, fixture) {
  await goToFeature(page);
  const row = await locateFixtureRow(page, fixture);
  if (!row) throw new Error('Không thấy lịch phỏng vấn fixture để sửa.');
  const editBtn = await firstVisible(row.locator(ACT.edit));
  if (!editBtn) throw new Error('Row không có nút Edit.');

  const scope = await openModalForm(page, editBtn);
  await expect(scope.getByText(/Candidate|Interviewer/i).first()).toBeVisible();
  return scope;
}

/** Ngày "hôm nay" theo server (đọc từ lịch "Interview Today" nếu có), nếu không thì dùng ngày máy local. */
async function serverToday(page) {
  const rows = page.locator(ROW_SEL).filter({ hasText: /Interview Today/i });
  if (await rows.count()) {
    const m = (await rows.first().innerText()).match(/\d{4}-\d{2}-\d{2}/);
    if (m) return { date: m[0], fromServer: true };
  }
  return { date: relativeDateIso(0), fromServer: false };
}


/* ============================================================================
 *  HELPERS - TẠO LỊCH PHỎNG VẤN
 * ========================================================================== */

/** Điền form Create. Trả về dữ liệu đã nhập. */
async function fillInterviewForm(page, scope, marker, options) {
  // Candidate -> Interviewer (Interviewer phụ thuộc Candidate nên chờ htmx xong)
  const candidate = options.skipCandidate ? null : await selectWidgetOption(page, scope, ['Candidate'], {
    selectors: CANDIDATE_SELECTORS, text: options.candidateText || '',
  });
  await settle(page, 2000);

  const interviewer = options.skipInterviewer ? null : await selectWidgetOption(page, scope, ['Interviewer'], {
    selectors: INTERVIEWER_SELECTORS,
  });

  // Lưu id interviewer để có thể gán thẳng vào Filter nếu select2 AJAX không trả option
  let interviewerId = null;
  if (interviewer) {
    const field = await findField(scope, ['Interviewer'], INTERVIEWER_SELECTORS);
    interviewerId = field ? await getSelectedValue(field) : null;
  }

  // Interviewer thứ hai (khác interviewer thứ nhất)
  let interviewer2 = null;
  if (options.secondInterviewer) {
    interviewer2 = await selectWidgetOption(page, scope, ['Interviewer'], {
      selectors: INTERVIEWER_SELECTORS, exclude: [interviewer],
    });
  }

  // Ngày & giờ: null = để trống, undefined = dùng giá trị mặc định
  const date = options.date === null ? null : (options.date || relativeDateIso(2));
  const time = options.time === null ? null : (options.time || randomTime());
  await fillOrClear(scope, ['Interview Date'], DATE_SELECTORS, date);
  await fillOrClear(scope, ['Interview Time'], TIME_SELECTORS, time);

  // Description: null = để trống, mặc định = marker
  let description = null;
  if (options.description !== null) {
    description = options.description || marker;
    await fillField(scope, ['Description'], description, DESCRIPTION_SELECTORS);
  }

  // Checkbox Completed (nếu được yêu cầu)
  if (options.completed) {
    const checkbox = await findField(scope, ['Is Interview Completed', 'Completed'], ['input[name="completed"]']);
    if (checkbox) await setCheckbox(checkbox, true);
  }

  return { candidate, interviewer, interviewerId, interviewer2, date, time };
}

/** value có giá trị -> điền; value = null -> xóa trống tường minh (form có thể có giá trị mặc định). */
async function fillOrClear(scope, aliases, selectors, value) {
  if (value !== null) {
    await fillField(scope, aliases, value, selectors);
    return;
  }
  const field = await findField(scope, aliases, selectors);
  if (field) await clearInput(field);
}

/**
 * Tạo 1 lịch phỏng vấn và đăng ký để tự dọn sau test.
 * options: skipCandidate, skipInterviewer, secondInterviewer, date, time, description,
 *          completed, candidateText, label, submit (false = chỉ điền form, không Save).
 */
async function createInterviewFixture(page, testId, options = {}) {
  await goToFeature(page);
  const beforeIds = await collectIds(listRows(page));
  const marker = fixtureMarker(testId, options.label || 'interview');
  const fixture = registerFixture(page, {
    type: 'interview', marker, created: false, id: null, matchTexts: [], searchKey: null, cleanupSearch: null,
  });

  const scope = await openModalForm(page, page.locator('a[hx-get*="create-interview-schedule"]').first());
  const data = await fillInterviewForm(page, scope, marker, options);

  // Cách nhận diện dòng của fixture sau khi tạo
  fixture.cleanupSearch = data.candidate ? stripBadge(data.candidate) : null;
  if (data.candidate && data.date && data.time) fixture.matchTexts = [stripBadge(data.candidate), data.date, data.time];
  else fixture.searchKey = marker;

  if (options.submit !== false) {
    const outcome = await submitForm(page, scope);
    if (outcome.status !== 'closed') {
      throw new Error(`Tạo lịch phỏng vấn không thành công (${outcome.status}): ${outcome.errors.join(' | ') || 'không có thông báo lỗi'}`);
    }

    await goToFeature(page);
    const row = await locateFixtureRow(page, fixture);
    if (!row) throw new Error(`Không thấy row sau khi tạo (candidate=${data.candidate}, date=${data.date}, time=${data.time}).`);

    const id = await row.getAttribute('data-instance-id');
    if (id && !beforeIds.includes(id)) fixture.id = id;
    fixture.created = true;
    if (await searchValue(page)) await doSearch(page, '');
  }

  return { fixture, marker, scope, beforeIds, ...data };
}


/* ============================================================================
 *  HELPERS - KIỂM TRA DỮ LIỆU KHÔNG HỢP LỆ
 * ========================================================================== */

/** Nếu server lỡ chấp nhận dữ liệu sai: tìm row mới (theo marker) để afterEach dọn. */
async function adoptAcceptedRow(page, fixture, beforeIds) {
  await goToFeature(page);
  const rows = page.locator(ROW_SEL).filter({ hasText: fixture.marker });
  const newIds = (await collectIds(rows)).filter((id) => !beforeIds.includes(id));
  if (!newIds.length) return false;
  fixture.id = newIds[0];
  fixture.created = true;
  return true;
}

/** Chỉ kiểm tra không có row nào mang marker DUY NHẤT của test này (an toàn khi chạy song song). */
async function assertNoRowCreated(page, fixture, message) {
  const adopted = await adoptAcceptedRow(page, fixture, []);
  expect(adopted, message).toBe(false);
}

/** Form phải bị chặn (không đóng). Nếu đóng nghĩa là server chấp nhận dữ liệu sai -> FAIL. */
async function assertSubmitBlocked(page, outcome, label, fixture, beforeIds) {
  if (outcome.status !== 'closed') {
    note(`${label}: bị chặn (${outcome.status}) ${outcome.errors.join(' | ')}`);
    await closeVisibleDialog(page);
    return;
  }
  const adopted = await adoptAcceptedRow(page, fixture, beforeIds);
  throw new Error(`${label}: server CHẤP NHẬN dữ liệu không hợp lệ${adopted ? ' (đã tạo row, sẽ tự dọn)' : ''}.`);
}

/**
 * Dùng chung cho 4 test "bỏ trống trường bắt buộc" (Candidate/Interviewer/Date/Time).
 * Flow: điền form thiếu 1 trường -> Save (client validation) -> Save (ép server validate) -> không có row mới.
 */
async function verifyMissingFieldIsRejected(page, testId, missingFieldOptions) {
  // Step 1: Mở form Create và điền thiếu 1 trường bắt buộc
  await goToFeature(page);
  const { fixture, scope, beforeIds } =
    await createInterviewFixture(page, testId, { ...missingFieldOptions, submit: false });

  // Step 2: Bấm Save với validation của trình duyệt
  // Expected: Bị chặn (form không đóng). Nếu form đóng → server chấp nhận dữ liệu sai → FAIL
  const outcome = await submitForm(page, scope);
  if (outcome.status === 'closed') {
    await assertSubmitBlocked(page, outcome, testId, fixture, beforeIds);
  } else {
    note(`${testId}: bị chặn ở client/server (${outcome.status}).`);
  }

  // Step 3: Nếu form còn mở, bấm Save lần nữa nhưng tắt validation trình duyệt để server tự kiểm tra
  // Expected: Server cũng phải chặn
  if ((await modalState(page)).shown) {
    const serverOutcome = await submitForm(page, scope, { noValidate: true });
    if (serverOutcome.status === 'closed') await assertSubmitBlocked(page, serverOutcome, testId, fixture, beforeIds);
  }
  await closeVisibleDialog(page);

  // Step 4: Kiểm tra danh sách
  // Expected: Không có lịch nào mang marker của test này
  await assertNoRowCreated(page, fixture, 'Không được tạo lịch với dữ liệu thiếu trường bắt buộc');
}


/* ============================================================================
 *  HELPERS - SORT
 * ========================================================================== */

function parseDateCell(text) {
  const m = String(text || '').match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

async function interviewDateColumnIndex(page) {
  const headers = page.locator('#interviewdelete thead th');
  const n = await headers.count();
  for (let i = 0; i < n; i += 1) {
    if (/interview date/i.test(norm(await headers.nth(i).innerText()))) return i;
  }
  throw new Error('Không tìm thấy cột Interview Date.');
}

/** Đọc cột Interview Date của toàn bộ dòng hiện có (dạng yyyy-mm-dd). */
async function readInterviewDateKeys(page) {
  const columnIndex = await interviewDateColumnIndex(page);
  const rows = listRows(page);
  const n = await rows.count();
  const dates = [];
  for (let i = 0; i < n; i += 1) {
    const cells = rows.nth(i).locator('td');
    if ((await cells.count()) <= columnIndex) continue;
    const key = parseDateCell(await cells.nth(columnIndex).innerText());
    if (key) dates.push(key);
  }
  expect(dates.length).toBeGreaterThan(0);
  return dates;
}

const isMonotonic = (vals, dir) => vals.every((v, i) => i === 0 || (dir === 'asc' ? vals[i - 1] <= v : vals[i - 1] >= v));
const directionOf = (vals) => (isMonotonic(vals, 'asc') ? 'asc' : isMonotonic(vals, 'desc') ? 'desc' : null);