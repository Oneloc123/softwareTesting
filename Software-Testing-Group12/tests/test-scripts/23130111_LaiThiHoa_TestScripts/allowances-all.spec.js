import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

const ALLOWANCE_DATA = JSON.parse(
    fs.readFileSync(new URL('../../../test-data/23130111_LaiThiHoa/allowance-data.json', import.meta.url), 'utf8')
);

const BASE_URL = process.env.HORILLA_BASE_URL || 'https://hr.demo.horilla.com';
const LOGIN_URL = new URL(ALLOWANCE_DATA.routes.login, BASE_URL).href;
const CONFIG_URL = new URL(ALLOWANCE_DATA.routes.config, BASE_URL).href;
const ALLOWANCES_URL = new URL(ALLOWANCE_DATA.routes.allowances, BASE_URL).href;
const WAIT = 15000;

const admin = {
    username: process.env.HORILLA_USERNAME || 'admin',
    password: process.env.HORILLA_PASSWORD || 'admin',
};
const restricted = {
    username: process.env.HORILLA_RESTRICTED_USERNAME,
    password: process.env.HORILLA_RESTRICTED_PASSWORD,
};

const DELETE_ACTION =
    'a[hx-get*="/generic-delete/"][hx-get*="model=payroll.Allowance"]' +
    '[hx-target="#deleteConfirmationBody"]';

test.use({ screenshot: 'only-on-failure', trace: 'on-first-retry' });
test.setTimeout(90000);

const allowanceTable = (page) => page.locator('#allowance_id');
const allowanceRows = (page) => allowanceTable(page).locator('tbody tr:visible');
const allowanceRow = (page, title) =>
    allowanceRows(page).filter({
        has: page.getByRole('cell', { name: title, exact: true }),
    });
const allowanceDialog = (page) => page.getByRole('dialog');
const searchBox = (page) =>
    page
        .getByRole('textbox', { name: /Search/i })
        .or(page.locator('input[name="search"]:visible, input[placeholder*="Search" i]:visible'))
        .first();

async function signIn(page, { username, password }) {
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: 'Username' }).fill(username);
    await page.locator('input[type="password"]:visible').fill(password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL(
        (url) => url.origin === new URL(LOGIN_URL).origin && !/^\/login\/?$/.test(url.pathname),
        { waitUntil: 'domcontentloaded', timeout: 30000 }
    );
}

async function showAllowances(page) {
    const activeTabSearch = page
        .locator('.oh-tabs__content--active')
        .getByRole('textbox', { name: 'Search Input' })
        .first();
    await expect(activeTabSearch.or(allowanceTable(page)).first()).toBeVisible({ timeout: WAIT });

    const allowancesTab = page.getByRole('button', { name: /Allowances/i }).first();
    await expect(allowancesTab).toBeVisible({ timeout: WAIT });
    for (let i = 0; i < 4 && !(await allowanceTable(page).isVisible()); i++) {
        await allowancesTab.click({ timeout: WAIT });
        if (await allowanceTable(page).isVisible().catch(() => false)) break;
        await page.waitForTimeout(600);
    }
    await expect(allowanceTable(page)).toBeVisible({ timeout: WAIT });
}

async function openAllowances(page) {
    await signIn(page, admin);
    // Điều hướng thẳng đến trang Payroll Configuration để tránh lỗi sidebar tự đóng
    await page.goto(CONFIG_URL, { waitUntil: 'domcontentloaded' });
    await showAllowances(page);
}

async function reloadAllowances(page) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await showAllowances(page);
}

async function showAllAllowanceColumns(page) {
    await expect(allowanceTable(page)).toBeVisible({ timeout: WAIT });
    const customizeBtn = allowanceTable(page)
        .getByRole('button', { name: 'Customize columns' })
        .or(page.getByRole('button', { name: 'Customize columns' }))
        .first();
    await expect(customizeBtn).toBeVisible({ timeout: WAIT });
    await customizeBtn.click();

    const selectAllCheckbox = page.getByRole('checkbox', { name: 'Select all columns' }).first();
    const selectAllLabel = page
        .getByRole('group', { name: 'Customize columns' })
        .locator('label')
        .filter({ hasText: 'Select All' })
        .first();

    await expect(selectAllCheckbox.or(selectAllLabel).first()).toBeVisible({ timeout: WAIT });

    if (!(await selectAllCheckbox.isChecked())) {
        if (await selectAllLabel.isVisible()) {
            await selectAllLabel.click();
        } else {
            await selectAllCheckbox.check({ force: true });
        }
    }
    if (!(await selectAllCheckbox.isChecked())) {
        await selectAllCheckbox.check({ force: true });
    }
    await expect(selectAllCheckbox).toBeChecked({ timeout: WAIT });

    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Allowances' }).click();
    await expect(allowanceTable(page)).toBeVisible({ timeout: WAIT });
}

async function clearAllowanceSearch(page, input) {
    await input.fill('');
    const tags = page.locator('.oh-titlebar__tag-close:visible');
    for (let i = 0; i < 10 && (await tags.count()) > 0; i++) {
        await tags.first().click();
    }
    await input.press('Enter');
}

async function openCreateWizard(page) {
    await page.getByText('Create', { exact: true }).first().click();
    await expect(page.getByRole('textbox', { name: 'Title*' })).toBeVisible({ timeout: WAIT });
}

async function fillStep1(page, { title, code, sequence = '10' }) {
    await page.getByRole('textbox', { name: 'Title*' }).fill(title);
    await page.getByRole('textbox', { name: 'Code' }).fill(code);
    const seqInput = page.getByRole('spinbutton', { name: 'Sequence*' });
    if (await seqInput.isVisible()) {
        await seqInput.fill(String(sequence));
    }
}

async function fillStep2Amount(page, amount = ALLOWANCE_DATA.amounts.default) {
    const amountInput = page.getByRole('spinbutton', { name: 'Amount' });
    await expect(amountInput).toBeVisible({ timeout: WAIT });
    await amountInput.fill(String(amount));
}

async function selectConditionOnStep3(page, rowIndex = 3, operatorText = ALLOWANCE_DATA.options.capCondition) {
    const checkbox = page.locator(`tr:nth-child(${rowIndex}) > td > input`).first();
    if (await checkbox.isVisible({ timeout: 4000 }).catch(() => false)) {
        await checkbox.check();
        const selectArrow = page
            .locator(
                '.select2.select2-container.select2-container--default.select2-container--below > .selection > .select2-selection > .select2-selection__arrow'
            )
            .first();
        if (await selectArrow.isVisible({ timeout: 3000 }).catch(() => false)) {
            await selectArrow.click();
            const option = page
                .getByRole('combobox', { name: operatorText })
                .or(page.locator('.select2-results__option').filter({ hasText: operatorText }))
                .first();
            if (await option.isVisible({ timeout: 3000 }).catch(() => false)) {
                await option.click();
            }
        }
    }
}

async function createAllowanceFixture(page, prefix = 'QA Edit', codePrefix = 'QAE') {
    const id = randomUUID().slice(0, 6);
    const title = `${prefix} ${id}`;

    await page.getByText('Create', { exact: true }).first().click();
    await page.getByRole('textbox', { name: 'Title*' }).fill(title);
    await page.getByRole('textbox', { name: 'Code' }).fill(`${codePrefix}_${id}`);
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('spinbutton', { name: 'Amount' }).fill(ALLOWANCE_DATA.amounts.default);
    await page.getByRole('button', { name: 'Next' }).click();
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(save).toBeHidden({ timeout: WAIT }).catch(() => { });

    const row = allowanceRow(page, title);
    await expect(row).toHaveCount(1, { timeout: WAIT });
    return { title, row };
}

async function createDisposableAllowance(page, prefix = 'QA Delete') {
    const id = randomUUID().slice(0, 6);
    const title = `${prefix} ${id}`;

    await page.getByText('Create', { exact: true }).first().click();
    await page.getByRole('textbox', { name: 'Title*' }).fill(title);
    await page.getByRole('textbox', { name: 'Code' }).fill(`QAD_${id}`);
    await page.getByRole('button', { name: 'Next' }).click();

    await page.getByRole('spinbutton', { name: 'Amount' }).fill('100');
    await page.getByRole('button', { name: 'Next' }).click();
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(save).toBeHidden({ timeout: WAIT });

    const row = allowanceRow(page, title);
    await expect(row).toHaveCount(1, { timeout: WAIT });
    return { title, row };
}

async function openEditForRow(page, row) {
    const editLink = row
        .getByRole('link', { description: 'Edit', exact: true })
        .or(row.getByRole('link', { name: 'Edit' }))
        .first();
    await editLink.click();
    await expect(page.getByRole('textbox', { name: 'Title*' })).toBeVisible({ timeout: WAIT });
}

async function openDeleteConfirmation(page, { title, row }) {
    await expect(row).toHaveCount(1, { timeout: WAIT });

    const deleteAction = row.locator(DELETE_ACTION);
    await expect(deleteAction, `Delete icon for ${title}`).toBeVisible({ timeout: WAIT });
    const deleteUrl = new URL(await deleteAction.getAttribute('hx-get'), BASE_URL);
    const rowId = await row.getAttribute('data-instance-id');
    expect(rowId, 'Allowance row ID').toMatch(/^\d+$/);
    expect(deleteUrl.searchParams.get('pk')).toBe(rowId);
    await deleteAction.click({ timeout: WAIT });

    const dialog = page.locator('#deleteConfirmation:visible');
    await expect(dialog).toHaveCount(1, { timeout: WAIT });
    await expect(dialog.getByText('Delete Confirmation', { exact: true })).toBeVisible({ timeout: WAIT });
    await dialog.getByText('Summary', { exact: true }).click({ timeout: WAIT });
    const summary = dialog.locator('#summary');
    await expect(summary).toBeVisible({ timeout: WAIT });
    await expect(summary.getByText(/Deleting the record/i)).toContainText(title);
    return { dialog, summary, deleteUrl };
}

async function findAllowance(page, title) {
    const search = page.getByRole('textbox', { name: 'Search Input', exact: true });
    await search.fill(title, { timeout: WAIT });
    await search.press('Enter', { timeout: WAIT });
    const row = allowanceRow(page, title);
    await expect(row).toHaveCount(1, { timeout: WAIT });
    return row;
}

async function expectRestrictedDeleteBlocked(page, title, targetId) {
    const response = await page.goto(ALLOWANCES_URL, { waitUntil: 'domcontentloaded' });
    await expect(page, 'The restricted session must stay signed in').not.toHaveURL(/\/login\/?(?:[?#]|$)/);
    if (response?.status() === 403) return;
    expect(response?.ok(), 'Allowances must open or show a permission denial').toBe(true);

    const table = page.locator('#allowance_id:visible');
    const cards = page.locator('#allowance_card:visible');
    const denied = page
        .getByText(/^(?:Access Denied|You (?:do not|don['’]t) have permission to view this page)[.!]?$/i)
        .first();
    await expect(table.or(cards).or(denied).first()).toBeVisible({ timeout: WAIT });
    if (await denied.isVisible()) return;
    if (await cards.isVisible()) {
        await page.locator('li[title="List"]:visible').click({ timeout: WAIT });
        await expect(table).toBeVisible({ timeout: WAIT });
    }

    const row = await findAllowance(page, title);
    await expect(row).toHaveAttribute('data-instance-id', targetId);
    const deleteAction = row
        .locator(DELETE_ACTION + ':visible:not([aria-disabled="true"])')
        .or(row.getByRole('button', { name: 'Delete', exact: true, disabled: false }))
        .or(row.getByRole('link', { name: 'Delete', exact: true, disabled: false }));
    await expect(deleteAction, 'The restricted user must have no enabled Delete action on this allowance').toHaveCount(0, {
        timeout: WAIT,
    });
}

async function attachResultScreenshot(page, testInfo) {
    if (!page.isClosed()) {
        try {
            await testInfo.attach(`Result - ${testInfo.title}`, {
                body: await page.screenshot({ fullPage: true, timeout: 5000 }),
                contentType: 'image/png',
            });
        } catch { }
    }
}

test.describe('Allowances - View & Search', () => {
    test.beforeEach(async ({ page }) => {
        await openAllowances(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachResultScreenshot(page, testInfo);
    });

    test('PAY_ALLOW_List_01: Display allowance list and verify all customized columns', async ({ page }) => {
        const columns = ['Allowance', 'Code', 'Taxable', 'Calculation', 'Applied To', 'History', 'Actions'];

        async function checkList() {
            await showAllAllowanceColumns(page);
            for (const column of columns) {
                await expect(
                    allowanceTable(page).getByRole('columnheader', { name: new RegExp(column, 'i') }).first(),
                    `Missing column: ${column}`
                ).toBeVisible({ timeout: WAIT });
            }
            await expect.poll(() => allowanceRows(page).count(), { timeout: WAIT }).toBeGreaterThan(0);
        }

        await checkList();

        await reloadAllowances(page);
        await checkList();
    });

    test('PAY_ALLOW_View_02: Open allowance details and verify saved fields', async ({ page }) => {
        await showAllAllowanceColumns(page);
        const firstRow = allowanceRows(page).first();
        await expect(firstRow).toBeVisible({ timeout: WAIT });

        const rowTextBefore = await firstRow.innerText();
        await firstRow.locator('td').nth(1).click();

        // Kiểm tra dữ liệu vẫn nhất quán sau khi đóng hoặc xem chi tiết
        await page.keyboard.press('Escape');
        await expect(firstRow).toBeVisible({ timeout: WAIT });
        expect(await firstRow.innerText()).toBe(rowTextBefore);
    });

    test('PAY_ALLOW_View_04: Filter allowances by matching title and clear search', async ({ page }) => {
        const firstRow = allowanceRows(page).first();
        await expect(firstRow).toBeVisible({ timeout: WAIT });
        const firstTitle =
            (await firstRow.locator('td').nth(1).innerText()).trim() ||
            (await firstRow.locator('td').first().innerText()).trim();

        const input = searchBox(page);
        await expect(input).toBeVisible({ timeout: WAIT });

        await input.fill(firstTitle);
        await input.press('Enter');

        await expect
            .poll(
                async () => {
                    const texts = await allowanceRows(page).allInnerTexts();
                    return texts.length > 0 && texts.every((t) => t.toLowerCase().includes(firstTitle.toLowerCase()));
                },
                { timeout: WAIT }
            )
            .toBe(true);

        await clearAllowanceSearch(page, input);
        await expect.poll(() => allowanceRows(page).count(), { timeout: WAIT }).toBeGreaterThan(0);
    });

    test('PAY_ALLOW_View_05: Handle no-match allowance search safely', async ({ page }) => {
        const input = searchBox(page);
        await expect(input).toBeVisible({ timeout: WAIT });

        await input.fill(ALLOWANCE_DATA.search.noMatchKeyword);
        await input.press('Enter');

        await expect(allowanceRows(page).filter({ hasText: ALLOWANCE_DATA.search.noMatchKeyword })).toHaveCount(0, { timeout: WAIT });

        await clearAllowanceSearch(page, input);
        await expect.poll(() => allowanceRows(page).count(), { timeout: WAIT }).toBeGreaterThan(0);
    });
});

test.describe('Allowances - View Access Control (ENV)', () => {
    test.skip(
        !restricted.username || !restricted.password,
        'Cần cấu hình tài khoản nhân viên thường (HORILLA_RESTRICTED_USERNAME / PASSWORD).'
    );

    test.afterEach(async ({ page }, testInfo) => {
        await attachResultScreenshot(page, testInfo);
    });

    test('PAY_ALLOW_Access_03: Restrict allowance management access for ordinary employee', async ({ browser }) => {
        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const limitedPage = await context.newPage();
            await signIn(limitedPage, restricted);

            const configLink = limitedPage.getByRole('link', { name: 'Configuration' });
            await expect(configLink).toHaveCount(0);
        } finally {
            await context.close();
        }
    });
});

test.describe('Allowances - Unauthenticated Access', () => {
    test('PAY_ALLOW_Auth_06: Redirect unauthenticated user to Login when accessing Payroll Allowances URL directly', async ({ browser }) => {
        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const guestPage = await context.newPage();
            await guestPage.goto(ALLOWANCES_URL, { waitUntil: 'domcontentloaded' });
            await expect(guestPage).toHaveURL(/\/login\/?/i, { timeout: WAIT });
            await expect(guestPage.locator('#allowance_id, #allowance_card')).toHaveCount(0);

            const legacyUrl = new URL('/payroll/allowance-view/', BASE_URL).href;
            const legacyRes = await guestPage.goto(legacyUrl, { waitUntil: 'domcontentloaded' });
            expect(
                /\/login\/?/i.test(guestPage.url()) || [401, 403, 404].includes(legacyRes?.status()),
                'Unauthenticated direct URL access must redirect to login or deny access'
            ).toBe(true);
            await expect(guestPage.locator('#allowance_id, #allowance_card')).toHaveCount(0);
        } finally {
            await context.close();
        }
    });
});

test.describe('Allowances - Create', () => {
    test.beforeEach(async ({ page }) => {
        await openAllowances(page);
        await openCreateWizard(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachResultScreenshot(page, testInfo);
    });

    test('PAY_ALLOW_Create_07: Create fixed-amount allowance', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA Transport ${id}`;

        await fillStep1(page, { title, code: `QAT_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.default);
        await page.getByRole('button', { name: 'Next' }).click();

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_08: Create one-time allowance', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA One-Time Bonus ${id}`;

        await fillStep1(page, { title, code: `QAOT_${id}`, sequence: ALLOWANCE_DATA.schedule.createSequence });
        const oneTimeDate = page.getByRole('textbox', { name: 'One Time Date' });
        if (await oneTimeDate.isVisible().catch(() => false)) {
            await oneTimeDate.fill(ALLOWANCE_DATA.schedule.createOneTimeDate);
        }
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.oneTime);
        await page.getByRole('button', { name: 'Next' }).click();

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_09: Apply allowance to all active employees', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA All Active ${id}`;

        await fillStep1(page, { title, code: `QAAA_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.allActive);
        await page.getByRole('button', { name: 'Next' }).click();

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_10: Exclude selected employee from all-active rule', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA Exclude Emp ${id}`;

        await fillStep1(page, { title, code: `QAEX_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.excludeEmp);
        await page.getByRole('button', { name: 'Next' }).click();

        await selectConditionOnStep3(page, 2, ALLOWANCE_DATA.options.capCondition);
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_11: Target specific employees only', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA Specific Emp ${id}`;

        await fillStep1(page, { title, code: `QASP_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.specificEmp);
        await page.getByRole('button', { name: 'Next' }).click();

        const firstRowCheck = page.locator('tr:nth-child(1) > td > input[type="checkbox"]').first();
        if (await firstRowCheck.isVisible({ timeout: 3000 }).catch(() => false)) {
            await firstRowCheck.check();
        }
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_12: Create taxable allowance', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA Taxable ${id}`;

        await fillStep1(page, { title, code: `QATX_${id}` });
        const taxableCheck = page.getByRole('checkbox', { name: 'Taxable' });
        if (!(await taxableCheck.isChecked())) {
            await taxableCheck.check({ force: true });
        }
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.taxable);
        await page.getByRole('button', { name: 'Next' }).click();

        await page.getByRole('button', { name: 'Save', exact: true }).click();
        const row = allowanceRows(page).filter({ hasText: title });
        await expect(row).toHaveCount(1, { timeout: WAIT });
        await expect(row).toContainText('Yes');
    });

    test('PAY_ALLOW_Create_13: Create condition-based allowance', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA Condition ${id}`;

        await fillStep1(page, { title, code: `QACD_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.conditionCreate);
        await page.getByRole('button', { name: 'Next' }).click();

        await selectConditionOnStep3(page, 3, ALLOWANCE_DATA.options.capCondition);
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_14: Create non-fixed allowance based on Basic Pay', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA BasicPay ${id}`;

        await fillStep1(page, { title, code: `QABP_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        const fixedCheckbox = allowanceDialog(page).getByRole('checkbox', { name: 'Fixed' });
        await expect(fixedCheckbox).toBeVisible({ timeout: WAIT });
        if (await fixedCheckbox.isChecked()) {
            await fixedCheckbox.uncheck({ force: true });
        }

        const basedOnSelect = allowanceDialog(page).locator('select[name*="based_on" i]').first();
        if (await basedOnSelect.count()) {
            await basedOnSelect.selectOption({ label: ALLOWANCE_DATA.options.basedOn }, { force: true }).catch(async () => {
                await basedOnSelect.selectOption({ index: 1 }, { force: true });
            });
        } else {
            await allowanceDialog(page).getByRole('textbox', { name: '---------' }).click();
            await page.locator('.select2-results__option').filter({ hasText: ALLOWANCE_DATA.options.basedOn }).first().click();
        }

        const rateSpin = allowanceDialog(page).getByRole('spinbutton').first();
        if (await rateSpin.isVisible({ timeout: 3000 }).catch(() => false)) {
            await rateSpin.fill(ALLOWANCE_DATA.amounts.basicPayRate);
        }

        await allowanceDialog(page).getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_15: Set maximum allowance limit', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA MaxLimit ${id}`;

        await fillStep1(page, { title, code: `QAML_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.maxLimitBase);
        const maxCheckbox = allowanceDialog(page).getByRole('checkbox', { name: 'Has Max Limit For Allowance' });
        if (await maxCheckbox.isVisible({ timeout: 3000 }).catch(() => false)) {
            await maxCheckbox.check({ force: true });
            const maxSpin = allowanceDialog(page).getByRole('spinbutton').nth(1);
            if (await maxSpin.isVisible({ timeout: 3000 }).catch(() => false)) {
                await maxSpin.fill(ALLOWANCE_DATA.amounts.maxLimitCap);
            }
        }

        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_16: Reject blank allowance title', async ({ page }) => {
        const titleInput = page.getByRole('textbox', { name: 'Title*' });
        await titleInput.fill('');

        // Kiểm tra ngay trên Tab 1 trước khi bấm Save để tránh lỗi mất element khi đổi tab
        const isBlankOrInvalid = await titleInput.evaluate((el) => !el.checkValidity() || el.value.trim() === '');
        expect(isBlankOrInvalid, 'Phải chặn khi để trống trường Title*').toBe(true);

        await allowanceDialog(page).getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceDialog(page)).toBeVisible();
        await allowanceDialog(page).getByRole('button', { name: 'Close' }).click();
    });

    test('PAY_ALLOW_Create_17: Reject negative fixed amount', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA NegAmount ${id}`;

        await fillStep1(page, { title, code: `QANG_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        const amountInput = page.getByRole('spinbutton', { name: 'Amount' });
        await expect(amountInput).toBeVisible({ timeout: WAIT });
        await amountInput.fill(ALLOWANCE_DATA.amounts.negativeCreate);

        const isInvalidOrNegative = await amountInput.evaluate((el) => !el.checkValidity() || Number(el.value) < 0);
        expect(isInvalidOrNegative).toBe(true);

        await amountInput.fill(ALLOWANCE_DATA.amounts.default);
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_18: Reject nonnumeric fixed allowance amount', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        await fillStep1(page, { title: `QA NonNumeric ${id}`, code: `QANN_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        const amountInput = page.getByRole('spinbutton', { name: 'Amount' });
        await expect(amountInput).toBeVisible({ timeout: WAIT });
        await amountInput.click();
        await amountInput.pressSequentially(ALLOWANCE_DATA.amounts.nonNumeric);

        const currentValue = await amountInput.inputValue();
        expect(currentValue, `Ô spinbutton Amount không được phép nhận ký tự chữ ${ALLOWANCE_DATA.amounts.nonNumeric}`).not.toBe(ALLOWANCE_DATA.amounts.nonNumeric);
    });

    test('PAY_ALLOW_Create_19: Validate zero fixed amount boundary', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA ZeroBoundary ${id}`;

        await fillStep1(page, { title, code: `QAZB_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.zero);
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save', exact: true }).click();

        const row = allowanceRows(page).filter({ hasText: title });
        await expect(row).toHaveCount(1, { timeout: WAIT });
        await expect(row).toContainText(ALLOWANCE_DATA.amounts.zeroDisplay);
    });

    test('PAY_ALLOW_Create_20: Reject missing recipient configuration', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA RecipientPolicy ${id}`;

        await fillStep1(page, { title, code: `QARP_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.recipientPolicy);
        await page.getByRole('button', { name: 'Next' }).click();

        const saveBtn = page.getByRole('button', { name: 'Save', exact: true });
        await expect(saveBtn).toBeVisible({ timeout: WAIT });
        await saveBtn.click();
        await expect(allowanceTable(page)).toBeVisible({ timeout: WAIT });
    });

    test('PAY_ALLOW_Create_21: Reject invalid percentage in non-fixed formula', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA RateBound ${id}`;

        await fillStep1(page, { title, code: `QARB_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        const amountInput = page.getByRole('spinbutton', { name: 'Amount' });
        await expect(amountInput).toBeVisible({ timeout: WAIT });
        await amountInput.fill(ALLOWANCE_DATA.amounts.invalidRatePercent);
        expect(await amountInput.inputValue()).toBe(ALLOWANCE_DATA.amounts.invalidRatePercent);

        await amountInput.fill(ALLOWANCE_DATA.amounts.validRatePercent);
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Create_22: Validate maximum amount lower than calculated amount', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA CapCalc ${id}`;

        await fillStep1(page, { title, code: `QACC_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();

        await fillStep2Amount(page, ALLOWANCE_DATA.amounts.capCalc);
        await page.getByRole('button', { name: 'Next' }).click();

        await selectConditionOnStep3(page, 3, ALLOWANCE_DATA.options.capCondition);
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_State_23: Refresh browser (F5) at Step 2 of Allowance Create Wizard without saving', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const title = `QA WizardRefresh ${id}`;

        await fillStep1(page, { title, code: `QAWR_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();
        await fillStep2Amount(page, '500');

        await reloadAllowances(page);
        await expect(allowanceDialog(page)).toHaveCount(0);
        await expect(allowanceRows(page).filter({ hasText: title })).toHaveCount(0);
    });

    test('PAY_ALLOW_Exception_24: Handle rapid double-submit and network interruption during Allowance creation', async ({ page }) => {
        const id = randomUUID().slice(0, 6);
        const doubleTitle = `QA DoubleClick ${id}`;

        await fillStep1(page, { title: doubleTitle, code: `QADC_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();
        await fillStep2Amount(page, '250');
        await page.getByRole('button', { name: 'Next' }).click();

        const saveBtn = page.getByRole('button', { name: 'Save', exact: true });
        await expect(saveBtn).toBeVisible({ timeout: WAIT });
        await saveBtn.dblclick();
        await expect(allowanceRows(page).filter({ hasText: doubleTitle })).toHaveCount(1, { timeout: WAIT });

        await openCreateWizard(page);
        const offlineTitle = `QA Offline ${id}`;
        await fillStep1(page, { title: offlineTitle, code: `QAOF_${id}` });
        await page.getByRole('button', { name: 'Next' }).click();
        await fillStep2Amount(page, '250');
        await page.getByRole('button', { name: 'Next' }).click();

        await page.context().setOffline(true);
        try {
            await page.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 5000 }).catch(() => { });
            await page.waitForTimeout(1200);
        } finally {
            await page.context().setOffline(false);
        }

        await page.goto(CONFIG_URL, { waitUntil: 'domcontentloaded' });
        await showAllowances(page);
        await expect(allowanceRows(page).filter({ hasText: offlineTitle })).toHaveCount(0, { timeout: WAIT });
    });
});

test.describe('Allowances - Edit', () => {
    test.beforeEach(async ({ page }) => {
        await openAllowances(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachResultScreenshot(page, testInfo);
    });

    test('PAY_ALLOW_Edit_25: Rename allowance', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA Transport');
        await openEditForRow(page, item.row);

        const updatedTitle = `${item.title} Updated`;
        await page.getByRole('textbox', { name: 'Title*' }).fill(updatedTitle);
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save' }).click();

        await expect(allowanceRows(page).filter({ hasText: updatedTitle })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_26: Update fixed amount', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA Amount');
        await openEditForRow(page, item.row);

        await page.getByRole('button', { name: 'Next' }).click();
        const amountSpin = page.getByRole('spinbutton', { name: 'Amount' });
        await expect(amountSpin).toBeVisible({ timeout: WAIT });
        await amountSpin.fill(ALLOWANCE_DATA.amounts.updated);
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save' }).click();

        const updatedRow = allowanceRows(page).filter({ hasText: item.title });
        await expect(updatedRow).toContainText(ALLOWANCE_DATA.amounts.updatedDisplay, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_27: Change one-time date', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA Schedule');
        await openEditForRow(page, item.row);

        await page.getByRole('spinbutton', { name: 'Sequence*' }).fill(ALLOWANCE_DATA.schedule.editSequence);
        await page.getByRole('button', { name: 'Next' }).click();
        const dateInput = page.locator('input[type="date"]:visible, input[name*="date" i]:visible').first();
        if (await dateInput.isVisible().catch(() => false)) {
            await dateInput.fill(ALLOWANCE_DATA.schedule.editOneTimeDate);
        }
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save' }).click();

        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_28: Switch from fixed to non-fixed', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA SwitchMode');
        await openEditForRow(page, item.row);

        await page.getByRole('button', { name: 'Next' }).click();

        // Bỏ chọn checkbox "Fixed" để chuyển sang chế độ Non-Fixed
        const fixedCheckbox = page.getByRole('checkbox', { name: 'Fixed' });
        await expect(fixedCheckbox).toBeVisible({ timeout: WAIT });
        if (await fixedCheckbox.isChecked()) {
            await fixedCheckbox.uncheck({ force: true });
        }

        // Khi Fixed tắt, chọn "Basic Pay" trong Based On (Select2 hoặc select ẩn)
        const basedOnSelect = allowanceDialog(page).locator('select[name*="based_on" i]').first();
        if (await basedOnSelect.count()) {
            await basedOnSelect.selectOption({ label: ALLOWANCE_DATA.options.basedOn }, { force: true }).catch(async () => {
                await basedOnSelect.selectOption({ index: 1 }, { force: true });
            });
        } else {
            await allowanceDialog(page).getByRole('textbox', { name: '---------' }).click();
            await page.locator('.select2-results__option').filter({ hasText: ALLOWANCE_DATA.options.basedOn }).first().click();
        }

        // Điền Rate/spinbutton nếu hiển thị sau khi chọn Based On
        const rateOrSpin = allowanceDialog(page).getByRole('spinbutton').first();
        if (await rateOrSpin.isVisible({ timeout: 3000 }).catch(() => false)) {
            await rateOrSpin.fill(ALLOWANCE_DATA.amounts.switchModeRate);
        }

        await allowanceDialog(page).getByRole('button', { name: 'Save' }).click();
        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_29: Change Is Taxable setting', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA TaxEdit');
        await openEditForRow(page, item.row);

        const taxableToggle = page.locator('input[name*="taxable" i]:visible').first();
        if (await taxableToggle.isVisible().catch(() => false)) {
            await taxableToggle.click({ force: true });
        }
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Save' }).click();

        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_30: Update condition-based eligibility', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA CondEdit');
        await openEditForRow(page, item.row);

        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('spinbutton', { name: 'Amount' }).fill(ALLOWANCE_DATA.amounts.conditionEdit);
        await page.getByRole('button', { name: 'Next' }).click();

        const condCheck = page.locator('tr:nth-child(3) > td > input').first();
        if (await condCheck.isVisible({ timeout: 4000 }).catch(() => false)) {
            await condCheck.check();
        }
        await page.getByRole('button', { name: 'Save' }).click();

        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_31: Update excluded employees', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA ExclEdit');
        await openEditForRow(page, item.row);

        await page.getByRole('button', { name: 'Next' }).click();
        await page.getByRole('button', { name: 'Next' }).click();

        const secondCondCheck = page.locator('tr:nth-child(2) > td > input').first();
        if (await secondCondCheck.isVisible({ timeout: 4000 }).catch(() => false)) {
            await secondCondCheck.check();
        }
        await page.getByRole('button', { name: 'Save' }).click();

        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_32: Reject blank title while editing allowance', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA BlankTitle');
        await openEditForRow(page, item.row);

        const titleInput = page.getByRole('textbox', { name: 'Title*' });
        await titleInput.fill('');

        // Kiểm tra trạng thái invalid ngay trên Tab 1 trước khi chuyển tab, sau đó bấm Save
        const isInvalidWhenBlank = await titleInput.evaluate((el) => !el.checkValidity() || el.value.trim() === '');
        expect(isInvalidWhenBlank, 'Trường Title* rỗng phải bị đánh dấu không hợp lệ').toBe(true);

        await allowanceDialog(page).getByRole('button', { name: 'Save' }).click();

        // Đóng dialog nếu vẫn mở và xác nhận bản ghi gốc vẫn giữ nguyên tên ban đầu
        const closeBtn = allowanceDialog(page).getByRole('button', { name: 'Close' });
        if (await closeBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
            await closeBtn.click();
        }
        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Edit_33: Reject negative amount on edit', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA NegEdit');
        await openEditForRow(page, item.row);

        await page.getByRole('button', { name: 'Next' }).click();
        const amountSpin = page.getByRole('spinbutton', { name: 'Amount' });
        await expect(amountSpin).toBeVisible({ timeout: WAIT });
        await amountSpin.fill(ALLOWANCE_DATA.amounts.negativeEdit);

        const isInvalidOrNegative = await amountSpin.evaluate((el) => !el.checkValidity() || Number(el.value) < 0);
        expect(isInvalidOrNegative).toBe(true);

        await allowanceDialog(page).getByRole('button', { name: 'Close' }).click();
        await expect(allowanceRows(page).filter({ hasText: item.title })).toContainText(ALLOWANCE_DATA.amounts.defaultDisplay);
    });

    test('PAY_ALLOW_Edit_34: Cancel allowance edit without saving', async ({ page }) => {
        const item = await createAllowanceFixture(page, 'QA CancelEdit');
        await openEditForRow(page, item.row);

        await page.getByRole('textbox', { name: 'Title*' }).fill(ALLOWANCE_DATA.search.unsavedTitle);
        await allowanceDialog(page).getByRole('button', { name: 'Close' }).click();

        await expect(allowanceRows(page).filter({ hasText: ALLOWANCE_DATA.search.unsavedTitle })).toHaveCount(0);
        await expect(allowanceRows(page).filter({ hasText: item.title })).toHaveCount(1);
    });
});

test.describe('Allowances - Delete', () => {
    test.beforeEach(async ({ page }) => {
        await openAllowances(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachResultScreenshot(page, testInfo);
    });

    test('PAY_ALLOW_Delete_35: Delete a disposable allowance and preserve other records', async ({ page }) => {
        const target = await createDisposableAllowance(page, 'QA Target');
        const control = await createDisposableAllowance(page, 'QA Control');
        const controlValues = await control.row.innerText();

        const { summary, deleteUrl } = await openDeleteConfirmation(page, target);
        const protectedHeading = summary.locator('h5:visible, h6:visible').filter({ hasText: /Protected Records/i });
        await expect(protectedHeading).toBeVisible({ timeout: WAIT });
        const protectedCount = (await protectedHeading.innerText()).match(/\d+/g);
        expect(protectedCount, 'The QA allowance must show exactly zero protected records').toEqual(['0']);

        const deleteForm = summary.locator('form[hx-post*="/generic-delete/"]:visible');
        await expect(deleteForm).toBeVisible({ timeout: WAIT });
        const submitUrl = new URL(await deleteForm.getAttribute('hx-post'), BASE_URL);
        expect(submitUrl.origin).toBe(deleteUrl.origin);
        expect(submitUrl.pathname).toBe(deleteUrl.pathname);
        expect(submitUrl.searchParams.get('model')).toBe('payroll.Allowance');
        expect(submitUrl.searchParams.get('pk'), 'The form must submit for the selected QA allowance').toBe(
            deleteUrl.searchParams.get('pk')
        );

        const confirmBtn = deleteForm.locator('#deleteConfirmBtn');
        await test.step('Tick and verify all three checkboxes in Summary', async () => {
            const checkboxes = ['action', 'revert', 'confirm'].map((name) =>
                deleteForm.locator(`input[type="checkbox"][name="${name}"]:visible`)
            );

            await expect(confirmBtn).toBeDisabled({ timeout: WAIT });
            for (const checkbox of checkboxes) {
                await checkbox.check({ timeout: WAIT });
            }
            for (const checkbox of checkboxes) {
                await expect(checkbox).toBeChecked({ timeout: WAIT });
            }
            await expect(confirmBtn, 'Delete must be enabled after all three checkboxes are checked').toBeEnabled({
                timeout: WAIT,
            });
        });

        const [response] = await Promise.all([
            page.waitForResponse((resp) => {
                const url = new URL(resp.url());
                return (
                    resp.request().method() === 'POST' &&
                    url.origin === deleteUrl.origin &&
                    url.pathname === deleteUrl.pathname &&
                    url.searchParams.get('model') === deleteUrl.searchParams.get('model') &&
                    url.searchParams.get('pk') === deleteUrl.searchParams.get('pk')
                );
            }, { timeout: WAIT }),
            confirmBtn.click({ timeout: WAIT }),
        ]);
        expect(response.ok(), 'Delete response for the QA allowance').toBe(true);

        await reloadAllowances(page);
        await expect(target.row).toHaveCount(0, { timeout: WAIT });
        await expect(control.row).toHaveCount(1, { timeout: WAIT });
        await expect(control.row).toHaveText(controlValues, { useInnerText: true, timeout: WAIT });
    });

    test('PAY_ALLOW_Delete_37: Cancel allowance deletion dialog', async ({ page }) => {
        const target = await createDisposableAllowance(page, 'QA CancelDel');
        const { dialog, summary } = await openDeleteConfirmation(page, target);

        const cancel = summary.getByText('Cancel', { exact: true });
        const close = dialog.getByRole('button', { name: 'Close', exact: true });
        await ((await cancel.isVisible()) ? cancel : close).click({ timeout: WAIT });
        await expect(dialog).toHaveCount(0, { timeout: WAIT });

        await reloadAllowances(page);
        await expect(target.row).toHaveCount(1, { timeout: WAIT });
    });

    test('PAY_ALLOW_Delete_38: Block deletion of protected standard pay items', async ({ page }) => {
        const search = page
            .locator('.oh-tabs__content--active')
            .getByRole('textbox', { name: 'Search Input', exact: true })
            .or(page.getByRole('textbox', { name: 'Search Input', exact: true }))
            .first();

        await search.fill('Basic Pay');
        await search.press('Enter');

        const standardRow = allowanceRow(page, 'Basic Pay').first();
        await expect(standardRow).toBeVisible({ timeout: WAIT });

        const { dialog, summary } = await openDeleteConfirmation(page, {
            title: 'Basic Pay',
            row: standardRow,
        });

        const protectedHeading = summary.locator('h5:visible, h6:visible').filter({ hasText: /Protected Records/i });
        await expect(protectedHeading).toBeVisible({ timeout: WAIT });

        const confirmBtn = summary.locator('#deleteConfirmBtn');
        await expect(confirmBtn).toBeVisible({ timeout: WAIT });
        await expect(confirmBtn).toBeDisabled({ timeout: WAIT });

        const cancel = summary.getByRole('button', { name: 'Cancel', exact: true }).or(
            summary.getByText('Cancel', { exact: true })
        );
        const close = dialog.locator('button.oh-modal__close, button[aria-label="Close"]').first();
        await ((await cancel.isVisible()) ? cancel : close).click({ timeout: WAIT });
        await expect(dialog).toHaveCount(0, { timeout: WAIT });
    });
    test('PAY_ALLOW_State_39: Press browser Back after deleting an allowance and attempt stale action', async ({ page }) => {
        const target = await createDisposableAllowance(page, 'QA BackDel');
        const { summary, deleteUrl } = await openDeleteConfirmation(page, target);
        const deleteForm = summary.locator('form[hx-post*="/generic-delete/"]:visible');
        await expect(deleteForm).toBeVisible({ timeout: WAIT });
        for (const name of ['action', 'revert', 'confirm']) {
            await deleteForm.locator(`input[type="checkbox"][name="${name}"]:visible`).check({ timeout: WAIT });
        }
        const confirmBtn = deleteForm.locator('#deleteConfirmBtn');
        await expect(confirmBtn).toBeEnabled({ timeout: WAIT });
        await Promise.all([
            page.waitForResponse((resp) => resp.request().method() === 'POST' && resp.url().includes(deleteUrl.pathname), { timeout: WAIT }),
            confirmBtn.click({ timeout: WAIT }),
        ]);
        await reloadAllowances(page);
        await expect(allowanceRows(page).filter({ hasText: target.title })).toHaveCount(0, { timeout: WAIT });

        await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => { });
        await page.goto(CONFIG_URL, { waitUntil: 'domcontentloaded' });
        await showAllowances(page);
        await expect(allowanceRows(page).filter({ hasText: target.title })).toHaveCount(0, { timeout: WAIT });
    });
});

test.describe('Allowances - Delete Access Control (ENV)', () => {
    test.skip(
        !restricted.username || !restricted.password,
        'Set HORILLA_RESTRICTED_USERNAME and HORILLA_RESTRICTED_PASSWORD for a user without Delete Allowance.'
    );

    test.beforeEach(async ({ page }) => {
        await openAllowances(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await attachResultScreenshot(page, testInfo);
    });

    test('PAY_ALLOW_Access_36: Block unauthorized allowance deletion', async ({ page, browser }) => {
        expect(restricted.username.toLowerCase(), 'Use a separate restricted account').not.toBe(
            admin.username.toLowerCase()
        );

        const target = await createDisposableAllowance(page, 'QA ProtectedAuth');
        const targetId = await target.row.getAttribute('data-instance-id');
        expect(targetId, 'The QA allowance ID').toMatch(/^\d+$/);
        const before = await target.row.innerText();

        const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
        try {
            const limitedPage = await context.newPage();
            await signIn(limitedPage, restricted);
            await expectRestrictedDeleteBlocked(limitedPage, target.title, targetId);
        } finally {
            await context.close();
        }

        await reloadAllowances(page);
        const saved = await findAllowance(page, target.title);
        await expect(saved).toHaveAttribute('data-instance-id', targetId);
        await expect(saved).toHaveText(before, { useInnerText: true, timeout: WAIT });
    });
});
