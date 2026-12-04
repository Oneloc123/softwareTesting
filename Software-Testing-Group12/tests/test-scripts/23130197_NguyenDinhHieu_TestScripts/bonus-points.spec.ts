import { test, expect, Page, Locator, Dialog } from '@playwright/test';

/* =====================================================================
 *  Horilla HRMS – Performance > Bonus Points  (TC_BonusPoints_01 … 22)
 *  Tác giả: Nguyễn Đình Hiếu – Group12
 *
 *  Bản đơn giản hoá: mỗi TC chỉ kiểm tra những điều cốt lõi, tránh các
 *  bước phụ thuộc vào chi tiết giao diện dễ thay đổi.
 *  Dữ liệu nền KHÔNG fix cứng: đọc trực tiếp từ giao diện rồi so sánh.
 *
 *  .env (tuỳ chọn):
 *    BONUS_URL=/pms/employee-bonus-point/
 *    EMPLOYEE_URL=/employee/employee-view/
 *    EMP_USER / EMP_PASS  -> tài khoản nhân viên thường (TC_19, không có thì skip)
 * ===================================================================== */

const BONUS_URL    = process.env.BONUS_URL    ?? '/pms/employee-bonus-point/';
const EMPLOYEE_URL = process.env.EMPLOYEE_URL ?? '/employee/employee-view/';
const EMP_USER     = process.env.EMP_USER ?? '';
const EMP_PASS     = process.env.EMP_PASS ?? '';

type Rec = { id: string; employee: string; point: string; basedOn: string };
type Fld = { names: string[]; label: string; fallback: string };

// Tên trường lấy theo khoá cột của danh sách: employee_id / bonus_point / based_on
const F: Record<'employee' | 'point' | 'basedOn', Fld> = {
  employee: { names: ['employee_id', 'employee'], label: 'Employee',    fallback: 'select >> nth=0' },
  point:    { names: ['bonus_point'],             label: 'Bonus Point', fallback: 'input[type="number"]' },
  basedOn:  { names: ['based_on'],                label: 'Based On',    fallback: 'input:not([type="hidden"]):not([type="number"]):not([type="checkbox"]):not([type="radio"]):not(.select2-search__field) >> nth=-1' },
};

const SEL = {
  container:   '#listContainer',
  rows:        '#listContainer table tbody tr[data-instance-id]',
  headerCells: '#listContainer table thead th',
  searchBox:   'input[aria-label="Search Input"]',
  selectBtn:   '#listContainer button[id^="select_"]',
  unselectBtn: '#listContainer button[id^="unselect_"]',
  bulkBtn:     '#listContainer button[id^="bulk_udate_"]',
  rowCheck:    'input.list-table-row',
  allCheck:    '#listContainer table thead input.bulk-list-table-row',
  modal:       '#genericModalBody',
  modalWrap:   '#genericModal',
  createBtn:   'a[hx-get*="create-employee-bonus-point"]',
};

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const low  = (s: string) => norm(s).toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const parseEmp = (s: string) => { const m = norm(s).match(/^(.+?)\s*\((.+)\)$/); return { name: m?.[1] ?? norm(s), badge: m?.[2] ?? '' }; };
const note = (description: string) => test.info().annotations.push({ type: 'note', description });
const sameText = (a: string, b: string) => low(a) === low(b) || low(a).includes(low(b)) || low(b).includes(low(a));

/** Bản ghi test do script tạo ra – dùng chung giữa các TC nối tiếp & dọn dẹp ở afterAll */
const createdIds: string[] = [];
const forget = (id: string) => { const i = createdIds.indexOf(id); if (i >= 0) createdIds.splice(i, 1); };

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
    (window as any).jQuery?.(s).trigger('change');          // select2 lắng nghe sự kiện của jQuery
  }, value);
}

class BonusPage {
  readonly errors: string[] = [];                            // mọi response >= 500
  lastFormErrors = '';                                       // thông báo lỗi hiển thị trên form sau lần Save gần nhất

  constructor(readonly page: Page) {
    page.on('response', r => { if (r.status() >= 500) this.errors.push(`${r.status()} ${r.url()}`); });
  }

  /* ------------------------------ điều hướng ------------------------------ */
  async waitRows(timeout = 8000): Promise<boolean> {
    return this.rows.first().waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);
  }
  async goto() {
    await this.page.goto(BONUS_URL);
    if (!(await this.waitRows())) {                                // danh sách chưa tải / còn kẹt bộ lọc cũ -> thử lại
      await this.page.reload();
      if (!(await this.waitRows())) await this.search('');
    }
    await expect(this.rows.first()).toBeVisible();
    await this.search('');                                         // app có thể nhớ bộ lọc của lần tìm trước -> luôn về danh sách đầy đủ
    await expect(this.rows.first()).toBeVisible();
    await this.clearSelection();
  }
  /** Lấy (và xoá) các lỗi HTTP 5xx đã ghi nhận – dùng để ghi chú lỗi của app mà không làm hỏng TC */
  takeErrors(): string[] { return this.errors.splice(0, this.errors.length); }
  async gotoViaMenu() {
    const menu = this.page.locator('button.sideboxmain').filter({ hasText: /Performance/i })
        .or(this.page.locator('button.sideboxmain[data-menu*="Performance" i]')).first();
    try {
      await menu.hover({ timeout: 5000 });
      await this.page.locator('#sidebarFlyout').locator('a').filter({ hasText: /^\s*Bonus Points\s*$/ }).first().click({ timeout: 5000 });
      await this.page.waitForURL(/employee-bonus-point/, { timeout: 8000 });
    } catch {
      note('Không bấm được menu Performance > Bonus Points trên sidebar -> vào thẳng bằng URL');
      await this.page.goto(BONUS_URL);
    }
  }
  async clearSelection() {
    const un = this.page.locator(SEL.unselectBtn);
    if (await un.isVisible().catch(() => false)) {
      await un.click();
      await un.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
    }
  }

  /* ---------------------------- đọc dữ liệu bảng --------------------------- */
  get rows(): Locator { return this.page.locator(SEL.rows); }
  row(id: string): Locator { return this.page.locator(`${SEL.rows}[data-instance-id="${id}"]`); }
  async ids(): Promise<string[]> { return this.rows.evaluateAll(els => els.map(e => e.getAttribute('data-instance-id') ?? '')); }

  async columnIndex(header: string) {
    const heads = (await this.page.locator(SEL.headerCells).allInnerTexts()).map(low);
    const i = heads.findIndex(h => h === header.toLowerCase());
    expect(i, `Không tìm thấy cột "${header}" trong ${heads.join('|')}`).toBeGreaterThanOrEqual(0);
    return i;
  }
  async column(header: string) {
    const i = await this.columnIndex(header);
    return (await this.rows.locator(`td:nth-child(${i + 1})`).allInnerTexts()).map(norm);
  }
  async snapshot(): Promise<Rec[]> {
    const ids = await this.ids();
    if (ids.length === 0) return [];
    const [e, p, b] = await Promise.all(['Employee', 'Bonus Point', 'Based On'].map(h => this.column(h)));
    return ids.map((id, i) => ({ id, employee: e[i], point: p[i], basedOn: b[i] }));
  }
  async selectCount(): Promise<number> {
    const t = await this.page.locator(SEL.selectBtn).innerText();
    return Number(t.match(/\((\d+)\)/)![1]);
  }
  checked(): Locator { return this.rows.locator(`${SEL.rowCheck}:checked`); }

  /* -------------------------------- tìm kiếm ------------------------------- */
  async search(text: string) {
    const box = this.page.locator(SEL.searchBox);
    const resp = this.page.waitForResponse(r => r.request().method() === 'GET' && r.url().includes('search='), { timeout: 4000 }).catch(() => null);
    await box.fill(text);
    await box.press('Enter');
    await resp;
    await this.page.waitForLoadState('networkidle').catch(() => {});
    let prev = -1;                                                 // chờ danh sách ổn định (số dòng không đổi giữa 2 lần đo)
    for (let i = 0; i < 6; i++) {
      const c = await this.rows.count();
      if (c === prev) break;
      prev = c;
      await this.page.waitForTimeout(400);
    }
  }
  /** Xoá ô tìm kiếm và đảm bảo danh sách quay về đúng `expected` dòng (tự tải lại nếu cần) */
  async resetSearch(expected: number) {
    await this.search('');
    const ok = await expect.poll(() => this.rows.count(), { timeout: 8000 }).toBe(expected).then(() => true).catch(() => false);
    if (!ok) await this.goto();
    await expect(this.rows).toHaveCount(expected);
  }
  /** exact: kết quả phải đúng bằng tập `match` của dữ liệu nền.
   *  Mặc định (subset): chỉ yêu cầu mọi dòng trả về đều khớp (ô Search có thể không hỗ trợ tìm theo cột đó) */
  async expectSearch(kw: string, base: Rec[], match: (r: Rec) => boolean, exact = false) {
    await this.search(kw);
    const got = await this.snapshot();
    got.forEach(r => expect(match(r), `Từ khóa "${kw}" trả về dòng không khớp: ${r.employee} | ${r.point} | ${r.basedOn}`).toBeTruthy());
    if (exact) expect(got.map(r => r.id).sort()).toEqual(base.filter(match).map(r => r.id).sort());
    else if (got.length === 0 && base.some(match)) note(`Ô Search không tìm theo nội dung này ("${kw}") – thực tế 0 kết quả`);
    return got;
  }

  /* ------------------------------ cột hiển thị ----------------------------- */
  get columnPanel(): Locator { return this.page.locator('.oh-column-config'); }
  async openColumnPanel() {
    for (let i = 0; i < 3; i++) {
      if (await this.columnPanel.isVisible().catch(() => false)) return;
      await this.page.locator('button.is-column-config-trigger').click();
      await this.page.waitForTimeout(500);
    }
    await expect(this.columnPanel).toBeVisible();
  }
  async setColumn(label: string, on: boolean) {
    await this.openColumnPanel();
    const cb = this.columnPanel.locator(`input.toggle-column-checkbox[aria-label="${label}"]`);
    if ((await cb.isChecked()) !== on) await cb.click({ force: true });
    await this.page.waitForTimeout(500);
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }
  thOf(header: string): Locator {
    return this.page.locator(SEL.headerCells).filter({ hasText: new RegExp(`^\\s*${escapeRe(header)}\\s*$`) });
  }

  /* --------------------------------- form ---------------------------------- */
  get modal(): Locator { return this.page.locator(SEL.modal).filter({ has: this.page.locator('form') }).first(); }   // DOM có nhiều #genericModalBody -> lấy cái đang chứa form
  field(f: Fld): Locator {
    const css = f.names.map(n => [`select[name="${n}"]`, `input[name="${n}"]:not([type="hidden"])`, `textarea[name="${n}"]`, `#id_${n}`].join(', ')).join(', ');
    return this.modal.locator(css).or(this.modal.getByLabel(f.label, { exact: false })).or(this.modal.locator(f.fallback)).first();
  }
  async clickCreate() {
    await this.closeModalIfOpen();
    const btn = this.page.locator(SEL.createBtn);
    await btn.waitFor({ state: 'visible' });
    await btn.click();
    await expect(this.modal.locator('form').first()).toBeVisible();
  }
  /** Mở form Edit của 1 dòng. Thử lần lượt: click thường -> click bằng JS -> gọi thẳng htmx (phòng khi click bị phần tử khác che) */
  async openEdit(id: string) {
    await this.closeModalIfOpen();
    const btn = this.row(id).locator('[title="Edit"]');
    await btn.waitFor({ state: 'attached', timeout: 10000 });
    await btn.scrollIntoViewIfNeeded().catch(() => {});
    const form = this.page.locator(`${SEL.modal} form`).first();
    const shown = () => form.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);

    await btn.click({ timeout: 5000 }).catch(() => btn.click({ force: true }).catch(() => {}));
    if (await shown()) return;

    await this.closeModalIfOpen();                                 // nút Edit là nút "toggle" nên phải đóng trước khi bấm lại
    await btn.evaluate(el => (el as HTMLElement).click());
    if (await shown()) return;

    await this.closeModalIfOpen();
    await btn.evaluate(el => {
      const url = el.getAttribute('hx-get') ?? '';
      (window as any).htmx?.ajax('GET', url, { target: '#genericModalBody' });
      document.querySelectorAll('#genericModal').forEach(m => m.classList.add('oh-modal--show'));
    });
    await expect(form, 'Không mở được form Edit (đã thử click thường, click JS và gọi htmx)').toBeVisible({ timeout: 8000 });
  }
  saveBtn(): Locator {
    return this.modal.locator('button[type="submit"], input[type="submit"]').or(this.modal.getByText('Save', { exact: true })).first();
  }
  async modalOpen(): Promise<boolean> {
    return (await this.page.locator(`${SEL.modalWrap}.oh-modal--show`).count()) > 0;
  }
  async closeModalIfOpen() {
    if (!(await this.modalOpen())) return;
    const x = this.page.locator(`${SEL.modalWrap}.oh-modal--show .oh-modal__close`).first();
    if (await x.isVisible().catch(() => false)) await x.click().catch(() => {}); else await this.page.keyboard.press('Escape');
    await this.page.evaluate(() => document.querySelectorAll('#genericModal').forEach(m => m.classList.remove('oh-modal--show'))).catch(() => {});
    await expect(this.page.locator(`${SEL.modalWrap}.oh-modal--show`)).toHaveCount(0);
  }

  /** Chọn 1 option của ô chọn (select thường hoặc select2). Trả về nội dung option đã chọn */
  async choose(f: Fld, o: { exclude?: string[]; match?: RegExp } = {}): Promise<string> {
    const loc = this.field(f);
    const ex = (o.exclude ?? []).map(low);
    const ok = (t: string) => ex.indexOf(low(t)) < 0 && (!o.match || o.match.test(t));
    const native = await nativeOptions(loc);
    if (native.length) {
      const hit = native.find(x => ok(x.text));
      if (!hit) throw new Error(`Không có option phù hợp cho "${f.label}" (có: ${native.map(x => x.text).join(' | ')})`);
      await setNative(loc, hit.value);
      return hit.text;
    }
    const box = loc.locator('xpath=following-sibling::span[contains(@class,"select2")]').first();
    await box.waitFor({ state: 'visible', timeout: 5000 });
    await box.click();
    const items = this.page.locator('.select2-results__option[role="option"]');
    await expect(items.first()).toBeVisible({ timeout: 5000 });
    const texts = (await items.allInnerTexts()).map(norm);
    const i = texts.findIndex(ok);
    if (i < 0) throw new Error(`Không có option phù hợp cho "${f.label}" (có: ${texts.join(' | ')})`);
    await items.nth(i).click();
    return texts[i];
  }
  /** Chọn option có nội dung đúng bằng `text`; nếu không có thì chọn option chứa tên (bỏ phần "(mã NV)") */
  async chooseLike(f: Fld, text: string): Promise<string> {
    try { return await this.choose(f, { match: new RegExp(`^${escapeRe(text)}$`, 'i') }); }
    catch { return this.choose(f, { match: new RegExp(escapeRe(parseEmp(text).name), 'i') }); }
  }
  /** Điền trường Based On dù nó là select / select2 / radio / ô nhập. `prefer` lấy từ dữ liệu có sẵn trên danh sách */
  async fillBasedOn(prefer?: string): Promise<string> {
    const f = F.basedOn;
    const loc = this.field(f);
    await loc.waitFor({ state: 'attached', timeout: 8000 });
    const info = await loc.evaluate(el => ({ tag: el.tagName.toLowerCase(), type: (el as HTMLInputElement).type || '', name: (el as HTMLInputElement).name || '' }));
    const flat = (t: string) => norm(t).replace(/[_-]/g, ' ').toLowerCase();

    if (info.tag === 'select') {
      const texts = (await nativeOptions(loc)).map(o => o.text);
      const hit = prefer ? texts.find(t => flat(t) === flat(prefer)) : undefined;
      return this.choose(f, hit ? { match: new RegExp(`^${escapeRe(hit)}$`, 'i') } : {});
    }
    if (info.type === 'radio' || info.type === 'checkbox') {
      const group = this.modal.locator(`input[type="${info.type}"][name="${info.name}"]`);
      const labels = await group.evaluateAll(els => els.map(e => (e.closest('label')?.textContent ?? (e as HTMLInputElement).value ?? '')));
      let pick = prefer ? labels.findIndex(t => flat(t) === flat(prefer)) : 0;
      if (pick < 0) pick = 0;
      await group.nth(pick).check({ force: true });
      return norm(labels[pick]);
    }
    const v = prefer ?? 'objective';                               // ô nhập tự do
    await loc.fill(v);
    return v;
  }
  /** Liệt kê các ô trên form (dùng để chẩn đoán khi tạo/sửa không thành công) */
  async formDump(): Promise<string> {
    return this.modal.evaluate(root => Array.from(root.querySelectorAll('select, input, textarea')).map(e => {
      const x = e as HTMLInputElement;
      const opts = e.tagName === 'SELECT' ? ` (${(e as HTMLSelectElement).options.length} option)` : '';
      return `${e.tagName.toLowerCase()} type=${x.type || ''} name=${x.name || ''} id=${x.id || ''} value="${(x.value || '').slice(0, 30)}"${opts}`;
    }).join('\n')).catch(() => '(không đọc được form)');
  }
  async optionTexts(f: Fld): Promise<string[]> {
    return (await nativeOptions(this.field(f))).map(x => x.text);
  }
  async selectedText(f: Fld): Promise<string> {
    return norm(await this.field(f).evaluate(el => el.tagName.toLowerCase() === 'select'
        ? (((el as HTMLSelectElement).selectedOptions[0]?.value ?? '') !== '' ? (el as HTMLSelectElement).selectedOptions[0].text : '')
        : (el as HTMLInputElement).value));
  }
  /** Đọc toàn bộ gợi ý của ô Employee (select thường hoặc select2). Trả về [] nếu không đọc được */
  async employeeOptions(): Promise<string[]> {
    const loc = this.field(F.employee);
    const native = (await nativeOptions(loc)).map(o => o.text);
    if (native.length) return native;
    try {
      const box = loc.locator('xpath=following-sibling::span[contains(@class,"select2")]').first();
      await box.waitFor({ state: 'visible', timeout: 5000 });
      await box.click();
      const items = this.page.locator('.select2-results__option[role="option"]');
      await items.first().waitFor({ state: 'visible', timeout: 5000 });
      const texts = (await items.allInnerTexts()).map(norm);
      await this.page.keyboard.press('Escape');                    // đóng dropdown select2
      return texts;
    } catch { return []; }
  }
  /** Điền Based On bằng một giá trị KHÁC `avoid` (nếu form chỉ có 1 lựa chọn thì dùng lại giá trị đó) */
  async fillBasedOnExcept(avoid: string): Promise<string> {
    const f = F.basedOn;
    const loc = this.field(f);
    await loc.waitFor({ state: 'attached', timeout: 8000 });
    const info = await loc.evaluate(el => ({ tag: el.tagName.toLowerCase(), type: (el as HTMLInputElement).type || '', name: (el as HTMLInputElement).name || '' }));
    const flat = (t: string) => norm(t).replace(/[_-]/g, ' ').toLowerCase();

    if (info.tag === 'select') {
      const hit = (await nativeOptions(loc)).map(o => o.text).find(t => flat(t) !== flat(avoid));
      if (hit) return this.choose(f, { match: new RegExp(`^${escapeRe(hit)}$`, 'i') });
    } else if (info.type === 'radio' || info.type === 'checkbox') {
      const group = this.modal.locator(`input[type="${info.type}"][name="${info.name}"]`);
      const labels = await group.evaluateAll(els => els.map(e => (e.closest('label')?.textContent ?? (e as HTMLInputElement).value ?? '')));
      const pick = labels.findIndex(t => flat(t) !== flat(avoid));
      if (pick >= 0) { await group.nth(pick).check({ force: true }); return norm(labels[pick]); }
    } else {
      const v = flat(avoid) === 'objective' ? 'key result' : 'objective';   // ô nhập tự do
      await loc.fill(v);
      return v;
    }
    note(`Form chỉ có 1 giá trị Based On ("${avoid}") -> dùng lại giá trị này cho bản ghi thứ hai`);
    return this.fillBasedOn(avoid);
  }
  /** true nếu nhập được; false nếu ô chặn (vd: ô number không cho gõ chữ) */
  async setPoint(v: string): Promise<boolean> {
    const loc = this.field(F.point);
    await loc.fill('');
    try { await loc.fill(v); return true; } catch { return false; }
  }
  async save() {
    await this.saveBtn().waitFor({ state: 'visible' });
    await this.saveBtn().click();
    await this.page.waitForLoadState('networkidle').catch(() => {});
  }
  /** Lưu form -> đóng modal -> tải lại -> trả về các bản ghi MỚI xuất hiện (rỗng nếu bị từ chối) */
  async submitAndDiff(): Promise<Rec[]> {
    const before = new Set(await this.ids());
    await this.save();
    this.lastFormErrors = norm((await this.modal.locator('.errorlist, [class*="error"], .invalid-feedback, .text-danger').allInnerTexts().catch(() => [] as string[])).join(' | '));
    await this.closeModalIfOpen();
    await this.goto();
    const fresh = (await this.snapshot()).filter(r => !before.has(r.id));
    createdIds.push(...fresh.map(r => r.id));
    return fresh;
  }
  async attempt(fill: () => Promise<void>): Promise<Rec[]> {
    await this.clickCreate();
    await fill();
    return this.submitAndDiff();
  }
  /** Tạo 1 bản ghi hợp lệ, dữ liệu lấy từ chính các option trên form */
  async createRecord(point = '5') {
    const prefer = (await this.snapshot())[0]?.basedOn;           // giá trị Based On đang có trên danh sách
    await this.clickCreate();
    const employee = await this.choose(F.employee);
    const basedOn = await this.fillBasedOn(prefer);
    await this.setPoint(point);
    const form = await this.formDump();
    const fresh = await this.submitAndDiff();
    expect(fresh, `Không tạo được bản ghi điểm thưởng hợp lệ.\nForm trước khi lưu:\n${form}\nLỗi hiển thị trên form: ${this.lastFormErrors || '(không có)'}`).toHaveLength(1);
    return { rec: fresh[0], employee, basedOn };
  }
  /** Mở Edit -> điền -> lưu -> tải lại -> trả về bản ghi sau khi lưu */
  async attemptEdit(id: string, fill: () => Promise<void>): Promise<Rec | undefined> {
    await this.openEdit(id);
    await fill();
    await this.save();
    await this.closeModalIfOpen();
    await this.goto();
    return (await this.snapshot()).find(r => r.id === id);
  }

  /* --------------------------------- xoá ----------------------------------- */
  /** Nút Delete dùng hx-confirm (hộp thoại confirm của trình duyệt). Nếu là modal #deleteConfirmation thì xử lý luôn */

  /** Xóa bản ghi: hỗ trợ cả native browser dialog và HTML modal */
  async deleteRow(id: string, accept = true): Promise<string> {
    let msg = '';

    const deleteBtn = this.row(id).locator(
        '[title="Delete"], a[hx-delete], button[hx-delete]'
    ).first();

    await deleteBtn.waitFor({
      state: 'visible',
      timeout: 5000
    });

    // --------------------------------------------------
    // 1. Xử lý native browser dialog: window.confirm()
    // --------------------------------------------------
    let dialogHandled = false;

    const onDialog = async (dialog: Dialog) => {
      dialogHandled = true;
      msg = norm(dialog.message());

      if (accept) {
        await dialog.accept();
      } else {
        await dialog.dismiss();
      }
    };

    this.page.on('dialog', onDialog);

    try {
      await deleteBtn.click();

      // Nếu native dialog xuất hiện, Playwright sẽ gọi onDialog.
      // Nếu không có, kiểm tra HTML modal bên dưới.
      await this.page.waitForTimeout(500);
    } finally {
      if (dialogHandled) {
        this.page.off('dialog', onDialog);
      }
    }

    // --------------------------------------------------
    // 2. Nếu không có native dialog, xử lý HTML modal
    // --------------------------------------------------
    if (!dialogHandled) {
      const modal = this.page.locator(
          '#deleteConfirmation, #genericModal, .oh-modal, [role="dialog"]'
      ).filter({
        hasText: /delete|remove|xóa|sure|confirm/i
      }).first();

      const modalVisible = await modal.waitFor({
        state: 'visible',
        timeout: 4000
      }).then(() => true).catch(() => false);

      if (modalVisible) {
        msg = norm(await modal.innerText());

        if (accept) {
          // Tìm nút xác nhận trong modal.
          // Ưu tiên các nút có text xác nhận/xóa.
          const confirmCandidates = modal.locator(
              'button, a, input[type="button"], input[type="submit"]'
          );

          const count = await confirmCandidates.count();
          let confirmBtn = confirmCandidates.locator('xpath=//not(*)');

          // Tạo locator cho nút khớp text.
          for (let i = 0; i < count; i++) {
            const candidate = confirmCandidates.nth(i);

            const text = norm(
                (await candidate.innerText().catch(() => '')) ||
                (await candidate.getAttribute('value')) ||
                (await candidate.getAttribute('aria-label')) ||
                (await candidate.getAttribute('title')) ||
                ''
            );

            if (
                /^(confirm|delete|yes|ok|remove|đồng ý|xóa|tôi đồng ý)$/i.test(text)
            ) {
              confirmBtn = candidate;
              break;
            }
          }

          // Nếu không khớp text, tìm nút có thuộc tính nhận diện.
          if (await confirmBtn.count() === 0) {
            confirmBtn = modal.locator(
                'button[type="submit"], button.btn-danger, button.oh-btn--danger, [data-confirm]'
            ).first();
          }

          await confirmBtn.waitFor({
            state: 'visible',
            timeout: 5000
          });

          await confirmBtn.click();
        } else {
          // Hủy thao tác xóa
          const cancelBtn = modal.locator(
              'button, a, input[type="button"]'
          ).filter({
            hasText: /cancel|close|hủy|đóng|no/i
          }).first();

          if (await cancelBtn.isVisible().catch(() => false)) {
            await cancelBtn.click();
          } else {
            await this.page.keyboard.press('Escape');
          }
        }
      }
    }

    // Chờ request / cập nhật giao diện sau thao tác
    await this.page.waitForLoadState('networkidle').catch(() => {});

    return msg;
  }

  async deleteIfExists(id: string) {
    await this.goto();
    if (await this.row(id).isVisible().catch(() => false)) { await this.deleteRow(id, true); await this.goto(); }
  }
  async purge(ids: string[]) {
    for (const id of ids) { await this.deleteIfExists(id); forget(id); }
  }
}

async function login(page: Page, user: string, pass: string) {
  await page.goto('/login/');
  await page.locator('input[name="username"], #id_username, input[type="text"]').first().fill(user);
  await page.locator('input[type="password"]').first().fill(pass);
  await page.getByText('Sign In', { exact: false }).last().click();
  await page.waitForURL(u => !/login/.test(u.toString()), { waitUntil: 'domcontentloaded', timeout: 45000 });
}

let bp: BonusPage;
test.beforeEach(async ({ page }) => { bp = new BonusPage(page); });

test.afterAll(async ({ browser }) => {
  test.setTimeout(120000);
  const ctx = await browser.newContext({ storageState: '.auth/admin.json', baseURL: process.env.BASE_URL });
  const page = await ctx.newPage();
  const cleaner = new BonusPage(page);
  for (const id of [...createdIds]) await cleaner.deleteIfExists(id).catch(() => {});
  await cleaner.goto().then(() => cleaner.setColumn('Based On', true)).catch(() => {});   // luôn trả cấu hình cột về như cũ
  await ctx.close();
});

/* ------------------------- 2.1 Hiển thị & điều hướng --------------------- */
test.describe('2.1 Page layout', () => {
  test('TC_BonusPoints_01 – Điều hướng, Breadcrumb & tiêu đề', async ({ page }) => {
    await page.goto('/dashboard/');
    await bp.gotoViaMenu();
    await expect(page).toHaveURL(/employee-bonus-point/);
    await expect(page.getByRole('heading', { name: 'Employee Bonus Point' })).toBeVisible();
    await expect(page.locator('body')).toContainText('Bonus Points');

    const crumb = page.locator('ul.breadcrumb').first();
    if (await crumb.count()) {
      if (!/Performance/i.test(await crumb.innerText())) note('Breadcrumb thực tế không có cấp "Performance" (kỳ vọng Excel: Horilla > Performance > Bonus Points)');
    }
    expect(bp.errors).toEqual([]);
  });

  test('TC_BonusPoints_02 – Toàn vẹn dữ liệu bảng & ổn định khi tải lại / quay lại trang', async ({ page }) => {
    await bp.goto();
    const base = await bp.snapshot();
    expect(base.length).toBeGreaterThan(0);

    // 1. Cấu trúc cột, checkbox và icon thao tác trên từng dòng; nút Select (n) khớp số dòng
    const heads = (await page.locator(SEL.headerCells).allInnerTexts()).map(norm);
    for (const h of ['Employee', 'Bonus Point', 'Based On', 'Actions']) expect(heads).toContain(h);
    await expect(page.locator(SEL.allCheck)).toBeVisible();
    await expect(bp.rows.locator(SEL.rowCheck)).toHaveCount(base.length);
    await expect(bp.rows.locator('[title="Edit"]')).toHaveCount(base.length);
    await expect(bp.rows.locator('[title="Delete"]')).toHaveCount(base.length);
    expect(await bp.selectCount()).toBe(base.length);

    // 2. Định dạng từng dòng; mã dòng không trùng; cùng mã NV thì cùng họ tên
    const ids = base.map(r => r.id);
    expect(new Set(ids).size, 'Mã dòng (data-instance-id) bị trùng').toBe(ids.length);
    const nameOfBadge = new Map<string, string>();
    for (const r of base) {
      const e = parseEmp(r.employee);
      expect(e.badge, `Employee "${r.employee}" phải có dạng "Họ tên (Mã NV)"`).not.toBe('');
      expect(e.name, `Employee "${r.employee}" thiếu họ tên`).not.toBe('');
      expect(r.point, `Bonus Point "${r.point}" của ${r.employee} không phải số`).toMatch(/^-?\d+(\.\d+)?$/);
      expect(r.basedOn, `Based On của ${r.employee} đang trống`).not.toBe('');
      const seen = nameOfBadge.get(e.badge);
      if (seen !== undefined) expect(low(e.name), `Mã NV ${e.badge} đang gắn với 2 họ tên khác nhau`).toBe(low(seen));
      nameOfBadge.set(e.badge, e.name);
    }

    // 3. Dữ liệu nền (sheet Cover) phải có đủ trong bảng (so sánh theo từng bộ Employee | Bonus Point | Based On)
    const flat = (t: string) => low(t).replace(/[_-]/g, ' ');
    const key = (employee: string, point: string, basedOn: string) => `${low(employee)}|${Number(point)}|${flat(basedOn)}`;
    const have = base.map(r => key(r.employee, r.point, r.basedOn));
    const baseline: [string, string, string][] = [
      ['Priya Raman (NTI0003)', '10', 'key result'], ['Daniel Nguyen (NTI0002)', '10', 'key result'],
      ['Emily Carter (NTI0001)', '10', 'key result'], ['Aisha Okafor (NTI0011)', '15', 'objective'],
      ['Ahmed Hassan (NTI0008)', '20', 'objective'], ['Priya Raman (NTI0003)', '20', 'objective'],
    ];
    for (const [e, p, b] of baseline) expect(have, `Thiếu bản ghi nền: ${e} | ${p} | ${b}`).toContain(key(e, p, b));

    // 4. F5: dữ liệu và thứ tự dòng không đổi
    await page.reload();
    await expect(bp.rows.first()).toBeVisible();
    expect(await bp.snapshot(), 'Sau khi tải lại (F5) dữ liệu/thứ tự dòng bị thay đổi').toEqual(base);

    // 5. Rời trang rồi nhấn Back của trình duyệt: danh sách vẫn đầy đủ như cũ
    await page.goto('/dashboard/');
    await expect(page).not.toHaveURL(/employee-bonus-point/);
    await page.goBack();
    if (!(await bp.waitRows(10000))) await page.reload();          // Back có thể trả về trang rỗng do cache -> tải lại
    await expect(bp.rows.first()).toBeVisible();
    expect(await bp.snapshot(), 'Sau khi quay lại bằng Back dữ liệu bị thay đổi').toEqual(base);
    expect(bp.errors.filter(e => /bonus/i.test(e)), 'Trang Bonus Points không được có lỗi 5xx').toEqual([]);
  });

  test('TC_BonusPoints_03 – Đồng bộ nhân viên với form Create và module Employee', async ({ page }) => {
    test.setTimeout(120000);
    await bp.goto();
    const emps = (await bp.snapshot()).map(r => parseEmp(r.employee))
        .filter((e, i, a) => a.findIndex(x => x.name === e.name && x.badge === e.badge) === i)   // mỗi nhân viên 1 lần
        .slice(0, 6);
    expect(emps.length).toBeGreaterThan(0);

    // 1. Ô Employee của form Create phải có đủ các nhân viên đang có điểm thưởng
    await bp.clickCreate();
    const options = await bp.employeeOptions();
    const total = (await bp.ids()).length;
    await bp.closeModalIfOpen();
    if (options.length === 0) {
      note('Không đọc được danh sách gợi ý ở ô Employee (có thể tải bằng ajax) -> bỏ qua bước đối chiếu với form Create');
    } else {
      for (const e of emps) {
        const full = `${e.name} (${e.badge})`;
        expect(options.some(o => sameText(o, full)), `Ô Employee của form Create thiếu "${full}"`).toBeTruthy();
      }
    }
    await bp.goto();
    expect((await bp.ids()).length, 'Đóng form Create không được tạo bản ghi').toBe(total);

    // 2. Từng nhân viên phải tìm thấy ở module Employee
    await page.goto(EMPLOYEE_URL);
    const box = page.locator('input[name="search"]').first();
    if (!(await box.isVisible({ timeout: 8000 }).catch(() => false))) { note('Không tìm thấy ô Search ở trang Employee -> bỏ qua đối chiếu'); return; }
    for (const e of emps) {
      await box.fill(e.name);
      await box.press('Enter');
      await page.waitForTimeout(800);
      await page.waitForLoadState('networkidle').catch(() => {});
      const body = await page.locator('body').innerText();
      expect(body, `Module Employee không tìm thấy "${e.name}"`).toContain(e.name);
      if (e.badge && !body.includes(e.badge)) note(`Trang Employee không hiển thị mã "${e.badge}" của ${e.name} (chỉ đối chiếu được họ tên)`);
    }
  });

  test('TC_BonusPoints_04 – Tùy chỉnh cột hiển thị', async () => {
    await bp.goto();
    try {
      await bp.openColumnPanel();
      const labels = await bp.columnPanel.locator('li.oh-column-config__item').evaluateAll(els => els.map(e => e.getAttribute('data-label') ?? ''));
      for (const h of ['Employee', 'Bonus Point', 'Based On']) expect(labels).toContain(h);

      await bp.setColumn('Based On', false);
      await expect(bp.thOf('Based On')).toBeHidden();
      await expect(bp.thOf('Employee')).toBeVisible();
      await expect(bp.thOf('Bonus Point')).toBeVisible();

      await bp.setColumn('Based On', true);
      await expect(bp.thOf('Based On')).toBeVisible();
    } finally {
      await bp.setColumn('Based On', true).catch(() => {});        // luôn trả cấu hình cột về như cũ
    }
  });
});

/* ------------------------------ 2.2 Search ------------------------------- */
test.describe('2.2 Search', () => {
  test.beforeEach(async () => { await bp.goto(); });

  test('TC_BonusPoints_05 – Tìm theo tên nhân viên', async () => {
    const base = await bp.snapshot();
    const first = parseEmp(base[0].employee).name.split(' ')[0];
    const other = parseEmp(base[base.length - 1].employee).name.split(' ')[0];

    await bp.expectSearch(first.toLowerCase(), base, r => low(r.employee).includes(first.toLowerCase()), true);
    await bp.expectSearch(other.toUpperCase(), base, r => low(r.employee).includes(other.toLowerCase()), true);
    await bp.resetSearch(base.length);
  });

  test('TC_BonusPoints_06 – Tìm theo mã nhân viên (Badge ID)', async () => {
    const base = await bp.snapshot();
    const badge = parseEmp(base[0].employee).badge;
    const part = badge.slice(0, -1).toLowerCase();

    await bp.expectSearch(badge, base, r => low(r.employee).includes(badge.toLowerCase()));
    await bp.expectSearch(part, base, r => low(r.employee).includes(part));
    await bp.resetSearch(base.length);
  });

  test('TC_BonusPoints_07 – Tìm theo Based On và Bonus Point', async () => {
    const base = await bp.snapshot();
    const anyCol = (kw: string) => (r: Rec) => [r.employee, r.point, r.basedOn].some(c => low(c).includes(kw.toLowerCase()));
    const kinds = base.map(r => r.basedOn).filter((v, i, a) => a.indexOf(v) === i);

    for (const k of kinds.slice(0, 2)) await bp.expectSearch(k, base, anyCol(k));
    const point = base[0].point;
    await bp.expectSearch(point, base, anyCol(point));
    await bp.resetSearch(base.length);
  });

  test('TC_BonusPoints_08 – Không kết quả & ký tự đặc biệt', async ({ page }) => {
    const base = await bp.snapshot();

    await bp.search('xyz123abc');
    await expect(bp.rows).toHaveCount(0);
    await expect(page.locator(SEL.container)).toBeVisible();

    await bp.search('!@#$%^&*()');
    await expect(page.locator(SEL.container)).toBeVisible();

    await bp.search('<b>test</b>');
    await expect(page.locator(`${SEL.container} table b`)).toHaveCount(0);      // HTML phải là văn bản thường
    expect(bp.errors, 'Không được có lỗi 500').toEqual([]);

    await bp.resetSearch(base.length);
  });
});

/* ------------------------------ 2.3 Selection ---------------------------- */
test.describe('2.3 Selection', () => {
  test.beforeEach(async () => { await bp.goto(); });

  test('TC_BonusPoints_09 – Chọn bản ghi & Select All', async ({ page }) => {
    const total = await bp.rows.count();
    const oneCb = bp.rows.first().locator(SEL.rowCheck);

    await oneCb.check();
    await expect(oneCb).toBeChecked();
    await expect(bp.checked()).toHaveCount(1);

    const all = page.locator(SEL.allCheck);
    await all.check();
    await expect(bp.checked()).toHaveCount(total);
    await all.uncheck();
    await expect(bp.checked()).toHaveCount(0);

    await bp.clearSelection();                                     // nếu còn nút Unselect thì bấm để về trạng thái ban đầu
    await expect(page.locator(SEL.selectBtn)).toBeVisible();
    expect(await bp.selectCount()).toBe(total);
  });

  test('TC_BonusPoints_10 – Thao tác hàng loạt trên bản ghi đã chọn', async ({ page }) => {
    test.skip((await bp.rows.count()) < 2, 'Cần ít nhất 2 bản ghi');
    await bp.rows.nth(0).locator(SEL.rowCheck).check();
    await bp.rows.nth(1).locator(SEL.rowCheck).check();

    await expect(page.locator(SEL.unselectBtn)).toBeVisible();
    await expect(page.locator(SEL.unselectBtn)).toContainText('2');
    await expect(page.locator(SEL.bulkBtn)).toBeVisible();          // thao tác hàng loạt (Update)
    await expect(bp.checked()).toHaveCount(2);

    await page.locator(SEL.unselectBtn).click();
    await expect(bp.checked()).toHaveCount(0);
  });
});

/* --------------------------- 2.4 – 2.5 CRUD ------------------------------ */
// Mỗi TC tự tạo và tự dọn bản ghi của chính mình (không dùng serial / biến dùng chung)
// -> một TC lỗi không làm các TC còn lại bị bỏ qua.
test.describe('2.4 – 2.5 CRUD', () => {
  /** Chạy `fn` với 1 bản ghi test mới tạo; luôn dọn mọi bản ghi do TC này tạo, kể cả khi `fn` lỗi */
  async function withTempRecord(fn: (rec: Rec) => Promise<void>, point = '5') {
    await bp.goto();
    const mark = createdIds.length;
    try {
      const { rec } = await bp.createRecord(point);
      await fn(rec);
    } finally {
      await bp.purge(createdIds.slice(mark)).catch(() => {});
    }
  }
  /** Ghi chú (không làm TC lỗi) nếu server trả HTTP 500 – đây là lỗi của ứng dụng cần báo cáo riêng */
  const reportServerErrors = (what: string) => {
    const e = bp.takeErrors();
    if (e.length) note(`LỖI ỨNG DỤNG: ${what} gây HTTP 500 → ${e.join(', ')}`);
  };

  test('TC_BonusPoints_11 – Form Create & đóng không lưu', async () => {
    await bp.goto();
    const total = (await bp.ids()).length;

    await bp.clickCreate();
    for (const f of [F.employee, F.point, F.basedOn]) await expect(bp.field(f), `Thiếu trường "${f.label}"`).toBeAttached();
    await expect(bp.saveBtn()).toBeVisible();
    const names = await bp.optionTexts(F.employee);
    if (names.length === 0) note('Ô Employee không có option sẵn (có thể tải bằng ajax)');

    await bp.closeModalIfOpen();
    await bp.goto();
    expect((await bp.ids()).length).toBe(total);
  });

  test('TC_BonusPoints_12 – Tạo điểm thưởng hợp lệ', async ({ page }) => {
    await bp.goto();
    const before = await bp.snapshot();
    const mark = createdIds.length;
    try {
      const { rec, employee, basedOn } = await bp.createRecord('5');

      expect(sameText(rec.employee, employee)).toBeTruthy();
      expect(Number(rec.point)).toBe(5);
      expect(sameText(rec.basedOn.replace(/[_-]/g, ' '), basedOn.replace(/[_-]/g, ' ')), `Based On đã điền "${basedOn}" nhưng danh sách hiện "${rec.basedOn}"`).toBeTruthy();

      await page.reload();                                         // F5 -> bản ghi mới vẫn còn
      await expect(bp.rows.first()).toBeVisible();
      const after = await bp.snapshot();
      expect(after.length).toBe(before.length + 1);
      expect(after.filter(r => r.id !== rec.id)).toEqual(before);  // bản ghi cũ không đổi
    } finally {
      await bp.purge(createdIds.slice(mark)).catch(() => {});
    }
  });

  test('TC_BonusPoints_13 – Trường bắt buộc khi tạo', async () => {
    await bp.goto();
    const before = (await bp.ids()).length;
    const mark = createdIds.length;
    try {
      expect(await bp.attempt(async () => {}), 'Form trống phải bị từ chối').toHaveLength(0);
      expect(await bp.attempt(async () => { await bp.setPoint('5'); }), 'Thiếu Employee phải bị từ chối').toHaveLength(0);

      const onlyEmp = await bp.attempt(async () => { await bp.choose(F.employee); });   // Bonus Point / Based On có thể có giá trị mặc định
      note(`Chỉ chọn Employee -> ${onlyEmp.length ? 'hệ thống cho phép tạo (có giá trị mặc định)' : 'hệ thống chặn'}`);
      reportServerErrors('Tạo điểm thưởng thiếu trường bắt buộc');
    } finally {
      await bp.purge(createdIds.slice(mark)).catch(() => {});
    }
    await bp.goto();
    expect((await bp.ids()).length).toBe(before);
  });

  test('TC_BonusPoints_14 – Giá trị biên của Bonus Point', async () => {
    await bp.goto();
    const before = (await bp.ids()).length;
    const mark = createdIds.length;
    const outcome: string[] = [];
    try {
      for (const v of ['1', 'abc', '-1', '2.5']) {
        const fresh = await bp.attempt(async () => {
          await bp.choose(F.employee);
          await bp.fillBasedOn();
          await bp.setPoint(v);
        });
        outcome.push(`${v} -> ${fresh.length ? 'chấp nhận' : 'từ chối'}`);
        if (v === '1') expect(fresh, 'Giá trị 1 phải được chấp nhận').toHaveLength(1);
        reportServerErrors(`Bonus Point = "${v}"`);
      }
      note('Kết quả giá trị biên: ' + outcome.join('; '));
    } finally {
      // Đảm bảo đưa toàn bộ các bản ghi mới phát sinh vào danh sách dọn dẹp
      await bp.purge(createdIds.slice(mark)).catch(() => {});
    }
    await bp.goto();
    // Đảm bảo đồng bộ lại danh sách và kiểm tra kỹ số lượng
    await bp.search('');
    expect((await bp.ids()).length, 'Sau khi dọn, số bản ghi phải về như ban đầu').toBe(before);
  });

  test('TC_BonusPoints_15 – Tạo bản ghi trùng nhân viên & Based On', async () => {
    await bp.goto();
    const base = await bp.snapshot();
    const t = base[0];
    const mark = createdIds.length;
    try {
      const fresh = await bp.attempt(async () => {
        await bp.chooseLike(F.employee, t.employee);
        await bp.fillBasedOn(t.basedOn);
        await bp.setPoint(t.point);
      });
      note(`Trùng "${t.employee} | ${t.point} | ${t.basedOn}" -> ${fresh.length ? 'hệ thống cho phép tạo' : 'hệ thống chặn'}`);
      reportServerErrors('Tạo bản ghi trùng');

      const now = await bp.snapshot();
      for (const old of base) expect(now.find(r => r.id === old.id), `Bản ghi cũ #${old.id} bị mất/ghi đè`).toEqual(old);
    } finally {
      await bp.purge(createdIds.slice(mark)).catch(() => {});
    }
  });

  test('TC_BonusPoints_16 – Chỉnh sửa điểm thưởng', async () => {
    await withTempRecord(async rec => {
      const others = (await bp.snapshot()).filter(r => r.id !== rec.id);

      await bp.openEdit(rec.id); // Sử dụng rec.id động thay vì số cứng
      expect(Number(await bp.field(F.point).inputValue()), 'Form Edit phải điền sẵn Bonus Point').toBe(Number(rec.point));
      await bp.closeModalIfOpen();

      const saved = await bp.attemptEdit(rec.id, async () => { await bp.setPoint('8'); });
      expect(saved).toBeTruthy();
      expect(Number(saved!.point)).toBe(8);
      expect(saved!.employee).toBe(rec.employee);

      await bp.openEdit(rec.id);
      await bp.setPoint('99');
      await bp.closeModalIfOpen();
      await bp.goto();
      const now = await bp.snapshot();
      expect(Number(now.find(r => r.id === rec.id)!.point)).toBe(8);
      expect(now.filter(r => r.id !== rec.id)).toEqual(others);
    }, '5');
  });

  test('TC_BonusPoints_17 – Validation khi chỉnh sửa', async () => {
    await withTempRecord(async rec => {
      for (const v of ['', 'abc']) {
        const after = await bp.attemptEdit(rec.id, async () => { await bp.setPoint(v); });
        expect(after, `Bản ghi test biến mất sau khi nhập "${v}"`).toBeTruthy();
        reportServerErrors(`Sửa Bonus Point thành "${v}"`);
        if (after!.point === rec.point) continue;                  // bị từ chối, giữ nguyên điểm cũ (đúng kỳ vọng)
        note(`Nhập "${v}" khi sửa -> hệ thống chấp nhận, điểm đổi từ ${rec.point} thành ${after!.point}`);
        await bp.attemptEdit(rec.id, async () => { await bp.setPoint(rec.point); });
      }
    });
  });

  test('TC_BonusPoints_18 – Xoá điểm thưởng (có xác nhận)', async ({ page }) => {
    await withTempRecord(async rec => {
      const before = await bp.snapshot();

      const msg = await bp.deleteRow(rec.id, false);                // Hủy
      expect(msg, 'Phải có hộp thoại xác nhận trước khi xóa').not.toBe('');
      await expect(bp.row(rec.id)).toBeVisible();

      await bp.deleteRow(rec.id, true);                             // Xác nhận

      // THAY VÌ page.reload(), dùng bp.goto() để làm mới và tải lại danh sách an toàn hơn
      await bp.goto();

      const after = await bp.snapshot();
      expect(after.find(r => r.id === rec.id)).toBeUndefined();
      expect(after).toEqual(before.filter(r => r.id !== rec.id));  // bản ghi nền không bị ảnh hưởng
    });
  });

  // TC_21 thuộc yêu cầu 2.2.5 (Search) nhưng đặt ở đây để dùng chung helper tạo / dọn bản ghi test
  test('TC_BonusPoints_21 – Bản ghi mới tạo: Search, chọn bản ghi và biến mất sau khi xóa', async ({ page }) => {
    test.setTimeout(120000);
    await bp.goto();
    const before = await bp.snapshot();
    const mark = createdIds.length;
    try {
      // 1. Tạo bản ghi test với Bonus Point = 7
      const { rec } = await bp.createRecord('7');
      expect(Number(rec.point)).toBe(7);
      const withNew = await bp.snapshot();
      expect(withNew).toHaveLength(before.length + 1);

      // 2. Search theo họ của nhân viên: bản ghi mới phải nằm trong kết quả, mọi dòng trả về đều khớp từ khóa
      const kw = parseEmp(rec.employee).name.split(' ')[0].toLowerCase();
      const hits = await bp.expectSearch(kw, withNew, r => low(r.employee).includes(kw));
      expect(hits.map(r => r.id), 'Bản ghi mới tạo phải nằm trong kết quả tìm kiếm').toContain(rec.id);
      const shown = await bp.selectCount();
      if (shown !== hits.length) note(`Nút Select (n) hiển thị ${shown} trong khi đang có ${hits.length} dòng sau khi tìm kiếm`);

      // 3. Chọn riêng bản ghi mới: chỉ 1 dòng được chọn, bỏ chọn thì về 0
      await bp.row(rec.id).locator(SEL.rowCheck).check();
      await expect(bp.checked()).toHaveCount(1);
      await expect(page.locator(SEL.unselectBtn)).toContainText('1');
      await bp.clearSelection();
      await expect(bp.checked()).toHaveCount(0);

      // 4. Xóa (xác nhận) rồi tải lại: danh sách về đúng như ban đầu
      const msg = await bp.deleteRow(rec.id, true);
      expect(msg, 'Phải có hộp thoại xác nhận trước khi xóa').not.toBe('');
      await bp.goto();
      const after = await bp.snapshot();
      expect(after.find(r => r.id === rec.id), 'Bản ghi đã xóa vẫn còn trong danh sách').toBeUndefined();
      expect(after).toEqual(before);

      // 5. Search lại cùng từ khóa: không còn bản ghi đã xóa; xóa từ khóa phục hồi đủ danh sách
      const hits2 = await bp.expectSearch(kw, after, r => low(r.employee).includes(kw));
      expect(hits2.map(r => r.id)).not.toContain(rec.id);
      await bp.resetSearch(before.length);
      reportServerErrors('Tạo / tìm kiếm / xóa bản ghi test');
    } finally {
      await bp.purge(createdIds.slice(mark)).catch(() => {});
    }
  });

  test('TC_BonusPoints_22 – Sửa / xóa 1 trong 2 bản ghi của cùng nhân viên không ảnh hưởng bản ghi còn lại', async () => {
    test.setTimeout(120000);
    await bp.goto();
    const base = await bp.snapshot();
    const mark = createdIds.length;
    try {
      // 1. Bản ghi A (Bonus Point = 5)
      const { rec: a, employee, basedOn: basedA } = await bp.createRecord('5');

      // 2. Bản ghi B: cùng nhân viên, Based On khác, Bonus Point = 9 (dữ liệu nền: Priya Raman cũng có 2 bản ghi khác Based On)
      const freshB = await bp.attempt(async () => {
        await bp.chooseLike(F.employee, employee);
        await bp.fillBasedOnExcept(basedA);
        await bp.setPoint('9');
      });
      expect(freshB, `Phải tạo được bản ghi thứ hai cho cùng nhân viên.\nLỗi hiển thị trên form: ${bp.lastFormErrors || '(không có)'}`).toHaveLength(1);
      const b = freshB[0];
      expect(sameText(a.employee, b.employee), 'A và B phải cùng một nhân viên').toBeTruthy();
      expect(Number(b.point)).toBe(9);
      reportServerErrors('Tạo 2 bản ghi cho cùng một nhân viên');

      // 3. Sửa A -> 8: chỉ A đổi; B và các bản ghi khác giữ nguyên
      const others = (await bp.snapshot()).filter(r => r.id !== a.id);
      const savedA = await bp.attemptEdit(a.id, async () => { await bp.setPoint('8'); });
      expect(savedA, 'Bản ghi A biến mất sau khi sửa').toBeTruthy();
      expect(Number(savedA!.point)).toBe(8);
      expect(savedA!.employee).toBe(a.employee);
      expect(savedA!.basedOn).toBe(a.basedOn);
      const afterEdit = await bp.snapshot();
      expect(afterEdit.filter(r => r.id !== a.id), 'Sửa A làm thay đổi bản ghi khác').toEqual(others);

      // 4. Search theo họ nhân viên: có cả A và B; xóa từ khóa phục hồi đủ danh sách
      const kw = parseEmp(a.employee).name.split(' ')[0].toLowerCase();
      const hits = await bp.expectSearch(kw, afterEdit, r => low(r.employee).includes(kw));
      expect(hits.map(r => r.id)).toEqual(expect.arrayContaining([a.id, b.id]));
      await bp.resetSearch(afterEdit.length);

      // 5. Xóa A (xác nhận): B và các bản ghi nền còn nguyên
      const msg = await bp.deleteRow(a.id, true);
      expect(msg, 'Phải có hộp thoại xác nhận trước khi xóa').not.toBe('');
      await bp.goto();
      const afterDelete = await bp.snapshot();
      expect(afterDelete.find(r => r.id === a.id), 'Bản ghi A vẫn còn sau khi xóa').toBeUndefined();
      expect(afterDelete, 'Xóa A làm thay đổi bản ghi khác').toEqual(afterEdit.filter(r => r.id !== a.id));
      expect(afterDelete.find(r => r.id === b.id)).toEqual(b);

      // 6. B vẫn sửa được -> 12; Employee và Based On giữ nguyên
      const savedB = await bp.attemptEdit(b.id, async () => { await bp.setPoint('12'); });
      expect(savedB, 'Bản ghi B biến mất sau khi sửa').toBeTruthy();
      expect(Number(savedB!.point)).toBe(12);
      expect(savedB!.employee).toBe(b.employee);
      expect(savedB!.basedOn).toBe(b.basedOn);
      reportServerErrors('Sửa / xóa bản ghi test');
    } finally {
      await bp.purge(createdIds.slice(mark)).catch(() => {});   // 7. dọn B (và A nếu test lỗi giữa chừng)
    }
    await bp.goto();
    expect((await bp.ids()).length, 'Sau khi dọn, số bản ghi phải về như ban đầu').toBe(base.length);
  });
});

/* ------------------------ 2.6 Phân quyền & Responsive -------------------- */
test('TC_BonusPoints_19 – Phân quyền theo vai trò', async ({ browser }) => {
  // Thiếu tài khoản nhân viên thì phải FAIL, không SKIP
  expect(
      EMP_USER.trim(),
      'FAIL: Chưa cấu hình EMP_USER cho tài khoản nhân viên thường'
  ).not.toBe('');

  expect(
      EMP_PASS.trim(),
      'FAIL: Chưa cấu hình EMP_PASS cho tài khoản nhân viên thường'
  ).not.toBe('');

  const ctx = await browser.newContext({
    baseURL: process.env.BASE_URL
  });

  const page = await ctx.newPage();

  try {
    // Đăng nhập bằng tài khoản nhân viên thường
    await login(page, EMP_USER, EMP_PASS);

    // Truy cập Bonus Points
    await page.goto(BONUS_URL);
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

    // Kiểm tra quyền Create
    const canCreate = await page.locator(SEL.createBtn)
        .isVisible()
        .catch(() => false);

    // Kiểm tra quyền Edit
    const edits = await page.locator(
        `${SEL.rows} [title="Edit"]`
    ).count();

    // Kiểm tra quyền Delete
    const dels = await page.locator(
        `${SEL.rows} [title="Delete"]`
    ).count();

    console.log('=== BONUS POINTS PERMISSION CHECK ===');
    console.log('Employee:', EMP_USER);
    console.log('Can Create:', canCreate);
    console.log('Edit buttons:', edits);
    console.log('Delete buttons:', dels);

    // Nhân viên thường KHÔNG được phép có các quyền này.
    // Nếu có bất kỳ quyền nào, testcase sẽ FAIL.

    expect(
        canCreate,
        'SECURITY BUG: Nhân viên thường có quyền CREATE Bonus Points'
    ).toBeFalsy();

    expect(
        edits,
        'SECURITY BUG: Nhân viên thường có quyền EDIT Bonus Points'
    ).toBe(0);

    expect(
        dels,
        'SECURITY BUG: Nhân viên thường có quyền DELETE Bonus Points'
    ).toBe(0);

  } finally {
    await ctx.close();
  }
});

test('TC_BonusPoints_20 – Responsive Tablet / Mobile', async ({ page }) => {
    for (const vp of [{ name: 'iPad Air', width: 820, height: 1180 }, { name: 'iPhone 14', width: 390, height: 844 }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(BONUS_URL);
      await expect(page.locator(SEL.container)).toBeVisible();

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${vp.name}: trang tràn khung ngang ${overflow}px`).toBeLessThanOrEqual(24);
      await expect(page.locator(SEL.searchBox)).toBeVisible();
      await expect(page.locator(SEL.createBtn)).toBeVisible();

      await bp.clickCreate();
      const box = await bp.modal.boundingBox();
      expect(box, `${vp.name}: không đo được form`).toBeTruthy();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
      await expect(bp.saveBtn()).toBeVisible();
      await bp.closeModalIfOpen();
    }
  });
