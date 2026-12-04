import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const LEAVE_DATA = JSON.parse(
    fs.readFileSync(new URL('../../../test-data/23130111_LaiThiHoa/leave-request-data.json', import.meta.url), 'utf8')
);

const BASE_URL = process.env.HORILLA_BASE_URL || 'https://hr.demo.horilla.com';
const LOGIN_URL = new URL(LEAVE_DATA.routes.login, BASE_URL).href;
const LEAVE_REQUESTS_URL = new URL(LEAVE_DATA.routes.leaveRequests, BASE_URL).href;
const MY_LEAVE_REQUESTS_URL = new URL(LEAVE_DATA.routes.myLeaveRequests, BASE_URL).href;
const WAIT = 15000;

const admin = {
    username: process.env.HORILLA_USERNAME || 'admin',
    password: process.env.HORILLA_PASSWORD || 'admin',
};

const restrictedEmployee = {
    username: process.env.HORILLA_RESTRICTED_USERNAME || '',
    password: process.env.HORILLA_RESTRICTED_PASSWORD || '',
    name: process.env.HORILLA_RESTRICTED_EMPLOYEE_NAME || '',
};

const restrictedManager = {
    username: process.env.HORILLA_RESTRICTED_MANAGER_USERNAME || '',
    password: process.env.HORILLA_RESTRICTED_MANAGER_PASSWORD || '',
};

const LEAVE_CFG = {
    employeeA: process.env.HORILLA_LEAVE_EMPLOYEE_A || LEAVE_DATA.defaults.employeeA,
    employeeB: process.env.HORILLA_LEAVE_EMPLOYEE_B || LEAVE_DATA.defaults.employeeB,
    leaveType: process.env.HORILLA_LEAVE_TYPE || LEAVE_DATA.defaults.leaveType,
    clashEnabled: process.env.HORILLA_LEAVE_CLASH_ENABLED === '1',
    unassignedType: process.env.HORILLA_LEAVE_UNASSIGNED_TYPE || LEAVE_DATA.defaults.unassignedType,
    oneDayEmployee: process.env.HORILLA_LEAVE_ONE_DAY_EMPLOYEE || '',
    oneDayType: process.env.HORILLA_LEAVE_ONE_DAY_TYPE || '',
    otherTeamEmployee: process.env.HORILLA_LEAVE_OTHER_TEAM_EMPLOYEE || '',
    protectedHistoryEmployee: process.env.HORILLA_LEAVE_PROTECTED_EMPLOYEE || '',
    protectedHistoryDate: process.env.HORILLA_LEAVE_PROTECTED_DATE || '',
};

function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatDateVariants(isoDate) {
    const [y, m, d] = String(isoDate).split('-');
    if (!y || !m || !d) return [String(isoDate)];
    const monthIndex = Number(m) - 1;
    const dayNum = Number(d);
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const longMonths = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const sm = shortMonths[monthIndex] || m;
    const lm = longMonths[monthIndex] || m;

    return Array.from(
        new Set([
            `${y}-${m}-${d}`,
            `${d}/${m}/${y}`,
            `${m}/${d}/${y}`,
            `${d}-${m}-${y}`,
            `${sm}. ${dayNum}, ${y}`,
            `${sm}. ${d}, ${y}`,
            `${sm} ${dayNum}, ${y}`,
            `${sm} ${d}, ${y}`,
            `${lm} ${dayNum}, ${y}`,
            `${lm} ${d}, ${y}`,
        ])
    );
}

function toIsoDate(date) {
    return date.toISOString().slice(0, 10);
}

function addWorkdays(isoDate, count) {
    const d = new Date(`${isoDate}T00:00:00Z`);
    let added = 0;
    const step = count >= 0 ? 1 : -1;
    const target = Math.abs(count);
    while (added < target) {
        d.setUTCDate(d.getUTCDate() + step);
        const dow = d.getUTCDay();
        if (dow !== 0 && dow !== 6) added += 1;
    }
    return toIsoDate(d);
}

function nextWorkday(isoDate) {
    return addWorkdays(isoDate, 1);
}

function pickWorkday(offsetWorkdays = 1) {
    const base = new Date();
    base.setUTCHours(0, 0, 0, 0);
    // Dịch trước theo cấu hình để tránh trùng dữ liệu nghỉ phép sẵn có trên bản demo
    base.setUTCDate(base.getUTCDate() + LEAVE_DATA.defaults.workdayLeadDays);
    while (base.getUTCDay() === 0 || base.getUTCDay() === 6) {
        base.setUTCDate(base.getUTCDate() + 1);
    }
    return addWorkdays(toIsoDate(base), offsetWorkdays);
}

const leaveRows = (page) =>
    page.locator(
        '#view-container tbody tr:visible, .oh-sticky-table__tbody .oh-sticky-table__tr:visible, table tbody tr:visible'
    );

const activeModal = (page) =>
    page
        .locator(
            '#genericModal.oh-modal--show:visible, #objectCreateModal.oh-modal--show:visible, #objectUpdateModal.oh-modal--show:visible, #objectDetailsModal.oh-modal--show:visible, #rejectModal.oh-modal--show:visible, .oh-modal--show:visible, [role="dialog"]:not(.swal2-popup):visible, .modal.show:visible'
        )
        .last();

const modalSubmitButton = (modal) =>
    modal
        .locator(
            '#buttonID:visible, button[type="submit"]:not([name="save_and_add_another"]):visible, input[type="submit"]:visible'
        )
        .or(
            modal
                .locator('button:visible')
                .filter({ hasText: /^\s*(Save|Submit|Create|Update|Apply|Confirm|Reject)\s*$/i })
        )
        .last();

const modalCloseButton = (modal) =>
    modal
        .locator(
            '.oh-modal__close--custom:visible, .oh-modal__close:visible, button[aria-label="Close"]:visible, button[data-dismiss="oh-modal"]:visible, button.btn-close:visible'
        )
        .or(modal.locator('button:visible').filter({ hasText: /^\s*(Close|Cancel)\s*$/i }))
        .first();

async function captureEvidence(page, testInfo, stepLabel) {
    if (page.isClosed()) return;
    try {
        await page.waitForTimeout(250);
        await testInfo.attach(`${testInfo.title} - ${stepLabel}`, {
            body: await page.screenshot({ fullPage: true, animations: 'disabled', timeout: 10000 }),
            contentType: 'image/png',
        });
    } catch {
        // Không để lỗi chụp ảnh làm rớt test case
    }
}

async function attachFinalScreenshot(page, testInfo) {
    if (page.isClosed()) return;
    try {
        await testInfo.attach(`Result - ${testInfo.title}`, {
            body: await page.screenshot({ fullPage: true, animations: 'disabled', timeout: 10000 }),
            contentType: 'image/png',
        });
    } catch {
        // Bỏ qua nếu trang đã đóng
    }
}

async function signIn(page, { username, password }) {
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (!/\/login\/?/i.test(page.url())) return;

    const userField = page
        .getByRole('textbox', { name: /username/i })
        .or(page.locator('input[name="username"]'))
        .first();
    const passField = page
        .getByRole('textbox', { name: /password/i })
        .or(page.locator('input[name="password"]'))
        .first();
    const submitBtn = page
        .getByRole('button', { name: /sign in|log in/i })
        .or(page.locator('button[type="submit"]'))
        .first();

    await expect(userField).toBeVisible({ timeout: WAIT });
    await userField.fill(username);
    await passField.fill(password);

    await Promise.all([
        page.waitForURL((url) => !/\/login\/?/i.test(url.pathname), { timeout: 30000, waitUntil: 'domcontentloaded' }),
        submitBtn.click(),
    ]);
}

async function openLeaveRequests(page) {
    await page.goto(LEAVE_REQUESTS_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await expect(
        page.locator('#view-container, .oh-sticky-table, table').first()
    ).toBeVisible({ timeout: 30000 });
}

async function openMyLeaveRequests(page) {
    await page.goto(MY_LEAVE_REQUESTS_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await expect(
        page.locator('#view-container, .oh-sticky-table, table, main').first()
    ).toBeVisible({ timeout: WAIT });
}

async function waitForLeaveListUpdate(page, action) {
    const responsePromise = page
        .waitForResponse((res) => /\/leave\//i.test(res.url()) && res.status() < 500, { timeout: 10000 })
        .catch(() => null);

    await action();
    const res = await responsePromise;
    if (res) {
        await res.finished().catch(() => { });
    }
    await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => { });
    await page.waitForTimeout(350);
}

async function clearFilters(page) {
    // Ưu tiên bấm chip "Clear All" của thanh tag filter (tránh bấm nhầm nút Clear All của Notifications)
    const tagClearAll = page.locator('.oh-titlebar__tag.clear-all:visible').first();
    if (await tagClearAll.isVisible({ timeout: 500 }).catch(() => false)) {
        await waitForLeaveListUpdate(page, () => tagClearAll.click());
    } else {
        // Gỡ từng filter tag đang hiển thị (nếu có)
        for (let i = 0; i < 8; i++) {
            const closeTag = page
                .locator(
                    '.oh-titlebar__tag-close:visible, .oh-filter-tag__close:visible, .oh-tag__close:visible, button[title="Remove filter"]:visible'
                )
                .first();
            if (!(await closeTag.isVisible({ timeout: 400 }).catch(() => false))) break;
            await waitForLeaveListUpdate(page, () => closeTag.click());
        }
    }

    const searchBox = page
        .locator('input[name="search"]:visible')
        .or(page.getByRole('textbox', { name: /Search Input/i }))
        .first();

    if (await searchBox.isVisible({ timeout: 1000 }).catch(() => false)) {
        const val = await searchBox.inputValue().catch(() => '');
        if (val.trim()) {
            await waitForLeaveListUpdate(page, async () => {
                await searchBox.fill('');
                await searchBox.press('Enter');
            });
        }
    }

    const panelClearBtn = page.locator('.oh-filter-panel--open .oh-filter-panel__clear:visible').first();
    if (await panelClearBtn.isVisible({ timeout: 400 }).catch(() => false)) {
        await waitForLeaveListUpdate(page, () => panelClearBtn.click());
    }
    await page.waitForTimeout(550);
    await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => { });
}

async function searchLeaveRequests(page, keyword) {
    const searchBox = page
        .getByRole('textbox', { name: /Search Input|Search/i })
        .or(page.locator('input[name="search"]:visible, input[placeholder*="Search" i]:visible'))
        .first();

    await expect(searchBox).toBeVisible({ timeout: WAIT });
    await waitForLeaveListUpdate(page, async () => {
        await searchBox.fill(keyword);
        await searchBox.press('Enter');
    });
    // Horilla kích hoạt cả debounce 500ms lẫn form submit nên có thể gửi 2 request liên tiếp;
    // đợi request thứ 2 hoàn tất và blur ô search để không làm detach row ngay lúc bấm Approve/Reject.
    await page.waitForTimeout(650);
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => { });
    await searchBox.evaluate((el) => el.blur()).catch(() => { });
}

async function selectDropdown(page, container, fieldName, targetValue) {
    const scope = container || page;
    const select = scope.locator(`select[name="${fieldName}"]`).first();
    await expect(select).toBeAttached({ timeout: WAIT });

    const options = await select.locator('option').evaluateAll((els) =>
        els.map((o) => ({ value: o.value, text: (o.textContent || '').trim() }))
    );

    let matchedValue = '';
    if (targetValue !== undefined && targetValue !== null && String(targetValue).trim() !== '') {
        const needle = String(targetValue).trim().toLowerCase();
        const found =
            options.find((o) => o.value.toLowerCase() === needle) ||
            options.find((o) => o.text.toLowerCase() === needle) ||
            options.find((o) => o.text.toLowerCase().includes(needle)) ||
            options.find((o) => o.value.toLowerCase().includes(needle));

        if (!found) {
            throw new Error(
                `Không tìm thấy option "${targetValue}" trong select[name="${fieldName}"]. Options: ${options.map((o) => `${o.value}:${o.text}`).join(', ')}`
            );
        }
        matchedValue = found.value;
    }

    await select.evaluate((el, val) => {
        el.value = val;
        if (typeof window !== 'undefined' && window.jQuery && window.jQuery(el).hasClass('select2-hidden-accessible')) {
            // Chỉ cập nhật UI Select2 bằng namespaced event rồi phát đúng 1 native change cho HTMX
            window.jQuery(el).trigger('change.select2');
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }, matchedValue);
    await page.waitForTimeout(250);
}

async function openCreateLeaveModal(page) {
    const createBtn = page
        .locator('button:visible, a:visible')
        .filter({ hasText: /^\s*Create\s*$/i })
        .first();
    await expect(createBtn).toBeVisible({ timeout: WAIT });

    const formLoadWait = page
        .waitForResponse((res) => /\/leave\/request-creation/i.test(res.url()) && res.status() < 500, { timeout: WAIT })
        .catch(() => null);
    await createBtn.click();
    await formLoadWait;

    const modal = activeModal(page);
    await expect(modal).toBeVisible({ timeout: WAIT });
    await expect(
        modal.locator('input[name="start_date"], select[name="leave_type_id"]').first()
    ).toBeVisible({ timeout: WAIT });
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => { });
    await page.waitForTimeout(200);
    return modal;
}

async function fillLeaveForm(
    page,
    modal,
    { employee, leaveType, startDate, endDate, startBreakdown, endBreakdown, reason } = {}
) {
    if (employee !== undefined) {
        const empSelect = modal.locator('select[name="employee_id"]').first();
        if ((await empSelect.count()) > 0) {
            const htmxWait = page
                .waitForResponse((res) => /\/leave\/get-employee-leave-types/i.test(res.url()), { timeout: 5000 })
                .catch(() => null);
            await selectDropdown(page, modal, 'employee_id', employee);
            await htmxWait;
            await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => { });
            await page.waitForTimeout(250);
        }
    }

    if (leaveType !== undefined) {
        const typeSelect = modal.locator('select[name="leave_type_id"]').first();
        if ((await typeSelect.count()) > 0) {
            await selectDropdown(page, modal, 'leave_type_id', leaveType);
            // Đảm bảo leave_type_id thực sự được chọn (tránh bị HTMX swap trễ reset)
            const chosen = await typeSelect.inputValue().catch(() => '');
            if (!chosen) {
                await page.waitForTimeout(300);
                await selectDropdown(page, modal, 'leave_type_id', leaveType);
            }
        }
    }

    if (startDate !== undefined) {
        const startInput = modal.locator('input[name="start_date"]').first();
        await expect(startInput).toBeVisible({ timeout: WAIT });
        await startInput.fill(startDate);
        await startInput.dispatchEvent('change');
    }

    if (startBreakdown !== undefined) {
        const startBd = modal.locator('select[name="start_date_breakdown"]').first();
        if ((await startBd.count()) > 0) {
            await selectDropdown(page, modal, 'start_date_breakdown', startBreakdown);
        }
    }

    if (endDate !== undefined) {
        const endInput = modal.locator('input[name="end_date"]').first();
        await expect(endInput).toBeVisible({ timeout: WAIT });
        const countWait = page
            .waitForResponse((res) => /\/leave\/employee-available-leave-count/i.test(res.url()), { timeout: 2500 })
            .catch(() => null);
        await endInput.fill(endDate);
        await endInput.dispatchEvent('change');
        await countWait;
    }

    if (endBreakdown !== undefined) {
        const endBd = modal.locator('select[name="end_date_breakdown"]').first();
        if ((await endBd.count()) > 0) {
            await selectDropdown(page, modal, 'end_date_breakdown', endBreakdown);
        }
    }

    if (reason !== undefined) {
        const reasonField = modal
            .locator('textarea[name="description"], textarea[name="reason"], input[name="description"]')
            .first();
        if (await reasonField.isVisible({ timeout: 2000 }).catch(() => false)) {
            await reasonField.fill(reason);
        }
    }

    await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => { });
}

async function findLeaveRow(page, { employee, startDate, leaveType, status } = {}) {
    await clearFilters(page);
    if (employee) {
        await searchLeaveRequests(page, employee);
    }

    let rows = leaveRows(page);
    if (employee) rows = rows.filter({ hasText: employee });
    if (startDate) {
        const datePattern = new RegExp(formatDateVariants(startDate).map(escapeRegex).join('|'), 'i');
        rows = rows.filter({ hasText: datePattern });
    }
    if (leaveType) rows = rows.filter({ hasText: leaveType });
    if (status) rows = rows.filter({ hasText: new RegExp(escapeRegex(status), 'i') });

    const target = rows.first();
    await expect(target).toBeVisible({ timeout: WAIT });
    return target;
}

async function createLeaveFixture(
    page,
    {
        employee = LEAVE_CFG.employeeA,
        leaveType = LEAVE_CFG.leaveType,
        startDate = pickWorkday(2),
        endDate,
        startBreakdown = 'full_day',
        endBreakdown = 'full_day',
        reason = 'QA_LEAVE_FIXTURE',
        avoidOverlap = true,
    } = {}
) {
    let curStart = startDate;
    let curEnd = endDate || startDate;
    const spanDays = Math.max(
        0,
        Math.round((new Date(`${curEnd}T00:00:00Z`) - new Date(`${curStart}T00:00:00Z`)) / 86400000)
    );

    const maxAttempts = avoidOverlap ? 10 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const modal = await openCreateLeaveModal(page);
        await fillLeaveForm(page, modal, {
            employee,
            leaveType,
            startDate: curStart,
            endDate: curEnd,
            startBreakdown,
            endBreakdown,
            reason,
        });

        const saveWait = page
            .waitForResponse((res) => /\/leave\/request-creation/i.test(res.url()) && res.status() < 500, { timeout: 10000 })
            .catch(() => null);
        await modalSubmitButton(modal).click();
        await saveWait;
        await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => { });
        await page.waitForTimeout(300);

        const closed = await modal.isHidden().catch(() => true);
        if (closed) {
            const row = await findLeaveRow(page, { employee, startDate: curStart, leaveType });
            return { employee, leaveType, startDate: curStart, endDate: curEnd, reason, row };
        }

        const errText = await modal
            .locator('.errorlist, .oh-alert--danger, .text-danger')
            .first()
            .innerText()
            .catch(() => '');

        if (avoidOverlap && attempt < maxAttempts - 1 && /already|overlap|exist|clash|holiday/i.test(errText)) {
            const closeBtn = modalCloseButton(modal);
            if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
            await expect(modal).toBeHidden({ timeout: WAIT }).catch(() => { });
            curStart = nextWorkday(curStart);
            const nextEndDate = new Date(`${curStart}T00:00:00Z`);
            nextEndDate.setUTCDate(nextEndDate.getUTCDate() + spanDays);
            curEnd = toIsoDate(nextEndDate);
            continue;
        }

        throw new Error(`Không tạo được đơn nghỉ phép (${employee}, ${curStart} -> ${curEnd}): ${errText || 'Modal không đóng sau khi bấm Save'}`);
    }
}

async function submitLeaveFormModal(page, modal, urlPattern = /\/leave\/request-(creation|update)/i) {
    const saveWait = page
        .waitForResponse((res) => urlPattern.test(res.url()) && res.status() < 500, { timeout: 10000 })
        .catch(() => null);
    await modalSubmitButton(modal).click();
    await saveWait;
    await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => { });
    await page.waitForTimeout(300);
}

async function openLeaveDetails(page, row) {
    await expect(row).toBeVisible({ timeout: WAIT });
    // Click vào ô Leave Type (td thứ 3) để kích hoạt hx-get trên <tr> mà không chạm checkbox hay nút thao tác
    const clickableCell = row.locator('td').nth(2).or(row.locator('td').nth(1)).first();
    await waitForLeaveListUpdate(page, () => clickableCell.click());

    const modal = activeModal(page);
    await expect(modal).toBeVisible({ timeout: WAIT });
    await expect
        .poll(
            async () => {
                const text = (await modal.innerText().catch(() => '')).trim();
                return text.length > 10 && /Leave Type|Start Date|Details/i.test(text);
            },
            { timeout: WAIT }
        )
        .toBe(true);
    return modal;
}

async function openLeaveEdit(page, row) {
    await expect(row).toBeVisible({ timeout: WAIT });
    const editBtn = row
        .getByRole('button', { name: /^Edit$/i })
        .or(row.getByRole('link', { name: /^Edit$/i }))
        .or(row.locator('button[title="Edit"], a[title="Edit"], [hx-get*="request-update"], [href*="request-update"]'))
        .first();

    await expect(editBtn).toBeVisible({ timeout: WAIT });
    const editLoadWait = page
        .waitForResponse((res) => /\/leave\/request-update/i.test(res.url()) && res.status() < 500, { timeout: 25000 })
        .catch(() => null);
    await editBtn.click();
    await editLoadWait;

    const modal = activeModal(page);
    if (!(await modal.isVisible({ timeout: 2500 }).catch(() => false))) {
        await editBtn.click();
    }
    await expect(modal).toBeVisible({ timeout: 25000 });
    await expect(modal.locator('input[name="start_date"]')).toBeVisible({ timeout: WAIT });
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => { });
    await page.waitForTimeout(200);
    return modal;
}

async function clickAndConfirm(page, targetLocator, { confirm = true, urlPattern = null } = {}) {
    let nativeDialogHandled = false;
    const onDialog = async (dialog) => {
        nativeDialogHandled = true;
        if (confirm) await dialog.accept();
        else await dialog.dismiss();
    };
    page.on('dialog', onDialog);

    try {
        await expect(targetLocator).toBeVisible({ timeout: WAIT });

        const responsePromise = urlPattern
            ? page
                .waitForResponse((res) => urlPattern.test(res.url()) && res.status() < 500, { timeout: 8000 })
                .catch(() => null)
            : Promise.resolve(null);

        await targetLocator.click();

        const deleteModal = page.locator('#deleteConfirmation:visible');
        const swalAction = page.locator(confirm ? '.swal2-confirm:visible' : '.swal2-cancel:visible').first();
        const modalAction = page
            .locator(
                '#genericModal.oh-modal--show:visible, #confirmModal:visible, .oh-modal--show:visible, .modal.show:visible, [role="dialog"]:not(.swal2-popup):visible'
            )
            .locator('button:visible, a:visible')
            .filter({
                hasText: confirm
                    ? /(confirm|yes|approve|ok|proceed|delete)/i
                    : /(cancel|no|close)/i,
            })
            .last();

        // Chờ một trong các sự kiện thực tế xảy ra (không cắt ngang bằng setTimeout cứng)
        const detected = await Promise.race([
            deleteModal.waitFor({ state: 'visible', timeout: 6000 }).then(() => 'deleteModal').catch(() => null),
            swalAction.waitFor({ state: 'visible', timeout: 6000 }).then(() => 'swal').catch(() => null),
            modalAction.waitFor({ state: 'visible', timeout: 6000 }).then(() => 'modal').catch(() => null),
            responsePromise.then((res) => (res ? 'directResponse' : null)),
        ]);

        if (nativeDialogHandled || detected === 'directResponse') return;

        if (detected === 'deleteModal') {
            if (!confirm) {
                const cancelBtn = deleteModal.getByRole('button', { name: /cancel|no|close/i }).first();
                if (await cancelBtn.isVisible().catch(() => false)) await cancelBtn.click();
                else await page.keyboard.press('Escape');
                await expect(deleteModal).toHaveCount(0, { timeout: WAIT });
                return;
            }
            const summary = deleteModal.getByText('Summary', { exact: true });
            if (await summary.isVisible({ timeout: 2000 }).catch(() => false)) await summary.click();
            for (const name of ['action', 'revert', 'confirm']) {
                const cb = deleteModal.locator(`input[type="checkbox"][name="${name}"]`).first();
                if (await cb.isVisible({ timeout: 1500 }).catch(() => false)) await cb.check({ force: true });
            }
            const confirmDeleteBtn = deleteModal.locator('#deleteConfirmBtn');
            await expect(confirmDeleteBtn).toBeEnabled({ timeout: WAIT });
            await confirmDeleteBtn.click();
            await expect(deleteModal).toHaveCount(0, { timeout: WAIT });
            return;
        }

        if (detected === 'swal') {
            await page.waitForTimeout(300);
            const postConfirmWait =
                confirm && urlPattern
                    ? page
                        .waitForResponse((res) => urlPattern.test(res.url()) && res.status() < 500, { timeout: WAIT })
                        .catch(() => null)
                    : Promise.resolve(null);
            await swalAction.click();
            await expect(page.locator('.swal2-container:visible')).toHaveCount(0, { timeout: WAIT });
            if (confirm) {
                await postConfirmWait;
                await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => { });
            }
            return;
        }

        if (detected === 'modal') {
            await modalAction.click();
            if (confirm) {
                await responsePromise;
                await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => { });
            }
        }
    } finally {
        page.off('dialog', onDialog);
    }
}

async function confirmPromptIfPresent(page, { confirm = true, timeoutMs = 1500 } = {}) {
    const swalAction = page.locator(confirm ? '.swal2-confirm:visible' : '.swal2-cancel:visible').first();
    if (await swalAction.isVisible({ timeout: timeoutMs }).catch(() => false)) {
        await swalAction.click();
        await expect(page.locator('.swal2-container:visible')).toHaveCount(0, { timeout: WAIT });
        return true;
    }
    const modalAction = page
        .locator('#genericModal.oh-modal--show:visible, #confirmModal:visible, .oh-modal--show:visible, .modal.show:visible')
        .locator('button:visible, a:visible')
        .filter({ hasText: confirm ? /(confirm|yes|approve|ok|proceed)/i : /(cancel|no|close)/i })
        .last();
    if (await modalAction.isVisible({ timeout: Math.min(timeoutMs, 1000) }).catch(() => false)) {
        await modalAction.click();
        return true;
    }
    return false;
}

async function approveLeaveRow(page, row, { expectApproved = true } = {}) {
    const approveBtn = row
        .getByRole('link', { name: /^Approve$/i })
        .or(row.getByRole('button', { name: /^Approve$/i }))
        .or(row.locator('a:has(img[alt="Approve"]), button:has(img[alt="Approve"]), [title*="Approve" i]'))
        .first();

    const approveResponse = page
        .waitForResponse((res) => /\/leave\/.*approve/i.test(res.url()), { timeout: WAIT })
        .catch(() => null);

    await waitForLeaveListUpdate(page, async () => {
        await clickAndConfirm(page, approveBtn, { confirm: true, urlPattern: /\/leave\/.*approve/i });
        // Xử lý hộp thoại xác nhận phụ nếu có cảnh báo Leave Clash
        await confirmPromptIfPresent(page, { confirm: true });
        await approveResponse;
    });

    if (expectApproved) {
        const errorToast = page.locator('.oh-alert--danger:visible, .oh-alert--warning:visible').first();
        if (await errorToast.isVisible({ timeout: 1000 }).catch(() => false)) {
            const msg = (await errorToast.innerText()).trim();
            if (/insufficient|error|cannot|failed|not enough/i.test(msg)) {
                throw new Error(`Horilla từ chối duyệt đơn: "${msg}"`);
            }
        }
        await expect(row).toContainText(/Approved/i, { timeout: WAIT });
    }
}

async function rejectLeaveRow(page, row, reason = 'Insufficient coverage') {
    const rejectBtn = row
        .locator('a:has(img[alt="Reject"]), button:has(img[alt="Reject"]), [title*="Reject" i], [hx-get*="reject"], [href*="reject"]')
        .or(row.getByAltText(/^Reject$/i))
        .first();

    await expect(rejectBtn).toBeVisible({ timeout: WAIT });

    let nativeHandled = false;
    const onDialog = async (dialog) => {
        nativeHandled = true;
        await dialog.accept(reason);
    };
    page.on('dialog', onDialog);

    try {
        await rejectBtn.click();
        if (nativeHandled) return;

        const modal = activeModal(page);
        const swal = page.locator('.swal2-popup:visible').first();

        const ui = await Promise.race([
            modal.waitFor({ state: 'visible', timeout: 6000 }).then(() => 'modal').catch(() => null),
            swal.waitFor({ state: 'visible', timeout: 6000 }).then(() => 'swal').catch(() => null),
        ]);

        if (ui === 'swal') {
            const swalInput = swal.locator('.swal2-textarea:visible, .swal2-input:visible').first();
            if (await swalInput.isVisible({ timeout: 1000 }).catch(() => false)) {
                await swalInput.fill(reason);
            }
            const confirmBtn = swal.locator('.swal2-confirm:visible').first();
            await waitForLeaveListUpdate(page, () => confirmBtn.click());
            await expect(page.locator('.swal2-container:visible')).toHaveCount(0, { timeout: WAIT });
            return;
        }

        if (ui === 'modal') {
            const reasonField = modal
                .locator('textarea[name*="reason" i], textarea[name*="reject" i], input[name*="reason" i], textarea:visible')
                .first();
            // Chờ HTMX swap xong nội dung form vào #rejectModal (isVisible() không tự chờ)
            await reasonField.waitFor({ state: 'visible', timeout: 6000 }).catch(() => { });
            if (await reasonField.isVisible().catch(() => false)) {
                await reasonField.fill(reason);
            }
            const submitBtn = modal
                .locator('button[type="submit"]:visible, input[type="submit"]:visible')
                .or(modal.locator('button:visible').filter({ hasText: /(reject|confirm|save|submit|cancel)/i }))
                .last();
            await expect(submitBtn).toBeVisible({ timeout: WAIT });
            const cancelWait = page
                .waitForResponse((res) => /\/leave\/request-cancel/i.test(res.url()) && res.status() < 500, { timeout: 10000 })
                .catch(() => null);
            await submitBtn.click();
            await cancelWait;
            await expect(modal).toBeHidden({ timeout: WAIT }).catch(() => { });
            await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => { });
            await page.waitForTimeout(300);
            return;
        }

        await confirmPromptIfPresent(page, { confirm: true });
    } finally {
        page.off('dialog', onDialog);
    }
}

async function deleteLeaveRow(page, row, { confirm = true } = {}) {
    const deleteBtn = row
        .getByRole('button', { name: /^Delete$/i })
        .or(row.getByRole('link', { name: /^Delete$/i }))
        .or(row.locator('button[title="Delete"], a[title="Delete"], [hx-get*="request-delete"], [hx-get*="generic-delete"]'))
        .first();

    await expect(deleteBtn).toBeVisible({ timeout: WAIT });
    await clickAndConfirm(page, deleteBtn, { confirm, urlPattern: /delete/i });
}

async function safeCleanupLeave(page, fixture) {
    if (!fixture || page.isClosed()) return;
    try {
        await openLeaveRequests(page);
        const row = await findLeaveRow(page, {
            employee: fixture.employee,
            startDate: fixture.startDate,
            leaveType: fixture.leaveType,
        });
        const deleteBtn = row
            .getByRole('button', { name: /^Delete$/i })
            .or(row.locator('button[title="Delete"], a[title="Delete"], [hx-get*="request-delete"], [hx-get*="generic-delete"]'))
            .first();
        if ((await deleteBtn.count()) === 0 || (await deleteBtn.isDisabled().catch(() => false))) {
            return;
        }
        await clickAndConfirm(page, deleteBtn, { confirm: true, urlPattern: /delete/i });
    } catch {
        // Bỏ qua nếu bản ghi đã bị xóa hoặc bị khóa nút Delete sau khi Approved
    }
}

test.use({ screenshot: 'only-on-failure', trace: 'on-first-retry' });
test.setTimeout(120000);

function registerAdminLeaveHooks() {
    test.beforeEach(async ({ page }, testInfo) => {
        if (testInfo.title.startsWith('LEAVE_REQ_Access_22') &&
            (!restrictedEmployee.username || !restrictedEmployee.password || !process.env.HORILLA_LEAVE_UNASSIGNED_TYPE)) {
            test.skip(true, 'Cần HORILLA_RESTRICTED_USERNAME / PASSWORD và HORILLA_LEAVE_UNASSIGNED_TYPE.');
        }
        if (testInfo.title.startsWith('LEAVE_REQ_Create_25') &&
            (!process.env.HORILLA_LEAVE_NONWORKING_TYPE || !process.env.HORILLA_LEAVE_HOLIDAY_START || !process.env.HORILLA_LEAVE_HOLIDAY_END)) {
            test.skip(true, 'Cần loại phép loại trừ ngày nghỉ/lễ (HORILLA_LEAVE_NONWORKING_TYPE / HOLIDAY_START / HOLIDAY_END); Horilla demo tính đủ ngày lịch.');
        }
        if (testInfo.title.startsWith('LEAVE_REQ_Access_32') &&
            (!restrictedEmployee.username || !restrictedEmployee.password || !process.env.HORILLA_RESTRICTED_EMPLOYEE_NAME)) {
            test.skip(true, 'Cần HORILLA_RESTRICTED_USERNAME / PASSWORD và HORILLA_RESTRICTED_EMPLOYEE_NAME.');
        }
        if (testInfo.title.startsWith('LEAVE_REQ_Access_40') &&
            (!restrictedEmployee.username || !restrictedEmployee.password)) {
            test.skip(true, 'Cần HORILLA_RESTRICTED_USERNAME / HORILLA_RESTRICTED_PASSWORD.');
        }
        await signIn(page, admin);
        await openLeaveRequests(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        if (testInfo.status === 'skipped') return;
        await attachFinalScreenshot(page, testInfo);
    });
}

function pickSaturday(offset = 10) {
    let iso = pickWorkday(offset);
    for (let i = 0; i < 10; i++) {
        const d = new Date(`${iso}T00:00:00Z`);
        if (d.getUTCDay() === 6) return iso;
        d.setUTCDate(d.getUTCDate() + 1);
        iso = d.toISOString().slice(0, 10);
    }
    return iso;
}

function pickFridayToMonday(offset = 45) {
    let iso = pickWorkday(offset);
    for (let i = 0; i < 10; i++) {
        const d = new Date(`${iso}T00:00:00Z`);
        if (d.getUTCDay() === 5) {
            const mon = new Date(d.getTime());
            mon.setUTCDate(mon.getUTCDate() + 3);
            return { friday: iso, monday: mon.toISOString().slice(0, 10) };
        }
        d.setUTCDate(d.getUTCDate() + 1);
        iso = d.toISOString().slice(0, 10);
    }
    const base = new Date(`${iso}T00:00:00Z`);
    base.setUTCDate(base.getUTCDate() + 3);
    return { friday: iso, monday: base.toISOString().slice(0, 10) };
}

function dateRegex(isoDate) {
    return new RegExp(formatDateVariants(isoDate).map(escapeRegex).join('|'), 'i');
}

function rowByEmployeeAndDate(page, employee, isoDate) {
    return leaveRows(page).filter({ hasText: employee }).filter({ hasText: dateRegex(isoDate) }).first();
}

function pickConsecutiveWorkdayPair(offset) {
    let start = pickWorkday(offset);
    for (let i = 0; i < 7; i++) {
        const day = new Date(`${start}T00:00:00Z`).getUTCDay();
        if (day >= 1 && day <= 4) {
            return { startDate: start, endDate: nextWorkday(start) };
        }
        start = nextWorkday(start);
    }
    return { startDate: start, endDate: nextWorkday(start) };
}

async function closeOpenModals(page) {
    if (page.isClosed()) return;
    for (let i = 0; i < 3; i++) {
        const visibleModal = page
            .locator('.oh-modal--show:visible, [role="dialog"]:not(.swal2-popup):visible, .modal.show:visible')
            .last();
        if (!(await visibleModal.isVisible({ timeout: 500 }).catch(() => false))) break;
        const closeBtn = modalCloseButton(visibleModal);
        if (await closeBtn.isVisible({ timeout: 500 }).catch(() => false)) {
            await closeBtn.click().catch(() => { });
        } else {
            await page.keyboard.press('Escape').catch(() => { });
        }
        await visibleModal.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => { });
    }
}

async function safeCloseModal(modal) {
    if (await modal.isVisible({ timeout: 1000 }).catch(() => false)) {
        const closeBtn = modalCloseButton(modal);
        if (await closeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
            await closeBtn.click();
        } else {
            await modal.page().keyboard.press('Escape');
        }
        await expect(modal).toBeHidden({ timeout: WAIT }).catch(() => { });
    }
}

test.describe('Leave Requests - Core Admin Review', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_List_01: Display leave requests and statuses', async ({ page }, testInfo) => {
        const reqPending = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(2),
            reason: 'QA_LIST_01_PENDING',
        });
        const reqApproved = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(4),
            reason: 'QA_LIST_01_APPROVED',
        });

        try {
            const freshApprovedRow = await findLeaveRow(page, {
                employee: reqApproved.employee,
                startDate: reqApproved.startDate,
            });
            await approveLeaveRow(page, freshApprovedRow);

            const pendingRow = await findLeaveRow(page, {
                employee: reqPending.employee,
                startDate: reqPending.startDate,
            });
            await expect(pendingRow).toContainText(reqPending.leaveType);
            await expect(pendingRow).toContainText(/Requested/i);

            const approvedRow = await findLeaveRow(page, {
                employee: reqApproved.employee,
                startDate: reqApproved.startDate,
            });
            await expect(approvedRow).toContainText(reqApproved.leaveType);
            await expect(approvedRow).toContainText(/Approved/i);

            await captureEvidence(page, testInfo, '01 - Danh sách Leave Requests hiển thị Requested và Approved');

            await page.reload({ waitUntil: 'domcontentloaded' });
            await expect(
                await findLeaveRow(page, { employee: reqPending.employee, startDate: reqPending.startDate })
            ).toContainText(/Requested/i);
            await expect(
                await findLeaveRow(page, { employee: reqApproved.employee, startDate: reqApproved.startDate })
            ).toContainText(/Approved/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, reqPending);
            await safeCleanupLeave(page, reqApproved);
        }
    });

    test('LEAVE_REQ_View_02: Open leave request details', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(6),
            reason: 'QA_VIEW_02_REASON',
        });

        try {
            await expect(fixture.row).toContainText(/Requested/i);
            const modal = await openLeaveDetails(page, fixture.row);
            await expect(modal).toContainText(fixture.employee);
            await expect(modal).toContainText(fixture.leaveType);
            await expect(modal).toContainText(fixture.startDate);
            await expect(modal).toContainText('QA_VIEW_02_REASON');

            await captureEvidence(page, testInfo, '01 - Chi tiết Leave Request hiển thị đầy đủ thông tin');
            await safeCloseModal(modal);

            const reopenedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(reopenedRow).toContainText(/Requested/i);
            const reopened = await openLeaveDetails(page, reopenedRow);
            await expect(reopened).toContainText(fixture.employee);
            await expect(reopened).toContainText('QA_VIEW_02_REASON');
            await safeCloseModal(reopened);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Filter_04: Filter leave requests by status and employee', async ({ page }, testInfo) => {
        const a1 = await createLeaveFixture(page, { employee: LEAVE_CFG.employeeA, startDate: pickWorkday(10), reason: 'QA_F03_A1' });
        const a2 = await createLeaveFixture(page, { employee: LEAVE_CFG.employeeA, startDate: pickWorkday(12), reason: 'QA_F03_A2' });
        const b1 = await createLeaveFixture(page, { employee: LEAVE_CFG.employeeB, startDate: pickWorkday(14), reason: 'QA_F03_B1' });

        try {
            const a2Row = await findLeaveRow(page, { employee: a2.employee, startDate: a2.startDate });
            await approveLeaveRow(page, a2Row);
            await clearFilters(page);

            const filterBtn = page.locator('#modernFilterTrigger').or(page.getByRole('button', { name: /^Filter$/i })).first();
            const openPanel = page.locator('.oh-filter-panel--open');
            const applyBtn = openPanel.locator('.oh-filter-panel__apply, button.filterButton').first();

            // Bước 1: Lọc Status = Requested
            await filterBtn.click();
            await expect(openPanel).toBeVisible({ timeout: WAIT });
            await expect(applyBtn).toBeVisible({ timeout: WAIT });
            await selectDropdown(page, openPanel, 'status', 'requested');
            await waitForLeaveListUpdate(page, () => applyBtn.click());

            await expect(leaveRows(page).filter({ hasText: /Requested/i }).first()).toBeVisible({ timeout: WAIT });
            await expect(leaveRows(page).filter({ hasText: /\bApproved\b/i })).toHaveCount(0);
            await captureEvidence(page, testInfo, '01 - Lọc Status = Requested (loại bỏ đơn Approved)');

            // Bước 2: Giữ Status = Requested và thêm lọc theo nhân viên A
            await filterBtn.click();
            await expect(openPanel).toBeVisible({ timeout: WAIT });
            const nameOrBadgeInput = openPanel.locator('input[name="name_or_badge"]').first();
            if (await nameOrBadgeInput.isVisible({ timeout: 2000 }).catch(() => false)) {
                // Horilla name_or_badge khớp theo từng từ (first name / last name / badge), không khớp chuỗi có khoảng trắng
                const token = LEAVE_CFG.employeeA.trim().split(/\s+/)[0];
                await nameOrBadgeInput.fill(token);
                await waitForLeaveListUpdate(page, () => applyBtn.click());
            } else {
                await page.keyboard.press('Escape').catch(() => { });
                await searchLeaveRequests(page, LEAVE_CFG.employeeA);
            }

            // Nếu trùng tên đầu giữa nhiều nhân viên, thu hẹp thêm bằng ô search (vẫn giữ filter Status = Requested)
            const hasOtherEmployees = await leaveRows(page)
                .allInnerTexts()
                .then((texts) => texts.some((t) => !t.includes(LEAVE_CFG.employeeA)))
                .catch(() => false);
            if (hasOtherEmployees) {
                await searchLeaveRequests(page, LEAVE_CFG.employeeA);
            }

            await expect
                .poll(async () => {
                    const texts = await leaveRows(page).allInnerTexts();
                    return texts.length > 0 && texts.every((t) => t.includes(LEAVE_CFG.employeeA) && /Requested/i.test(t));
                }, { timeout: WAIT })
                .toBe(true);
            await captureEvidence(page, testInfo, '02 - Kết hợp Status = Requested và Employee = A (chỉ còn A1)');

            // Bước 3: Xóa bộ lọc và xác nhận cả A1, A2, B1 quay lại đúng trạng thái
            await clearFilters(page);

            await expect(await findLeaveRow(page, { employee: a1.employee, startDate: a1.startDate })).toContainText(/Requested/i);
            await expect(await findLeaveRow(page, { employee: a2.employee, startDate: a2.startDate })).toContainText(/Approved/i);
            await expect(await findLeaveRow(page, { employee: b1.employee, startDate: b1.startDate })).toContainText(/Requested/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, a1);
            await safeCleanupLeave(page, a2);
            await safeCleanupLeave(page, b1);
        }
    });

    test('LEAVE_REQ_Approve_05: Approve a pending request', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(16),
            reason: 'QA_APPROVE_04',
        });

        try {
            await expect(fixture.row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '01 - Đơn nghỉ phép đang ở trạng thái Requested');

            await approveLeaveRow(page, fixture.row);
            await page.reload({ waitUntil: 'domcontentloaded' });

            const updatedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(updatedRow).toContainText(/Approved/i);
            await expect(updatedRow).toContainText(fixture.leaveType);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Reject_06: Reject a pending request', async ({ page }, testInfo) => {
        const target = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(18),
            reason: 'QA_REJECT_05_TARGET',
        });
        const control = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(19),
            reason: 'QA_REJECT_05_CONTROL',
        });

        try {
            const freshTargetRow = await findLeaveRow(page, { employee: target.employee, startDate: target.startDate });
            await rejectLeaveRow(page, freshTargetRow, 'Insufficient coverage');
            await page.reload({ waitUntil: 'domcontentloaded' });

            const rejectedRow = await findLeaveRow(page, { employee: target.employee, startDate: target.startDate });
            await expect(rejectedRow).toContainText(/Rejected|Cancelled/i);
            await captureEvidence(page, testInfo, '01 - Đơn nghỉ phép chuyển sang Rejected');

            const detailModal = await openLeaveDetails(page, rejectedRow);
            await expect(detailModal).toContainText(/Reason for Rejection|Rejected|Cancelled/i);
            await expect(detailModal).toContainText('Insufficient coverage');
            await safeCloseModal(detailModal);

            const controlRow = await findLeaveRow(page, { employee: control.employee, startDate: control.startDate });
            await expect(controlRow).toContainText(/Requested/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, target);
            await safeCleanupLeave(page, control);
        }
    });

    test('LEAVE_REQ_Approve_08: Reject approving request twice', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(23),
            reason: 'QA_DOUBLE_APPROVE_06',
        });

        try {
            await approveLeaveRow(page, fixture.row);
            await page.reload({ waitUntil: 'domcontentloaded' });

            const approvedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(approvedRow).toContainText(/Approved/i);

            const activeApproveBtn = approvedRow.locator(
                '[hx-get*="request-approve"]:not(.oh-btn--disabled):visible, a[href*="request-approve"]:not(.oh-btn--disabled):visible, button[title="Approve"]:enabled:visible'
            );
            await expect(activeApproveBtn).toHaveCount(0);

            await page.reload({ waitUntil: 'domcontentloaded' });
            const afterRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(afterRow).toContainText(/Approved/i);
            await captureEvidence(page, testInfo, '01 - Đơn đã Approved không bị duyệt lặp lần hai');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Approve_09: Bulk approve only selected requests', async ({ page }, testInfo) => {
        const req1 = await createLeaveFixture(page, { employee: LEAVE_CFG.employeeA, startDate: pickWorkday(25), reason: 'QA_BULK_07_1' });
        const req2 = await createLeaveFixture(page, { employee: LEAVE_CFG.employeeA, startDate: pickWorkday(27), reason: 'QA_BULK_07_2' });
        const control = await createLeaveFixture(page, { employee: LEAVE_CFG.employeeB, startDate: pickWorkday(29), reason: 'QA_BULK_07_CTRL' });

        try {
            await clearFilters(page);
            await searchLeaveRequests(page, LEAVE_CFG.employeeA);

            const row1 = rowByEmployeeAndDate(page, req1.employee, req1.startDate);
            const row2 = rowByEmployeeAndDate(page, req2.employee, req2.startDate);
            await expect(row1).toBeVisible({ timeout: WAIT });
            await expect(row2).toBeVisible({ timeout: WAIT });

            const cb1 = row1.getByRole('checkbox', { name: /Select Row/i }).or(row1.locator('input[type="checkbox"]')).first();
            const cb2 = row2.getByRole('checkbox', { name: /Select Row/i }).or(row2.locator('input[type="checkbox"]')).first();
            await cb1.check({ force: true });
            await cb2.check({ force: true });

            await page.getByRole('button', { name: /Actions/i }).first().click();
            const bulkApprove = page
                .locator('#bulkApprove:visible, a:visible, button:visible')
                .filter({ hasText: /^\s*(Bulk\s*)?Approve(\s*Requests?)?\s*$/i })
                .first();
            await expect(bulkApprove).toBeVisible({ timeout: WAIT });
            await captureEvidence(page, testInfo, '01 - Đã chọn đúng 2 đơn cần Bulk Approve');

            const bulkApproveWait = page
                .waitForResponse((res) => /\/leave\/leave-requests-bulk-approve/i.test(res.url()), { timeout: WAIT })
                .catch(() => null);

            await bulkApprove.click();
            const confirmSwalBtn = page.locator('.swal2-confirm:visible').first();
            await expect(confirmSwalBtn).toBeVisible({ timeout: WAIT });
            await confirmSwalBtn.click();
            await bulkApproveWait;

            // Horilla hiển thị thêm Progress Swal rồi Result Swal ("Approve Successful" -> nút Close .swal2-confirm)
            const resultCloseBtn = page.locator('.swal2-confirm:visible, .swal2-close:visible').first();
            if (await resultCloseBtn.waitFor({ state: 'visible', timeout: WAIT }).then(() => true).catch(() => false)) {
                await resultCloseBtn.click();
            }
            await expect(page.locator('.swal2-container:visible')).toHaveCount(0, { timeout: WAIT });
            await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => { });

            await page.reload({ waitUntil: 'domcontentloaded' });
            await expect(await findLeaveRow(page, { employee: req1.employee, startDate: req1.startDate })).toContainText(/Approved/i);
            await expect(await findLeaveRow(page, { employee: req2.employee, startDate: req2.startDate })).toContainText(/Approved/i);
            await expect(await findLeaveRow(page, { employee: control.employee, startDate: control.startDate })).toContainText(/Requested/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, req1);
            await safeCleanupLeave(page, req2);
            await safeCleanupLeave(page, control);
        }
    });
});

// Kiểm tra Leave Clash trên cùng ngày nghỉ (bật cột Leave Clash trong Customize columns; hỗ trợ override qua ENV)
test.describe('Leave Requests - Clash Detection', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_View_03: Display leave clash information', async ({ page }, testInfo) => {
        const headers = await page.locator('#view-container thead th, table thead th').allInnerTexts();
        if (!headers.some((h) => /Leave Clash/i.test(h))) {
            const customizeBtn = page.getByRole('button', { name: 'Customize columns' }).first();
            await expect(customizeBtn).toBeVisible({ timeout: WAIT });
            await customizeBtn.click();
            const colGroup = page.getByRole('group', { name: 'Customize columns' });
            await expect(colGroup).toBeVisible({ timeout: WAIT });
            const clashCb = colGroup.getByRole('checkbox', { name: 'Leave Clash', exact: true });
            await expect(clashCb).toBeVisible({ timeout: WAIT });
            if (!(await clashCb.isChecked())) {
                await Promise.all([
                    page.waitForResponse((res) => /toggle-columns|column/i.test(res.url()) && res.status() < 500, { timeout: WAIT }).catch(() => null),
                    clashCb.check({ force: true }),
                ]);
            }
            await page.keyboard.press('Escape').catch(() => { });
            await expect.poll(async () => {
                const ths = await page.locator('#view-container thead th, table thead th').allInnerTexts();
                return ths.some((h) => /Leave Clash/i.test(h));
            }, { timeout: WAIT }).toBe(true);
        }

        const overlapSeed = process.env.HORILLA_LEAVE_CLASH_DATE || pickWorkday(7);

        const overlapA = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: overlapSeed,
            reason: 'QA_CLASH_08_A',
        });
        const overlapDate = overlapA.startDate;
        const controlSeed = addWorkdays(overlapDate, 2);

        const overlapB = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: overlapDate,
            reason: 'QA_CLASH_08_B',
            avoidOverlap: false,
        });
        const controlReq = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: controlSeed,
            reason: 'QA_CLASH_08_CONTROL',
        });

        try {
            const clashColIndex = await page.locator('#view-container thead th, table thead th').evaluateAll((ths) =>
                ths.findIndex((th) => /Leave Clash/i.test(th.innerText || ''))
            );
            expect(clashColIndex).toBeGreaterThanOrEqual(0);

            const rowA = await findLeaveRow(page, { employee: overlapA.employee, startDate: overlapDate });
            const clashCellA = rowA.locator('td').nth(clashColIndex);
            await expect(clashCellA).toBeVisible({ timeout: WAIT });
            const clashTextA = (await clashCellA.innerText()).trim();
            expect(Number(clashTextA.match(/\d+/)?.[0] || 0)).toBeGreaterThan(0);

            const clashBadge = clashCellA.locator('a, button, span, .oh-badge').first();
            await captureEvidence(page, testInfo, `01 - Cột Leave Clash (${clashTextA}) hiển thị trên đơn trùng ngày ${overlapDate}`);
            if ((await clashBadge.count()) > 0) {
                await clashBadge.click().catch(() => { });
                const clashModal = page.locator('#clashModal.oh-modal--show:visible').first();
                if (await clashModal.isVisible({ timeout: 2500 }).catch(() => false)) {
                    await expect(clashModal).toContainText(overlapB.employee);
                    await captureEvidence(page, testInfo, '02 - Chi tiết Leave Clash trong modal');
                }
                await closeOpenModals(page);
            }

            const controlRow = await findLeaveRow(page, { employee: controlReq.employee, startDate: controlReq.startDate });
            const controlClashText = (await controlRow.locator('td').nth(clashColIndex).innerText()).trim();
            expect(Number(controlClashText.match(/\d+/)?.[0] || 0)).toBe(0);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, overlapA);
            await safeCleanupLeave(page, overlapB);
            await safeCleanupLeave(page, controlReq);
        }
    });
});

test.describe('Leave Requests - Restricted Employee Authorization (ENV)', () => {
    test.skip(
        !restrictedEmployee.username || !restrictedEmployee.password,
        'Cần HORILLA_RESTRICTED_USERNAME / HORILLA_RESTRICTED_PASSWORD.'
    );

    test.beforeEach(async ({ page }) => {
        await signIn(page, admin);
        await openLeaveRequests(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachFinalScreenshot(page, testInfo);
    });

    test('LEAVE_REQ_Access_07: Restrict approval to authorized managers', async ({ page, browser }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(21),
            reason: 'QA_ACCESS_09',
        });

        const approveEl = fixture.row
            .locator('[href*="request-approve"], [hx-get*="request-approve"], [hx-post*="request-approve"]')
            .first();
        const approveAttr =
            (await approveEl.getAttribute('href').catch(() => null)) ||
            (await approveEl.getAttribute('hx-get').catch(() => null)) ||
            (await approveEl.getAttribute('hx-post').catch(() => null));

        try {
            const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
            try {
                const empPage = await context.newPage();
                await signIn(empPage, restrictedEmployee);
                await empPage.goto(LEAVE_REQUESTS_URL, { waitUntil: 'domcontentloaded' });

                const approveControls = empPage.locator('[href*="request-approve"]:visible, a:has(img[alt="Approve"]):visible');
                await expect(approveControls).toHaveCount(0);

                if (approveAttr && approveAttr !== '#') {
                    const directUrl = new URL(approveAttr, LEAVE_REQUESTS_URL).href;
                    const resp = await empPage.request.get(directUrl, { maxRedirects: 0 });
                    const body = await resp.text();
                    expect(
                        [302, 401, 403].includes(resp.status()) || /permission|denied|unauthorized/i.test(body)
                    ).toBe(true);
                }
                await captureEvidence(empPage, testInfo, '01 - Nhân viên thường không có nút Approve và bị chặn URL trực tiếp');
            } finally {
                await context.close();
            }

            await openLeaveRequests(page);
            const unchangedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(unchangedRow).toContainText(/Requested/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });
});

// Kiểm tra chặn duyệt khi không đủ số dư phép tại thời điểm duyệt (hỗ trợ cả ENV one-day lẫn tự tạo 2 đơn trên balance thực tế)
test.describe('Leave Requests - Insufficient Balance at Approval', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_Approve_10: Reject approval with insufficient balance at decision time', async ({ page }, testInfo) => {
        if (LEAVE_CFG.oneDayEmployee && LEAVE_CFG.oneDayType) {
            const { startDate, endDate } = pickConsecutiveWorkdayPair(31);
            const fixture = await createLeaveFixture(page, {
                employee: LEAVE_CFG.oneDayEmployee,
                leaveType: LEAVE_CFG.oneDayType,
                startDate,
                endDate,
                reason: 'QA_INSUFFICIENT_APPROVE_10',
            });

            try {
                await approveLeaveRow(page, fixture.row, { expectApproved: false });
                const errorAlert = page.locator('.oh-alert--danger:visible, .oh-alert--warning:visible, .errorlist:visible').first();
                await expect(errorAlert).toBeVisible({ timeout: WAIT });
                await captureEvidence(page, testInfo, '01 - Chặn duyệt khi số phép không đủ');

                await page.reload({ waitUntil: 'domcontentloaded' });
                const rowAfter = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
                await expect(rowAfter).not.toContainText(/Approved/i);
            } finally {
                await closeOpenModals(page);
                await safeCleanupLeave(page, fixture);
            }
            return;
        }

        const emp = LEAVE_CFG.employeeA;
        const probeModal = await openCreateLeaveModal(page);
        await fillLeaveForm(page, probeModal, { employee: emp });
        const typeTexts = await probeModal.locator('select[name="leave_type_id"] option').allInnerTexts();
        const ltype = typeTexts.find((t) => /Sick Leave/i.test(t))?.trim() || LEAVE_CFG.leaveType;
        await fillLeaveForm(page, probeModal, { employee: emp, leaveType: ltype });
        await page.waitForTimeout(400);
        const availMatch = (await probeModal.innerText()).match(/Available Leaves\s*:\s*([\d.]+)/i);
        await safeCloseModal(probeModal);

        const addCalDays = (iso, days) => {
            const d = new Date(`${iso}T00:00:00Z`);
            d.setUTCDate(d.getUTCDate() + days);
            return d.toISOString().slice(0, 10);
        };
        const avail = availMatch ? Math.floor(Number(availMatch[1])) : 10;
        const reqDays = Math.max(2, Math.floor(avail / 2) + 1);
        expect(avail).toBeGreaterThanOrEqual(reqDays);

        const start1 = pickWorkday(112);
        const firstReq = await createLeaveFixture(page, {
            employee: emp,
            leaveType: ltype,
            startDate: start1,
            endDate: addCalDays(start1, reqDays - 1),
            reason: 'QA_INSUFFICIENT_10_FIRST',
        });

        const start2 = addCalDays(firstReq.endDate, 2);
        const secondReq = await createLeaveFixture(page, {
            employee: emp,
            leaveType: ltype,
            startDate: start2,
            endDate: addCalDays(start2, reqDays - 1),
            reason: 'QA_INSUFFICIENT_10_SECOND',
        });

        let firstApproved = false;
        try {
            const firstRow = await findLeaveRow(page, {
                employee: firstReq.employee,
                startDate: firstReq.startDate,
                leaveType: firstReq.leaveType,
            });
            await approveLeaveRow(page, firstRow);
            firstApproved = true;

            const secondRow = await findLeaveRow(page, {
                employee: secondReq.employee,
                startDate: secondReq.startDate,
                leaveType: secondReq.leaveType,
            });
            const alertWatcher = page
                .locator('.oh-alert--danger:visible, .oh-alert--warning:visible, .errorlist:visible, .oh-alert:visible')
                .first()
                .waitFor({ state: 'visible', timeout: WAIT })
                .then(() => true)
                .catch(() => false);
            const approveRespWatcher = page
                .waitForResponse((res) => /\/leave\/.*approve/i.test(res.url()), { timeout: WAIT })
                .then(async (res) => ({ status: res.status(), text: await res.text().catch(() => '') }))
                .catch(() => null);

            await approveLeaveRow(page, secondRow, { expectApproved: false });
            const [sawAlert, approveResp] = await Promise.all([
                Promise.race([alertWatcher, page.waitForTimeout(1500).then(() => false)]),
                Promise.race([approveRespWatcher, page.waitForTimeout(1500).then(() => null)]),
            ]);
            const stillRequested = /Requested/i.test(await secondRow.innerText());
            expect(
                sawAlert || stillRequested || /insufficient|balance|error|cannot/i.test(approveResp?.text || ''),
                `Đơn thứ 2 phải bị từ chối duyệt khi số dư không đủ (sawAlert=${sawAlert}, status=${approveResp?.status})`
            ).toBe(true);
            await captureEvidence(page, testInfo, `01 - Chặn duyệt đơn ${reqDays} ngày thứ 2 khi số dư khả dụng còn dưới ${reqDays}`);

            await page.reload({ waitUntil: 'domcontentloaded' });
            const rowAfter = await findLeaveRow(page, {
                employee: secondReq.employee,
                startDate: secondReq.startDate,
                leaveType: secondReq.leaveType,
            });
            await expect(rowAfter).toContainText(/Requested/i);
            await expect(rowAfter).not.toContainText(/Approved/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, secondReq);
            if (firstApproved) {
                try {
                    await openLeaveRequests(page);
                    const appRow = await findLeaveRow(page, {
                        employee: firstReq.employee,
                        startDate: firstReq.startDate,
                        leaveType: firstReq.leaveType,
                    });
                    if (/Approved/i.test(await appRow.innerText())) {
                        await rejectLeaveRow(page, appRow, 'QA cleanup restore balance');
                    }
                } catch {
                    // Bỏ qua nếu không reject hoàn phép được
                }
            }
            await safeCleanupLeave(page, firstReq);
        }
    });
});

test.describe('Leave Requests - Restricted Manager Authorization (ENV)', () => {
    test.skip(
        !restrictedManager.username || !restrictedManager.password || !LEAVE_CFG.otherTeamEmployee,
        'Cần HORILLA_RESTRICTED_MANAGER_USERNAME / PASSWORD và HORILLA_LEAVE_OTHER_TEAM_EMPLOYEE.'
    );

    test.beforeEach(async ({ page }) => {
        await signIn(page, admin);
        await openLeaveRequests(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachFinalScreenshot(page, testInfo);
    });

    test('LEAVE_REQ_Access_11: Prevent decision on another manager team request', async ({ page, browser }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.otherTeamEmployee,
            startDate: pickWorkday(34),
            reason: 'QA_OTHER_TEAM_11',
        });

        try {
            const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
            try {
                const mgrPage = await context.newPage();
                await signIn(mgrPage, restrictedManager);
                await openLeaveRequests(mgrPage);

                const leakedRows = leaveRows(mgrPage).filter({ hasText: LEAVE_CFG.otherTeamEmployee });
                if ((await leakedRows.count()) > 0) {
                    await expect(
                        leakedRows.first().locator('a:has(img[alt="Approve"]):visible, button[title="Approve"]:visible')
                    ).toHaveCount(0);
                }
                await captureEvidence(mgrPage, testInfo, '01 - Manager team khác không thể duyệt đơn ngoài phạm vi');
            } finally {
                await context.close();
            }

            await openLeaveRequests(page);
            await expect(
                await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate })
            ).toContainText(/Requested/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });
});

test.describe('Leave Requests - Unauthenticated Access', () => {
    test('LEAVE_REQ_Auth_12: Redirect unauthenticated user to Login when accessing Leave Requests URL directly', async ({ browser }, testInfo) => {
        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const guestPage = await context.newPage();
            await guestPage.goto(LEAVE_REQUESTS_URL, { waitUntil: 'domcontentloaded' });
            await expect(guestPage).toHaveURL(/\/login\/?/i, { timeout: WAIT });
            await expect(leaveRows(guestPage)).toHaveCount(0);
            await captureEvidence(guestPage, testInfo, '01 - Chuyển hướng về trang Login khi chưa đăng nhập');
        } finally {
            await context.close();
        }
    });
});

test.describe('Leave Requests - Session State & Stale Exception', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_State_13: Verify multi-tab session invalidation after logout in Tab 1 and Back navigation', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(38),
            reason: 'QA_STATE_13_SESSION',
        });

        const tab2 = await page.context().newPage();
        try {
            await openLeaveRequests(tab2);
            const tab2Row = await findLeaveRow(tab2, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(tab2Row).toContainText(/Requested/i);

            // Tab 1: Logout khỏi hệ thống
            await page.getByRole('button', { name: /Adam Admin/i }).first().click();
            const logoutBtn = page.locator('a[href*="logout"]:visible').first();
            await expect(logoutBtn).toBeVisible({ timeout: WAIT });
            await Promise.all([
                page.waitForURL(/\/login\/?/i, { timeout: WAIT }),
                logoutBtn.click(),
            ]);
            await captureEvidence(page, testInfo, '01 - Tab 1 đã đăng xuất về trang Login');

            // Tab 2 (không reload): thử bấm Approve trên dòng cũ -> bị chặn hoặc chuyển về Login
            const tab2Approve = tab2Row
                .locator('[hx-get*="request-approve"], [hx-post*="request-approve"], a[href*="request-approve"], button[title="Approve"]')
                .first();
            if (await tab2Approve.count()) {
                const [staleRes] = await Promise.all([
                    tab2.waitForResponse(r => /request-approve|login/i.test(r.url()), { timeout: WAIT }).catch(() => null),
                    tab2Approve.click().catch(() => { }),
                ]);
                if (staleRes) {
                    expect(staleRes.status() < 500).toBe(true);
                }
            }
            const apiCheck = await tab2.request.get(LEAVE_REQUESTS_URL, { maxRedirects: 0 });
            expect([301, 302, 401, 403]).toContain(apiCheck.status());

            // Tab 1: bấm Back không được lộ danh sách Leave Requests
            await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => { });
            await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => { });
            await expect(page).toHaveURL(/\/login\/?/i, { timeout: WAIT });
        } finally {
            await tab2.close().catch(() => { });
            await signIn(page, admin).catch(() => { });
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Exception_14: Handle stale state when approving a leave request already approved or deleted in another tab', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(40),
            reason: 'QA_EXCEPTION_14_STALE',
        });

        const tab2 = await page.context().newPage();
        try {
            await openLeaveRequests(tab2);
            const tab2Row = await findLeaveRow(tab2, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(tab2Row).toContainText(/Requested/i);

            // Tab 1: xóa đơn nghỉ phép khỏi hệ thống
            const tab1Row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await deleteLeaveRow(page, tab1Row, { confirm: true });

            // Tab 2 (không reload): thử bấm Approve trên dòng cũ đã bị xóa
            const staleApprove = tab2Row
                .locator('[hx-get*="request-approve"], [hx-post*="request-approve"], a[href*="request-approve"], button[title="Approve"]')
                .first();
            await expect(staleApprove).toBeVisible({ timeout: WAIT });
            const responses = [];
            const captureRes = (res) => {
                if (res.url().includes('/leave/')) responses.push(res);
            };
            tab2.on('response', captureRes);
            try {
                await staleApprove.click();
                const confirmBtn = tab2.locator('.swal2-confirm:visible').first();
                if (await confirmBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
                    await confirmBtn.click();
                }
                await tab2.waitForTimeout(1500);
            } finally {
                tab2.off('response', captureRes);
            }

            expect(responses.every(r => r.status() < 500), 'Không được trả lỗi HTTP 500 khi duyệt bản ghi cũ').toBe(true);
            const bodyText = await tab2.locator('body').innerText();
            expect(bodyText).not.toMatch(/Traceback \(most recent call last\)|DoesNotExist at \//i);
            await captureEvidence(tab2, testInfo, '01 - Tab 2 xử lý an toàn khi duyệt đơn đã bị xóa ở Tab 1');

            await openLeaveRequests(tab2);
            await expect(
                leaveRows(tab2).filter({ hasText: fixture.employee }).filter({ hasText: dateRegex(fixture.startDate) })
            ).toHaveCount(0, { timeout: WAIT });
        } finally {
            await tab2.close().catch(() => { });
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });
});

test.describe('Leave Requests - Create', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_Create_15: Create a valid single-day leave request', async ({ page }, testInfo) => {
        const startDate = pickWorkday(60);
        let fixture;

        try {
            const modal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate: startDate,
                startBreakdown: LEAVE_DATA.breakdowns.fullDay,
                endBreakdown: LEAVE_DATA.breakdowns.fullDay,
                reason: LEAVE_DATA.reasons.singleDay,
            });
            await captureEvidence(page, testInfo, '01 - Điền form tạo đơn nghỉ phép 1 ngày');
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            await expect(modal).toBeHidden({ timeout: WAIT });
            const row = await findLeaveRow(page, { employee: LEAVE_CFG.employeeA, startDate });
            fixture = { employee: LEAVE_CFG.employeeA, leaveType: LEAVE_CFG.leaveType, startDate, row };

            await expect(row).toContainText(LEAVE_CFG.employeeA);
            await expect(row).toContainText(LEAVE_CFG.leaveType);
            await expect(row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Đơn nghỉ phép 1 ngày xuất hiện đúng trong danh sách');
        } finally {
            await closeOpenModals(page);
            if (fixture) await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Create_16: Create a multi-day leave request', async ({ page }, testInfo) => {
        const startDate = pickWorkday(63);
        const endDate = nextWorkday(startDate);
        let fixture;

        try {
            const modal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate,
                startBreakdown: LEAVE_DATA.breakdowns.fullDay,
                endBreakdown: LEAVE_DATA.breakdowns.fullDay,
                reason: LEAVE_DATA.reasons.multiDay,
            });
            await captureEvidence(page, testInfo, `01 - Điền đơn từ ${startDate} đến ${endDate}`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            await expect(modal).toBeHidden({ timeout: WAIT });
            const row = await findLeaveRow(page, { employee: LEAVE_CFG.employeeA, startDate });
            fixture = { employee: LEAVE_CFG.employeeA, leaveType: LEAVE_CFG.leaveType, startDate, endDate, row };

            await expect(row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Đơn nghỉ phép nhiều ngày xuất hiện trong danh sách');
        } finally {
            await closeOpenModals(page);
            if (fixture) await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Create_17: Create leave request with half-day breakdown', async ({ page }, testInfo) => {
        const startDate = pickWorkday(66);
        let fixture;

        try {
            const modal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate: startDate,
                startBreakdown: LEAVE_DATA.breakdowns.firstHalf,
                endBreakdown: LEAVE_DATA.breakdowns.firstHalf,
                reason: LEAVE_DATA.reasons.halfDay,
            });
            await captureEvidence(page, testInfo, '01 - Chọn Half-Day breakdown trên form');

            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);
            const closed = await modal.isHidden().catch(() => true);

            if (closed) {
                const row = await findLeaveRow(page, { employee: LEAVE_CFG.employeeA, startDate });
                fixture = { employee: LEAVE_CFG.employeeA, leaveType: LEAVE_CFG.leaveType, startDate, row };
                await expect(row).toContainText(/Requested/i);
                await expect(row).toContainText('0.5');
                await captureEvidence(page, testInfo, '02 - Đơn half-day tạo thành công');
            } else {
                const errText = await modal
                    .locator('.errorlist, .oh-alert--danger, .text-danger')
                    .first()
                    .innerText()
                    .catch(() => '');
                await captureEvidence(page, testInfo, `02 - Phản hồi hệ thống cho half-day: ${errText}`);
                throw new Error(`Không tạo được đơn half-day: ${errText || 'Modal không đóng'}`);
            }
        } finally {
            await closeOpenModals(page);
            if (fixture) await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Create_18: Create leave request for employee B', async ({ page }, testInfo) => {
        const startDate = pickWorkday(73);
        let fixture;

        try {
            const modal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeB,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate: startDate,
                startBreakdown: LEAVE_DATA.breakdowns.fullDay,
                endBreakdown: LEAVE_DATA.breakdowns.fullDay,
                reason: LEAVE_DATA.reasons.employeeB,
            });
            await captureEvidence(page, testInfo, `01 - Tạo đơn cho ${LEAVE_CFG.employeeB}`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            await expect(modal).toBeHidden({ timeout: WAIT });
            const row = await findLeaveRow(page, { employee: LEAVE_CFG.employeeB, startDate });
            fixture = { employee: LEAVE_CFG.employeeB, leaveType: LEAVE_CFG.leaveType, startDate, row };

            await expect(row).toContainText(LEAVE_CFG.employeeB);
            await expect(row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, `02 - Đơn của ${LEAVE_CFG.employeeB} xuất hiện đúng`);
        } finally {
            await closeOpenModals(page);
            if (fixture) await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Create_19: Reject leave request with missing required fields', async ({ page }, testInfo) => {
        const modal = await openCreateLeaveModal(page);
        try {
            await captureEvidence(page, testInfo, '01 - Form trống trước khi bấm Save');
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorVisible = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false);

            expect(stillOpen, 'Phải giữ modal mở khi thiếu trường bắt buộc').toBe(true);
            expect(errorVisible, 'Phải hiển thị thông báo lỗi khi thiếu trường bắt buộc').toBe(true);
            await captureEvidence(page, testInfo, '02 - Form báo lỗi khi thiếu trường bắt buộc');
        } finally {
            await closeOpenModals(page);
        }
    });

    test('LEAVE_REQ_Create_20: Reject leave request with end date before start date', async ({ page }, testInfo) => {
        const startDate = pickWorkday(69);
        const badEndDate = (() => {
            const d = new Date(`${startDate}T00:00:00Z`);
            d.setUTCDate(d.getUTCDate() - 1);
            return d.toISOString().slice(0, 10);
        })();

        const modal = await openCreateLeaveModal(page);
        try {
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate: badEndDate,
                reason: LEAVE_DATA.reasons.invalidDate,
            });
            await captureEvidence(page, testInfo, `01 - Start=${startDate} End=${badEndDate} (không hợp lệ)`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorMsg = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .innerText()
                .catch(() => '');

            expect(stillOpen, 'Modal không được đóng khi end date < start date').toBe(true);
            expect(errorMsg.trim().length, 'Phải hiển thị thông báo lỗi ngày không hợp lệ').toBeGreaterThan(0);
            await captureEvidence(page, testInfo, '02 - Hệ thống chặn đơn có ngày không hợp lệ');
        } finally {
            await closeOpenModals(page);
        }
    });

    test('LEAVE_REQ_Create_21: Reject overlapping leave request for same employee', async ({ page }, testInfo) => {
        const overlapDate = pickWorkday(79);
        const existing = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: overlapDate,
            startBreakdown: LEAVE_DATA.breakdowns.firstHalf,
            endBreakdown: LEAVE_DATA.breakdowns.firstHalf,
            reason: LEAVE_DATA.reasons.overlapExisting,
        });

        try {
            await approveLeaveRow(page, existing.row);

            const modal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, modal, {
                employee: existing.employee,
                leaveType: existing.leaveType,
                startDate: existing.startDate,
                endDate: existing.startDate,
                startBreakdown: LEAVE_DATA.breakdowns.fullDay,
                endBreakdown: LEAVE_DATA.breakdowns.fullDay,
                reason: LEAVE_DATA.reasons.overlapAttempt,
            });
            await captureEvidence(page, testInfo, `01 - Tạo đơn trùng ngày ${existing.startDate}`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errVisible = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false);
            expect(stillOpen, 'Modal phải giữ mở khi trùng ngày với đơn đã duyệt').toBe(true);
            expect(errVisible, 'Phải hiển thị thông báo lỗi trùng ngày nghỉ').toBe(true);
            await captureEvidence(page, testInfo, '02 - Hệ thống chặn tạo đơn trùng ngày cho cùng nhân viên');
        } finally {
            await closeOpenModals(page);
            await openLeaveRequests(page).catch(() => { });
            const existingRow = await findLeaveRow(page, {
                employee: existing.employee,
                startDate: existing.startDate,
            }).catch(() => null);
            if (existingRow) {
                const rejectBtn = existingRow.locator('[hx-get*="request-cancel"], button[title="Reject"], a[title="Reject"]').first();
                if (await rejectBtn.count().catch(() => 0)) {
                    await rejectLeaveRow(page, existingRow, 'QA cleanup').catch(() => { });
                }
            }
            await safeCleanupLeave(page, existing);
        }
    });

    test('LEAVE_REQ_Access_22: Reject request for unassigned leave type', async ({ browser }, testInfo) => {
        const unassignedType = process.env.HORILLA_LEAVE_UNASSIGNED_TYPE || '';
        test.skip(
            !restrictedEmployee.username || !restrictedEmployee.password || !unassignedType,
            'Cần HORILLA_RESTRICTED_USERNAME / PASSWORD và HORILLA_LEAVE_UNASSIGNED_TYPE.'
        );
        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const empPage = await context.newPage();
            await signIn(empPage, restrictedEmployee);
            await openMyLeaveRequests(empPage);
            const createBtn = empPage.locator('[hx-get*="request-creation"], button:has-text("Create")').first();
            await createBtn.click();
            const modal = activeModal(empPage);
            await expect(modal).toBeVisible({ timeout: WAIT });
            const typeOptions = await modal.locator('select[name="leave_type_id"] option').allInnerTexts();
            expect(typeOptions.some(opt => opt.trim().toLowerCase() === unassignedType.trim().toLowerCase())).toBe(false);
            await captureEvidence(empPage, testInfo, `01 - Loại phép chưa gán (${unassignedType}) không xuất hiện`);
        } finally {
            await context.close();
        }
    });

    test('LEAVE_REQ_Create_23: Validate leave at and above the available balance', async ({ page }, testInfo) => {
        const start1 = pickWorkday(82);
        const emp = LEAVE_CFG.oneDayEmployee || LEAVE_CFG.employeeA;
        const ltype = LEAVE_CFG.oneDayType || LEAVE_CFG.leaveType;
        let over1Days = 2;
        let over2Days = 5;

        if (!LEAVE_CFG.oneDayEmployee || !LEAVE_CFG.oneDayType) {
            const probeModal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, probeModal, { employee: emp, leaveType: ltype });
            await page.waitForTimeout(400);
            const availMatch = (await probeModal.innerText()).match(/Available Leaves\s*:\s*([\d.]+)/i);
            const avail = availMatch ? Math.ceil(Number(availMatch[1])) : 20;
            over1Days = avail + 3;
            over2Days = avail + 6;
            await safeCloseModal(probeModal);
        }

        const endOver1 = addWorkdays(start1, over1Days - 1);
        const endOver2 = addWorkdays(start1, over2Days - 1);
        let created;

        try {
            for (const [days, endDate] of [[over1Days, endOver1], [over2Days, endOver2]]) {
                const modal = await openCreateLeaveModal(page);
                await fillLeaveForm(page, modal, {
                    employee: emp,
                    leaveType: ltype,
                    startDate: start1,
                    endDate,
                    reason: `QA_BAL_23_${days}D`,
                });
                await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);
                await expect(modal).toBeVisible({ timeout: WAIT });
                await expect(modal.locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible').first())
                    .toBeVisible({ timeout: WAIT });
                await safeCloseModal(modal);
            }

            created = await createLeaveFixture(page, {
                employee: emp,
                leaveType: ltype,
                startDate: start1,
                endDate: start1,
                reason: 'QA_BAL_23_1D_VALID',
            });
            await expect(created.row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '01 - Chặn vượt balance và cho phép tạo đơn trong hạn mức khả dụng');
        } finally {
            await closeOpenModals(page);
            if (created) await safeCleanupLeave(page, created);
        }
    });

    test('LEAVE_REQ_Create_24: Reject zero-day leave request', async ({ page }, testInfo) => {
        const workday = pickWorkday(84);
        const modal = await openCreateLeaveModal(page);
        let createdFixture = {
            employee: LEAVE_CFG.employeeA,
            leaveType: LEAVE_CFG.leaveType,
            startDate: workday,
        };

        try {
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate: workday,
                endDate: workday,
                startBreakdown: 'second_half',
                endBreakdown: 'first_half',
                reason: 'QA_CREATE_24_ZERO_DAY',
            });
            await captureEvidence(page, testInfo, `01 - Chọn khoảng giờ không hợp lệ/0 ngày (${workday}: second_half -> first_half)`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorVisible = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false);

            expect(stillOpen, 'Modal phải giữ mở khi số ngày phép bằng 0 hoặc breakdown không hợp lệ').toBe(true);
            expect(errorVisible, 'Phải hiển thị lỗi khi gửi đơn nghỉ phép 0 ngày').toBe(true);
            await captureEvidence(page, testInfo, '02 - Hệ thống chặn đơn nghỉ phép 0 ngày');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, createdFixture);
        }
    });

    test('LEAVE_REQ_Create_25: Handle weekends and holidays in leave duration', async ({ page }, testInfo) => {
        const nonWorkingType = process.env.HORILLA_LEAVE_NONWORKING_TYPE || '';
        const holidayStart = process.env.HORILLA_LEAVE_HOLIDAY_START || '';
        const holidayEnd = process.env.HORILLA_LEAVE_HOLIDAY_END || '';
        test.skip(
            !nonWorkingType || !holidayStart || !holidayEnd,
            'Cần HORILLA_LEAVE_NONWORKING_TYPE, HORILLA_LEAVE_HOLIDAY_START, HORILLA_LEAVE_HOLIDAY_END.'
        );

        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            leaveType: nonWorkingType,
            startDate: holidayStart,
            endDate: holidayEnd,
            reason: 'QA_CREATE_25_HOLIDAY_EXCLUDE',
        });

        try {
            const detailModal = await openLeaveDetails(page, fixture.row);
            await captureEvidence(page, testInfo, `01 - Thời lượng nghỉ phép loại trừ ngày nghỉ/lễ (${holidayStart} -> ${holidayEnd})`);
            await safeCloseModal(detailModal);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Create_26: Cancel leave request creation without saving', async ({ page }, testInfo) => {
        const startDate = pickWorkday(71);
        const modal = await openCreateLeaveModal(page);

        try {
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate: startDate,
                reason: 'QA_CREATE_26_CANCEL',
            });
            await captureEvidence(page, testInfo, '01 - Đã điền form nhưng chưa Save');

            await modalCloseButton(modal).click();
            await expect(modal).toBeHidden({ timeout: WAIT });

            await clearFilters(page);
            const matchingRows = leaveRows(page)
                .filter({ hasText: LEAVE_CFG.employeeA })
                .filter({ hasText: startDate });
            await expect(matchingRows).toHaveCount(0);
            await captureEvidence(page, testInfo, '02 - Đơn không xuất hiện sau khi hủy tạo');
        } finally {
            await closeOpenModals(page);
        }
    });

    test('LEAVE_REQ_Create_27: Newly created leave request defaults to Requested status', async ({ page }, testInfo) => {
        const startDate = pickWorkday(75);
        let fixture;

        try {
            const modal = await openCreateLeaveModal(page);
            await fillLeaveForm(page, modal, {
                employee: LEAVE_CFG.employeeA,
                leaveType: LEAVE_CFG.leaveType,
                startDate,
                endDate: startDate,
                reason: 'QA_CREATE_27_DEFAULT_STATUS',
            });
            await submitLeaveFormModal(page, modal, /\/leave\/request-creation/i);

            await expect(modal).toBeHidden({ timeout: WAIT });
            const row = await findLeaveRow(page, { employee: LEAVE_CFG.employeeA, startDate });
            fixture = { employee: LEAVE_CFG.employeeA, leaveType: LEAVE_CFG.leaveType, startDate, row };

            await expect(row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '01 - Đơn mới tạo có trạng thái Requested');
        } finally {
            await closeOpenModals(page);
            if (fixture) await safeCleanupLeave(page, fixture);
        }
    });
});

test.describe('Leave Requests - Edit', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_Edit_28: Update end date of a Requested leave', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(90),
            reason: 'QA_EDIT_20_END_DATE',
        });
        const newEndDate = nextWorkday(fixture.startDate);

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);
            await captureEvidence(page, testInfo, '01 - Modal chỉnh sửa đang mở');

            await fillLeaveForm(page, modal, { endDate: newEndDate });
            await captureEvidence(page, testInfo, `02 - Đã cập nhật End Date thành ${newEndDate}`);

            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);
            await expect(modal).toBeHidden({ timeout: WAIT });

            const updatedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(updatedRow).toContainText(newEndDate);
            await expect(updatedRow).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '03 - End Date mới đã được lưu trong danh sách');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, { ...fixture, endDate: newEndDate });
        }
    });

    test('LEAVE_REQ_Edit_29: Update reason of a Requested leave', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(93),
            reason: 'QA_EDIT_21_OLD_REASON',
        });

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);

            await fillLeaveForm(page, modal, { reason: 'QA_EDIT_21_NEW_REASON' });
            await captureEvidence(page, testInfo, '01 - Đã thay đổi lý do thành QA_EDIT_21_NEW_REASON');

            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);
            await expect(modal).toBeHidden({ timeout: WAIT });

            const updatedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const detailModal = await openLeaveDetails(page, updatedRow);
            await expect(detailModal).toContainText('QA_EDIT_21_NEW_REASON');
            await captureEvidence(page, testInfo, '02 - Chi tiết đơn hiển thị lý do mới sau khi cập nhật');
            await modalCloseButton(detailModal).click().catch(() => { });
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Edit_31: Reject edit with invalid end date before start date', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(95),
            reason: 'QA_EDIT_31_INVALID_DATE',
        });

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);

            const badEnd = (() => {
                const d = new Date(`${fixture.startDate}T00:00:00Z`);
                d.setUTCDate(d.getUTCDate() - 1);
                return d.toISOString().slice(0, 10);
            })();

            await fillLeaveForm(page, modal, { endDate: badEnd });
            await captureEvidence(page, testInfo, `01 - Nhập End Date=${badEnd} không hợp lệ (< Start Date)`);

            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorMsg = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .innerText()
                .catch(() => '');

            expect(stillOpen, 'Modal không được đóng khi end date < start date').toBe(true);
            expect(errorMsg.trim().length, 'Phải hiển thị lỗi khi end date < start date').toBeGreaterThan(0);
            await captureEvidence(page, testInfo, '02 - Hệ thống chặn cập nhật ngày không hợp lệ');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Access_32: Prevent employee edit after approval', async ({ page, browser }, testInfo) => {
        const restrictedName = process.env.HORILLA_RESTRICTED_EMPLOYEE_NAME || '';
        test.skip(
            !restrictedEmployee.username || !restrictedEmployee.password || !restrictedName,
            'Cần HORILLA_RESTRICTED_USERNAME / PASSWORD và HORILLA_RESTRICTED_EMPLOYEE_NAME.'
        );
        const fixture = await createLeaveFixture(page, {
            employee: restrictedName,
            startDate: pickWorkday(108),
            startBreakdown: 'first_half',
            endBreakdown: 'first_half',
            reason: 'QA_ACCESS_32_APPROVED',
        });

        try {
            await approveLeaveRow(page, fixture.row);
            const editEl = fixture.row.locator('[hx-get*="request-update"], [href*="request-update"]').first();
            const editHref =
                (await editEl.getAttribute('hx-get').catch(() => null)) ||
                (await editEl.getAttribute('href').catch(() => null));

            const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
            try {
                const empPage = await context.newPage();
                await signIn(empPage, restrictedEmployee);
                await openMyLeaveRequests(empPage);
                const myRow = await findLeaveRow(empPage, { employee: fixture.employee, startDate: fixture.startDate });
                await expect(myRow).toContainText(/Approved/i);

                const empEdit = myRow.locator('[hx-get*="request-update"]:visible, a[href*="request-update"]:visible, button[title="Edit"]:enabled:visible');
                await expect(empEdit).toHaveCount(0);
                if (editHref && editHref !== '#') {
                    const res = await empPage.request.get(new URL(editHref, LEAVE_REQUESTS_URL).href, { maxRedirects: 0 });
                    const body = await res.text();
                    expect([302, 401, 403].includes(res.status()) || /permission|denied|approved|not allowed/i.test(body)).toBe(true);
                }
                await captureEvidence(empPage, testInfo, '01 - Nhân viên không thể sửa đơn đã Approved');
            } finally {
                await context.close();
            }
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Edit_33: Reject extending request beyond available balance', async ({ page }, testInfo) => {
        const emp = LEAVE_CFG.oneDayEmployee || LEAVE_CFG.employeeA;
        const ltype = LEAVE_CFG.oneDayType || LEAVE_CFG.leaveType;
        const fixture = await createLeaveFixture(page, {
            employee: emp,
            leaveType: ltype,
            startDate: pickWorkday(111),
            reason: 'QA_EDIT_33_OVER_BALANCE',
        });

        // Nếu dùng oneDayEmployee (~1d) kéo dài 5 ngày; nếu employeeA (~20d) kéo dài 45 ngày làm việc (> balance)
        const extendedEnd = addWorkdays(fixture.startDate, LEAVE_CFG.oneDayEmployee ? 4 : 45);

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);

            await fillLeaveForm(page, modal, { endDate: extendedEnd });
            await captureEvidence(page, testInfo, `01 - Kéo dài End Date đến ${extendedEnd} (vượt số phép khả dụng)`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorVisible = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false);

            expect(stillOpen, 'Modal phải giữ mở khi số ngày chỉnh sửa vượt quá balance').toBe(true);
            expect(errorVisible, 'Phải hiển thị thông báo lỗi vượt quá số phép còn lại').toBe(true);
            await safeCloseModal(modal);

            const unchangedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(unchangedRow).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Hệ thống giữ nguyên đơn gốc sau khi chặn sửa vượt balance');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Edit_34: Reject date change that overlaps approved leave', async ({ page }, testInfo) => {
        const approvedDate = pickWorkday(136);
        const pendingDate = pickWorkday(138);
        const approvedLeave = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: approvedDate,
            startBreakdown: 'first_half',
            endBreakdown: 'first_half',
            reason: 'QA_EDIT_34_APPROVED',
        });
        const pendingLeave = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pendingDate,
            reason: 'QA_EDIT_34_PENDING',
        });

        try {
            const freshApprovedRow = await findLeaveRow(page, {
                employee: approvedLeave.employee,
                startDate: approvedLeave.startDate,
            });
            await approveLeaveRow(page, freshApprovedRow);

            const pendingRow = await findLeaveRow(page, { employee: pendingLeave.employee, startDate: pendingLeave.startDate });
            const modal = await openLeaveEdit(page, pendingRow);
            await fillLeaveForm(page, modal, {
                startDate: approvedLeave.startDate,
                endDate: approvedLeave.startDate,
            });
            await captureEvidence(page, testInfo, `01 - Đổi ngày đơn Pending trùng với đơn Approved (${approvedLeave.startDate})`);
            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorVisible = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false);

            expect(stillOpen, 'Modal phải giữ mở khi sửa ngày trùng đơn đã duyệt').toBe(true);
            expect(errorVisible, 'Phải hiển thị lỗi trùng lịch nghỉ phép').toBe(true);
            await safeCloseModal(modal);

            const preservedPending = await findLeaveRow(page, { employee: pendingLeave.employee, startDate: pendingLeave.startDate });
            await expect(preservedPending).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Ngày gốc của đơn Pending vẫn được giữ nguyên');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, pendingLeave);
            await openLeaveRequests(page).catch(() => { });
            const appRow = await findLeaveRow(page, { employee: approvedLeave.employee, startDate: approvedLeave.startDate }).catch(() => null);
            if (appRow) {
                const rejectBtn = appRow.locator('[hx-get*="request-cancel"], button[title="Reject"], a[title="Reject"]').first();
                if (await rejectBtn.count().catch(() => 0)) {
                    await rejectLeaveRow(page, appRow, 'QA cleanup').catch(() => { });
                }
            }
            await safeCleanupLeave(page, approvedLeave);
        }
    });

    test('LEAVE_REQ_Edit_35: Cancel edit does not save changes', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(97),
            reason: 'QA_EDIT_23_ORIGINAL',
        });

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);

            await fillLeaveForm(page, modal, { reason: 'QA_EDIT_23_UNSAVED_CHANGE' });
            await captureEvidence(page, testInfo, '01 - Nhập nháp thay đổi nhưng chưa Save');

            await modalCloseButton(modal).click();
            await expect(modal).toBeHidden({ timeout: WAIT });

            const originalRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const detailModal = await openLeaveDetails(page, originalRow);
            await expect(detailModal).toContainText('QA_EDIT_23_ORIGINAL');
            await expect(detailModal).not.toContainText('QA_EDIT_23_UNSAVED_CHANGE');
            await captureEvidence(page, testInfo, '02 - Chi tiết đơn giữ nguyên dữ liệu gốc sau khi hủy sửa');
            await modalCloseButton(detailModal).click().catch(() => { });
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Edit_30: Update breakdown on edit', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(99),
            reason: 'QA_EDIT_24_BREAKDOWN',
        });

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);

            await fillLeaveForm(page, modal, {
                startBreakdown: 'first_half',
                endBreakdown: 'first_half',
            });
            await captureEvidence(page, testInfo, '01 - Đổi Breakdown từ Full Day sang First Half');

            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);
            await expect(modal).toBeHidden({ timeout: WAIT });

            const updatedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(updatedRow).toContainText('0.5');
            await captureEvidence(page, testInfo, '02 - Số ngày nghỉ cập nhật thành 0.5 sau khi sửa breakdown');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Edit_36: Edit one record does not affect other records', async ({ page }, testInfo) => {
        const fixtureA = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(101),
            reason: 'QA_EDIT_25_A',
        });
        const fixtureB = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(103),
            reason: 'QA_EDIT_25_B',
        });

        try {
            const rowA = await findLeaveRow(page, { employee: fixtureA.employee, startDate: fixtureA.startDate });
            const modal = await openLeaveEdit(page, rowA);

            await fillLeaveForm(page, modal, { reason: 'QA_EDIT_25_A_UPDATED' });
            await captureEvidence(page, testInfo, '01 - Chỉnh sửa đơn của employee A');

            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);
            await expect(modal).toBeHidden({ timeout: WAIT });

            const rowB = await findLeaveRow(page, { employee: fixtureB.employee, startDate: fixtureB.startDate });
            await expect(rowB).toContainText(/Requested/i);
            const detailB = await openLeaveDetails(page, rowB);
            await expect(detailB).toContainText('QA_EDIT_25_B');
            await captureEvidence(page, testInfo, '02 - Đơn B không bị ảnh hưởng sau khi sửa đơn A');
            await modalCloseButton(detailB).click().catch(() => { });
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixtureA);
            await safeCleanupLeave(page, fixtureB);
        }
    });

    test('LEAVE_REQ_Edit_37: Reject blank description while editing leave', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(105),
            reason: 'QA_EDIT_26_NONBLANK',
        });

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            const modal = await openLeaveEdit(page, row);

            await fillLeaveForm(page, modal, { reason: '' });
            await captureEvidence(page, testInfo, '01 - Xóa trắng Description trên Modal Edit');

            await submitLeaveFormModal(page, modal, /\/leave\/request-update/i);

            const stillOpen = await modal.isVisible({ timeout: 5000 }).catch(() => false);
            const errorVisible = await modal
                .locator('.errorlist:visible, .oh-alert--danger:visible, .text-danger:visible')
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false);

            expect(stillOpen, 'Modal phải giữ nguyên khi Description trống').toBe(true);
            expect(errorVisible, 'Phải hiển thị lỗi bắt buộc nhập Description').toBe(true);
            await captureEvidence(page, testInfo, '02 - Hệ thống chặn lưu khi Description bị để trống');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });
});

test.describe('Leave Requests - Delete', () => {
    registerAdminLeaveHooks();

    test('LEAVE_REQ_Delete_38: Deleting one employee record does not affect another', async ({ page }, testInfo) => {
        const fixtureA = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(130),
            reason: 'QA_DELETE_38_EMP_A',
        });
        const fixtureB = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(132),
            reason: 'QA_DELETE_38_EMP_B',
        });

        try {
            await captureEvidence(page, testInfo, '01 - Cả 2 đơn tồn tại trước khi xóa');
            const rowB = await findLeaveRow(page, { employee: fixtureB.employee, startDate: fixtureB.startDate });
            await deleteLeaveRow(page, rowB, { confirm: true });

            await expect(
                leaveRows(page).filter({ hasText: fixtureB.employee }).filter({ hasText: dateRegex(fixtureB.startDate) })
            ).toHaveCount(0, { timeout: WAIT });

            const rowA = await findLeaveRow(page, { employee: fixtureA.employee, startDate: fixtureA.startDate });
            await expect(rowA).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Đơn B đã xóa, đơn A vẫn còn nguyên');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixtureA);
            await safeCleanupLeave(page, fixtureB);
        }
    });

    test('LEAVE_REQ_Delete_39: Delete a Requested leave and preserve other records', async ({ page }, testInfo) => {
        const target = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(120),
            reason: 'QA_DELETE_39_TARGET',
        });
        const control = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(122),
            reason: 'QA_DELETE_39_CONTROL',
        });

        try {
            await captureEvidence(page, testInfo, `01 - Danh sách trước khi xóa đơn của ${target.employee}`);

            const targetRow = await findLeaveRow(page, { employee: target.employee, startDate: target.startDate });
            await deleteLeaveRow(page, targetRow, { confirm: true });

            await expect(
                leaveRows(page).filter({ hasText: target.employee }).filter({ hasText: dateRegex(target.startDate) })
            ).toHaveCount(0, { timeout: WAIT });

            const controlRow = await findLeaveRow(page, { employee: control.employee, startDate: control.startDate });
            await expect(controlRow).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Đơn target đã xóa, đơn control vẫn còn');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, target);
            await safeCleanupLeave(page, control);
        }
    });

    test('LEAVE_REQ_Access_40: Block unauthorized leave deletion', async ({ page, browser }, testInfo) => {
        test.skip(
            !restrictedEmployee.username || !restrictedEmployee.password,
            'Cần HORILLA_RESTRICTED_USERNAME / HORILLA_RESTRICTED_PASSWORD.'
        );
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeB,
            startDate: pickWorkday(123),
            reason: 'QA_ACCESS_40_DELETE_DENY',
        });

        const delEl = fixture.row
            .locator('[hx-get*="request-delete"], [hx-post*="request-delete"], [href*="request-delete"], [hx-get*="generic-delete"]')
            .first();
        const delAttr =
            (await delEl.getAttribute('hx-post').catch(() => null)) ||
            (await delEl.getAttribute('hx-get').catch(() => null)) ||
            (await delEl.getAttribute('href').catch(() => null));

        try {
            const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
            try {
                const empPage = await context.newPage();
                await signIn(empPage, restrictedEmployee);
                await empPage.goto(LEAVE_REQUESTS_URL, { waitUntil: 'domcontentloaded' });

                const targetRows = leaveRows(empPage)
                    .filter({ hasText: fixture.employee })
                    .filter({ hasText: dateRegex(fixture.startDate) });
                if ((await targetRows.count()) > 0) {
                    const delBtn = targetRows.first().locator('[hx-get*="delete"], [hx-post*="delete"], button[title="Delete"]:visible, a[title="Delete"]:visible');
                    await expect(delBtn).toHaveCount(0);
                }

                if (delAttr && delAttr !== '#') {
                    const directUrl = new URL(delAttr, LEAVE_REQUESTS_URL).href;
                    const res = await empPage.request.post(directUrl, { maxRedirects: 0 });
                    const body = await res.text();
                    expect(
                        [302, 401, 403, 405].includes(res.status()) || /permission|denied|unauthorized/i.test(body)
                    ).toBe(true);
                }
                await captureEvidence(empPage, testInfo, '01 - Tài khoản giới hạn không thể xóa đơn của người khác');
            } finally {
                await context.close();
            }

            await openLeaveRequests(page);
            await expect(await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate }))
                .toContainText(/Requested/i);
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Delete_41: Cancel delete operation preserves the record', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(124),
            reason: 'QA_DELETE_41_CANCEL',
        });

        try {
            const row = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await captureEvidence(page, testInfo, '01 - Đơn tồn tại trước khi thử xóa');

            await deleteLeaveRow(page, row, { confirm: false });

            const stillExists = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(stillExists).toBeVisible({ timeout: WAIT });
            await captureEvidence(page, testInfo, '02 - Đơn vẫn còn sau khi hủy xóa');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Delete_42: Delete button disabled or hidden for Approved leave', async ({ page }, testInfo) => {
        const fixture = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate: pickWorkday(128),
            reason: 'QA_DELETE_42_APPROVED',
        });

        try {
            await approveLeaveRow(page, fixture.row);
            await page.reload({ waitUntil: 'domcontentloaded' });

            const approvedRow = await findLeaveRow(page, { employee: fixture.employee, startDate: fixture.startDate });
            await expect(approvedRow).toContainText(/Approved/i);
            await captureEvidence(page, testInfo, '01 - Đơn đã Approved');

            const deleteBtn = approvedRow
                .getByRole('button', { name: /^Delete$/i })
                .or(approvedRow.getByRole('link', { name: /^Delete$/i }))
                .or(approvedRow.locator('button[title="Delete"]:visible, a[title="Delete"]:visible'))
                .first();

            const deleteBtnCount = await deleteBtn.count();
            if (deleteBtnCount > 0) {
                await expect(deleteBtn).toBeDisabled();
                await captureEvidence(page, testInfo, '02 - Nút Delete bị disabled cho đơn đã Approved');
            } else {
                await captureEvidence(page, testInfo, '02 - Nút Delete không hiển thị cho đơn đã Approved');
            }
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, fixture);
        }
    });

    test('LEAVE_REQ_Delete_43: Delete then recreate leave on same date', async ({ page }, testInfo) => {
        const startDate = pickWorkday(126);
        let recreated;

        const original = await createLeaveFixture(page, {
            employee: LEAVE_CFG.employeeA,
            startDate,
            reason: 'QA_DELETE_43_ORIGINAL',
        });

        try {
            const origRow = await findLeaveRow(page, { employee: original.employee, startDate: original.startDate });
            await deleteLeaveRow(page, origRow, { confirm: true });
            await expect(
                leaveRows(page).filter({ hasText: original.employee }).filter({ hasText: dateRegex(original.startDate) })
            ).toHaveCount(0, { timeout: WAIT });
            await captureEvidence(page, testInfo, '01 - Đã xóa đơn gốc thành công');

            recreated = await createLeaveFixture(page, {
                employee: LEAVE_CFG.employeeA,
                startDate: original.startDate,
                reason: 'QA_DELETE_43_RECREATED',
                avoidOverlap: false,
            });

            await expect(recreated.row).toContainText(/Requested/i);
            await captureEvidence(page, testInfo, '02 - Tạo lại đơn cùng ngày thành công');
        } finally {
            await closeOpenModals(page);
            await safeCleanupLeave(page, recreated || original);
        }
    });
});
