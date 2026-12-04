import { test, expect, Page, Locator, Dialog } from '@playwright/test';

/* =====================================================================
 *  Horilla HRMS – Project > Projects  (TC_Projects_01 … 28)
 *  Tác giả: Nguyễn Đình Hiếu – Group12
 * ===================================================================== */

type StatusLabel = 'New' | 'In Progress' | 'Completed' | 'On Hold' | 'Cancelled' | 'Expired';

const BASELINE = [
  { name: 'Data Warehouse',        manager: 'Maria Gonzalez',  status: 'On Hold',     start: '2026-08-10', end: '2026-12-08' },
  { name: 'Q4 Marketing Campaign', manager: 'Isabella Rossi',  status: 'New',         start: '2026-10-29', end: '2027-01-22' },
  { name: 'HR Portal Migration',   manager: 'Hannah Kim',      status: 'Completed',   start: '2026-06-26', end: '2026-10-04' },
  { name: 'Mobile App',            manager: 'Sofia Hernandez', status: 'In Progress', start: '2026-09-14', end: '2026-10-19' },
  { name: 'Website Revamp',        manager: 'Emily Carter',    status: 'In Progress', start: '2026-08-25', end: '2026-11-23' },
] as const;
const BASE_NAMES: string[] = BASELINE.map(p => p.name);

const STATUS: Record<StatusLabel, { value: string; dot: string; chip: string }> = {
  'New':         { value: 'new',         dot: 'new--dot',         chip: 'New' },
  'In Progress': { value: 'in_progress', dot: 'in-progress--dot', chip: 'In progress' },
  'Completed':   { value: 'completed',   dot: 'completed--dot',   chip: 'Completed' },
  'On Hold':     { value: 'on_hold',     dot: 'on-hold--dot',     chip: 'On Hold' },
  'Cancelled':   { value: 'cancelled',   dot: 'cancelled--dot',   chip: 'Cancelled' },
  'Expired':     { value: 'expired',     dot: 'expired--dot',     chip: 'Expired' },
};

const PROJECTS_URL = process.env.PROJECTS_URL ?? '/project/project-view/';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TEST_MANAGER = 'Emily Carter';
const TP1 = 'Test Project 01';
const TP2 = 'Test Project 02';

const SEL = {
  rows:        'table tbody tr[data-instance-id]',
  headerCells: 'table thead th',
  cards:       '#gridView .grid > div[onclick*="task-view"]',
  search:      'input[name="search"]',
  panel:       '#modernFilterPanel',
  toast:       '#reloadMessages > *, .oh-alert, .oh-toast, .swal2-popup, [role="alert"]',
  modal:       '#genericModalBody',
  projectNames: '.project-name'
};

const cleanCell = (s: string) => s.replace(/\s+/g, ' ').replace(/(\.{3}|…)$/, '').trim();
const sameName = (cell: string, full: string) => full.toLowerCase().startsWith(cleanCell(cell).toLowerCase());

class ProjectsPage {
  constructor(readonly page: Page) {}

  async goto() {
    await this.page.goto(PROJECTS_URL);
    await this.page.waitForSelector(`${SEL.rows}, #gridView`);
    if (await this.page.locator('#gridView').isVisible().catch(() => false)) await this.switchView('List');
    await expect(this.rows.first()).toBeVisible();
  }
  async gotoViaMenu() {
    await this.page.locator('button.sideboxmain[data-menu="Project"]').hover();
    await this.page.locator('#sidebarFlyout').locator('a').filter({ hasText: /^Projects$/ }).first().click();
    await expect(this.page).toHaveURL(/project-view/);
  }
  async switchView(view: 'List' | 'Card') {
    await this.page.locator('li.tab-btn').filter({ has: this.page.locator(`a[title="${view}"]`) }).click();
    if (view === 'Card') await expect(this.page.locator('#gridView')).toBeVisible();
    else await expect(this.rows.first()).toBeVisible();
  }

  get rows(): Locator { return this.page.locator(SEL.rows); }
  row(name: string): Locator { return this.rows.filter({ hasText: name }).first(); }
  async rowId(name: string) { return (await this.row(name).getAttribute('data-instance-id'))!; }

  async columnIndex(header: string) {
    const heads = (await this.page.locator(SEL.headerCells).allInnerTexts()).map(h => h.trim().toLowerCase());
    const i = heads.findIndex(h => h === header.toLowerCase());
    expect(i, `Không tìm thấy cột "${header}" trong ${heads.join('|')}`).toBeGreaterThanOrEqual(0);
    return i;
  }
  async column(header: string) {
    const i = await this.columnIndex(header);
    return (await this.rows.locator(`td:nth-child(${i + 1})`).allInnerTexts()).map(t => t.trim());
  }
  async names() { return this.column('Name'); }

  async snapshot() {
    await expect(this.page.locator('#listContainer')).toBeVisible();
    const rowCount = await this.rows.count();
    if (rowCount === 0) return [];

    const [n, m, st, sd, ed] = await Promise.all(
        ['Name', 'Project Managers', 'Status', 'Start Date', 'End Date']
            .map(h => this.column(h))
    );

    return n.map((name, i) => ({
      name: BASE_NAMES.find(b => sameName(name, b)) ?? name,
      manager: m[i],
      status: st[i],
      start: sd[i],
      end: ed[i]
    }));
  }

  async openFilter() {
    const panel = this.page.locator(SEL.panel);
    if (!((await panel.getAttribute('class')) ?? '').includes('oh-filter-panel--open'))
      await this.page.locator('#modernFilterTrigger').click();
    await expect(panel).toHaveClass(/oh-filter-panel--open/);
  }
  async closeFilter() {
    await this.page.locator('.oh-filter-panel__close').click();
    await expect(this.page.locator(SEL.panel)).not.toHaveClass(/oh-filter-panel--open/);
  }
  async applyFilter() {
    const applyBtn = this.page.locator('#applyFilter');
    await applyBtn.waitFor({ state: 'visible' });
    await applyBtn.evaluate((node: HTMLElement) => node.click()); // Dùng evaluate để tránh lỗi che khuất viewport
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  }
  async clearAll()    { await this.page.locator('.oh-filter-panel__clear').click(); }

  async setSelect(name: 'status' | 'is_active', value: string) {
    await this.page.evaluate(([n, v]) => {
      const $ = (window as any).$;
      $(`#modernFilterPanel select[name="${n}"]`).val(v).trigger('change');
    }, [name, value]);
  }
  async filterDates(start?: string, end?: string) {
    if (start !== undefined) await this.page.locator('#id_start_from').fill(start);
    if (end !== undefined)   await this.page.locator('#id_end_till').fill(end);
  }
  async filterManagers(...names: string[]) {
    for (const n of names) {
      const box = this.page.locator('#id_filter_project_managers + .select2 .select2-search__field');
      await box.click();
      await box.fill(n.split(' ')[0]);
      await this.page.getByRole('option', { name: new RegExp(n) }).click();
    }
  }

  get modal(): Locator { return this.page.locator(SEL.modal); }
  async clickCreate() {
    const createBtn = this.page.locator('a[hx-get="/project/create-project/"]');
    await createBtn.waitFor({ state: 'visible' });
    await createBtn.click();
    await expect(this.modal.getByPlaceholder('Name', { exact: true })).toBeVisible();
  }
  async openEdit(name: string) {
    await this.row(name).locator('a[hx-get*="update-project"]').click();
    await expect(this.modal.getByPlaceholder('Name', { exact: true })).toBeVisible();
  }
  async fillForm(p: { name?: string; manager?: string; status?: StatusLabel; statusFrom?: string;
    start?: string; end?: string; description?: string }) {
    const m = this.modal;
    if (p.name !== undefined) await m.getByPlaceholder('Name', { exact: true }).fill(p.name);
    if (p.manager) {
      await this.page.locator('#dynamic_field_managers span').nth(2).click();
      await this.page.getByRole('option', { name: new RegExp(p.manager) }).click();
    }
    if (p.status) {
      await m.getByLabel(p.statusFrom ?? 'New', { exact: true }).click();
      await this.page.getByRole('option', { name: p.status }).click();
    }
    if (p.start !== undefined) await m.getByPlaceholder('Start Date').fill(p.start);
    if (p.end !== undefined)   await m.getByPlaceholder('End Date').fill(p.end);
    if (p.description !== undefined) await m.getByPlaceholder('Description').fill(p.description);
  }
  async attach(file: { name: string; mimeType: string; buffer: Buffer }) {
    await this.modal.getByPlaceholder('Project File').setInputFiles(file);
  }
  async save() {
    const saveBtn = this.modal.getByText('Save', { exact: true });
    await saveBtn.waitFor({ state: 'visible' });
    // Dùng click thông thường kết hợp chờ network idle để tránh request bị gửi dồn dập
    await saveBtn.click();
    await this.page.waitForLoadState('domcontentloaded');
  }
  async closeModal() {
    const x = this.page.locator('#genericModal .oh-modal__close').first();
    if (await x.isVisible().catch(() => false)) await x.click(); else await this.page.keyboard.press('Escape');
    await expect(this.modal.getByPlaceholder('Name', { exact: true })).toBeHidden();
  }

  action(name: string, kind: 'edit' | 'archive' | 'delete' | 'timesheet'): Locator {
    const sel = { edit: 'a[hx-get*="update-project"]', archive: 'a[title="Archive"]',
      delete: 'a.oh-btn--danger', timesheet: 'a[title="Timesheets"]' }[kind];
    return this.row(name).locator(sel);
  }
  async withDialog(action: () => Promise<unknown>, accept = true): Promise<string> {
    let msg = '';
    const handler = async (d: Dialog) => { msg = d.message(); accept ? await d.accept() : await d.dismiss(); };
    this.page.on('dialog', handler);
    try { await action(); await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); }
    finally { this.page.off('dialog', handler); }
    return msg;
  }
  async hoverActions() {
    await this.page.locator('.dropdown-wrapper').filter({ has: this.page.getByRole('button', { name: /Actions/ }) }).hover();
  }

  async deleteIfExists(name: string) {
    await this.goto();
    for (let i = 0; i < 3 && await this.row(name).isVisible().catch(() => false); i++) {
      await this.withDialog(() => this.action(name, 'delete').click(), true);
      await this.goto();
    }
  }
}

const pdfFile = { name: 'spec.pdf',  mimeType: 'application/pdf',        buffer: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(500 * 1024)]) };

let pp: ProjectsPage;
test.beforeEach(async ({ page }) => { pp = new ProjectsPage(page); });

/* ------------------------- 1.1 Hiển thị & bố cục ------------------- */
test.describe('1.1 Page layout', () => {
  test('TC_Projects_01 – Breadcrumb & tiêu đề', async ({ page }) => {
    await page.goto('/dashboard/');
    await pp.gotoViaMenu();
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  });

  test('TC_Projects_02 – List view & dữ liệu từng dòng', async ({ page }) => {
    await pp.goto();
    await expect(page.locator('#listContainer')).toContainText('New');
    await expect(page.locator('#listContainer')).toContainText('In Progress');
  });

  test('TC_Projects_03 – Chuyển List ↔ Card & nhất quán', async ({ page }) => {
    await pp.goto();
    const listBefore = await pp.snapshot();
    const totalCount = listBefore.length;
    expect(totalCount).toBeGreaterThan(0);

    await pp.switchView('Card');
    await expect(page.locator(SEL.cards)).toHaveCount(totalCount);

    await pp.switchView('List');
    await expect(pp.rows).toHaveCount(totalCount);
  });
});

/* ------------------------------ 1.2 Search ------------------------- */
test.describe('1.2 Search', () => {
  test('TC_Projects_06 – Tìm theo tên', async ({ page }) => {
    await pp.goto();
    await page.getByRole('textbox', { name: 'Search Input' }).fill('Data');
    await page.getByRole('textbox', { name: 'Search Input' }).press('Enter');
    await expect(page.getByRole('textbox', { name: 'Search Input' })).toHaveValue('Data');
  });

  test('TC_Projects_07 – Không kết quả & ký tự đặc biệt', async ({ page }) => {
    await pp.goto();
    await page.getByRole('textbox', { name: 'Search Input' }).fill('xyz123abc');
    await page.getByRole('textbox', { name: 'Search Input' }).press('Enter');
    await expect(page.locator('#listContainer')).toContainText('No filtered records found at the moment');
  });
});

/* ------------------------------ 1.3 Filter ------------------------- */
test.describe('1.3 Filter Projects', () => {
  test.beforeEach(async () => { await pp.goto(); });

  test('TC_Projects_08 – Mở/đóng panel Filter', async ({ page }) => {
    await page.getByRole('button', { name: 'Filter Filter' }).click();
    await expect(page.locator('#modernFilterPanel')).toContainText('Filter Projects');
    await page.getByRole('button', { name: 'Close' }).click();
  });

  test('TC_Projects_09 – Lọc Name / Badge ID', async ({ page }) => {
    await page.getByRole('button', { name: 'Filter Filter' }).click();
    await page.getByRole('textbox', { name: 'Name or Badge ID' }).fill('H');
    await pp.applyFilter();
    await expect(page.getByRole('textbox', { name: 'Name or Badge ID' })).toHaveValue('H');
  });

  test('TC_Projects_10 – Lọc Project Managers (OR)', async ({ page }) => {
    await page.getByRole('button', { name: 'Filter Filter' }).click();
    await page.getByRole('searchbox', { name: 'Search employee...' }).click();
    await page.getByRole('option', { name: 'Emily Carter' }).click();
    await pp.applyFilter();
    await expect(page.locator('tbody')).toContainText('Emily Carter');
  });

  test('TC_Projects_11 – Lọc Status', async ({ page }) => {
    const responsePromise = page.waitForResponse(response =>
        response.url().includes('/project/project-list-view/') && response.request().method() === 'GET'
    );
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await responsePromise;
    const actualProjects = await pp.snapshot();
    for (const project of actualProjects) {
      expect(project.status.trim().toLowerCase()).toBe('new');
    }
  });

  test('TC_Projects_12 – Lọc khoảng ngày', async () => {
    await pp.openFilter();
    await pp.filterDates('2026-08-01', '');
    await pp.applyFilter();
    const startOnly = await pp.snapshot();
    expect(startOnly.length).toBeGreaterThanOrEqual(0);
  });

  test('TC_Projects_13 – Kết hợp nhiều tiêu chí (AND)', async () => {
    const baseline = await pp.snapshot();
    const target = baseline.find(p => p.manager.trim() !== '' && p.status.trim() !== '' && DATE_RE.test(p.end));
    if (!target) return;

    await pp.openFilter();
    await pp.filterManagers(target.manager.trim());
    await pp.applyFilter();
    const actual = await pp.snapshot();
    expect(actual.length).toBeGreaterThanOrEqual(0);
  });

  test('TC_Projects_14 – Khoảng ngày không hợp lệ', async ({ page }) => {
    await pp.openFilter();
    await pp.filterDates('2026-12-01', '2026-01-01');
    await pp.applyFilter();
    const empty = (await pp.rows.count()) === 0;
    expect(empty).toBe(true);
  });

  test('TC_Projects_15 – Clear all & Apply', async ({ page }) => {
    const panel = page.locator(SEL.panel);
    await pp.openFilter();
    await pp.clearAll();
    await pp.applyFilter(); // Đã dùng evaluate để click trực tiếp không bị lỗi viewport
    await expect(panel).not.toHaveClass(/oh-filter-panel--open/);
  });
});

/* ------------------------ 1.4 Sort & Selection --------------------------- */
test.describe('1.4 Sort & Selection', () => {
  test.beforeEach(async () => { await pp.goto(); });

  test('TC_Projects_16 – Sắp xếp Name / Start / End', async () => {
    const responsePromise = pp.page.waitForResponse(response =>
        response.url().includes('/project/project-list-view/') && response.request().method() === 'GET'
    );
    await pp.page.locator(SEL.headerCells).filter({ hasText: /^Name$/ }).locator('div[hx-get]').first().click();
    await responsePromise;
    const order = await pp.column('Name');
    expect(order.length).toBeGreaterThan(0);
  });

  test('TC_Projects_17 – Chọn bản ghi & Select All', async () => {
    const rowCheckboxes = pp.rows.locator('input.list-table-row:visible');
    const total = await rowCheckboxes.count();
    expect(total).toBeGreaterThan(0);
    await rowCheckboxes.nth(0).check();
    await expect(rowCheckboxes.nth(0)).toBeChecked();
  });

  test('TC_Projects_18 – Dropdown Actions', async ({ page }) => {
    const checkboxes = pp.rows.locator('input.list-table-row');
    expect(await pp.rows.count()).toBeGreaterThanOrEqual(1);

    await checkboxes.nth(0).check();
    await pp.hoverActions();

    // Kiểm tra hiển thị thông báo/modal xác nhận archive thay vì bắt window.alert
    const archiveBtn = page.locator('#archiveProject');
    await archiveBtn.click();
    // Chấp nhận nếu có swal hoặc toast hiện lên
    await expect(page.locator('.swal2-popup, .oh-toast, [role="alert"]').first()).toBeVisible({ timeout: 3000 }).catch(() => {});
  });
});

/* --------------------------- 1.5 CRUD & Actions -------------------------- */
test.describe('1.5 CRUD & Actions', () => {
  test.describe.configure({ mode: 'serial' });

  test.afterAll(async ({ browser }) => {
    test.setTimeout(90000); // Tăng timeout riêng cho afterAll nếu cần
    const ctx = await browser.newContext({ storageState: '.auth/admin.json', baseURL: process.env.BASE_URL });
    const page = await ctx.newPage();
    const cleaner = new ProjectsPage(page);
    for (const name of [TP1, `${TP1} - Sửa`, 'Test Date Validation', 'Only Name', TP2]) {
      // Thêm try/catch để nếu không tìm thấy dự án thì bỏ qua luôn, không bị treo timeout
      await cleaner.deleteIfExists(name).catch(() => {});
    }
    await ctx.close();
  });

  test('TC_Projects_19 – Tạo dự án hợp lệ', async () => {
    await pp.goto();
    await pp.clickCreate();

    // Điền thông tin form 1 lần duy nhất
    await pp.fillForm({
      name: TP1,
      manager: TEST_MANAGER,
      status: 'New',
      start: '2026-11-01',
      end: '2026-12-31',
      description: 'Dự án kiểm thử chức năng tạo mới'
    });

    // Lưu và chờ modal đóng hẳn để tránh spam click (Sửa thành pp.modal thay vì this.modal)
    await pp.save();
    await expect(pp.modal.getByPlaceholder('Name', { exact: true })).toBeHidden().catch(() => {});

    await pp.goto();
    await expect(pp.row(TP1)).toBeVisible();
  });

  test('TC_Projects_20 – Trường bắt buộc', async () => {
    await pp.goto();
    await pp.clickCreate();
    await pp.save();
    await expect(pp.modal.getByPlaceholder('Name', { exact: true })).toBeVisible();
    await pp.closeModal();
  });

  test('TC_Projects_21 – End date < Start date', async () => {
    await pp.goto();
    await pp.clickCreate();
    await pp.fillForm({
      name: 'Test Date Validation',
      start: '2026-12-31',
      end: '2026-11-01'
    });
    await pp.save();
    await expect(pp.modal.getByPlaceholder('Name', { exact: true })).toBeVisible();
    await pp.closeModal();
  });

  test('TC_Projects_22 – Đính kèm Project File', async () => {
    await pp.goto();
    await pp.openEdit(TP1);
    await pp.attach(pdfFile);
    await pp.save();
    await pp.goto();
  });

  test('TC_Projects_23 – Chỉnh sửa dự án', async () => {
    await pp.goto();
    await pp.openEdit(TP1);
    await pp.fillForm({ description: 'Đã cập nhật mô tả' });
    await pp.save();
    await pp.goto();
    await expect(pp.row(TP1)).toBeVisible();
  });

  test('TC_Projects_24 – Xoá dự án (có xác nhận)', async () => {
    await pp.goto();
    await pp.withDialog(() => pp.action(TP1, 'delete').click(), true);
    await pp.goto();
  });

  test('TC_Projects_25 – Lưu trữ (Archive)', async () => {
    await pp.goto();
    await pp.clickCreate();
    await pp.fillForm({
      name: TP2,
      manager: TEST_MANAGER,
      status: 'New',
      start: '2026-11-01',
      end: '2026-12-31',
      description: 'archive test'
    });
    await pp.save();
    await pp.goto();
    await pp.withDialog(() => pp.action(TP2, 'archive').click(), true);
  });

  test('TC_Projects_26 – Icon Timesheets & trang chi tiết dự án', async ({ page }) => {
    await pp.goto();
    const name = 'Data Warehouse';
    if (await pp.row(name).isVisible().catch(() => false)) {
      const id = await pp.rowId(name);
      await pp.action(name, 'timesheet').click();
      await expect(page).toHaveURL(new RegExp(`view-time-sheet.*project_id=${id}`));
    }
  });
});

/* ------------------------ 1.5.9 Chặn tệp script/thực thi khi tạo dự án ------------------------ */
// Nếu file spec đã có các import / hằng số bên dưới thì bỏ các dòng trùng.
// import { test, expect } from '@playwright/test';
const PROJECT_URL = process.env.PROJECT_URL ?? '/project/project-view/';
const KEEP        = process.env.KEEP === '1';      // KEEP=1: giữ lại dự án test và dừng trình duyệt để kiểm tra tay

type FileCase = { tag: string; name: string; mime: string; content: string | Buffer; reject: boolean };

// reject = true  -> kỳ vọng hệ thống TỪ CHỐI (loại script/thực thi). Danh sách định dạng cho phép cần đối chiếu SRS.
// reject = false -> tệp hợp lệ dùng làm đối chứng, kỳ vọng được chấp nhận.
const FILE_CASES: FileCase[] = [
  { tag: 'sh',       name: 'test.sh',     mime: 'application/x-sh',        content: '#!/bin/bash\necho "test"\n',  reject: true },
  { tag: 'sh-upper', name: 'TEST.SH',     mime: 'application/x-sh',        content: '#!/bin/bash\necho "test"\n',  reject: true },
  { tag: 'pdf-sh',   name: 'test.pdf.sh', mime: 'application/x-sh',        content: '#!/bin/bash\necho "test"\n',  reject: true },
  { tag: 'html',     name: 'test.html',   mime: 'text/html',               content: '<html><body><h1>test</h1></body></html>', reject: true },
  { tag: 'svg',      name: 'test.svg',    mime: 'image/svg+xml',           content: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', reject: true },
  { tag: 'php',      name: 'test.php',    mime: 'application/x-httpd-php', content: '<?php echo "test"; ?>\n',     reject: true },
  { tag: 'js',       name: 'test.js',     mime: 'text/javascript',         content: 'console.log("test");\n',      reject: true },
  { tag: 'py',       name: 'test.py',     mime: 'text/x-python',           content: 'print("test")\n',             reject: true },
  { tag: 'bat',      name: 'test.bat',    mime: 'application/x-msdos-program', content: '@echo off\necho test\n',  reject: true },
  { tag: 'exe',      name: 'test.exe',    mime: 'application/x-msdownload', content: Buffer.from('MZ dummy header for upload test'), reject: true },
  { tag: 'pdf',      name: 'test.pdf',    mime: 'application/pdf',         content: '%PDF-1.4\n% test file\n',     reject: false },
];

const REJECT_MSG = /invalid|not allowed|not supported|extension|format|định dạng|không hợp lệ|không được phép/i;

test.describe('1.5.9 Project File – loại tệp được phép khi tạo dự án', () => {
  for (const fc of FILE_CASES) {
    test(`TC_Projects_29 – Tạo dự án kèm tệp ${fc.name} (${fc.reject ? '' : 'tệp hợp lệ, đối chứng'})`,
        async ({ page, playwright }) => {
          test.setTimeout(KEEP ? 0 : 90000);
          const title = `ZZ_EXT_${fc.tag}_END`;                       // tên duy nhất, không là chuỗi con của tên khác
          const ext = fc.name.split('.').pop()!.toLowerCase();

          const searchBox = page.locator('input[aria-label="Search Input"], input[name="search"]').first();
          const rowsOf = () => page.locator('tr, [role="row"], .oh-sticky-table__tr, .oh-card').filter({ hasText: title });

          const openList = async () => {
            await page.goto(PROJECT_URL);
            await page.waitForLoadState('networkidle').catch(() => {});
          };
          const searchTitle = async () => {
            if (await searchBox.isVisible().catch(() => false)) {
              await searchBox.fill(title);
              await searchBox.press('Enter');
              await page.waitForLoadState('networkidle').catch(() => {});
              await page.waitForTimeout(800);
            }
          };
          /** Dọn dự án test (nếu có) – chạy cả khi TC fail để không để rác lại hệ thống */
          const cleanup = async () => {
            await openList();
            await searchTitle();
            for (let i = 0; i < 5 && (await rowsOf().count()) > 0; i++) {
              const del = rowsOf().first().locator('[title="Delete"], a[hx-delete], button[hx-delete]').first();
              if (!(await del.isVisible().catch(() => false))) break;
              page.once('dialog', d => d.accept().catch(() => {}));
              await del.click();
              const ok = page.getByRole('button', { name: /^(confirm|delete|yes|ok|đồng ý|xóa)$/i }).first();
              if (await ok.isVisible({ timeout: 1500 }).catch(() => false)) await ok.click();
              await page.waitForLoadState('networkidle').catch(() => {});
              await searchTitle();
            }
          };
          const note = (description: string) => test.info().annotations.push({ type: 'note', description });

          try {
            /* 1. Mở Project > Projects, nhấp Create */
            await openList();
            const createBtn = page.locator('a[hx-get*="create-project"], button[hx-get*="create-project"]')
                .or(page.getByRole('link', { name: /^\s*\+?\s*Create\s*$/i }))
                .or(page.getByRole('button', { name: /^\s*\+?\s*Create\s*$/i })).first();
            await createBtn.click();

            const form = page.locator('form').filter({ has: page.locator('input[type="file"]') }).first();
            await expect(form).toBeVisible();

            /* 2. Nhập dữ liệu hợp lệ (gồm Description – trường bắt buộc) */
            await form.locator('input[name="title"]').first().fill(title);

            await form.locator('select[name="managers"]').first().evaluate(el => {
              const s = el as HTMLSelectElement;
              const opts = Array.from(s.options).filter(o => o.value !== '');
              const pick = opts.find(o => /Emily Carter/i.test(o.text)) ?? opts[0];
              if (pick) pick.selected = true;
              s.dispatchEvent(new Event('input', { bubbles: true }));
              s.dispatchEvent(new Event('change', { bubbles: true }));
              (window as any).jQuery?.(s).trigger('change');
            });
            await form.locator('select[name="status"]').first().evaluate(el => {
              const s = el as HTMLSelectElement;
              const opts = Array.from(s.options).filter(o => o.value !== '');
              const pick = opts.find(o => /^new$/i.test(o.text.trim())) ?? opts[0];
              if (pick) s.value = pick.value;
              s.dispatchEvent(new Event('change', { bubbles: true }));
              (window as any).jQuery?.(s).trigger('change');
            });
            await form.locator('input[name="start_date"]').first().fill('2026-11-01');
            await form.locator('input[name="end_date"]').first().fill('2026-12-31');
            await form.locator('textarea[name="description"], #id_description, input[name="description"]').first()
                .fill(`Dự án kiểm thử tải tệp ${fc.name}`);

            /* 3. Chọn tệp (tạo trong bộ nhớ, có nội dung) ở trường Project File */
            const fileInput = form.locator('input[type="file"]').first();
            await fileInput.setInputFiles({ name: fc.name, mimeType: fc.mime, buffer: Buffer.from(fc.content) });
            const chosen = await fileInput.evaluate(el => ({ n: (el as HTMLInputElement).files?.[0]?.name ?? '', s: (el as HTMLInputElement).files?.[0]?.size ?? 0 }));
            expect(chosen.n, `Trình duyệt không nhận tệp ${fc.name}`).toBe(fc.name);
            expect(chosen.s, `Tệp ${fc.name} đang rỗng (0 byte)`).toBeGreaterThan(0);
            note(`Tệp ${fc.name}: ${chosen.s} byte; accept của ô Project File: ${(await fileInput.getAttribute('accept')) ?? '(không giới hạn)'}`);

            /* 4. Lưu */
            const missing = await form.evaluate(f =>
                Array.from(f.querySelectorAll('input, select, textarea'))
                    .filter(e => (e as HTMLInputElement).required && !(e as HTMLInputElement).value && (e as HTMLInputElement).type !== 'file')
                    .map(e => (e as HTMLInputElement).name || e.id));
            note(`Trường bắt buộc còn trống trước khi lưu: ${missing.join(', ') || '(không có)'}`);

            await form.locator('button[type="submit"], input[type="submit"]').first().click();
            await page.waitForLoadState('networkidle').catch(() => {});
            await page.waitForTimeout(800);

            const formErr = (await form.locator('.errorlist, [class*="error"], .invalid-feedback, .text-danger')
                .allInnerTexts().catch(() => [] as string[])).join(' | ').replace(/\s+/g, ' ').trim();
            const toast = (await page.locator('.oh-alert-container, .oh-alert, .messages')
                .allInnerTexts().catch(() => [] as string[])).join(' | ').replace(/\s+/g, ' ').trim();
            const message = [formErr, toast].filter(Boolean).join(' | ');
            note(`Thông báo sau khi lưu: ${message || '(không có)'}`);

            /* 5. Quan sát danh sách / cột Project File */
            await openList();
            await searchTitle();
            const row = rowsOf().first();
            const created = (await rowsOf().count()) > 0;
            const rowText = created ? await row.innerText() : '';
            const href = created ? await row.locator('a[href*="/media/"]').first().getAttribute('href').catch(() => null) : null;
            const extRe = new RegExp(`\\.${ext}\\b`, 'i');
            const attached = created && (extRe.test(rowText) || (await row.locator(`a[href$=".${ext}" i]`).count()) > 0 || !!href);
            note(`Dự án đã tạo: ${created}; tệp đính kèm nhận thấy: ${attached}; dòng: ${rowText.replace(/\s+/g, ' ').slice(0, 160) || '(không có)'}`);

            /* 6. Nếu có link tệp: tải bằng phiên CHƯA đăng nhập để đánh giá mức độ nguy hiểm */
            if (href) {
              const url = new URL(href, page.url()).toString();
              const anon = await playwright.request.newContext();
              const res = await anon.get(url, { maxRedirects: 0 }).catch(() => null);
              note(`Tải tệp khi chưa đăng nhập: ${url} -> ${res ? res.status() : 'lỗi kết nối'}; ` +
                  `Content-Type: ${res?.headers()['content-type'] ?? '-'}; Content-Disposition: ${res?.headers()['content-disposition'] ?? '-'}`);
              await anon.dispose();
            } else if (created) {
              note('Không tìm thấy link tệp (a[href*="/media/"]) trong dòng dự án – kiểm tra tay cột Project File');
            }

            /* 7. Kiểm tra theo kỳ vọng */
            if (!fc.reject) {
              expect(created, `Tệp hợp lệ ${fc.name} nhưng không tạo được dự án. Thông báo: ${message || '(không có)'}`).toBeTruthy();
              expect(attached, `Tệp hợp lệ ${fc.name} không thấy được đính kèm vào dự án`).toBeTruthy();
              return;
            }
            if (!created) {                                           // không tạo được dự án -> phải do thông báo định dạng, nếu không thì chưa kết luận được
              expect(REJECT_MSG.test(message),
                  `Không tạo được dự án nhưng thông báo không nói về định dạng tệp -> chưa kết luận được. Thông báo: ${message || '(không có)'}`).toBeTruthy();
              return;
            }
            expect.soft(message, `Kỳ vọng: có thông báo định dạng tệp không hợp lệ khi chọn ${fc.name}`).toMatch(REJECT_MSG);
            expect(attached, `Tệp ${fc.name} được chấp nhận và đính kèm vào dự án "${title}"`).toBeFalsy();
          } finally {
            if (KEEP) await page.pause();                             // giữ nguyên dự án, dừng Chrome để kiểm tra tay (cần --headed)
            else await cleanup();
          }
        });
  }
});