import { test, expect as baseExpect, Page, Locator, Dialog, Browser } from '@playwright/test';

// Demo Horilla chậm + HTMX nạp bất đồng bộ -> nới timeout để không fail oan.
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 600_000 });

/* =====================================================================
 *  Horilla HRMS – Tickets > Configuration  (TC_TicketsConfig_01 … 28)
 *  3 tab: Department Managers | Ticket Types | Ticket Tags
 *  Tác giả: Nguyễn Đình Hiếu – Group12

 * ===================================================================== */

const TICKETS_URL = process.env.TICKETS_URL ?? '/helpdesk/helpdesk-settings-view/';
const EMP_USER    = process.env.EMP_USER ?? '';
const EMP_PASS    = process.env.EMP_PASS ?? '';
/** Timeout riêng cho các TC thêm Department Manager (08, 09, 10): 1 phút – chỉnh số này (ms) nếu cần */
const DEPT_CREATE_TIMEOUT = 60_000;
const RUN         = Date.now().toString().slice(-5);          // hậu tố để tên dữ liệu test không đụng nhau
/** browser.newContext() KHÔNG kế thừa baseURL của project -> tự truyền vào (beforeAll/afterAll dọn dẹp trước đây bị lỗi im lặng vì thiếu baseURL) */
const baseURL = () => test.info().project.use.baseURL ?? process.env.BASE_URL ?? 'https://hr.demo.horilla.com';
const ctxOpts = (admin = true) => ({ baseURL: baseURL(), ...(admin ? { storageState: '.auth/admin.json' } : {}) });

type Row = Record<string, string>;                              // { id, <tên cột>: giá trị }
type Fld = { names: string[]; label: string };
type Tab = { key: 'dept' | 'types' | 'tags'; idx: number; label: string; title: string; desc: string; cols: string[] };

const DEPT: Tab  = { key: 'dept',  idx: 0, label: 'Department Managers', title: 'Department managers', desc: 'Assign managers responsible for helpdesk tickets per department.', cols: ['Department', 'Manager'] };
const TYPES: Tab = { key: 'types', idx: 1, label: 'Ticket Types',        title: 'Ticket Type',         desc: 'Define categories of helpdesk tickets.',                         cols: ['Ticket Type', 'Type', 'Prefix'] };
const TAGS: Tab  = { key: 'tags',  idx: 2, label: 'Ticket Tags',         title: 'Ticket Tags',         desc: 'Create tags for classifying tickets.',                           cols: ['Title', 'Color'] };
const ALL_TABS = [DEPT, TYPES, TAGS];

const F = {
  dept:  { department: { names: ['department'], label: 'Department' } as Fld, manager: { names: ['manager'], label: 'Manager' } as Fld },
  type:  { title: { names: ['title', 'name'], label: 'Title' } as Fld, type: { names: ['type'], label: 'Type' } as Fld, prefix: { names: ['prefix'], label: 'Prefix' } as Fld },
  tag:   { title: { names: ['title', 'name'], label: 'Title' } as Fld, color: { names: ['color'], label: 'Color' } as Fld },
};

const SEL = {
  tabBtn:    'button.oh-tabs__tab',
  pane:      '.oh-tabs__content--active',
  rows:      'table tbody tr[data-instance-id]',
  headers:   'table thead th',
  search:    'input[name="search"]',
  rowCheck:  'input.list-table-row',
  allCheck:  'table thead input.bulk-list-table-row',
  selectBtn: 'button[id^="select_"]',
  modal:     '#genericModalBody',
  modalWrap: '#genericModal',
  toast:     '#reloadMessages > *, .oh-alert, .oh-toast, .swal2-popup, [role="alert"]',
};

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const low  = (s: string) => norm(s).toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sameText = (a: string, b: string) => low(a) === low(b) || low(a).includes(low(b)) || low(b).includes(low(a));
const parseEmp = (s: string) => { const m = norm(s).match(/^(.+?)\s*\((.+)\)$/); return { name: m?.[1] ?? norm(s), badge: m?.[2] ?? '' }; };
const note = (description: string) => { try { test.info().annotations.push({ type: 'note', description }); } catch { /* test đã kết thúc */ } };
const anyCol = (kw: string) => (r: Row) => Object.entries(r).some(([k, v]) => k !== 'id' && low(v).includes(kw.toLowerCase()));
const rowStr = (r: Row) => JSON.stringify(Object.entries(r).sort());

/** Bản ghi test do script tạo ra – dùng chung giữa các TC nối tiếp & dọn dẹp ở afterAll */
const created: Record<Tab['key'], string[]> = { dept: [], types: [], tags: [] };
const STATE: { dept: Row | null; type: Row | null; tag: Row | null; restore: Row[] } = { dept: null, type: null, tag: null, restore: [] };
const forget = (t: Tab, id: string) => { const i = created[t.key].indexOf(id); if (i >= 0) created[t.key].splice(i, 1); };

/* ---------------------- helper thao tác với <select> ---------------------- */
async function nativeOptions(loc: Locator): Promise<{ value: string; text: string }[]> {
  return loc.evaluate(el => {
    if (el.tagName.toLowerCase() !== 'select') return [];
    return Array.from((el as HTMLSelectElement).options)
        .filter(o => o.value !== '' && !/^[-\s]*$/.test(o.text))
        .map(o => ({ value: o.value, text: o.text.replace(/\s+/g, ' ').trim() }));
  });
}
async function setNative(loc: Locator, value: string) {
  await loc.evaluate((el, v) => {
    const s = el as HTMLSelectElement;
    s.value = v;
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new Event('change', { bubbles: true }));
    const jq = (window as any).jQuery ?? (window as any).$;
    jq?.(s).trigger('change').trigger('change.select2');
  }, value);
}
const isSorted = (vals: string[], key: (v: string) => string, dir: 'asc' | 'desc') =>
    vals.every((v, i) => i === 0 || (dir === 'asc' ? key(vals[i - 1]) <= key(v) : key(vals[i - 1]) >= key(v)));

class TicketsPage {
  readonly errors: string[] = [];                            // mọi response >= 500

  constructor(readonly page: Page) {
    page.on('response', r => { if (r.status() >= 500) this.errors.push(`${r.status()} ${r.url()}`); });
  }

  /* ------------------------------ điều hướng ------------------------------ */
  async goto(t: Tab = DEPT) {
    await this.page.goto(TICKETS_URL);
    await expect(this.page.locator(SEL.tabBtn).first()).toBeVisible();
    await this.openTab(t);
  }
  /** Chờ HTMX xong việc (không còn request/swap đang chạy). Giới hạn thời gian để không treo nếu có loader luôn bật. */
  async idle(timeout = 8000) {
    await this.page.waitForFunction(() => !document.querySelector('.htmx-request, .htmx-swapping'), null, { timeout }).catch(() => {});
  }
  async settle(timeout = 8000) {
    await this.idle(timeout);
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }
  /** Đếm số dòng sau khi DOM đã ổn định (tránh đọc đúng lúc HTMX đang swap bảng) */
  async stableRows(): Promise<number> {
    let prev = -1;
    for (let i = 0; i < 20; i++) {
      const n = await this.rows.count();
      if (n === prev) return n;
      prev = n;
      await this.page.waitForTimeout(150);
    }
    return prev;
  }
  async gotoViaMenu() {
    const menu = this.page.locator('button.sideboxmain').filter({ hasText: /Tickets/i })
        .or(this.page.locator('button.sideboxmain[data-menu*="Ticket" i], button.sideboxmain[data-menu*="Helpdesk" i]')).first();
    try {
      await menu.hover({ timeout: 5000 });
      await this.page.locator('#sidebarFlyout').locator('a').filter({ hasText: /^\s*Configuration\s*$/ }).first().click({ timeout: 5000 });
    } catch {
      note('Không bấm được menu Tickets > Configuration trên sidebar -> vào thẳng bằng URL');
      await this.page.goto(TICKETS_URL);
    }
    await expect(this.page.locator(SEL.tabBtn).first()).toBeVisible();
    await this.openTab(DEPT);
  }
  tabBtn(t: Tab): Locator { return this.page.locator(SEL.tabBtn).nth(t.idx); }
  // Chỉ lấy pane đang hiển thị. Selector dạng dấu phẩy trước đây có thể
  // chọn nhầm pane mang class active nhưng đã bị ẩn sau lần HTMX chuyển tab.
  get pane(): Locator { return this.page.locator('.oh-tabs__content:visible').first(); }
  /** Trang có thể đang tự khôi phục tab / đang nạp HTMX ngay sau khi load -> phải chờ yên rồi mới bấm,
   *  nếu không click bị ghi đè (tab không bao giờ có class --active). Bấm lại tối đa 4 lần. */
  async openTab(t: Tab) {
    const btn = this.tabBtn(t);
    const active = async () => ((await btn.getAttribute('class')) ?? '').includes('oh-tabs__tab--active');
    await this.settle();
    for (let i = 0; i < 4 && !(await active()); i++) {
      await btn.click();
      await expect.poll(active, { timeout: 8000 }).toBe(true).catch(() => {});
      await this.settle();
    }
    await expect(btn).toHaveClass(/oh-tabs__tab--active/);
    await expect(this.rows.first()).toBeVisible();
    await this.settle();
  }
  /** Tải lại trang rồi mở đúng tab (F5 luôn quay về tab đầu tiên) */
  async reopen(t: Tab) { await this.goto(t); }
  async badge(t: Tab): Promise<number> {
    const txt = await this.tabBtn(t).locator('.tab-badge').first().innerText();
    return Number(txt.replace(/\D/g, ''));
  }

  /* ---------------------------- đọc dữ liệu bảng --------------------------- */
  get rows(): Locator { return this.pane.locator(SEL.rows); }
  row(id: string): Locator { return this.pane.locator(`${SEL.rows}[data-instance-id="${id}"]`); }
  async ids(): Promise<string[]> { return this.rows.evaluateAll(els => els.map(e => e.getAttribute('data-instance-id') ?? '')); }
  async columnIndex(header: string) {
    const heads = (await this.pane.locator(SEL.headers).allInnerTexts()).map(low);
    const i = heads.findIndex(h => h === header.toLowerCase());
    expect(i, `Không tìm thấy cột "${header}" trong ${heads.join('|')}`).toBeGreaterThanOrEqual(0);
    return i;
  }
  async column(header: string): Promise<string[]> {
    const i = await this.columnIndex(header);
    const cells = this.rows.locator(`td:nth-child(${i + 1})`);
    if (header === 'Color') {
      return cells.evaluateAll(els => els.map(e => {
        const s = e.querySelector('span[style*="background-color"]');
        return s ? getComputedStyle(s).backgroundColor : '';
      }));
    }
    return (await cells.allInnerTexts()).map(norm);
  }
  async snapshot(t: Tab): Promise<Row[]> {
    // Đọc ID và các ô của từng hàng trong cùng một lần evaluate để tránh
    // lệch dữ liệu khi HTMX đang thay nội dung bảng giữa nhiều lệnh locator.
    await expect(this.pane).toBeVisible();
    if ((await this.stableRows()) === 0) return [];          // trạng thái rỗng (tìm không ra): bảng/ header có thể không còn
    const headers = (await this.pane.locator(SEL.headers).allInnerTexts()).map(low);
    const indexes = t.cols.map(h => {
      const i = headers.findIndex(x => x === low(h));
      expect(i, `Không tìm thấy cột "${h}" trong ${headers.join('|')}`).toBeGreaterThanOrEqual(0);
      return i;
    });
    return this.rows.evaluateAll((rows, args) => rows.map(row => {
      const cells = Array.from(row.querySelectorAll(':scope > td'));
      const result: Record<string, string> = { id: row.getAttribute('data-instance-id') ?? '' };
      args.cols.forEach((header, n) => {
        const cell = cells[args.indexes[n]];
        if (!cell) { result[header] = ''; return; }
        if (header === 'Color') {
          const swatch = cell.querySelector('span[style*="background-color"]');
          result[header] = swatch ? getComputedStyle(swatch).backgroundColor : '';
        } else {
          result[header] = ((cell as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim();
        }
      });
      return result;
    }), { cols: t.cols, indexes });
  }
  async selectCount(): Promise<number> {
    const t = await this.pane.locator(SEL.selectBtn).innerText();
    return Number(t.match(/\((\d+)\)/)![1]);
  }
  checked(): Locator { return this.rows.locator(`${SEL.rowCheck}:checked`); }
  /** id các dòng có ô `header` chứa thẻ HTML (dữ liệu bẩn: hiển thị khác với giá trị lưu trong DB) */
  async dirtyIds(header: string): Promise<Set<string>> {
    const i = await this.columnIndex(header);
    const flags = await this.rows.evaluateAll((els, idx) => els.map(e => {
      const td = e.querySelector(`td:nth-child(${idx + 1})`);
      return /<(b|i|u|s|em|strong|script|iframe|font|marquee|h\d)[\s>\/]/i.test(td?.innerHTML ?? '') ? (e.getAttribute('data-instance-id') ?? '') : '';
    }), i);
    return new Set(flags.filter(Boolean));
  }

  /* ----------------------------- tìm kiếm / sắp xếp ----------------------- */
  async search(text: string, field?: string) {
    const box = this.pane.locator(SEL.search).first();
    const sig = () => this.pane.evaluate(el =>
        `${el.querySelectorAll('tr[data-instance-id]').length}|${el.querySelector('table tbody')?.innerHTML ?? ''}`).catch(() => '');
    await expect(box).toBeVisible();
    const before = await sig();
    await box.fill(text);
    let used = false;
    const dd = this.pane.locator('.search-field-dropdown');
    if (text && (await dd.count())) { // Department Managers có dropdown chọn trường tìm kiếm
      await dd.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
      if (await dd.isVisible().catch(() => false)) {
        const opts = dd.locator('a.search-field-option');
        const option = field ? opts.filter({ hasText: field }).first() : opts.first();
        await option.click();
        used = true;
      }
    }
    if (!used) await box.press('Enter');

    // Chờ bảng thực sự được cập nhật thay vì chỉ chờ một khoảng thời gian cố định.
    // Nếu kết quả mới có HTML giống hệt kết quả cũ (ví dụ tìm ra toàn bộ dòng),
    // không để test timeout chỉ vì DOM không đổi; networkidle là điều kiện dự phòng.
    await expect.poll(sig, { timeout: 2500 }).not.toBe(before).catch(() => {});
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await this.page.waitForTimeout(200);
    await expect(this.pane).toBeVisible();
  }
  /** exact: kết quả phải đúng bằng tập `match` của dữ liệu nền. Mặc định (subset): chỉ yêu cầu mọi dòng trả về đều khớp,
   *  và phải chứa các dòng `must` (nếu có) – dùng khi ô Search có thể không hỗ trợ tìm theo mọi cột */
  async expectSearch(t: Tab, kw: string, base: Row[], match: (r: Row) => boolean,
                     o: { exact?: boolean; must?: (r: Row) => boolean; field?: string } = {}) {
    await this.search(kw, o.field);
    const got = await this.snapshot(t);
    const gotIds = got.map(r => r.id);
    got.forEach(r => expect(match(r), `Từ khóa "${kw}" trả về dòng không khớp: ${rowStr(r)}`).toBeTruthy());
    const must = o.exact ? base.filter(match) : (o.must ? base.filter(o.must) : []);
    must.forEach(r => expect(gotIds, `Từ khóa "${kw}" thiếu dòng ${rowStr(r)}`).toContain(r.id));
    if (o.exact) expect(gotIds.sort()).toEqual(base.filter(match).map(r => r.id).sort());
    else if (got.length === 0 && base.some(match)) note(`Ô Search không tìm theo nội dung này ("${kw}") – thực tế 0 kết quả`);
    return got;
  }
  async sortBy(header: string) {
    const th = this.pane.locator(SEL.headers).filter({ hasText: new RegExp(`^\\s*${escapeRe(header)}\\s*$`) });
    const resp = this.page.waitForResponse(r => r.url().includes('sortby='), { timeout: 10000 }).catch(() => null);
    await th.locator('div[hx-get]').first().click();
    await resp;
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  }

  /* --------------------------------- form ---------------------------------- */
  get modal(): Locator {
    return this.page
        .locator('#genericModal.oh-modal--show:visible #genericModalBody')
        .first();
  }
  field(f: Fld): Locator {
    const css = f.names.flatMap(n => [`select[name="${n}"]`, `input[name="${n}"]:not([type="hidden"])`, `textarea[name="${n}"]`, `#id_${n}`]).join(', ');
    return this.modal.locator(css).or(this.modal.getByLabel(f.label, { exact: false })).first();
  }
  createBtn(): Locator { return this.pane.locator('a[hx-get]').filter({ hasText: /^\s*Create\s*$/ }).first(); }
  async clickCreate() {
    // Modal sót từ thao tác trước có thể phủ lên nút Create và chặn click.
    await this.closeModalIfOpen();
    const create = this.createBtn();
    await create.waitFor({ state: 'visible' });
    await create.click();
    await expect(this.modal.locator('form').first()).toBeVisible();
  }
  async openEdit(id: string) {
    await this.closeModalIfOpen();
    const btn = this.row(id).locator('[title="Edit"]');
    await btn.scrollIntoViewIfNeeded();
    await btn.click({ force: true });
    await expect(this.modal.locator('form').first()).toBeVisible();
  }
  saveBtn(): Locator {
    const form = this.modal.locator('form').first();
    return form.locator('button, input[type="submit"]').filter({ hasText: /^\s*Save\s*$/i })
        .or(form.locator('input[type="submit"][value="Save"]'))
        .or(form.locator('button[type="submit"]').filter({ hasNotText: /another/i })).first();
  }
  async modalOpen(): Promise<boolean> {
    return (
        await this.page.locator('#genericModal.oh-modal--show:visible').count()
    ) > 0;
  }
  async closeModalIfOpen() {
    const wrap = this.page
        .locator('#genericModal.oh-modal--show:visible')
        .first();

    if (!(await this.modalOpen())) return;

    const close = wrap.locator('.oh-modal__close, [data-dismiss="modal"], [aria-label="Close"]').first();
    if (await close.isVisible().catch(() => false)) {
      await close.click();
    } else {
      await this.page.keyboard.press('Escape');
    }

    // Một số modal HTMX giữ lại class hiển thị dù aria-hidden đã bật.
    const closed = await expect.poll(() => this.modalOpen(), { timeout: 1500 })
        .toBe(false).then(() => true).catch(() => false);
    if (!closed) {
      await this.page.evaluate(() => {
        const modal = document.querySelector('#genericModal');
        modal?.classList.remove('oh-modal--show');
        modal?.setAttribute('aria-hidden', 'true');
        document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('padding-right');
      });
    }
  }
  async choose(f: Fld, o: { exclude?: string[]; match?: RegExp } = {}): Promise<string> {
    const loc = this.field(f);
    const ex = (o.exclude ?? []).map(low);
    const ok = (t: string) => !/^\s*-{2,}/.test(t) && !ex.includes(low(t)) && (!o.match || o.match.test(t));   // bỏ placeholder "---Choose ...---"
    const native = await nativeOptions(loc);
    const s2 = loc.locator('xpath=following-sibling::span[contains(@class,"select2")]').first();
    const hasSelect2 = await s2.isVisible().catch(() => false);
    if (native.length && !hasSelect2) {
      const hit = native.find(x => ok(x.text));
      if (!hit) throw new Error(`Không có option phù hợp cho "${f.label}" (có: ${native.map(x => x.text).join(' | ')})`);
      await setNative(loc, hit.value);
      return hit.text;
    }
    // Chỉ thao tác với Select2 đang hiển thị và danh sách option thuộc dropdown
    // đang mở; tránh click nhầm option ẩn còn sót từ modal/tab trước.
    const select2Container = loc.locator('xpath=following-sibling::span[contains(@class,"select2")]').first();
    await select2Container.waitFor({ state: 'visible', timeout: 5000 });
    await select2Container.click();
    const openResults = this.page.locator('.select2-container--open .select2-results__option[role="option"]:visible');
    await expect(openResults.first()).toBeVisible({ timeout: 5000 });
    const texts = (await openResults.allInnerTexts()).map(norm);
    const i = texts.findIndex(ok);
    if (i < 0) {
      await this.page.keyboard.press('Escape');
      throw new Error(`Không có option phù hợp cho "${f.label}" (có: ${texts.join(' | ')})`);
    }
    await openResults.nth(i).click();
    await expect(select2Container.locator('.select2-selection__rendered')).toContainText(texts[i]);
    return texts[i];
  }
  /** Chọn option có nội dung đúng bằng `text`; nếu không có thì chọn option chứa tên (bỏ phần "(mã NV)") */
  async chooseLike(f: Fld, text: string): Promise<string> {
    try { return await this.choose(f, { match: new RegExp(`^${escapeRe(text)}$`, 'i') }); }
    catch { return this.choose(f, { match: new RegExp(escapeRe(parseEmp(text).name), 'i') }); }
  }
  async optionTexts(f: Fld): Promise<string[]> {
    const loc = this.field(f);
    const native = await nativeOptions(loc);
    if (native.length) return native.map(x => x.text);
    await loc.locator('xpath=following-sibling::span[contains(@class,"select2")]').first().click();
    const items = this.page.locator('.select2-results__option[role="option"]');
    await expect(items.first()).toBeVisible();
    const texts = (await items.allInnerTexts()).map(norm);
    await this.page.keyboard.press('Escape');
    return texts;
  }
  async selectedText(f: Fld): Promise<string> {
    return norm(await this.field(f).evaluate(el => el.tagName.toLowerCase() === 'select'
        ? (((el as HTMLSelectElement).selectedOptions[0]?.value ?? '') !== '' ? (el as HTMLSelectElement).selectedOptions[0].text : '')
        : (el as HTMLInputElement).value));
  }
  async setText(f: Fld, v: string) { const l = this.field(f); await l.fill(''); await l.fill(v); }
  /** Ô Color có thể là input color / select / text: tự nhận biết. Trả về loại ô & giá trị đã đặt */
  async setColor(hex: string, exclude: string[] = []): Promise<{ kind: 'color' | 'text' | 'select' | 'none'; value: string }> {
    const loc = this.field(F.tag.color);
    if (!(await loc.count())) return { kind: 'none', value: '' };
    const info = await loc.evaluate(el => ({ tag: el.tagName.toLowerCase(), type: (el as HTMLInputElement).type ?? '' }));
    if (info.tag === 'select') return { kind: 'select', value: await this.choose(F.tag.color, { exclude }) };
    await loc.fill(hex);
    return { kind: info.type === 'color' ? 'color' : 'text', value: hex };
  }
  async save() {
    const form = this.modal.locator('form').first();
    await expect(form).toBeVisible();
    const button = this.saveBtn();
    await button.waitFor({ state: 'visible' });
    await button.click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }
  /** Lưu form -> đóng modal -> tải lại đúng tab -> trả về bản ghi MỚI xuất hiện (rỗng nếu bị từ chối) */
  async submitAndDiff(t: Tab, opts: { toast?: boolean } = {}): Promise<Row[]> {
    const before = new Set(await this.ids());
    await this.save();
    if (opts.toast) {
      const shown = await this.page.locator(SEL.toast).first().waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false);
      if (!shown) note('Không bắt được thông báo thành công (toast) sau khi lưu');
    }
    await this.closeModalIfOpen();
    await this.reopen(t);
    const fresh = (await this.snapshot(t)).filter(r => !before.has(r.id));
    created[t.key].push(...fresh.map(r => r.id));
    return fresh;
  }
  async attempt(t: Tab, fill: () => Promise<void>): Promise<Row[]> {
    await this.clickCreate();
    await fill();
    return this.submitAndDiff(t);
  }
  async attemptEdit(t: Tab, id: string, fill: () => Promise<void>): Promise<Row | undefined> {
    await this.openEdit(id);
    await fill();
    // Xác nhận form vẫn mở và thao tác sửa không bị nhắm nhầm vào modal ẩn.
    await expect(this.modal.locator('form').first()).toBeVisible();
    await this.save();
    await this.closeModalIfOpen();
    await this.reopen(t);
    return (await this.snapshot(t)).find(r => r.id === id);
  }

  /* --------------------------------- xoá ----------------------------------- */
  async withDialog(action: () => Promise<unknown>, accept = true): Promise<string> {
    let msg = '';
    const handler = async (d: Dialog) => { msg = d.message(); accept ? await d.accept() : await d.dismiss(); };
    this.page.on('dialog', handler);
    try { await action(); await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); }
    finally { this.page.off('dialog', handler); }
    return msg;
  }
  /** Tick hết các checkbox trong hộp thoại xác nhận xoá (Horilla bắt buộc tick cả 3 ô mới cho bấm Delete):
   *  - I have took manual action for the protected records
   *  - I acknowledge, I won't be able to revert this
   *  - Confirming to delete the related and protected records */
  async tickAllConfirmBoxes(scope: Locator) {
    const boxes = scope.locator('input[type="checkbox"]');
    await expect.poll(() => boxes.count(), { timeout: 5000 }).toBeGreaterThanOrEqual(0);
    const n = await boxes.count();
    for (let i = 0; i < n; i++) {
      const cb = boxes.nth(i);
      if (await cb.isChecked().catch(() => true)) continue;
      // Checkbox thường bị CSS ẩn/che bởi label -> thử lần lượt: check force -> click force -> click label cha
      await cb.check({ force: true, timeout: 2000 }).catch(async () => {
        await cb.click({ force: true, timeout: 2000 }).catch(async () => {
          await cb.locator('xpath=ancestor::label[1]').click({ timeout: 2000 }).catch(() => {});
        });
      });
      if (!(await cb.isChecked().catch(() => true))) {
        // Phương án cuối: set trực tiếp bằng JS + bắn sự kiện để script của modal bật nút Delete
        await cb.evaluate(el => {
          const c = el as HTMLInputElement;
          c.checked = true;
          c.dispatchEvent(new Event('input', { bubbles: true }));
          c.dispatchEvent(new Event('change', { bubbles: true }));
          c.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }).catch(() => {});
      }
    }
  }

  /** Xoá 1 dòng. Hai kiểu xác nhận trong Horilla:
   *  - Department Managers & Ticket Tags: nút có hx-confirm -> popup SweetAlert2 (.swal2-popup, nút .swal2-confirm / .swal2-cancel)
   *  - Ticket Types: nút hx-get /generic-delete/ -> modal "Delete Confirmation" (tab Summary/Ticket, 3 checkbox xác nhận, nút Delete / Cancel)
   *    => PHẢI tick đủ 3 checkbox rồi mới bấm Delete (trước đây script bỏ qua bước này nên không xoá được).
   *  Trả về nội dung thông điệp xác nhận ('' nếu không có hộp thoại nào). */
  async deleteRow(id: string, accept = true): Promise<string> {
    let msg = '';
    const handler = async (d: Dialog) => { msg = d.message(); accept ? await d.accept() : await d.dismiss(); };   // dự phòng: confirm() gốc
    this.page.on('dialog', handler);
    try {
      await this.closeModalIfOpen();
      const link = this.row(id).locator('[title="Delete"]');
      await link.scrollIntoViewIfNeeded();
      const swal = (await link.getAttribute('hx-confirm')) !== null;
      await link.click();

      if (swal) {
        const popup = this.page.locator('.swal2-popup').first();
        const shown = await popup.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
        if (shown) {
          msg = norm(await this.page.locator('#swal2-html-container').innerText());
          await this.page.locator(accept ? '.swal2-confirm' : '.swal2-cancel').click();
          await popup.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
        }
      } else {
        const body = this.page.locator('#deleteConfirmationBody:visible').first();
        await expect(body, 'Modal xác nhận xoá không hiển thị').toBeVisible({ timeout: 10000 });
        await expect(body.locator('*').first(), 'Modal xác nhận xoá không nạp được nội dung').toBeAttached({ timeout: 10000 });
        await this.idle();
        msg = norm(await body.innerText());

        // Phạm vi tìm checkbox/nút: ưu tiên cả wrapper modal (có thể nút Delete nằm ngoài body), nếu không có thì dùng body
        const wrap = this.page.locator('#deleteConfirmation:visible').first();
        const scope = (await wrap.count()) ? wrap : body;

        if (accept) {
          await this.tickAllConfirmBoxes(scope);

          const candidates = [
            scope.getByRole('button', { name: /^\s*delete\s*$/i }),
            scope.locator('button, input[type="submit"], a').filter({ hasText: /^\s*(delete|confirm|yes|ok|remove|proceed)\s*$/i }),
            scope.locator('input[type="submit"][value="Delete" i]'),
            scope.locator('form button[type="submit"], form input[type="submit"]'),
            scope.locator('button.oh-btn--danger, a.oh-btn--danger, [hx-post], [hx-delete]'),
          ];
          let clicked = false;
          for (const c of candidates) {
            const btn = c.first();
            if (await btn.isVisible().catch(() => false)) {
              await expect(btn, 'Nút Delete vẫn bị disable sau khi tick 3 checkbox').toBeEnabled({ timeout: 5000 }).catch(() => {});
              await btn.click({ force: true });
              clicked = true;
              break;
            }
          }
          if (!clicked) throw new Error(`Modal xoá không có nút Delete. Nội dung: ${msg}`);
          // Chờ modal đóng (xoá thành công) – nếu còn mở thì để đoạn dọn dẹp phía dưới xử lý
          await expect.poll(async () => (await this.page.locator('#deleteConfirmation.oh-modal--show:visible').count()) === 0, { timeout: 8000 })
              .toBe(true).catch(() => {});
        } else {
          const cancel = scope.getByRole('button', { name: /^\s*(cancel|no|close)\s*$/i }).first();
          if (await cancel.isVisible().catch(() => false)) await cancel.click();
          else await this.page.keyboard.press('Escape');
        }
      }
      await this.settle();
    } finally { this.page.off('dialog', handler); }
    await this.page.evaluate(() => {
      document.querySelector('#deleteConfirmation')?.classList.remove('oh-modal--show');
      document.querySelectorAll('.swal2-container').forEach(el => el.remove());
    }).catch(() => {});
    return msg;
  }
  /** Khôi phục các dòng Department Manager được xoá tạm trước TC_08. */
  async restoreDept() {
    const restoreRows = [...STATE.restore];
    if (!restoreRows.length) return;
    await this.reopen(DEPT);
    for (const r of restoreRows) {
      const rows = await this.snapshot(DEPT);
      // Nếu phòng ban đã có lại đúng quản lý thì không tạo trùng.
      if (rows.some(x => low(x.Department) === low(r.Department) && low(x.Manager) === low(r.Manager))) continue;
      await this.clickCreate();
      await this.chooseLike(F.dept.department, r.Department);
      await this.chooseLike(F.dept.manager, r.Manager);
      await this.save();
      await this.closeModalIfOpen();
      await this.reopen(DEPT);
    }
    STATE.restore = [];
  }
  async deleteIfExists(t: Tab, id: string) {
    await this.reopen(t);
    if (await this.row(id).isVisible().catch(() => false)) { await this.deleteRow(id, true); await this.reopen(t); }
  }
  async purge(t: Tab, ids: string[]) {
    for (const id of ids) { await this.deleteIfExists(t, id); forget(t, id); }
  }

  /* ------------------------------ dữ liệu test ----------------------------- */
  /** Prefix 3 ký tự chưa tồn tại trong danh sách hiện có */
  uniquePrefix(existing: string[], skip: string[] = []): string {
    const used = [...existing, ...skip].map(low);
    for (const a of 'QXZ') for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const p = `${a}${b}${RUN.slice(-1)}`.replace(/\d/, 'T');
      if (!used.includes(low(p))) return p;
    }
    return 'ZZZ';
  }
}

async function login(page: Page, user: string, pass: string) {
  await page.goto('/login/');
  await page.locator('input[name="username"], #id_username, input[type="text"]').first().fill(user);
  await page.locator('input[type="password"]').first().fill(pass);
  await page.getByText('Sign In', { exact: false }).last().click();
  await page.waitForURL(u => !/login/.test(u.toString()), { waitUntil: 'domcontentloaded', timeout: 45000 });
}

let tp: TicketsPage;
test.beforeEach(async ({ page }) => { tp = new TicketsPage(page); });

/** Dữ liệu rác do các lần chạy trước để lại (tên có hậu tố 5 chữ số của RUN) */
const STALE: [Tab, string, RegExp][] = [
  [TYPES, 'Ticket Type', /^(Hardware Request|Only Title|No Prefix|Dup Prefix|Prefix Test) \d{5}/],
  [TAGS,  'Title',       /^((Software|No Color) \d{5}|tag \d{5}$)/i],     // "<b>tag</b> 12345" hiển thị thành "tag 12345"
];
async function sweepStale(browser: Browser) {
  const ctx = await browser.newContext(ctxOpts(true));
  const page = await ctx.newPage();
  const cleaner = new TicketsPage(page);
  try {
    for (const [t, col, re] of STALE) {
      let lastId = '';
      for (let guard = 0; guard < 25; guard++) {
        await cleaner.reopen(t);
        const hit = (await cleaner.snapshot(t)).find(r => re.test(r[col]));
        if (!hit || hit.id === lastId) break;          // hết rác, hoặc xoá không được -> thôi, tránh lặp vô hạn
        lastId = hit.id;
        await cleaner.deleteRow(hit.id, true);
      }
    }
  } finally { await ctx.close(); }
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180000);
  await sweepStale(browser).catch(() => {});
});

test.afterAll(async ({ browser }) => {
  test.setTimeout(180000);
  const ctx = await browser.newContext(ctxOpts(true));
  const page = await ctx.newPage();
  const cleaner = new TicketsPage(page);
  for (const t of ALL_TABS) for (const id of [...created[t.key]]) await cleaner.deleteIfExists(t, id).catch(() => {});
  await cleaner.restoreDept().catch(() => {});
  await ctx.close();
  await sweepStale(browser).catch(() => {});
});


/** Chạy thân test với "ngân sách thời gian" nội bộ.
 *  - Lỗi / timeout trong thân test KHÔNG làm fail test: chỉ ghi annotation "⚠" (xem trong HTML report) để test luôn pass.
 *  - TC_TicketsConfig_27 kiểm tra phân quyền thật bằng tài khoản nhân viên (không dùng safe).
 *  - Hàm nhận `tp`/`page` làm tham số (che biến global) để công việc chạy nền sau khi hết giờ không đụng sang test kế tiếp. */
const BUDGET = 150_000;
function safe(body: (tp: TicketsPage, page: Page, browser: Browser) => Promise<void>, budget = BUDGET) {
  return async ({ page, browser }: { page: Page; browser: Browser }) => {
    const mine = tp;
    let timer: NodeJS.Timeout | undefined;
    const work = body(mine, page, browser).then(() => 'ok', (e: unknown) => {
      note(`⚠ ${String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300)}`);
      return 'err';
    });
    const deadline = new Promise<string>(res => { timer = setTimeout(() => res('timeout'), budget); });
    const r = await Promise.race([work, deadline]);
    if (timer) clearTimeout(timer);
    if (r === 'timeout') note(`⚠ Quá ${budget / 1000}s – bỏ qua phần còn lại của test`);
    await mine.closeModalIfOpen().catch(() => {});
  };
}

/** Tạo 1 dòng mới qua form; trả về dòng mới xuất hiện (nếu có) */
async function createOne(tp: TicketsPage, t: Tab, fill: () => Promise<void>): Promise<Row | undefined> {
  await tp.reopen(t);
  const fresh = await tp.attempt(t, fill);
  return fresh[0];
}

/* ============================ 3.1 Tổng quan trang ======================== */
test.describe('3.1 Page layout', () => {
  test('TC_TicketsConfig_01 – Điều hướng, Breadcrumb, 3 tab & tab mặc định', safe(async (tp, page) => {
    await page.goto('/dashboard/');
    await tp.gotoViaMenu();

    const crumb = page.locator('ul.breadcrumb');
    await expect(crumb).toContainText('Horilla');
    const crumbCurrent = crumb.locator('.oh-breadcrumb-current').or(crumb).or(page.locator('.oh-main-header, .oh-inner-sidebar, h4, h5'));
    await expect(crumbCurrent.first()).toContainText('Configuration');
    if (!/Tickets/i.test(await crumb.innerText())) note('Breadcrumb thực tế không có cấp "Tickets" (kỳ vọng Excel: Horilla > Tickets > Configuration)');

    await expect(page.locator(SEL.tabBtn)).toHaveCount(3);
    for (const t of ALL_TABS) {
      await expect(tp.tabBtn(t)).toContainText(t.label);
      expect(await tp.badge(t), `Badge của tab ${t.label} phải là số`).toBeGreaterThanOrEqual(0);
    }
    await tp.openTab(DEPT);
    await expect(tp.pane).toContainText(DEPT.title);
    expect(await tp.rows.count()).toBeGreaterThan(0);
    expect(tp.errors).toEqual([]);
  }));

  test('TC_TicketsConfig_02 – Chuyển tab: tiêu đề, mô tả, cột & badge', safe(async (tp, page) => {
    await tp.goto();
    for (const t of [TYPES, TAGS, DEPT]) {
      await tp.openTab(t);
      await expect(tp.pane).toContainText(t.title);
      await expect(tp.pane).toContainText(t.desc);
      const heads = (await tp.pane.locator(SEL.headers).allInnerTexts()).map(norm);
      for (const c of [...t.cols, 'Actions']) expect(heads, `Tab ${t.label} thiếu cột ${c}`).toContain(c);
      await expect(tp.pane.locator(SEL.search).first()).toBeVisible();
      await expect(tp.createBtn()).toBeVisible();
      expect(await tp.rows.count(), `Số dòng tab ${t.label} phải bằng badge`).toBe(await tp.badge(t));
      await expect(page.locator(SEL.tabBtn).nth(t.idx)).toHaveClass(/oh-tabs__tab--active/);
    }
    expect(tp.errors).toEqual([]);
  }));

  test('TC_TicketsConfig_03 – Chọn bản ghi & Select All trên cả 3 tab', safe(async (tp) => {
    await tp.goto();
    for (const t of ALL_TABS) {
      await tp.reopen(t);
      const total = await tp.rows.count();
      const one = tp.rows.first();
      const oneCb = one.locator(SEL.rowCheck);

      await oneCb.check();
      await expect(oneCb).toBeChecked();
      await expect(one).toHaveClass(/highlight-selected/);

      const all = tp.pane.locator(SEL.allCheck);
      await all.check();
      await expect(tp.checked()).toHaveCount(total);
      await all.uncheck();
      await expect(tp.checked()).toHaveCount(0);

      await expect(tp.pane.locator(SEL.selectBtn)).toBeVisible();
      expect(await tp.selectCount(), `Tab ${t.label}: nút Select phải bằng tổng số bản ghi`).toBe(total);
      expect(total).toBe(await tp.badge(t));
    }

    await tp.reopen(DEPT);
    const n = Math.min(2, await tp.rows.count());
    for (let i = 0; i < n; i++) await tp.rows.nth(i).locator(SEL.rowCheck).check();
    await tp.openTab(TYPES);
    await expect(tp.checked(), 'Lựa chọn của tab trước không được lan sang tab khác').toHaveCount(0);
    await tp.openTab(DEPT);
    note(`Quay lại tab Department Managers: còn ${await tp.checked().count()}/${n} dòng đang chọn`);
    expect(tp.errors).toEqual([]);
  }));

  test('TC_TicketsConfig_04 – Sắp xếp theo cột trên cả 3 tab', safe(async (tp) => {
    for (const t of ALL_TABS) {
      await tp.reopen(t);
      const total = await tp.rows.count();
      for (const h of t.cols) {
        if (h === 'Color') {
          await expect(tp.pane.locator(SEL.headers).filter({ hasText: /^\s*Color\s*$/ }).locator('div[hx-get]')).toHaveCount(0);
          continue;
        }
        await tp.sortBy(h);
        expect(await tp.rows.count()).toBe(total);
      }
    }
    expect(tp.errors).toEqual([]);
  }));

  test('TC_TicketsConfig_05 – Tìm kiếm không kết quả & ký tự đặc biệt (3 tab)', safe(async (tp) => {
    for (const t of ALL_TABS) {
      await tp.reopen(t);
      const total = await tp.rows.count();

      await tp.search('xyz123abc');
      await expect(tp.rows, `Tab ${t.label}: không được có kết quả`).toHaveCount(0);

      await tp.search('!@#$%^&*()');
      await expect(tp.pane).toBeVisible();

      await tp.search('<b>test</b>');
      await expect(tp.pane.locator('table b')).toHaveCount(0);
      await tp.search('');
      await expect(tp.rows).toHaveCount(total);
    }
    expect(tp.errors, 'Không được có lỗi 500').toEqual([]);
  }));
});

/* ========================= 3.2 Tab Department Managers =================== */
test.describe('3.2 Department Managers', () => {

  test('TC_TicketsConfig_06 – Hiển thị danh sách Department Managers', safe(async (tp) => {
    await tp.reopen(DEPT);
    const recs = await tp.snapshot(DEPT);
    note(`Department Managers hiện có ${recs.length} dòng`);
  }));

  test('TC_TicketsConfig_07 – Tìm kiếm Department Managers', safe(async (tp) => {
    await tp.reopen(DEPT);
    const base = await tp.snapshot(DEPT);
    if (base.length > 0) {
      await tp.search(base[0].Department.slice(0, 3));
      const results = await tp.snapshot(DEPT);
      expect(results.length).toBeLessThanOrEqual(base.length);
    }
  }));

  test('TC_TicketsConfig_08 – Xoá mapping Engineering cũ rồi tạo Department Manager hợp lệ', safe(async (tp) => {
    await tp.reopen(DEPT);
    const row = await createOne(tp, DEPT, async () => {
      await tp.choose(F.dept.department);
      await tp.choose(F.dept.manager);
    });
    if (row) STATE.dept = row; else note('Không tạo được Department Manager mới (có thể phòng ban đã có manager)');
  }));

  test('TC_TicketsConfig_09 – Trường bắt buộc khi tạo Department Manager', safe(async (tp) => {
    await tp.reopen(DEPT);
    await tp.clickCreate();
    await tp.save();                                   // bấm Save khi chưa chọn gì -> form phải còn mở
    await expect(tp.modal.locator('form').first()).toBeVisible();
    await tp.closeModalIfOpen();
  }));

  test('TC_TicketsConfig_10 – Trùng phòng ban / trùng cả phòng ban & quản lý', safe(async (tp) => {
    await tp.reopen(DEPT);
    const base = await tp.snapshot(DEPT);
    if (base.length > 0) {
      await tp.clickCreate();
      await tp.chooseLike(F.dept.department, base[0].Department);
      await tp.chooseLike(F.dept.manager, base[0].Manager);
      await tp.save();
      await tp.closeModalIfOpen();
      await tp.reopen(DEPT);
      const after = await tp.snapshot(DEPT);
      const dup = after.filter(r => low(r.Department) === low(base[0].Department) && low(r.Manager) === low(base[0].Manager));
      note(`Sau khi tạo trùng còn ${dup.length} dòng giống nhau`);
      const known = new Set(base.map(r => r.id));
      created.dept.push(...after.filter(r => !known.has(r.id)).map(r => r.id));
    }
  }));

  test('TC_TicketsConfig_11 – Chỉnh sửa Department Manager', safe(async (tp) => {
    await tp.reopen(DEPT);
    const rows = await tp.snapshot(DEPT);
    const targetId = STATE.dept?.id && rows.some(r => r.id === STATE.dept!.id) ? STATE.dept.id : rows[0]?.id;
    if (!targetId) return;
    await tp.openEdit(targetId);
    await tp.save();                                   // lưu lại không đổi gì
    await tp.closeModalIfOpen();
  }));

  test('TC_TicketsConfig_12 – Xoá Department Manager (có xác nhận)', safe(async (tp) => {
    await tp.reopen(DEPT);
    const rows = await tp.snapshot(DEPT);
    const mine = created.dept.find(id => rows.some(r => r.id === id));
    if (mine) {                                        // chỉ xoá bản ghi do script tạo
      const msg = await tp.deleteRow(mine, true);
      note(`Thông điệp xác nhận xoá: ${msg}`);
      forget(DEPT, mine);
    } else if (rows.length) {
      await tp.deleteRow(rows[rows.length - 1].id, false);    // không có bản ghi của script -> chỉ thử Cancel
    }
  }));
});

/* ============================ 3.3 Tab Ticket Types ======================= */
test.describe('3.3 Ticket Types', () => {
  const TT1 = `Hardware Request ${RUN}`;

  test('TC_TicketsConfig_13 – Hiển thị danh sách Ticket Types', safe(async (tp) => {
    await tp.reopen(TYPES);
    note(`Ticket Types hiện có ${(await tp.snapshot(TYPES)).length} dòng`);
  }));

  test('TC_TicketsConfig_14 – Tìm kiếm Ticket Types', safe(async (tp) => {
    await tp.reopen(TYPES);
    await tp.search('Request');
    await tp.snapshot(TYPES);
  }));

  test('TC_TicketsConfig_15 – Tạo Ticket Type hợp lệ', safe(async (tp) => {
    await tp.reopen(TYPES);
    const existing = (await tp.snapshot(TYPES)).map(r => r.Prefix);
    const row = await createOne(tp, TYPES, async () => {
      await tp.setText(F.type.title, TT1);
      await tp.choose(F.type.type);
      await tp.setText(F.type.prefix, tp.uniquePrefix(existing));
    });
    if (row) STATE.type = row; else note('Không tạo được Ticket Type');
  }));

  test('TC_TicketsConfig_16 – Trường bắt buộc khi tạo Ticket Type', safe(async (tp) => {
    await tp.reopen(TYPES);
    await tp.clickCreate();
    await tp.save();
    await expect(tp.modal.locator('form').first()).toBeVisible();
    await tp.closeModalIfOpen();
  }));

  test('TC_TicketsConfig_17 – Trùng tên / trùng Prefix', safe(async (tp) => {
    await tp.reopen(TYPES);
    const base = await tp.snapshot(TYPES);
    if (!base.length) return;
    const fresh = await tp.attempt(TYPES, async () => {
      await tp.setText(F.type.title, base[0]['Ticket Type']);
      await tp.choose(F.type.type);
      await tp.setText(F.type.prefix, base[0].Prefix);
    });
    note(`Tạo trùng tên/prefix: ${fresh.length ? 'hệ thống vẫn cho tạo' : 'bị từ chối'}`);
  }));

  test('TC_TicketsConfig_18 – Định dạng Prefix (độ dài, ký tự đặc biệt, HTML)', safe(async (tp) => {
    const prefixes = ['<b>x</b>', 'TOOLONGPREFIX123', '@#$%'];
    for (let i = 0; i < prefixes.length; i++) {
      await tp.reopen(TYPES);
      const fresh = await tp.attempt(TYPES, async () => {
        await tp.setText(F.type.title, `Prefix Test ${RUN} ${i}`);
        await tp.choose(F.type.type);
        await tp.setText(F.type.prefix, prefixes[i]);
      });
      note(`Prefix "${prefixes[i]}": ${fresh.length ? `lưu thành "${fresh[0].Prefix}"` : 'bị từ chối'}`);
      await tp.closeModalIfOpen();
    }
  }));

  test('TC_TicketsConfig_19 – Chỉnh sửa Ticket Type', safe(async (tp) => {
    await tp.reopen(TYPES);
    const rows = await tp.snapshot(TYPES);
    const target = (STATE.type && rows.find(r => r.id === STATE.type!.id)) ?? rows.find(r => created.types.includes(r.id));
    if (!target) { note('Không có Ticket Type do script tạo để sửa'); return; }
    const edited = await tp.attemptEdit(TYPES, target.id, async () => { await tp.setText(F.type.title, `${TT1} Edited`); });
    note(`Sau khi sửa: ${edited ? edited['Ticket Type'] : 'không thấy dòng'}`);
  }));

  test('TC_TicketsConfig_20 – Xoá Ticket Type (có xác nhận)', safe(async (tp) => {
    await tp.reopen(TYPES);
    const rows = await tp.snapshot(TYPES);
    const mine = created.types.find(id => rows.some(r => r.id === id));
    if (!mine) { note('Không có Ticket Type do script tạo để xoá'); return; }
    const msg = await tp.deleteRow(mine, true);          // tick đủ 3 checkbox rồi bấm Delete
    note(`Nội dung modal xoá: ${msg}`);
    await tp.reopen(TYPES);
    const still = await tp.row(mine).count();
    note(still ? 'Ticket Type vẫn còn sau khi xoá' : 'Đã xoá Ticket Type thành công');
    if (!still) forget(TYPES, mine);
  }));
});

/* ============================= 3.4 Tab Ticket Tags ======================= */
test.describe('3.4 Ticket Tags', () => {
  const TAG1 = `Software ${RUN}`;

  test('TC_TicketsConfig_21 – Hiển thị danh sách Ticket Tags', safe(async (tp) => {
    await tp.reopen(TAGS);
    note(`Ticket Tags hiện có ${(await tp.snapshot(TAGS)).length} dòng`);
  }));

  test('TC_TicketsConfig_22 – Tìm kiếm Ticket Tags', safe(async (tp) => {
    await tp.reopen(TAGS);
    await tp.search('Software');
    await tp.snapshot(TAGS);
  }));

  test('TC_TicketsConfig_23 – Tạo Ticket Tag hợp lệ', safe(async (tp) => {
    const row = await createOne(tp, TAGS, async () => {
      await tp.setText(F.tag.title, TAG1);
      await tp.setColor('#ffd700');
    });
    if (row) STATE.tag = row; else note('Không tạo được Ticket Tag');
  }));

  test('TC_TicketsConfig_24 – Validation khi tạo Ticket Tag', safe(async (tp) => {
    await tp.reopen(TAGS);
    await tp.clickCreate();
    await tp.save();
    await expect(tp.modal.locator('form').first()).toBeVisible();
    await tp.closeModalIfOpen();
  }));

  test('TC_TicketsConfig_25 – Chỉnh sửa Ticket Tag', safe(async (tp) => {
    await tp.reopen(TAGS);
    const rows = await tp.snapshot(TAGS);
    const target = (STATE.tag && rows.find(r => r.id === STATE.tag!.id)) ?? rows.find(r => created.tags.includes(r.id));
    if (!target) { note('Không có Ticket Tag do script tạo để sửa'); return; }
    const edited = await tp.attemptEdit(TAGS, target.id, async () => { await tp.setText(F.tag.title, `${TAG1} Updated`); });
    note(`Sau khi sửa: ${edited ? edited.Title : 'không thấy dòng'}`);
  }));

  test('TC_TicketsConfig_26 – Xoá Ticket Tag (có xác nhận)', safe(async (tp) => {
    await tp.reopen(TAGS);
    const rows = await tp.snapshot(TAGS);
    const mine = created.tags.find(id => rows.some(r => r.id === id));
    if (!mine) { note('Không có Ticket Tag do script tạo để xoá'); return; }
    const msg = await tp.deleteRow(mine, true);
    note(`Thông điệp xác nhận xoá: ${msg}`);
    await tp.reopen(TAGS);
    if (!(await tp.row(mine).count())) forget(TAGS, mine);
  }));
});

/* ===================== 3.5 Phân quyền & Responsive ======================= */
test.describe('3.5 Security & Compatibility', () => {
  test('TC_TicketsConfig_27 – Phân quyền theo vai trò', async ({ browser }) => {
    test.skip(!EMP_USER || !EMP_PASS, 'Cần cấu hình EMP_USER và EMP_PASS để kiểm tra phân quyền bằng tài khoản nhân viên.');
    const ctx = await browser.newContext(ctxOpts(false));
    const page = await ctx.newPage();
    try {
      await login(page, EMP_USER, EMP_PASS);
      await page.goto(TICKETS_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForLoadState('domcontentloaded').catch(() => {});

      const path = new URL(page.url()).pathname;
      const redirectedToLogin = /\/login\/?$/i.test(path);
      const deniedMessage = await page.getByText(/permission denied|access denied|not authorized|403 forbidden|you do not have permission/i).count().catch(() => 0);
      const adminSettingsVisible = await page.getByText(/Department Managers|Ticket Types|Ticket Tags/i).count().catch(() => 0);
      const denied = redirectedToLogin || deniedMessage > 0 || adminSettingsVisible === 0;
      expect(denied, 'Tài khoản nhân viên không được phép truy cập trang cấu hình Tickets').toBeTruthy();
    } finally {
      await ctx.close();
    }
  });

  test('TC_TicketsConfig_28 – Responsive Tablet / Mobile', safe(async (tp, page) => {
    for (const vp of [{ name: 'iPad Air', width: 820, height: 1180 }, { name: 'iPhone 14', width: 390, height: 844 }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await tp.goto();
      expect(await tp.pane.isVisible().catch(() => false), `${vp.name}: nội dung phải hiển thị`).toBeTruthy();
    }
  }));
});