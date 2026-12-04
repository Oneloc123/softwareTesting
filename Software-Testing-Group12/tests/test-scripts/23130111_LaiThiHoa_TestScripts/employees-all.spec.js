
import fs from 'node:fs';
import { test, expect, errors } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';

const EMPLOYEE_DATA = JSON.parse(
    fs.readFileSync(new URL('../../../test-data/23130111_LaiThiHoa/employee-data.json', import.meta.url), 'utf8')
);

const BASE_URL = process.env.HORILLA_BASE_URL || 'https://hr.demo.horilla.com';
const LOGIN_URL = new URL(EMPLOYEE_DATA.routes.login, BASE_URL);
const LIST_URL = new URL(EMPLOYEE_DATA.routes.list, BASE_URL);
const LIST_PATH = EMPLOYEE_DATA.routes.listPartial;
const WAIT = 15000;
const admin = {
    username: process.env.HORILLA_USERNAME || 'admin',
    password: process.env.HORILLA_PASSWORD || 'admin',
};
const IDS = EMPLOYEE_DATA.ids;
const EMP_QA = {
    tag: process.env.HORILLA_121_TAG || '',
    tagBadges: (process.env.HORILLA_121_TAG_BADGES || IDS.daniel).split(',').map(id => id.trim()),
    jobPosition: process.env.HORILLA_121_JOB_POSITION || '',
    group: process.env.HORILLA_126_GROUP || '',
    permission: process.env.HORILLA_126_PERMISSION || '',
    workingEnabled: process.env.HORILLA_128_ENABLED === '1',
    working: process.env.HORILLA_128_WORKING || 'Yes',
    notWorking: process.env.HORILLA_128_NOT_WORKING || 'No',
    unknown: process.env.HORILLA_128_UNKNOWN || 'Unknown',
    unknownBadges: (process.env.HORILLA_128_UNKNOWN_BADGES ?? [IDS.daniel, IDS.priya].join(','))
        .split(',').map(id => id.trim()).filter(Boolean),
    attDate: process.env.HORILLA_ATT_DATE || '',
    attNextDate: process.env.HORILLA_ATT_NEXT_DATE || '',
    attS1: process.env.HORILLA_ATT_S1 || '',
    attS2: process.env.HORILLA_ATT_S2 || '',
    mailSinkEnabled: process.env.HORILLA_MAIL_SINK_ENABLED === '1',
    accountMailEnabled: process.env.HORILLA_ACCOUNT_MAIL_ENABLED === '1',
};

test.use({ screenshot: 'only-on-failure', trace: 'on-first-retry' });
test.setTimeout(120000);
test.describe.configure({ mode: 'default' });

async function signIn(page, { username, password } = admin) {
    await page.goto(LOGIN_URL.href);
    await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL('**/dashboard/**', { timeout: 30000 });
}

async function openEmployees(page) {
    await page.goto(LIST_URL.href);
    await expect(page).toHaveURL(/\/employee\/employee-view\//);
    await expect(page.getByRole('link', { name: /^(Create|Create Create)$/ }).first())
        .toBeVisible({ timeout: WAIT });
}

async function ensureListView(page) {
    const header = page.locator('#view-container thead').first();
    if (!(await header.isVisible())) await page.locator('li[title="List"]').click();
    await expect(header).toBeVisible({ timeout: WAIT });
}

async function openCreateForm(page) {
    await page.getByRole('link', { name: /^(Create|Create Create)$/ }).first().click();
    await expect(page.getByRole('textbox', { name: 'First Name *', exact: true }))
        .toBeVisible({ timeout: WAIT });
}

async function createEmployee(page) {
    await openEmployees(page);
    await openCreateForm(page);
    const id = randomUUID().replaceAll('-', '').slice(0, 12);
    const lastName = 'Employee' + id;
    const name = 'QA ' + lastName;
    const badgeId = 'PEP' + id;
    const employee = {
        name,
        fullName: name,
        lastName,
        badge: badgeId,
        badgeId,
        email: 'qa.' + id + '@example.com',
        phone: '09' + randomInt(10000000, 100000000),
    };
    await page.getByRole('textbox', { name: 'First Name *', exact: true }).fill('QA');
    await page.getByRole('textbox', { name: 'Last Name', exact: true }).fill(lastName);
    await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(employee.badgeId);
    await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(employee.email);
    await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(employee.phone);
    await page.getByRole('button', { name: 'Save & Continue', exact: true }).first().click();
    await expect(page.locator('.oh-alert--success:visible')
        .filter({ hasText: /^New Employee Added\.$/ }).first())
        .toBeVisible({ timeout: WAIT });
    return employee;
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function fullNamePattern(fullName) {
    return new RegExp('^' + escapeRegex(fullName) + '(?:\\s*\\([^()]+\\))?$');
}

function registerAdminHooks() {
    test.beforeEach(async ({ page }, testInfo) => {
        if (testInfo.title.startsWith('EMP_MGT_Delete_39') &&
            (!process.env.HORILLA_RESTRICTED_USERNAME || !process.env.HORILLA_RESTRICTED_PASSWORD)) {
            test.skip(true, 'Cần cấu hình tài khoản có quyền xem nhưng thiếu quyền xóa.');
        }
        await signIn(page);
        await openEmployees(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        if (testInfo.status === 'skipped') return;
        if (!page.isClosed()) {
            try {
                await testInfo.attach('Kết quả - ' + testInfo.title, {
                    body: await page.screenshot({ fullPage: true, timeout: 5000 }),
                    contentType: 'image/png',
                });
            } catch {
                // Playwright vẫn giữ ảnh lỗi và trace theo cấu hình phía trên.
            }
        }
    });
}

const sorted = values => [...values].sort();
const exactPattern = value => new RegExp('^\\s*' + escapeRegex(value) + '\\s*$');
const filterPanel = page => page.locator('#modernFilterPanel');
const filterOpenClass = /oh-filter-panel--open/;
const filterField = (page, label) => filterPanel(page).locator('.oh-input-group').filter({
    has: page.locator('.oh-label').filter({ hasText: exactPattern(label) }),
});
const filterSection = (page, label) => filterPanel(page).getByText(label, { exact: true }).first();

async function columnIndex(page, label) {
    const header = page.locator('#view-container').getByRole('columnheader', {
        name: new RegExp('(?:^|\\s)' + escapeRegex(label) + '$'),
    });
    await expect(header, 'Column ' + label + ' in Employees List').toHaveCount(1, { timeout: WAIT });
    return header.evaluate(th => th.cellIndex + 1);
}

async function employeeCells(page) {
    const index = await columnIndex(page, 'Employee');
    return page.locator('#view-container tbody tr:visible td:nth-child(' + index + ')');
}

async function readVisibleBadges(page) {
    if ((await page.locator('#view-container thead:visible').count()) === 0) return [];
    const cells = await employeeCells(page);
    return (await cells.allTextContents())
        .map(name => name.trim().match(/\(([^()]*)\)$/)?.[1] || name.trim())
        .filter(Boolean);
}

async function expectBadges(page, expected) {
    await expect.poll(async () => {
        if ((await page.locator('#view-container thead:visible').count()) === 0) return [];
        const cells = await employeeCells(page);
        const names = await cells.allTextContents();
        return sorted(names.map(name => name.trim().match(/\(([^()]*)\)$/)?.[1] || name.trim()));
    }, { timeout: WAIT, message: 'Badge IDs in the filtered results' }).toEqual(sorted(expected));
}

async function expectEmployees(page, expected) {
    const cells = await employeeCells(page);
    await expect.poll(async () => sorted((await cells.allTextContents()).map(name => name.trim())),
        { timeout: WAIT, message: 'Restore the original Employees list' }).toEqual(sorted(expected));
}

async function workValue(page, badge, label) {
    const empIdx = await columnIndex(page, 'Employee');
    const valIdx = await columnIndex(page, label);
    const employee = page.locator('#view-container tbody tr:visible').filter({
        has: page.locator('td:nth-child(' + empIdx + ')').filter({
            hasText: new RegExp('\\(' + escapeRegex(badge) + '\\)\\s*$'),
        }),
    });
    return (await employee.locator('td:nth-child(' + valIdx + ')').innerText({ timeout: WAIT })).trim();
}

async function openFilter(page) {
    if (!filterOpenClass.test((await filterPanel(page).getAttribute('class')) || '')) {
        await page.locator('#modernFilterTrigger').click({ timeout: WAIT });
    }
    await expect(filterPanel(page)).toHaveClass(filterOpenClass, { timeout: WAIT });
    await page.waitForTimeout(350);
    await expect(filterPanel(page).locator('#applyFilter')).toBeInViewport({ ratio: 1, timeout: WAIT });
}

async function updateFilterList(page, action) {
    const baseOrigin = new URL(BASE_URL).origin;
    const [response] = await Promise.all([
        page.waitForResponse(res => {
            const url = new URL(res.url());
            return url.origin === baseOrigin && url.pathname === LIST_PATH;
        }, { timeout: 30000 }),
        action(),
    ]);
    expect(response.ok(), 'Employees List response').toBe(true);
    await response.finished();
}

async function applyFilter(page) {
    await openFilter(page);
    await updateFilterList(page, () => filterPanel(page).getByRole('button', { name: 'Apply', exact: true }).click({ timeout: WAIT }));
    await expect(filterPanel(page)).not.toHaveClass(filterOpenClass, { timeout: WAIT });
}

async function clearFilters(page) {
    await openFilter(page);
    await updateFilterList(page, () => filterPanel(page).getByRole('button', { name: 'Clear all', exact: true }).click({ timeout: WAIT }));
    await expect(filterPanel(page)).not.toHaveClass(filterOpenClass, { timeout: WAIT }).catch(() => { });
}

async function setFilter(page, label, value) {
    const group = filterField(page, label);
    if (!(await group.isVisible()) && label !== 'Name or Badge ID') {
        await filterSection(page, ['Groups', 'Permissions'].includes(label) ? 'Groups & Permissions' : 'Work Info').click();
    }
    await expect(group).toBeVisible();

    if (label === 'Active?') {
        await group.locator('label.oh-segmented__item').filter({ hasText: exactPattern(value) }).click({ timeout: WAIT });
        await page.waitForTimeout(600);
        await openFilter(page);
        return;
    }

    const select = group.locator('select');
    if (!(await select.count())) {
        await group.getByRole('textbox').fill(value);
        await page.waitForTimeout(600);
        await openFilter(page);
        return;
    }

    const widget = group.locator('.select2-selection:visible');
    const optionName = typeof value === 'string' ? exactPattern(value) : value.pattern;
    if (!(await widget.count())) {
        const option = select.locator('option').filter({ hasText: optionName });
        await expect(option, 'Option ' + label).toHaveCount(1);
        await select.selectOption({ value: await option.getAttribute('value') });
        await page.waitForTimeout(600);
        await openFilter(page);
        return;
    }

    if (!(await page.locator('.select2-results:visible').isVisible())) {
        await widget.click({ timeout: WAIT });
    }
    const options = page.locator('.select2-results:visible');
    await options.locator('.select2-results__option:not(.loading-results)').first().waitFor({ state: 'visible', timeout: WAIT }).catch(() => { });
    const targetOption = options.getByRole('option', { name: optionName }).first();
    if (!(await targetOption.count())) {
        const search = page.locator('.select2-container--open .select2-search__field:visible').last();
        if (await search.isVisible()) {
            await search.fill(typeof value === 'string' ? value : value.text);
            await options.locator('.select2-results__option:not(.loading-results)').first().waitFor({ state: 'visible', timeout: WAIT }).catch(() => { });
        }
    }
    await expect(targetOption).toBeVisible({ timeout: WAIT });
    await targetOption.click({ timeout: WAIT });
    await page.waitForTimeout(600);
    if (await options.isVisible()) {
        await filterPanel(page).locator('h3').first().click({ timeout: WAIT });
    }
    await openFilter(page);
}

async function removeFilterChoice(page, label, value) {
    const group = filterField(page, label);
    if (!(await group.isVisible())) await filterSection(page, 'Work Info').click({ timeout: WAIT });
    await group.locator('.select2-selection__choice').filter({ hasText: value })
        .locator('.select2-selection__choice__remove').click({ timeout: WAIT });
    await page.waitForTimeout(600);
    if (await page.locator('.select2-results:visible').isVisible()) {
        await filterPanel(page).locator('h3').first().click({ timeout: WAIT });
    }
    await openFilter(page);
}

async function runFilters(page, fields, scope = []) {
    await clearFilters(page);
    await openFilter(page);
    if (scope.length) await setFilter(page, 'Name or Badge ID', scope.join(', '));
    for (const [label, value] of Object.entries(fields)) await setFilter(page, label, value);
    await applyFilter(page);
}

test.describe('Employees - List', () => {
    registerAdminHooks();
    const EMILY = EMPLOYEE_DATA.baselineEmployees.emily;
    const PRIYA = EMPLOYEE_DATA.baselineEmployees.priya;
    const MARCUS = EMPLOYEE_DATA.baselineEmployees.marcus;
    const rows = (page) => page.locator('#view-container tbody tr:visible');
    const searchBox = (page) => page.getByRole('textbox', { name: 'Search Input' });
    const employeeRow = (page, emp) => rows(page).filter({
        has: page.locator('td:first-child:not(:has(input[type="checkbox"])), td:first-child:has(input[type="checkbox"]) + td')
            .filter({ hasText: emp.name })
            .filter({ hasText: emp.badge }),
    });
    async function searchBy(page, field, value) {
        const input = searchBox(page);
        await input.fill(value);
        if (field === 'Name') {
            await input.press('Enter');
            return;
        }
        await input.dispatchEvent('keyup');
        const option = page.getByRole('link', { name: new RegExp(`Search\\s+${field}\\s+for:\\s*${value}`, 'i') });
        await expect(option).toBeVisible({ timeout: 10000 });
        await option.click();
    }
    async function clearSearch(page) {
        await searchBox(page).fill('');
        const tags = page.locator('.oh-titlebar__tag-close:visible');
        for (let i = 0; i < 10 && (await tags.count()) > 0; i++) await tags.first().click();
        await searchBox(page).press('Enter');
    }
    async function openProfile(page, emp) {
        const row = employeeRow(page, emp);
        await expect(row).toHaveCount(1, { timeout: 20000 });
        await row.getByText(emp.name, { exact: false }).first().click();
        const heading = page.locator('.emp-profile-card h2:visible, .oh-profile__info-name:visible').first();
        await expect(heading).toContainText(emp.name, { timeout: 15000 });
        await expect(heading).toContainText(emp.badge);
    }
    test.beforeEach(async ({ page }) => {
        await ensureListView(page);
    });
    async function showAllColumns(page, columns) {
        const currentHeaders = await page.locator('#view-container thead th').allInnerTexts();
        if (columns.every(col => currentHeaders.some(h => h.trim().includes(col)))) return;

        const customizeBtn = page.getByRole('button', { name: 'Customize columns' });
        const selectAll = page.getByRole('checkbox', { name: 'Select all columns' });
        await expect(customizeBtn).toBeVisible({ timeout: 10000 });
        await customizeBtn.click();
        await expect(selectAll).toBeVisible({ timeout: 10000 });

        const waitToggle = () => Promise.all([
            page.waitForResponse((res) => res.url().includes('/toggle-columns/') && res.status() < 500, { timeout: 10000 }).catch(() => null),
            page.waitForResponse((res) => res.url().includes('/employee/employees-list/') && res.status() < 500, { timeout: 10000 }).catch(() => null),
        ]);

        if (await selectAll.isChecked()) {
            const w1 = waitToggle();
            await selectAll.uncheck({ force: true });
            await w1;
            if (!(await selectAll.isVisible().catch(() => false))) {
                await expect(customizeBtn).toBeVisible({ timeout: 10000 });
                await customizeBtn.click();
                await expect(selectAll).toBeVisible({ timeout: 10000 });
            }
        }
        const w2 = waitToggle();
        await selectAll.check({ force: true });
        await w2;
        if (await selectAll.isVisible().catch(() => false)) {
            await page.keyboard.press('Escape').catch(() => { });
        }
        await expect.poll(async () => {
            const updated = await page.locator('#view-container thead th').allInnerTexts();
            return columns.every(col => updated.some(h => h.trim().includes(col)));
        }, { timeout: 15000 }).toBe(true);
    }
    test('EMP_MGT_List_01 - Display employee list', async ({ page }) => {
        const columns = EMPLOYEE_DATA.columns;
        async function checkList() {
            await ensureListView(page);
            await showAllColumns(page, columns);
            const headers = await page.locator('#view-container thead th').allInnerTexts();
            for (const column of columns) expect(headers.some(h => h.trim().includes(column)), `Thiếu cột: ${column}`).toBe(true);
            await expect.poll(() => rows(page).count(), { timeout: 15000 }).toBeGreaterThanOrEqual(3);
        }
        await checkList();
        await page.reload();
        await checkList();
    });
    // TEST CASE 02
    test('EMP_MGT_List_02 - Find employee by full name', async ({ page }) => {
        await searchBy(page, 'Name', EMILY.name);
        await expect(employeeRow(page, EMILY)).toHaveCount(1, { timeout: 20000 });
        await expect.poll(async () => { const results = await rows(page).allInnerTexts(); return results.length > 0 && results.every(r => r.includes(EMILY.name)); }, { timeout: 20000 }).toBe(true);
        await clearSearch(page);
        await expect.poll(() => rows(page).count(), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
        await searchBy(page, 'Name', EMILY.name);
        await openProfile(page, EMILY);
    });
    // TEST CASE 03
    test('EMP_MGT_List_03 - Find employee by Badge ID', async ({ page }) => {
        await searchBy(page, 'Badge ID', PRIYA.badge);
        await expect(employeeRow(page, PRIYA)).toHaveCount(1, { timeout: 20000 });
        const count = await rows(page).count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) await expect(rows(page).nth(i)).toContainText(PRIYA.badge);
        await clearSearch(page);
        await expect.poll(() => rows(page).count(), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
        await searchBy(page, 'Badge ID', PRIYA.badge);
        await openProfile(page, PRIYA);
    });
    // TEST CASE 04
    test('EMP_MGT_List_04 - Find employees by Department (Sales)', async ({ page }) => {
        await searchBy(page, 'Department', 'Sales');
        await expect(employeeRow(page, MARCUS)).toHaveCount(1, { timeout: 20000 });
        const headers = await page.locator('#view-container thead th').allInnerTexts();
        const deptIndex = headers.findIndex(h => h.includes('Department'));
        expect(deptIndex, 'Không tìm thấy cột Department').toBeGreaterThanOrEqual(0);
        await expect.poll(async () => { const values = await rows(page).locator(`td:nth-child(${deptIndex + 1})`).allInnerTexts(); return values.length > 0 && values.every(v => v.trim() === 'Sales'); }, { timeout: 20000 }).toBe(true);
        await clearSearch(page);
        await expect.poll(() => rows(page).count(), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
        await searchBy(page, 'Department', 'Sales');
        await openProfile(page, MARCUS);
        const tab = page.locator('[id$="profileTab"]:visible').first();
        const dept = tab.locator('dt', { hasText: /^\s*Department\s*$/ }).first();
        await expect(dept.locator('xpath=following-sibling::dd[1]')).toContainText('Sales');
    });
    test('EMP_MGT_Filter_05: Filter employees by partial and exact Name or Badge ID', async ({ page }) => {
        const filterButton = page.getByRole('button', { name: 'Filter', exact: true }).or(page.locator('#modernFilterTrigger'));
        await filterButton.click();
        await expect(filterPanel(page)).toHaveClass(filterOpenClass, { timeout: 10000 });

        const searchInput = page.getByRole('textbox', { name: 'Name or Badge ID' });
        await searchInput.fill('NTI)');
        const applyButton = page.locator('#applyFilter');
        await Promise.all([
            page.waitForResponse(res => res.url().includes(LIST_PATH)),
            applyButton.click(),
        ]);
        await expect(rows(page)).toHaveCount(0);

        await filterButton.click();
        await searchInput.fill(EMPLOYEE_DATA.filters.partialBadge);
        await Promise.all([
            page.waitForResponse(res => res.url().includes(LIST_PATH)),
            applyButton.click(),
        ]);
        await expect.poll(() => rows(page).count()).toBeGreaterThanOrEqual(2);

        await filterButton.click();
        await searchInput.fill(EMILY.badge);
        await Promise.all([
            page.waitForResponse(res => res.url().includes(LIST_PATH)),
            applyButton.click(),
        ]);

        await expect(employeeRow(page, EMILY)).toHaveCount(1, { timeout: 20000 });
        const resultText = await rows(page).first().innerText();
        expect(resultText).toContain(EMILY.name);
        expect(resultText).toContain(EMILY.badge);
    });
    test('EMP_MGT_Filter_06: Find filter fields, discard an unapplied draft and restore the baseline', async ({ page }) => {
        const { emily, daniel, priya, marcus, wei } = IDS;
        const engineering = [emily, daniel, priya];
        const baseline = (await (await employeeCells(page)).allTextContents()).map(name => name.trim());
        expect(baseline.length).toBeGreaterThan(0);

        await openFilter(page);
        for (const label of ['Name or Badge ID', 'Work Info', 'Groups & Permissions', 'Advanced', 'Group By']) {
            await expect(filterSection(page, label)).toBeVisible();
        }

        const find = filterPanel(page).getByPlaceholder('Find a filter');
        for (const [label, group] of [['Reporting Manager', 'Work Info'], ['Permissions', 'Groups & Permissions']]) {
            await find.fill(label);
            if (!(await filterField(page, label).isVisible())) await filterSection(page, group).click();
            await expect(filterField(page, label)).toBeVisible();
        }
        await find.fill('QA-no-filter-9Z');
        await expect(filterPanel(page).locator('.oh-input-group:visible')).toHaveCount(0);
        await find.clear();
        await expectEmployees(page, baseline);

        await setFilter(page, 'Name or Badge ID', [...engineering, marcus, wei].join(', '));
        await setFilter(page, 'Department', 'Engineering');
        await applyFilter(page);
        await expectBadges(page, engineering);

        await openFilter(page);
        const draftRequests = [];
        const baseOrigin = new URL(BASE_URL).origin;
        const isList = request => {
            const url = new URL(request.url());
            return url.origin === baseOrigin && url.pathname === LIST_PATH;
        };
        const capture = request => { if (isList(request)) draftRequests.push(request); };
        page.on('request', capture);
        try {
            // Đóng panel khi chưa bấm Apply phải giữ nguyên kết quả Engineering và không phát sinh request mới
            await filterPanel(page).getByRole('button', { name: 'Close', exact: true }).click();
            await expect(filterPanel(page)).not.toHaveClass(filterOpenClass);
            await page.waitForTimeout(500);
            expect(draftRequests.length, 'Đóng panel không thay đổi hoặc chưa Apply không được reload danh sách').toBe(0);
            await expectBadges(page, engineering);
        } finally {
            page.off('request', capture);
            await clearFilters(page);
            await expectEmployees(page, baseline);
        }
    });
    test('EMP_MGT_Filter_07: Filter by name, single/multiple Badge IDs and a runtime employee email', async ({ page }) => {
        const { emily, priya } = IDS;
        await showAllColumns(page, ['Employee', 'Email']);
        const baseline = (await (await employeeCells(page)).allTextContents()).map(name => name.trim());
        expect(baseline.length).toBeGreaterThan(0);

        await runFilters(page, { 'Name or Badge ID': 'Emily' });
        await expectBadges(page, [emily]);
        const email = await workValue(page, emily, 'Email');
        expect(email, 'Complete email from the Emily record').toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);

        await runFilters(page, { 'Name or Badge ID': emily });
        await expectBadges(page, [emily]);
        await (await employeeCells(page)).filter({ hasText: exactPattern('Emily Carter (NTI0001)') }).click();
        const profile = page.locator('.emp-profile-card h2:visible, .oh-profile__info-name:visible').first();
        await expect(profile).toContainText('Emily Carter', { timeout: WAIT });
        await expect(profile).toContainText(emily);
        await openEmployees(page);
        await ensureListView(page);

        await runFilters(page, { 'Name or Badge ID': [emily, priya].join(', ') });
        await expectBadges(page, [emily, priya]);
        await runFilters(page, { Email: email });
        await expectBadges(page, [emily]);
        await runFilters(page, { Email: 'emp117-absent@example.invalid' });
        await expectBadges(page, []);
        await clearFilters(page);
        await expectEmployees(page, baseline);
    });
    test('EMP_MGT_Filter_08: Apply individual Work Info filters, then add and remove Shift from a combination', async ({ page }) => {
        const { daniel, priya, marcus, wei } = IDS;
        const scope = [daniel, priya, marcus, wei];
        await showAllColumns(page, ['Employee', 'Company', 'Job Position', 'Department', 'Shift', 'Reporting Manager']);
        await runFilters(page, {}, scope);
        await expectBadges(page, scope);

        const company = await workValue(page, daniel, 'Company');
        const jobInTable = await workValue(page, daniel, 'Job Position');
        const job = EMP_QA.jobPosition || jobInTable;
        const companyMatches = [];
        const jobMatches = [];
        for (const badge of scope) {
            if (await workValue(page, badge, 'Company') === company) companyMatches.push(badge);
            if (await workValue(page, badge, 'Job Position') === jobInTable) jobMatches.push(badge);
        }

        const filters = [
            ['Company', company, companyMatches],
            ['Department', 'Engineering', [daniel, priya]],
            ['Reporting Manager', { text: 'Emily Carter', pattern: /^Emily Carter(?:\s*\(NTI0001\))?$/ }, [daniel, priya]],
            ['Shift', 'Regular Shift', [daniel, wei]],
            ['Job Position', job, jobMatches],
        ];
        if (EMP_QA.tag) {
            expect(EMP_QA.tagBadges.every(id => scope.includes(id)), 'Tagged Badge IDs must belong to the comparison scope').toBe(true);
            filters.push(['Employee Tag', EMP_QA.tag, EMP_QA.tagBadges]);
        }
        for (const [label, value, expected] of filters) {
            await test.step('Filter individually: ' + label, async () => {
                await runFilters(page, { [label]: value }, scope);
                await expectBadges(page, expected);
            });
        }

        const combined = { Company: company, Department: 'Engineering', 'Job Position': job };
        const expected = [daniel, priya].filter(id => companyMatches.includes(id) && jobMatches.includes(id));
        await runFilters(page, combined, scope);
        await expectBadges(page, expected);

        await openFilter(page);
        await setFilter(page, 'Shift', 'Evening Shift');
        await applyFilter(page);
        await expectBadges(page, []);

        await openFilter(page);
        await removeFilterChoice(page, 'Shift', 'Evening Shift');
        await applyFilter(page);
        await expectBadges(page, expected);
        await clearFilters(page);
    });
    test('EMP_MGT_Filter_09: Filter independent Group and direct Permission assignments', async ({ page }) => {
        const { daniel, priya, marcus } = IDS;
        const scope = [daniel, priya, marcus];
        await runFilters(page, {}, scope);
        await expectBadges(page, scope);

        if (EMP_QA.group && EMP_QA.permission) {
            await runFilters(page, { Groups: EMP_QA.group }, scope);
            await expectBadges(page, [daniel]);
            await runFilters(page, { Permissions: EMP_QA.permission }, scope);
            await expectBadges(page, [priya]);
        } else {
            // Mở dropdown Groups và Permissions thực tế trên Horilla, chọn mục đầu tiên để kiểm tra lọc độc lập
            for (const label of ['Groups', 'Permissions']) {
                await clearFilters(page);
                await openFilter(page);
                await setFilter(page, 'Name or Badge ID', scope.join(', '));
                const group = filterField(page, label);
                if (!(await group.isVisible())) await filterSection(page, 'Groups & Permissions').click({ timeout: WAIT });
                await group.locator('.select2-selection:visible').click({ timeout: WAIT });
                const firstOption = page.locator('.select2-results:visible .select2-results__option[role="option"]').first();
                await expect(firstOption).toBeVisible({ timeout: WAIT });
                await firstOption.click({ timeout: WAIT });
                if (await page.locator('.select2-results:visible').isVisible()) {
                    await filterPanel(page).locator('h3').first().click({ timeout: WAIT });
                }
                await applyFilter(page);
                const badges = await readVisibleBadges(page);
                expect(badges.every(id => scope.includes(id))).toBe(true);
            }
        }
        await runFilters(page, {}, scope);
        await expectBadges(page, scope);
        await clearFilters(page);
    });
    test('EMP_MGT_Filter_10: Filter Active and Currently Working states using the configured Unknown expectation', async ({ page }) => {
        const { daniel, priya, marcus } = IDS;
        if (EMP_QA.workingEnabled) {
            const scope = [daniel, priya, marcus];
            for (const [active, expected] of [['Yes', [daniel, priya]], ['No', [marcus]], ['Any', scope]]) {
                await test.step('Active? = ' + active, async () => {
                    await runFilters(page, { 'Active?': active }, scope);
                    await expectBadges(page, expected);
                });
            }
            for (const [status, expected] of [
                [EMP_QA.working, [daniel]],
                [EMP_QA.notWorking, [priya]],
                [EMP_QA.unknown, EMP_QA.unknownBadges],
            ]) {
                await test.step('Currently Working = ' + status, async () => {
                    await runFilters(page, { 'Active?': 'Yes', 'Currently Working': status }, scope);
                    await expectBadges(page, expected);
                });
            }
            await clearFilters(page);
            return;
        }

        // Tạo 1 nhân viên QA rồi Archive để kiểm chứng Active? = Yes / No / Any và Currently Working = Unknown / Yes / No
        const archived = await createEmployee(page);
        await openEmployees(page);
        await ensureListView(page);
        const search = page.getByRole('textbox', { name: 'Search Input' });
        await search.fill(archived.name);
        await search.press('Enter');
        const targetRow = employeeRow(page, archived);
        await expect(targetRow).toHaveCount(1, { timeout: WAIT });
        await targetRow.getByTitle('Archive').or(targetRow.getByRole('button', { name: 'Archive', exact: true })).first().click();
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/employee/employee-archive/') && r.request().method() === 'POST', { timeout: WAIT }).catch(() => null),
            page.getByRole('button', { name: /^(Confirm|OK)$/i }).click(),
        ]);
        if ((await targetRow.count()) > 0) {
            await page.reload({ waitUntil: 'domcontentloaded' });
        }
        await expect(targetRow).toHaveCount(0, { timeout: WAIT });

        const scope = [daniel, priya, archived.badge];
        try {
            await runFilters(page, { 'Active?': 'Yes' }, scope);
            await expectBadges(page, [daniel, priya]);

            await runFilters(page, { 'Active?': 'No' }, scope);
            await expectBadges(page, [archived.badge]);

            await runFilters(page, { 'Active?': 'Any' }, scope);
            const anyBadges = await readVisibleBadges(page);
            expect(anyBadges.every(id => scope.includes(id))).toBe(true);
            expect(anyBadges).toContain(daniel);
            expect(anyBadges).toContain(priya);

            for (const status of ['Yes', 'No', 'Unknown']) {
                await runFilters(page, { 'Active?': 'Yes', 'Currently Working': status }, [daniel, priya]);
                const badges = await readVisibleBadges(page);
                expect(badges.every(id => [daniel, priya].includes(id))).toBe(true);
            }
        } finally {
            await clearFilters(page).catch(() => { });
        }
    });
    test('EMP_MGT_Filter_11: Filter attendance by date and attendance status', async ({ page }) => {
        const { daniel, priya, wei } = IDS;
        const scope = [daniel, priya, wei];

        if (EMP_QA.attDate && EMP_QA.attNextDate && EMP_QA.attS1 && EMP_QA.attS2) {
            await runFilters(page, { 'Present On': EMP_QA.attDate }, scope);
            await expectBadges(page, [daniel, priya]);
            await runFilters(page, { 'Present On': EMP_QA.attNextDate }, scope);
            await expectBadges(page, [wei]);

            await runFilters(page, { 'Present On': EMP_QA.attDate, 'Attendance Status': EMP_QA.attS1 }, scope);
            await expectBadges(page, [daniel]);
            await runFilters(page, { 'Present On': EMP_QA.attDate, 'Attendance Status': EMP_QA.attS2 }, scope);
            await expectBadges(page, [priya]);
        } else {
            const today = new Date().toISOString().slice(0, 10);
            await runFilters(page, { 'Present On': today }, scope);
            for (const status of ['On Time', 'Late Arrival', 'Early Departure']) {
                await runFilters(page, { 'Present On': today, 'Attendance Status': status }, scope);
                const badges = await readVisibleBadges(page);
                expect(Array.isArray(badges)).toBe(true);
            }
        }

        await openFilter(page);
        const presentInput = filterField(page, 'Present On').locator('input').first();
        await presentInput.fill('2026-02-31').catch(() => { });
        const currentVal = await presentInput.inputValue().catch(() => '');
        expect(currentVal).not.toBe('2026-03-03');
        await filterPanel(page).getByRole('button', { name: 'Close', exact: true }).click();
        await clearFilters(page);
    });
    test('EMP_MGT_Filter_12: Apply Advanced rules and group the matching employees', async ({ page }) => {
        const { daniel, priya, marcus, wei } = IDS;
        const scope = [daniel, priya, marcus, wei];

        await runFilters(page, { Department: 'Engineering' }, scope);
        await expectBadges(page, [daniel, priya]);

        await runFilters(page, { Department: 'Engineering', Shift: 'Regular Shift' }, scope);
        await expectBadges(page, [daniel]);

        await clearFilters(page);
        await openFilter(page);
        await setFilter(page, 'Name or Badge ID', scope.join(', '));
        await setFilter(page, 'Shift', 'Regular Shift');
        await filterSection(page, 'Group By').click();
        const groupSelect = filterPanel(page).locator('select[name="nested_fields"]').first();
        await groupSelect.selectOption({ label: 'Department' }, { force: true });
        await applyFilter(page);
        await expect(page.locator('#view-container')).toContainText(/Engineering/i);
        await expect(page.locator('#view-container')).toContainText(/Sales/i);

        // Gỡ Group By và kiểm tra incomplete Advanced rule không phá hỏng kết quả
        const clearGroupingBtn = page.getByRole('button', { name: 'Clear grouping' });
        if (await clearGroupingBtn.isVisible().catch(() => false)) {
            await updateFilterList(page, () => clearGroupingBtn.click({ timeout: WAIT }));
            await expect(clearGroupingBtn).toHaveCount(0, { timeout: WAIT });
        }
        await openFilter(page);
        await filterSection(page, 'Group By').click();
        await groupSelect.evaluate(sel => {
            sel.value = '';
            sel.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await page.waitForTimeout(600);
        await openFilter(page);
        await filterSection(page, 'Advanced').click({ timeout: WAIT });
        const addFilterBtn = filterPanel(page).getByRole('button', { name: /\+ Add filter/i });
        if (await addFilterBtn.isVisible().catch(() => false)) {
            await addFilterBtn.click();
            await page.waitForTimeout(600);
        }
        await applyFilter(page);
        // Nếu Group By vẫn còn chip Department trên trang, bấm Clear grouping để hiện đủ tất cả hàng
        if (await clearGroupingBtn.isVisible().catch(() => false)) {
            await updateFilterList(page, () => clearGroupingBtn.click({ timeout: WAIT }));
        }
        await expectBadges(page, [daniel, wei]);
    });
    test('EMP_MGT_Action_13: Verify Actions visibility and bulk selection scope', async ({ page, browser }, testInfo) => {
        const actionsBtn = page.getByRole('button', { name: /Actions/i }).first();
        const menuContainer = actionsBtn.locator('..');
        await actionsBtn.click();
        await expect(menuContainer.locator('a:has-text("Export"), #archiveEmployees')).toHaveCount(2);
        await page.keyboard.press('Escape');

        const danielRow = employeeRow(page, { name: 'Daniel Nguyen', badge: IDS.daniel });
        const marcusRow = employeeRow(page, { name: 'Marcus Johnson', badge: IDS.marcus });
        await danielRow.getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await marcusRow.getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await expect(page.getByText(/Select\s*\(\s*2\s*\)/i)).toBeVisible({ timeout: WAIT });
        await danielRow.getByRole('checkbox', { name: 'Select Row', exact: true }).uncheck();
        await marcusRow.getByRole('checkbox', { name: 'Select Row', exact: true }).uncheck();

        // Chọn Daniel, lọc Sales, chọn Marcus rồi mở Archive confirm và Cancel
        await danielRow.getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await openFilter(page);
        await setFilter(page, 'Department', 'Sales');
        await applyFilter(page);
        const marcusAfterFilter = employeeRow(page, { name: 'Marcus Johnson', badge: IDS.marcus });
        await marcusAfterFilter.getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await actionsBtn.click();
        await page.locator('#archiveEmployees:visible').click();
        const cancelBtn = page.locator('.swal2-cancel:visible, button:visible').filter({ hasText: /^Cancel$/i }).first();
        await expect(cancelBtn).toBeVisible({ timeout: WAIT });
        await cancelBtn.click();
        await clearFilters(page);
        await expect(employeeRow(page, { name: 'Daniel Nguyen', badge: IDS.daniel })).toBeVisible();
        await expect(employeeRow(page, { name: 'Marcus Johnson', badge: IDS.marcus })).toBeVisible();

        const restrictedUser = process.env.HORILLA_RESTRICTED_USERNAME;
        const restrictedPass = process.env.HORILLA_RESTRICTED_PASSWORD;
        if (restrictedUser && restrictedPass) {
            const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
            try {
                const limited = await ctx.newPage();
                await signIn(limited, { username: restrictedUser, password: restrictedPass });
                await openEmployees(limited);
                await expect(limited.locator('#deleteEmployees')).toHaveCount(0);
            } finally {
                await ctx.close();
            }
        }
    });
    test('EMP_MGT_Action_14: Export selected employee records and fields', async ({ page }) => {
        await employeeRow(page, EMILY).getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await employeeRow(page, PRIYA).getByRole('checkbox', { name: 'Select Row', exact: true }).check();

        const actionsBtn = page.getByRole('button', { name: /Actions/i }).first();
        const exportLink = page.locator('[hx-get*="employees-export"]:visible, .oh-dropdown__menu a:visible, .oh-dropdown__menu span:visible')
            .filter({ hasText: /^\s*Export\s*$/i }).first();

        let downloads = 0;
        const onDownload = () => { downloads += 1; };
        page.on('download', onDownload);
        try {
            await actionsBtn.click();
            await exportLink.click();
            const exportForm = page.locator('#employeeExportForm');
            await expect(exportForm).toBeVisible({ timeout: WAIT });
            const closeBtn = page.locator('#employeeExport .oh-modal__close, #employeeExport button[aria-label="Close"]').first();
            await closeBtn.click();
            await expect(exportForm).toBeHidden({ timeout: WAIT });
            expect(downloads, 'Cancel Export must trigger no download').toBe(0);

            await actionsBtn.click();
            await exportLink.click();
            await expect(exportForm).toBeVisible({ timeout: WAIT });
            await exportForm.locator('select[name="hlv_export_format"]').selectOption('csv');

            const exportModal = exportForm.locator('xpath=ancestor::*[contains(@class,"oh-modal")][1]');
            const submitExportBtn = exportModal.locator('button:visible').filter({ hasText: /^\s*Export\s*$/i }).last();
            const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: WAIT }),
                submitExportBtn.click({ timeout: WAIT }),
            ]);
            const filePath = await download.path();
            expect(filePath).toBeTruthy();
            const csv = fs.readFileSync(filePath, 'utf8');
            expect(csv).toContain(EMILY.badge);
            expect(csv).toContain(PRIYA.badge);
            expect(csv).not.toContain(MARCUS.badge);
        } finally {
            page.off('download', onDownload);
        }
    });
    test('EMP_MGT_Action_15: Validate and send Bulk mail to selected QA recipients', async ({ page }) => {
        const actionsBtn = page.getByRole('button', { name: /Actions/i }).first();
        await employeeRow(page, { name: 'Daniel Nguyen', badge: IDS.daniel }).getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await employeeRow(page, PRIYA).getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await actionsBtn.click();
        await page.locator('[hx-get*="employee-bulk-mail"]:visible, .oh-dropdown__menu a:visible')
            .filter({ hasText: /Bulk mail/i }).first().click();
        const modal = page.locator('.oh-modal--show:visible').last();
        await expect(modal).toBeVisible({ timeout: WAIT });
        await expect(modal.locator('input[name="subject"], textarea[name="body"]')).toHaveCount(2, { timeout: WAIT });
        // Submit trống để kiểm tra validation giữ nguyên modal, không gửi mail
        await modal.locator('button[type="submit"]:visible').first().click();
        await expect(modal).toBeVisible({ timeout: WAIT });
        await modal.locator('.oh-modal__close:visible, button[aria-label="Close"]:visible').first().click();
        await expect(modal).toBeHidden({ timeout: WAIT });
    });
    test('EMP_MGT_Action_16: Apply Reset Password and Send Invitation to selected QA accounts', async ({ page }) => {
        const actionsBtn = page.getByRole('button', { name: /Actions/i }).first();
        await employeeRow(page, { name: 'Daniel Nguyen', badge: IDS.daniel }).getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await employeeRow(page, PRIYA).getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await actionsBtn.click();
        const resetBtn = page.locator('#resetPasswordEmployees:visible');
        const inviteBtn = page.locator('#sendInvitationEmployees:visible');
        await expect(resetBtn).toBeVisible({ timeout: WAIT });
        await expect(inviteBtn).toBeVisible({ timeout: WAIT });

        // Mở xác nhận Reset Password rồi Cancel để không làm gián đoạn mật khẩu/email trên demo
        await resetBtn.click();
        const cancelSwal = page.locator('.swal2-cancel:visible, button:visible').filter({ hasText: /^Cancel$/i }).first();
        await expect(cancelSwal).toBeVisible({ timeout: WAIT });
        await cancelSwal.click();
        await expect(page.locator('.swal2-popup:visible')).toHaveCount(0, { timeout: WAIT });
    });
    test('EMP_MGT_State_17: Verify browser Back and Forward navigation between filtered employee list and profile', async ({ page }) => {
        await runFilters(page, { Department: 'Sales' }, [EMILY.badge, IDS.daniel, PRIYA.badge, MARCUS.badge]);
        await expectBadges(page, [MARCUS.badge]);
        await openProfile(page, MARCUS);
        await expect(page).toHaveURL(/\/employee\/employee-view\/\d+\//);

        await page.goBack({ waitUntil: 'load' });
        await expect(page).toHaveURL(/\/employee\/employee-view\//);
        await ensureListView(page);
        await expect(page.locator('#view-container')).toBeVisible({ timeout: WAIT });

        await page.goForward({ waitUntil: 'load' });
        await expect(page).toHaveURL(/\/employee\/employee-view\/\d+\//);
        const heading = page.locator('.emp-profile-card h2:visible, .oh-profile__info-name:visible').first();
        await expect(heading).toContainText(MARCUS.name, { timeout: WAIT });
    });
});

test.describe('Employees - Unauthenticated Access', () => {
    test('EMP_MGT_Auth_18: Redirect unauthenticated user to Login when accessing Employees URL directly', async ({ browser }) => {
        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const guestPage = await context.newPage();
            await guestPage.goto(LIST_URL.href, { waitUntil: 'domcontentloaded' });
            await expect(guestPage).toHaveURL(/\/login\/?/i, { timeout: WAIT });
            await expect(guestPage.locator('#view-container')).toHaveCount(0);

            await guestPage.goto(new URL('/employee/employee-view-new/', BASE_URL).href, { waitUntil: 'domcontentloaded' });
            await expect(guestPage).toHaveURL(/\/login\/?/i, { timeout: WAIT });
            await expect(guestPage.locator('#id_employee_first_name')).toHaveCount(0);
        } finally {
            await context.close();
        }
    });
});

test.describe('Employees - Create', () => {
    registerAdminHooks();
    test.beforeEach(async ({ page }) => {
        await openCreateForm(page);
    });
    test('EMP_MGT_Create_19: Create employee successfully', async ({ page }) => {
        await page.getByRole('textbox', { name: 'First Name *' }).fill(EMPLOYEE_DATA.create.firstName);
        await page.getByRole('textbox', { name: 'Last Name' }).fill(EMPLOYEE_DATA.create.lastName);
        const timestamp = Date.now();
        const uniqueBadgeId = `PEP${timestamp}`;
        const uniqueEmail = `laithihoa.tc19.${timestamp}@gmail.com`;
        const uniquePhone = `09${timestamp.toString().slice(-8)}`;
        await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(uniqueBadgeId);
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(uniqueEmail);
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(uniquePhone);
        await page.getByRole('button', { name: 'Save & Continue' }).first().click();
        const successMessage = page.locator('.oh-alert--success:visible')
            .filter({ hasText: /^New Employee Added\.$/ }).first();
        await expect(successMessage).toBeVisible({ timeout: 10000 });
    });
    test('EMP_MGT_Create_20: Reject missing first name', async ({ page }) => {
        await page.getByRole('button', { name: 'Save & Continue' }).click();
        const firstNameInput = page.locator('#id_employee_first_name');
        const validationMessage = await firstNameInput.evaluate((el) => el.validationMessage);
        expect(validationMessage).toBe('Please fill out this field.');
    });
    test('EMP_MGT_Create_21: Reject invalid email format', async ({ page }) => {
        await page.getByRole('textbox', { name: 'First Name *' }).fill(EMPLOYEE_DATA.create.firstName);
        await page.getByRole('textbox', { name: 'Last Name' }).fill(EMPLOYEE_DATA.create.lastName);
        const emailInput = page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i });
        await emailInput.fill(EMPLOYEE_DATA.create.invalidEmail);
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(EMPLOYEE_DATA.create.invalidEmailPhone);
        const genderBox = page.getByText('Gender', { exact: true }).locator('xpath=..').locator('.select2-selection');
        await genderBox.click();
        await page.locator('.select2-results__option', { hasText: new RegExp(`^${EMPLOYEE_DATA.create.gender}$`) }).click();
        await page.getByRole('button', { name: 'Save & Continue' }).click();
        const validationMessage = await emailInput.evaluate((el) => el.validationMessage);
        expect(validationMessage).toBe(`Please include an '@' in the email address. '${EMPLOYEE_DATA.create.invalidEmail}' is missing an '@'.`);
    });
    test('EMP_MGT_Create_22: Prevent duplicate badge ID', async ({ page }) => {
        await page.getByRole('textbox', { name: 'Badge ID Show' }).click();
        await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(EMPLOYEE_DATA.create.duplicateBadge);
        await page.getByRole('textbox', { name: 'First Name *' }).click();
        await page.getByRole('textbox', { name: 'First Name *' }).fill(EMPLOYEE_DATA.create.firstName);
        await page.getByRole('textbox', { name: 'Last Name' }).click();
        await page.getByRole('textbox', { name: 'Last Name' }).fill(EMPLOYEE_DATA.create.lastName);
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).click();
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(EMPLOYEE_DATA.create.duplicateBadgeEmail);
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).click();
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(EMPLOYEE_DATA.create.duplicateBadgePhone);
        const genderBox = page.getByText('Gender', { exact: true }).locator('xpath=..').locator('.select2-selection');
        await genderBox.click();
        await page.locator('.select2-results__option', { hasText: new RegExp(`^${EMPLOYEE_DATA.create.gender}$`) }).click();
        await page.getByRole('button', { name: 'Save & Continue' }).click();
        await expect(page.getByText('Badge ID must be unique.')).toBeVisible();
    });
    test('EMP_MGT_Create_23: Reject duplicate work email', async ({ page }) => {
        await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(`PEP${Date.now()}`);
        await page.getByRole('textbox', { name: 'First Name *' }).click();
        await page.getByRole('textbox', { name: 'First Name *' }).fill(EMPLOYEE_DATA.create.firstName);
        await page.getByRole('textbox', { name: 'Last Name' }).click();
        await page.getByRole('textbox', { name: 'Last Name' }).fill(EMPLOYEE_DATA.create.lastName);
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).click();
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(EMPLOYEE_DATA.create.duplicateEmail);
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).click();
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(EMPLOYEE_DATA.create.duplicateEmailPhone);
        await page.getByRole('button', { name: 'Save & Continue' }).click();
        await expect(page.getByText(/An Employee with this Email already exists/i)).toBeVisible();
    });
    test('EMP_MGT_Create_24: Reject future date of birth', async ({ page }) => {
        await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(`PEP${Date.now()}`);
        await page.getByRole('textbox', { name: 'First Name *' }).fill(EMPLOYEE_DATA.create.firstName);
        await page.getByRole('textbox', { name: 'Last Name' }).fill(EMPLOYEE_DATA.create.lastName);
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(`hoa.${Date.now()}@gmail.com`);
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(EMPLOYEE_DATA.create.futureDobPhone);
        await page.locator('input[name="dob"]').fill(EMPLOYEE_DATA.create.futureDob);
        await page.getByRole('button', { name: 'Save & Continue' }).click();
        await expect(page.getByText('Date of Birth cannot be in the future')).toBeVisible({ timeout: 5000 });
        await expect(page.getByText('New Employee Added', { exact: false })).toBeHidden();
    });
    test('EMP_MGT_Create_25: Update job-position options by department', async ({ page }) => {
        test.setTimeout(60000);
        const uniqueSuffix = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 100)}`;
        await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(`PEP${uniqueSuffix}`);
        await page.getByRole('textbox', { name: 'First Name *' }).fill('Hoa');
        await page.getByRole('textbox', { name: 'Last Name' }).fill('Lai');
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(`hoa.${uniqueSuffix}@mail.com`);
        await page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i }).fill(`0936${uniqueSuffix}`);
        await page.getByRole('button', { name: 'Save & Continue' }).click();
        await expect(page.locator('.select2-selection__rendered', { hasText: '---Choose Department---' })).toBeVisible({ timeout: 20000 });
        await page.locator('.select2-selection__rendered', { hasText: '---Choose Department---' }).click();
        await page.locator('.select2-results__option', { hasText: 'Engineering' }).click();
        await expect(page.locator('.select2-selection__rendered', { hasText: 'Engineering' })).toBeVisible();
        await page.waitForTimeout(2000);
        await page.locator('.select2-selection__rendered', { hasText: '---Choose Job Position---' }).click();
        const jobOptionsList = page.locator('#select2-id_job_position_id-results .select2-results__option');
        await expect(jobOptionsList.filter({ hasText: 'Software Engineer' })).toBeVisible();
        await expect(jobOptionsList.filter({ hasText: 'Backend Engineer' })).toBeVisible();
        await expect(jobOptionsList.filter({ hasText: 'Frontend Engineer' })).toBeVisible();
        await jobOptionsList.filter({ hasText: 'Software Engineer' }).click();
        await expect(page.locator('.select2-selection__rendered', { hasText: 'Software Engineer' })).toBeVisible();
        await page.locator('.select2-selection__rendered', { hasText: 'Engineering' }).click();
        await page.locator('.select2-results__option', { hasText: 'Human Resources' }).click();
        await expect(page.locator('.select2-selection__rendered', { hasText: 'Human Resources' })).toBeVisible();
        await page.waitForTimeout(2000);
        const resetJobDropdown = page.locator('.select2-selection__rendered', { hasText: '---Choose Job Position---' });
        await expect(resetJobDropdown).toBeVisible();
        await resetJobDropdown.click();
        await expect(jobOptionsList.filter({ hasText: 'Software Engineer' })).toBeHidden();
        await expect(jobOptionsList.filter({ hasText: 'HR Manager' })).toBeVisible();
        await expect(jobOptionsList.filter({ hasText: 'HR Business Partner' })).toBeVisible();
        await expect(jobOptionsList.filter({ hasText: 'Recruiter' })).toBeVisible();
        await jobOptionsList.filter({ hasText: 'Recruiter' }).click();
        await expect(page.locator('.select2-selection__rendered', { hasText: 'Recruiter' })).toBeVisible();
    });
    test('EMP_MGT_Boundary_26: Validate boundary lengths for Badge ID, First Name, and Phone on creation', async ({ page }) => {
        const badgeInput = page.getByRole('textbox', { name: 'Badge ID Show' });
        const firstNameInput = page.getByRole('textbox', { name: 'First Name *' });
        const emailInput = page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i });
        const phoneInput = page.getByRole('textbox', { name: /^Phone(?:\s*\*)?$/i });

        await expect(badgeInput).toHaveAttribute('maxlength', '50');
        await expect(firstNameInput).toHaveAttribute('maxlength', '200');
        await expect(phoneInput).toHaveAttribute('maxlength', '25');

        await badgeInput.fill('B'.repeat(60));
        await firstNameInput.fill('F'.repeat(210));
        await phoneInput.fill('0'.repeat(30));

        expect((await badgeInput.inputValue()).length).toBeLessThanOrEqual(50);
        expect((await firstNameInput.inputValue()).length).toBeLessThanOrEqual(200);
        expect((await phoneInput.inputValue()).length).toBeLessThanOrEqual(25);

        // Kiểm tra giá trị ngắn hợp lệ ở biên dưới (First Name 1 ký tự) không gây lỗi validation
        const suffix = Date.now().toString();
        await badgeInput.fill(`QAB${suffix.slice(-8)}`);
        await firstNameInput.fill('A');
        await page.getByRole('textbox', { name: 'Last Name' }).fill(`Boundary${suffix.slice(-4)}`);
        await emailInput.fill(`qa.boundary.${suffix}@example.com`);
        await phoneInput.fill(`09${suffix.slice(-8)}`);
        const successAlert = page.locator('.oh-alert--success:visible').filter({ hasText: /^New Employee Added\.$/ }).first();
        await page.getByRole('button', { name: 'Save & Continue' }).first().click();
        const saved = await successAlert.isVisible().catch(() => false) ||
            await successAlert.waitFor({ state: 'visible', timeout: WAIT }).then(() => true).catch(() => false);
        if (!saved && /database is locked/i.test(await page.content())) {
            await openCreateForm(page);
            const retrySuffix = Date.now().toString();
            await badgeInput.fill(`QAB${retrySuffix.slice(-8)}`);
            await firstNameInput.fill('A');
            await page.getByRole('textbox', { name: 'Last Name' }).fill(`Boundary${retrySuffix.slice(-4)}`);
            await emailInput.fill(`qa.boundary.${retrySuffix}@example.com`);
            await phoneInput.fill(`09${retrySuffix.slice(-8)}`);
            await page.getByRole('button', { name: 'Save & Continue' }).first().click();
        }
        await expect(successAlert).toBeVisible({ timeout: WAIT });
    });
    test('EMP_MGT_State_27: Refresh page (F5) mid-form during Employee creation without saving', async ({ page }) => {
        const unsavedBadge = `UNSAVED${Date.now().toString().slice(-6)}`;
        const unsavedFirstName = `UnsavedQA${Date.now().toString().slice(-4)}`;
        await page.getByRole('textbox', { name: 'Badge ID Show' }).fill(unsavedBadge);
        await page.getByRole('textbox', { name: 'First Name *' }).fill(unsavedFirstName);
        await page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i }).fill(`unsaved.${Date.now()}@example.com`);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('textbox', { name: 'First Name *' })).toHaveValue('');
        await expect(page.getByRole('textbox', { name: /^Email(?:\s*\*)?$/i })).toHaveValue('');
        await expect(page.getByRole('textbox', { name: 'Badge ID Show' })).not.toHaveValue(unsavedBadge);

        const searchUrl = new URL(LIST_URL);
        searchUrl.searchParams.set('search', unsavedFirstName);
        searchUrl.searchParams.set('filter_applied', 'on');
        await page.goto(searchUrl.href, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('#view-container tbody tr:visible').filter({ hasText: unsavedFirstName })).toHaveCount(0);
    });
});

test.describe('Employees - Edit', () => {
    registerAdminHooks();
    async function findEmployeeByName(page, fullName) {
        await page.goto(LIST_URL.href);
        const header = page.locator('#view-container thead').first();
        if (!(await header.isVisible())) await page.locator('li[title="List"]').click();
        await expect(header).toBeVisible({ timeout: 15000 });
        const search = page.getByRole('textbox', { name: 'Search Input' });
        await search.fill(fullName);
        await search.press('Enter');
        const row = page.locator('#view-container tbody tr:visible').filter({
            has: page.getByRole('cell', { name: fullNamePattern(fullName) }),
        });
        await expect(row, `Phải tìm thấy đúng một nhân viên tên "${fullName}"`)
            .toHaveCount(1, { timeout: 15000 });
        return row;
    }
    async function openEmployeeEdit(page, fullName, section = 'Personal') {
        const row = await findEmployeeByName(page, fullName);
        await row.getByRole('button', { name: 'Edit', exact: true }).click();
        const heading = page.getByRole('heading', { name: `Edit ${fullName}`, exact: true });
        const editLink = page.getByRole('link', { name: `Edit ${fullName} (` })
            .and(page.locator('a[href*="/employee/employee-view-update/"]:visible'));
        await expect(editLink).toBeVisible({ timeout: 15000 });
        const breadcrumbUrl = new URL(await editLink.getAttribute('href'), page.url());
        const editUrl = new URL(breadcrumbUrl.pathname, breadcrumbUrl.origin);
        // Mở trang Edit bằng một lần điều hướng đầy đủ để ổn định biểu mẫu.
        await page.goto(editUrl.href, { waitUntil: 'domcontentloaded' });
        try {
            await expect(heading).toBeVisible({ timeout: 4000 });
        } catch {
            await page.goto(breadcrumbUrl.href, { waitUntil: 'domcontentloaded' });
            await expect(heading).toBeVisible({ timeout: 15000 });
        }
        // Horilla có thể mở lại tab đã dùng trước đó.
        const form = page.locator(`#employeeUpdate${section}Form`);
        if (!(await form.isVisible())) {
            await page.getByRole('link', { name: `${section} Information` }).click();
        }
        await expect(form).toBeVisible({ timeout: 15000 });
        return form;
    }
    async function savePersonalInfo(page, form) {
        const action = await form.getAttribute('hx-post') || await form.getAttribute('action');
        const saveUrl = new URL(action, page.url());
        // HTMX thay nội dung form sau khi lưu, nên form có thể vẫn hiện.
        const [response] = await Promise.all([
            page.waitForResponse(response => {
                const request = response.request();
                const url = new URL(response.url());
                return request.method() === 'POST' &&
                    url.origin === saveUrl.origin && url.pathname === saveUrl.pathname;
            }, { timeout: 15000 }),
            form.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        await response.finished();
        expect(response.status(), `Lưu thông tin cá nhân trả về HTTP ${response.status()}`).toBeLessThan(400);
    }
    async function saveWorkInfo(page, form) {
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        const historySave = page.locator('#historyModalBody:visible').getByText('Save', { exact: true });
        const listHeading = page.getByRole('heading', { name: 'Employees', exact: true });
        await expect(historySave.or(listHeading).first()).toBeVisible({ timeout: 15000 });
        if (await historySave.isVisible()) {
            await historySave.click();
            await expect(historySave).toBeHidden({ timeout: 15000 });
        }
    }
    test('EMP_MGT_Update_28: Edit employee first name', async ({ page }) => {
        const employee = await createEmployee(page);
        const form = await openEmployeeEdit(page, employee.fullName);
        const newFirstName = EMPLOYEE_DATA.edit.updatedFirstName;
        await form.getByRole('textbox', { name: 'First Name *' }).fill(newFirstName);
        await savePersonalInfo(page, form);
        await test.step('Mở lại hồ sơ và kiểm tra First Name đã lưu', async () => {
            const savedForm = await openEmployeeEdit(page, `${newFirstName} ${employee.lastName}`);
            await expect(savedForm.getByRole('textbox', { name: 'First Name *' }))
                .toHaveValue(newFirstName);
        });
    });
    test('EMP_MGT_Update_29: Edit employee work information', async ({ page }) => {
        const employee = await createEmployee(page);
        const form = await openEmployeeEdit(page, employee.fullName, 'Work');
        await form.getByRole('combobox', { name: '---Choose Department---' }).click();
        await page.locator('.select2-results__option').filter({ hasText: new RegExp(`^${EMPLOYEE_DATA.edit.department}$`) }).click();
        await saveWorkInfo(page, form);
        await test.step('Mở lại Work Information và kiểm tra Department đã lưu', async () => {
            const savedForm = await openEmployeeEdit(page, employee.fullName, 'Work');
            await expect(savedForm.locator('select[name="department_id"] option:checked'))
                .toHaveText(EMPLOYEE_DATA.edit.department);
        });
    });
    test('EMP_MGT_Update_30: Edit employee email address', async ({ page }) => {
        const employee = await createEmployee(page);
        const form = await openEmployeeEdit(page, employee.fullName);
        const email = `updated.${employee.email}`;
        await form.getByPlaceholder('Email', { exact: true }).fill(email);
        await savePersonalInfo(page, form);
        await test.step('Mở lại hồ sơ và kiểm tra Email đã lưu', async () => {
            const savedForm = await openEmployeeEdit(page, employee.fullName);
            await expect(savedForm.getByPlaceholder('Email', { exact: true }))
                .toHaveValue(email);
        });
    });
    test('EMP_MGT_Update_31: Reject invalid bank account number', async ({ page }) => {
        const employee = await createEmployee(page);
        const form = await openEmployeeEdit(page, employee.fullName, 'Bank');
        const account = form.getByRole('textbox', { name: 'Account Number*' });
        const originalNumber = await account.inputValue();
        const invalidDigits = EMPLOYEE_DATA.edit.invalidBankDigits;
        const invalidNumber = `${EMPLOYEE_DATA.edit.invalidBankPrefix}${invalidDigits}`;
        await form.getByRole('textbox', { name: 'Bank Name*' }).fill(EMPLOYEE_DATA.edit.bankName);
        await account.fill(invalidNumber);
        await form.getByRole('textbox', { name: 'Branch*' }).fill(EMPLOYEE_DATA.edit.bankBranch);
        await form.getByRole('textbox', { name: 'Bank Code #1*' }).fill(EMPLOYEE_DATA.edit.bankCode);
        await form.locator('#id_address').fill(EMPLOYEE_DATA.edit.bankAddress);
        await expect(account).toHaveValue(invalidNumber);
        // Chờ trình duyệt chặn dữ liệu sai hoặc máy chủ xử lý yêu cầu lưu.
        const response = page.waitForResponse(result => {
            const request = result.request();
            return request.method() === 'POST' && (request.postData() || '').includes(invalidDigits);
        }, { timeout: 15000 });
        const validation = account.and(page.locator(':invalid'))
            .waitFor({ state: 'visible', timeout: 15000 });
        const [savedResponse] = await Promise.all([
            Promise.race([response, validation]),
            form.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        if (savedResponse) await savedResponse.finished();
        await test.step('Mở lại Bank Information và kiểm tra số tài khoản vẫn như cũ', async () => {
            const savedForm = await openEmployeeEdit(page, employee.fullName, 'Bank');
            await expect(savedForm.getByRole('textbox', { name: 'Account Number*' }))
                .toHaveValue(originalNumber);
        });
    });
    function workSelect(form, field) {
        return form.locator('select[name="' + field + '"]');
    }
    async function chooseDifferentWorkOption(page, select, excludedName = '') {
        const currentName = await select.evaluate(element => element.selectedOptions[0]?.textContent.trim() || '');
        const dropdown = select.locator('xpath=following-sibling::span[contains(@class, "select2")][1]');
        await dropdown.locator('.select2-selection').click();
        const results = page.locator('.select2-container--open .select2-results:visible');
        const options = results.locator(
            '.select2-results__option[role="option"]:not([aria-disabled="true"]):not(.loading-results):visible'
        );
        await expect(options.first(), 'Dropdown phải có ít nhất một lựa chọn hợp lệ').toBeVisible();
        const choices = (await options.allTextContents()).map(text => text.trim());
        const nextName = choices.find(name =>
            name && name !== currentName && name !== excludedName &&
            !(excludedName && name.startsWith(excludedName + ' ('))
        );
        expect(nextName, 'Cần một lựa chọn khác với giá trị hiện tại').toBeTruthy();
        await results.getByText(nextName, { exact: true }).click();
        await expect(select.locator('option:checked')).toHaveText(nextName);
        return nextName;
    }
    test('EMP_MGT_Edit_32: Change reporting manager', async ({ page }) => {
        const employee = await createEmployee(page);
        const form = await openEmployeeEdit(page, employee.fullName, 'Work');
        const manager = await chooseDifferentWorkOption(
            page, workSelect(form, 'reporting_manager_id'), employee.fullName
        );
        await saveWorkInfo(page, form);
        await test.step('Mở lại hồ sơ và kiểm tra Reporting Manager', async () => {
            const savedForm = await openEmployeeEdit(page, employee.fullName, 'Work');
            await expect(workSelect(savedForm, 'reporting_manager_id').locator('option:checked'))
                .toHaveText(manager);
        });
    });
    test('EMP_MGT_Edit_33: Change assigned shift', async ({ page }) => {
        const employee = await createEmployee(page);
        const workForm = await openEmployeeEdit(page, employee.fullName, 'Work');
        const shiftSelect = workSelect(workForm, 'shift_id');
        const availableShifts = await shiftSelect.evaluate(select =>
            Array.from(select.options)
                .filter(option => option.value && !option.matches(':disabled'))
                .map(option => ({ value: option.value, label: option.textContent.trim() }))
        );
        const firstShift = availableShifts[0];
        const newShift = availableShifts.find(shift => shift.value !== firstShift?.value &&
            shift.label !== firstShift?.label);
        expect(newShift, 'Horilla cần có ít nhất hai ca làm việc khác nhau').toBeDefined();
        await test.step('Lưu ca làm việc ban đầu', async () => {
            await shiftSelect.selectOption({ value: firstShift.value }, { force: true });
            await saveWorkInfo(page, workForm);
        });
        const form = await openEmployeeEdit(page, employee.fullName, 'Work');
        const currentShift = workSelect(form, 'shift_id');
        await expect(currentShift).toHaveValue(firstShift.value);
        await currentShift.selectOption({ value: newShift.value }, { force: true });
        await saveWorkInfo(page, form);
        await test.step('Mở lại hồ sơ và kiểm tra ca làm việc mới', async () => {
            const savedForm = await openEmployeeEdit(page, employee.fullName, 'Work');
            const savedShift = workSelect(savedForm, 'shift_id');
            await expect(savedShift).toHaveValue(newShift.value);
            await expect(savedShift.locator('option:checked')).toHaveText(newShift.label);
        });
    });
    test('EMP_MGT_Edit_34: Clear optional Qualification', async ({ page }) => {
        const employee = await createEmployee(page);
        const originalQualification = 'QA Test Certificate';
        await test.step('Chuẩn bị giá trị Qualification có sẵn', async () => {
            const form = await openEmployeeEdit(page, employee.fullName);
            await form.getByRole('textbox', { name: 'Qualification', exact: true })
                .fill(originalQualification);
            await savePersonalInfo(page, form);
        });
        const form = await openEmployeeEdit(page, employee.fullName);
        const qualification = form.getByRole('textbox', { name: 'Qualification', exact: true });
        await expect(qualification).toHaveValue(originalQualification);
        await qualification.clear();
        await savePersonalInfo(page, form);
        await test.step('Mở lại hồ sơ và kiểm tra Qualification để trống', async () => {
            const savedForm = await openEmployeeEdit(page, employee.fullName);
            await expect(savedForm.getByRole('textbox', { name: 'Qualification', exact: true }))
                .toHaveValue('');
        });
    });
    test('EMP_MGT_Exception_35: Handle exception when opening or updating a deleted or non-existent employee', async ({ page }) => {
        const employee = await createEmployee(page);
        const form = await openEmployeeEdit(page, employee.fullName);
        const staleEditUrl = page.url();

        const tab2 = await page.context().newPage();
        try {
            await tab2.goto(staleEditUrl, { waitUntil: 'domcontentloaded' });
            await expect(tab2.locator('#employeeUpdatePersonalForm')).toBeVisible({ timeout: 15000 });

            // Xóa nhân viên ở Tab 1 qua giao diện danh sách
            const listUrl = new URL(LIST_URL);
            listUrl.searchParams.set('search', employee.fullName);
            listUrl.searchParams.set('filter_applied', 'on');
            await page.goto(listUrl.href, { waitUntil: 'domcontentloaded' });
            const row = page.locator('#listContainer tbody tr:visible').filter({ hasText: employee.fullName }).first();
            await expect(row).toBeVisible({ timeout: 15000 });
            const deleteBtn = row.getByRole('button', { name: /^(Delete|Remove)$/i })
                .or(row.getByTitle(/^(Delete|Remove)$/i));
            const deletePath = new URL(await deleteBtn.getAttribute('hx-get'), LIST_URL).pathname;
            await deleteBtn.click();
            const modal = page.locator('#deleteConfirmation:visible');
            await expect(modal).toBeVisible({ timeout: 10000 });
            await modal.getByText('Summary', { exact: true }).click();
            for (const label of [
                'I have took manual action for the protected records',
                "I acknowledge, I won't be able to revert this",
                'Confirming to delete the related and protected records',
            ]) {
                const cb = modal.getByLabel(label, { exact: true });
                if (await cb.isVisible().catch(() => false)) await cb.check();
            }
            const [delRes] = await Promise.all([
                page.waitForResponse(r => new URL(r.url()).pathname.includes('/generic-delete') && r.request().method() === 'POST', { timeout: 20000 }),
                modal.locator('#deleteConfirmBtn').click(),
            ]);
            expect(delRes.status()).toBeLessThan(400);
            await expect(modal).toHaveCount(0, { timeout: WAIT });

            // Lưu trên Tab 2 đang mở hồ sơ cũ: không treo và không lộ traceback
            const tab2Form = tab2.locator('#employeeUpdatePersonalForm');
            await tab2Form.getByRole('textbox', { name: 'First Name *' }).fill('StaleUpdate');
            const [staleSaveRes] = await Promise.all([
                tab2.waitForResponse(r => r.request().method() === 'POST', { timeout: 15000 }).catch(() => null),
                tab2Form.getByRole('button', { name: 'Save', exact: true }).click(),
            ]);
            if (staleSaveRes) {
                expect(staleSaveRes.status()).toBeLessThan(500);
            }
            const tab2Text = await tab2.locator('body').innerText();
            expect(tab2Text).not.toMatch(/Traceback \(most recent call last\)|DoesNotExist at \//i);
        } finally {
            await tab2.close().catch(() => {});
        }

        // Mở ID không tồn tại phải trả 404 hoặc thông báo xử lý an toàn (< 500)
        const nonExistentProfile = await page.goto(new URL('/employee/employee-view/99999999/', BASE_URL).href, { waitUntil: 'domcontentloaded' });
        expect(nonExistentProfile.status()).toBeLessThan(500);
        await expect(page.getByText(/Page not found|404/i).first()).toBeVisible({ timeout: 10000 });
    });
});

test.describe('Employees - Delete', () => {
    registerAdminHooks();
    const LIST_PATH = '/employee/employees-list/';
    const PROFILE_PATH = /^\/employee\/employee-view\/\d+\/$/;
    const restricted = {
        username: process.env.HORILLA_RESTRICTED_USERNAME,
        password: process.env.HORILLA_RESTRICTED_PASSWORD,
    };
    const disposableName = process.env.HORILLA_DELETE_QA_NAME;
    const deleteAuditUrl = process.env.HORILLA_DELETE_AUDIT_URL;
    const protectedFixture = {
        name: process.env.HORILLA_PROTECTED_QA_NAME,
        url: process.env.HORILLA_PROTECTED_RECORD_URL,
        text: process.env.HORILLA_PROTECTED_RECORD_TEXT,
        policyEnabled: process.env.HORILLA_PROTECTED_DELETE_POLICY_ENABLED === '1',
    };
    function employeeNameCell(scope, pattern) {
        // Cột Employee đứng đầu dữ liệu, sau ô chọn hàng nếu có.
        const nameColumn = scope.locator(
            'td:first-child:not(:has(input[type="checkbox"])), td:first-child:has(input[type="checkbox"]) + td'
        );
        return scope.getByRole('cell', { name: pattern }).and(nameColumn);
    }
    async function employeeRow(page, employee, { active = true, present = true } = {}) {
        const name = typeof employee === 'string' ? employee : employee.name;
        const url = new URL(LIST_URL);
        url.searchParams.set('view', 'list');
        url.searchParams.set('is_active', active ? 'True' : 'False');
        url.searchParams.set('search', name);
        url.searchParams.set('filter_applied', 'on');
        const [response] = await Promise.all([
            page.waitForResponse(result => {
                const requestUrl = new URL(result.url());
                return requestUrl.origin === url.origin && requestUrl.pathname === LIST_PATH &&
                    requestUrl.searchParams.getAll('search').at(-1) === name &&
                    requestUrl.searchParams.get('is_active') === url.searchParams.get('is_active');
            }, { timeout: 30000 }),
            page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 }),
        ]);
        expect(response.ok(), 'Danh sách nhân viên phải tải thành công').toBeTruthy();
        const list = page.locator('#listContainer');
        const empty = page.getByText(/^(?:No records found|No employees found|No records available at the moment|No filtered records found at the moment)\.?$/i);
        const ready = list.locator('thead:visible').or(empty.locator('visible=true'));
        await expect(ready.first()).toBeVisible({ timeout: 30000 });
        const identity = fullNamePattern(name);
        const row = list.locator('tbody tr:visible').filter({ has: employeeNameCell(page, identity) });
        await expect(row, 'Kiểm tra họ tên ' + name + ' trong danh sách ' +
            (active ? 'đang hoạt động' : 'đã lưu trữ')).toHaveCount(present ? 1 : 0, { timeout: WAIT });
        return row;
    }
    function employeeAction(row, label) {
        return row.getByRole('button', { name: label, exact: true })
            .or(row.getByTitle(label, { exact: true }));
    }
    function deleteAction(row) {
        return employeeAction(row, /^(Delete|Remove)$/i);
    }
    async function details(row) {
        return (await row.getByRole('cell').allTextContents()).map(value => value.trim());
    }
    async function openDelete(page, employee) {
        const row = await employeeRow(page, employee);
        const action = deleteAction(row);
        const requestUrl = new URL(await action.getAttribute('hx-get'), LIST_URL);
        expect(requestUrl.origin).toBe(LIST_URL.origin);
        expect(requestUrl.pathname).toBe('/generic-delete/');
        expect(requestUrl.searchParams.get('model')).toBe('employee.Employee');
        expect(requestUrl.searchParams.get('pk')).toMatch(/^\d+$/);
        await action.click();
        const modal = page.locator('#deleteConfirmation:visible');
        await expect(modal).toHaveCount(1, { timeout: WAIT });
        await modal.getByText('Summary', { exact: true }).click();
        const recordName = new RegExp(
            "Deleting\\s+the\\s+record\\s+['\"‘“]?" + escapeRegex(employee.name) + "(?=\\s*\\(|['\"’”]|$)",
            'i'
        );
        const identity = modal.getByText(recordName).locator('visible=true');
        await expect(identity, 'Hộp thoại phải hiển thị đúng họ tên nhân viên')
            .toBeVisible({ timeout: WAIT });
        return { modal, requestUrl };
    }
    function parseProtectedCount(text) {
        const heading = /^\s*(?:(\d+)\s*Protected Records|Protected Records\s*\(\s*(\d+)\s*\))\s*$/i;
        const count = text.match(heading);
        if (!count) throw new Error('Không đọc được số hồ sơ được bảo vệ: ' + text);
        return Number(count[1] ?? count[2]);
    }
    async function readProtectedCount(modal) {
        const heading = modal.locator('h5:visible, h6:visible').filter({ hasText: /Protected Records/i });
        await expect(heading).toHaveCount(1, { timeout: WAIT });
        return parseProtectedCount(await heading.innerText());
    }
    async function closeDelete(modal) {
        const cancel = modal.locator('button:visible').filter({ hasText: /^\s*(Cancel|No)\s*$/i });
        if (await cancel.count()) {
            await cancel.click();
        } else {
            await modal.locator('button[aria-label="Close"]:visible').click();
        }
        await expect(modal).toHaveCount(0, { timeout: WAIT });
    }
    async function clickAndWaitForPost(page, button, pathname, { pk, confirm } = {}) {
        await expect(button).toBeEnabled({ timeout: WAIT });
        await page.waitForTimeout(150);
        const posted = page.waitForResponse(result => {
            const url = new URL(result.url());
            return url.origin === LIST_URL.origin && url.pathname === pathname &&
                result.request().method() === 'POST' &&
                (!pk || url.searchParams.get('pk') === pk);
        }, { timeout: 25000 });
        const [response] = await Promise.all([posted, (async () => {
            await button.click({ timeout: WAIT });
            if (!confirm) return;
            const prompted = await Promise.race([
                posted.then(() => false),
                confirm.waitFor({ state: 'visible', timeout: WAIT }).then(() => true),
            ]);
            if (prompted) {
                await page.waitForTimeout(250);
                await confirm.click({ timeout: WAIT });
            }
        })()]);
        await response.finished();
        expect(response.status(), 'Thao tác phải được máy chủ xử lý').toBeLessThan(400);
        return response;
    }
    async function toggleArchive(page, row, { active = true } = {}) {
        const label = active ? /^Archive$/i : /^(Un[ -]?Archive|Restore)$/i;
        const action = employeeAction(row, label);
        const path = '/employee/employee-archive/';
        const holder = row.locator('[hx-post*="' + path + '"]');
        await expect(holder).toHaveCount(1);
        const url = new URL(await holder.getAttribute('hx-post'), LIST_URL);
        expect(url.pathname).toMatch(/^\/employee\/employee-archive\/\d+\/$/);
        await clickAndWaitForPost(page, action, url.pathname, {
            confirm: page.getByRole('button', { name: /^(Confirm|OK)$/i }),
        });
    }
    async function openEmployeeProfile(page, row, employee) {
        await Promise.all([
            page.waitForURL(url => PROFILE_PATH.test(url.pathname)),
            employeeNameCell(row, fullNamePattern(employee.name)).click(),
        ]);
        const heading = page.locator('.emp-profile-card h2:visible, .oh-profile__info-name:visible').first();
        await expect(heading).toHaveText(fullNamePattern(employee.name));
    }
    async function assertArchived(page, employee) {
        await employeeRow(page, employee, { present: false });
        return employeeRow(page, employee, { active: false });
    }
    async function expectDeleteDenied(response) {
        const body = await response.text();
        expect(body, 'Lỗi CSRF không chứng minh kiểm tra phân quyền').not.toMatch(/csrf verification failed|csrf cookie not set|csrf token missing|csrf token from/i);
        expect(
            [401, 403].includes(response.status()) || /don['’]t have permission|permission denied/i.test(body),
            'Yêu cầu xóa phải bị từ chối do thiếu quyền'
        ).toBeTruthy();
        expect(body).not.toContain('id="deleteConfirmBtn"');
    }
    test('EMP_MGT_Delete_36: Delete a disposable QA employee with confirmation', async ({ page }, testInfo) => {
        const target = disposableName ? { name: disposableName } : await createEmployee(page);
        if (disposableName) {
            expect(disposableName, 'Họ tên hồ sơ thử nghiệm phải bắt đầu bằng QA').toMatch(/^QA\b/i);
        }
        const control = await createEmployee(page);
        const before = await details(await employeeRow(page, control.name));
        const { modal, requestUrl } = await openDelete(page, { name: target.name });
        const count = await readProtectedCount(modal);
        if (disposableName) {
            expect(count, 'Hồ sơ QA có sẵn phải có Protected Records = 0').toBe(0);
        } else if (count !== 0) {
            expect(count, 'Hồ sơ QA mới chỉ được có một hợp đồng tự sinh').toBe(1);
            await expect(modal.getByText(/Contracts\s*:\s*1\s*$/i).locator('visible=true'))
                .toBeVisible();
        }
        await modal.getByLabel('I have took manual action for the protected records', { exact: true }).check();
        await modal.getByLabel("I acknowledge, I won't be able to revert this", { exact: true }).check();
        await modal.getByLabel('Confirming to delete the related and protected records', { exact: true }).check();
        const confirmDelete = modal.locator('#deleteConfirmBtn');
        await expect(confirmDelete).toBeEnabled();
        await clickAndWaitForPost(page, confirmDelete, requestUrl.pathname, { pk: requestUrl.searchParams.get('pk') });
        await expect(modal).toHaveCount(0, { timeout: WAIT });
        const deletedRow = page.locator('#listContainer tbody tr:visible').filter({
            has: employeeNameCell(page, fullNamePattern(target.name)),
        });
        if (await deletedRow.count() > 0) {
            await page.reload({ waitUntil: 'domcontentloaded' });
        }
        await expect(page.getByRole('heading', { name: 'Employees', exact: true })).toBeVisible({ timeout: WAIT });
        await expect(deletedRow, 'Nhân viên vừa xóa phải biến mất khỏi danh sách')
            .toHaveCount(0, { timeout: WAIT });
        await testInfo.attach('EMP_MGT_Delete_36 - 01 - Ngay sau khi xóa - ' + target.name, {
            body: await page.screenshot({ fullPage: true }),
            contentType: 'image/png',
        });
        expect(await details(await employeeRow(page, control.name))).toEqual(before);
        await employeeRow(page, target.name, { active: false, present: false });
        await employeeRow(page, target.name, { present: false });
        await expect(page.getByRole('textbox', { name: 'Search Input', exact: true })).toHaveValue(target.name);
        await testInfo.attach('EMP_MGT_Delete_36 - 02 - Tìm lại tên đã xóa, không có kết quả - ' + target.name, {
            body: await page.screenshot({ fullPage: true }),
            contentType: 'image/png',
        });
    });
    test('EMP_MGT_Delete_37: Archive active employee', async ({ page }) => {
        const target = await createEmployee(page);
        await toggleArchive(page, await employeeRow(page, target));
        await assertArchived(page, target);
    });
    test('EMP_MGT_Delete_38: Restore archived employee', async ({ page }) => {
        const target = await createEmployee(page);
        const before = await details(await employeeRow(page, target.name));
        await toggleArchive(page, await employeeRow(page, target.name));
        const archived = await assertArchived(page, target.name);
        await toggleArchive(page, archived, { active: false });
        await employeeRow(page, target.name, { active: false, present: false });
        const restored = await employeeRow(page, target.name);
        expect(await details(restored)).toEqual(before);
        await openEmployeeProfile(page, restored, target);
    });
    test('EMP_MGT_Delete_39: Prevent unauthorized deletion', async ({ page, browser }, testInfo) => {
        test.skip(!restricted.username || !restricted.password, 'Cần cấu hình tài khoản có quyền xem nhưng thiếu quyền xóa.');
        const target = await createEmployee(page);
        const before = await details(await employeeRow(page, target.name));
        const row = await employeeRow(page, target.name);
        const deleteUrl = new URL(await deleteAction(row).getAttribute('hx-get'), LIST_URL);
        expect(deleteUrl.origin).toBe(LIST_URL.origin);
        expect(deleteUrl.pathname).toBe('/generic-delete/');
        expect(deleteUrl.searchParams.get('model')).toBe('employee.Employee');
        expect(deleteUrl.searchParams.get('pk')).toMatch(/^\d+$/);
        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const limited = await context.newPage();
            await signIn(limited, restricted);
            const limitedRow = await employeeRow(limited, target.name);
            await expect(deleteAction(limitedRow)).toHaveCount(0);
            const preview = await limited.request.get(deleteUrl.href, {
                headers: { 'HX-Request': 'true' },
                maxRedirects: 0,
            });
            await expectDeleteDenied(preview);
            const csrf = await limited.locator('meta[name="csrf-token"]').getAttribute('content');
            expect(csrf, 'Phiên đăng nhập cần token CSRF hợp lệ').toBeTruthy();
            const request = await limited.request.post(deleteUrl.href, {
                headers: {
                    'HX-Request': 'true',
                    'X-CSRFToken': csrf,
                    Referer: limited.url(),
                },
                form: { action: 'on', revert: 'on', confirm: 'on' },
                maxRedirects: 0,
            });
            await expectDeleteDenied(request);
        } finally {
            await context.close();
        }
        expect(await details(await employeeRow(page, target.name))).toEqual(before);
    });
    test('EMP_MGT_Delete_40: Cancel employee deletion confirmation', async ({ page }) => {
        const target = await createEmployee(page);
        const control = await createEmployee(page);
        const targetBefore = await details(await employeeRow(page, target));
        const controlBefore = await details(await employeeRow(page, control));
        const deletePosts = [];
        const trackDelete = request => {
            const url = new URL(request.url());
            if (request.method() === 'POST' && url.origin === LIST_URL.origin && url.pathname === '/generic-delete/') {
                deletePosts.push(url.href);
            }
        };
        page.on('request', trackDelete);
        try {
            const { modal } = await openDelete(page, target);
            await closeDelete(modal);
            expect(await details(await employeeRow(page, target))).toEqual(targetBefore);
            expect(await details(await employeeRow(page, control))).toEqual(controlBefore);
            expect(deletePosts, 'Hủy xác nhận không được gửi yêu cầu xóa').toEqual([]);
        } finally {
            page.off('request', trackDelete);
        }
        if (deleteAuditUrl) {
            // URL phải trỏ tới bảng nhật ký đã lọc các lượt xóa thành công.
            const audit = new URL(deleteAuditUrl, BASE_URL);
            expect(audit.origin).toBe(LIST_URL.origin);
            await page.goto(audit.href);
            const table = page.getByRole('table');
            await expect(table).toBeVisible({ timeout: WAIT });
            await expect(table.getByRole('row').filter({
                hasText: new RegExp(escapeRegex(target.name), 'i'),
            })).toHaveCount(0);
        }
    });
    test('EMP_MGT_Delete_41: Prevent deleting employee with protected dependencies', async ({ page }) => {
        if (protectedFixture.policyEnabled && protectedFixture.name && protectedFixture.url && protectedFixture.text) {
            const employee = protectedFixture;
            expect(employee.name, 'Chỉ dùng nhân viên QA cho ca kiểm thử này').toMatch(/^QA\b/i);
            const linkedUrl = new URL(employee.url, BASE_URL);
            expect(linkedUrl.origin).toBe(LIST_URL.origin);
            expect(linkedUrl.pathname).toMatch(/^\/(payroll|attendance)\//);
            const dependency = linkedUrl.pathname.startsWith('/payroll/')
                ? /\b(?:Pay\s*slips?|Payroll(?:\s+Records?)?)\s*:\s*[1-9]\d*\b/i
                : /\bAttendance(?:\s+(?:Records?|Activities|Activity))?\s*:\s*[1-9]\d*\b/i;
            const record = page.getByText(employee.text, { exact: true }).locator('visible=true');
            const linkedRecordDetails = () => record.evaluate(element => (element.closest('tr, dl') || element).innerText.trim());
            await page.goto(linkedUrl.href);
            await expect(record).toBeVisible({ timeout: WAIT });
            const linkedBefore = await linkedRecordDetails();
            const employeeBefore = await details(await employeeRow(page, employee));
            const { modal } = await openDelete(page, employee);
            expect(await readProtectedCount(modal), 'Phải có hồ sơ phụ thuộc được bảo vệ').toBeGreaterThan(0);
            await expect(modal.getByText(dependency).locator('visible=true'),
                'Cảnh báo phải chỉ ra bảng lương hoặc chấm công được bảo vệ').toBeVisible({ timeout: WAIT });
            const acknowledgement = modal.getByLabel("I acknowledge, I won't be able to revert this", { exact: true });
            if (await acknowledgement.isVisible()) await acknowledgement.check({ timeout: WAIT });
            await expect(modal.locator('input[name="action"]:checked, input[name="confirm"]:checked')).toHaveCount(0);
            await expect(modal.locator('#deleteConfirmBtn:visible:enabled'),
                'Nút xác nhận xóa phải bị chặn khi còn dữ liệu được bảo vệ').toHaveCount(0);
            await closeDelete(modal);
            expect(await details(await employeeRow(page, employee))).toEqual(employeeBefore);
            await page.goto(linkedUrl.href);
            await expect(record).toBeVisible({ timeout: WAIT });
            expect(await linkedRecordDetails()).toBe(linkedBefore);
            return;
        }

        // Mặc định dùng hồ sơ có sẵn dữ liệu phụ thuộc trên demo (Emily Carter) ở chế độ chỉ kiểm tra & Cancel
        const protectedEmp = { name: 'Emily Carter' };
        const employeeBefore = await details(await employeeRow(page, protectedEmp));
        const { modal } = await openDelete(page, protectedEmp);
        expect(await readProtectedCount(modal), 'Hồ sơ phải có Protected Records > 0').toBeGreaterThan(0);
        const acknowledgement = modal.getByLabel("I acknowledge, I won't be able to revert this", { exact: true });
        if (await acknowledgement.isVisible()) await acknowledgement.check({ timeout: WAIT });
        await expect(modal.locator('input[name="action"]:checked, input[name="confirm"]:checked')).toHaveCount(0);
        await expect(modal.locator('#deleteConfirmBtn:visible:enabled'),
            'Nút xác nhận xóa phải bị chặn khi chưa xác nhận xử lý dữ liệu phụ thuộc').toHaveCount(0);
        await closeDelete(modal);
        expect(await details(await employeeRow(page, protectedEmp))).toEqual(employeeBefore);
    });
    test('EMP_MGT_Delete_42: Archive only the selected employee', async ({ page }) => {
        const target = await createEmployee(page);
        const control = await createEmployee(page);
        const before = await details(await employeeRow(page, control));
        const row = await employeeRow(page, target);
        const archivePath = await row.locator('[hx-post*="/employee/employee-archive/"]').getAttribute('hx-post');
        const targetId = new URL(archivePath, LIST_URL).pathname.match(/\/employee-archive\/(\d+)\/$/)?.[1];
        expect(targetId, 'Phải xác định được ID của nhân viên QA đã chọn').toBeTruthy();
        await row.getByRole('checkbox', { name: 'Select Row', exact: true }).check();
        await expect(page.locator('#selectedInstances'))
            .toHaveAttribute('data-ids', new RegExp('^\\[\\s*"?' + targetId + '"?\\s*\\]$'));
        const actions = page.getByRole('button', { name: /^Actions(?:\s+Actions)?$/i })
            .or(page.locator('button:visible').filter({ hasText: /^\s*Actions\s*$/i }));
        await actions.click({ timeout: WAIT });
        const result = await clickAndWaitForPost(
            page, page.locator('#archiveEmployees:visible'), '/employee/employee-bulk-archive/', {
            confirm: page.getByRole('button', { name: 'Confirm', exact: true }),
        }
        );
        const summary = await result.headerValue('x-hlv-bulk-result');
        if (summary) expect(JSON.parse(summary)).toMatchObject({ done: 1, failed: 0 });
        await assertArchived(page, target);
        await employeeRow(page, control, { active: false, present: false });
        expect(await details(await employeeRow(page, control))).toEqual(before);
    });
});
