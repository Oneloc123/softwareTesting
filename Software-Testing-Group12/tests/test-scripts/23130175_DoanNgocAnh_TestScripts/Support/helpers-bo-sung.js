const { test, expect } = require("@playwright/test");
const { kiemTraKhongLoi } = require("./helpers");
const { moLocUI, dongLocUI } = require("./helpers-ui");

// Không bỏ qua assertion. Chỉ skip khi thiếu dữ liệu hoặc chức năng tiên quyết.
function can(dieuKien, lyDo) {
  test.skip(!dieuKien, "Thiếu tiền đề: " + lyDo);
}

async function hienThi(locator) {
  for (const item of await locator.all()) {
    if (await item.isVisible()) return item;
  }
  return null;
}

async function canNut(locator, lyDo) {
  await expect.poll(async () => (await hienThi(locator)) !== null, { message: lyDo }).toBe(true);
  return hienThi(locator);
}

function chuanHoa(chuoi) {
  return chuoi.trim().replace(/\s+/g, " ").toLowerCase();
}

function tenKhop(giaTri, tuKhoa) {
  return chuanHoa(giaTri).includes(chuanHoa(tuKhoa));
}

// Hỗ trợ cả bảng HTML và bảng sticky của Horilla; lấy cột theo tiêu đề.
async function docBang(scope, cacCot, tatCaBang = false) {
  const tong = [];
  const bang = scope.locator("table:visible, [role=table]:visible, .oh-sticky-table__table:visible");
  for (const b of await bang.all()) {
    let tieuDe = b.getByRole("columnheader");
    if (!(await tieuDe.count())) tieuDe = b.locator(".oh-sticky-table__thead .oh-sticky-table__th");
    // innerText loại bỏ menu sắp xếp/cột ẩn nằm trong header.
    const ds = await tieuDe.evaluateAll(nodes => nodes.map(node => {
      const clone = node.cloneNode(true);
      // Bỏ icon Font Awesome và menu tùy chỉnh cột; giữ nguyên nhãn cột.
      clone.querySelectorAll("i, svg, ion-icon, button, [aria-hidden=true]").forEach(e => e.remove());
      return clone.textContent.replace(/[\uE000-\uF8FF]/g, "").replace(/\s+/g, " ").trim();
    }));
    const viTri = cacCot.map(c => ds.findIndex(t => c.test(t)));
    if (viTri.some(i => i < 0)) continue;
    let dong = b.getByRole("row").filter({ has: b.page().getByRole("cell") });
    if (!(await dong.count())) dong = b.locator(".oh-sticky-table__tbody > .oh-sticky-table__tr");
    const ketQua = [];
    for (const d of await dong.all()) {
      if (!(await d.isVisible())) continue;
      let o = d.getByRole("cell");
      if (!(await o.count())) o = d.locator(":scope > .oh-sticky-table__td, :scope > .oh-sticky-table__sd");
      if (await o.count() <= Math.max(...viTri)) continue;
      const giaTri = [];
      for (const i of viTri) {
        const cell = o.nth(i);
        const daChon = cell.locator("select option:checked");
        if (await daChon.count() === 1) giaTri.push((await daChon.innerText()).trim());
        else giaTri.push((await cell.innerText()).trim());
      }
      ketQua.push({ dong: d, giaTri });
    }
    if (!tatCaBang && ketQua.length) return ketQua;
    tong.push(...ketQua);
  }
  return tong;
}

async function giaTriBang(scope, cacCot, tatCaBang = false) {
  return (await docBang(scope, cacCot, tatCaBang)).map(d => d.giaTri);
}

// Chờ request đọc dữ liệu được phát sinh sau hành động. Kết quả vẫn phải được
// kiểm tra bằng assertion riêng, không coi HTTP 200 là nghiệp vụ đúng.
async function capNhat(page, thaoTac) {
  const phanHoi = page.waitForResponse(r => {
    const q = r.request();
    return q.method() === "GET" && ["xhr", "fetch", "document"].includes(q.resourceType())
      && new URL(r.url()).origin === new URL(page.url()).origin;
  }, { timeout: 6000 }).catch(() => null);
  await thaoTac();
  const r = await phanHoi;
  if (r) expect(r.status(), "Request đọc dữ liệu").toBeLessThan(400);
  await expect.poll(() => page.locator(".htmx-request:visible").count()).toBe(0);
  await kiemTraKhongLoi(page);
}

async function oTimKiem(page) {
  const main = page.locator("#ohMainContent");
  const o = main.locator('#ms-search-input:visible, input[aria-label="Search Input"]:visible, input[name="search"]:visible, input[placeholder="Search"]:visible').first();
  await expect(o, "ô tìm kiếm chính").toBeEditable();
  return o;
}

async function tim(page, o, tuKhoa) {
  await capNhat(page, async () => {
    await o.fill(tuKhoa);
    await o.press("Enter");
  });
}

async function thongBaoRong(scope) {
  await expect(scope.getByText(/^(?:no (?:matching |onboarding |filtered )?(?:search result|candidate|record|data|result|employee)s?(?: found| available)?(?: at the moment)?[.!]?|no records available at the moment)$/i).first()).toBeVisible();
}

async function moAccordion(panel, ten) {
  const header = await hienThi(panel.locator(".oh-accordion-header").filter({ hasText: ten }));
  if (header) {
    const parent = header.locator("..");
    const body = parent.locator(".oh-accordion-body");
    if (await body.count() && !(await body.isVisible())) await header.click();
  }
}

async function truongLoc(panel, selector, ten) {
  const field = panel.locator(selector);
  await expect(field, "trường lọc " + ten).toHaveCount(1);
  return field;
}

async function apDungLoc(page, panel) {
  const nut = await canNut(panel.getByRole("button", { name: /^(apply|apply filters?)$/i }), "nút áp dụng bộ lọc");
  await capNhat(page, () => nut.click());
}

async function chonLoc(page, field, nhan) {
  // Select2 AJAX không có sẵn toàn bộ option trong DOM.
  const select2 = await field.evaluate(el => el.classList.contains("select2-hidden-accessible"));
  if (!select2 && await field.isVisible()) {
    await field.selectOption({ label: nhan });
  } else {
    const wrapper = field.locator("xpath=following-sibling::span[contains(@class,'select2')]").first();
    await expect(wrapper).toBeVisible();
    const combo = wrapper.getByRole("combobox").first();
    if (await combo.isVisible()) await combo.click();
    else await wrapper.click();
    // Select2 nhiều lựa chọn có ô tìm kiếm riêng trong từng trường lọc.
    const search = (await field.getAttribute("multiple")) !== null
      ? wrapper.locator(".select2-search__field")
      : page.locator(".select2-container--open .select2-search__field:visible").last();
    if (await search.isVisible()) await search.fill(nhan);
    const opt = page.getByRole("option", { name: nhan, exact: true }).or(page.locator(".select2-results__option").filter({ hasText: new RegExp("^" + nhan.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&") + "$", "i") })).first();
    await expect(opt, "lựa chọn " + nhan).toBeVisible();
    await opt.click();
  }
  const daChon = await field.locator("option:checked").allTextContents();
  expect(daChon.map(chuanHoa)).toContain(chuanHoa(nhan));
}

async function moLoc(page) {
  return (await moLocUI(page)).panel;
}

async function boLoc(page, selector, accordion, nhan) {
  const panel = await moLoc(page);
  await moAccordion(panel, accordion);
  const field = await truongLoc(panel, selector, nhan);
  await chonLoc(page, field, nhan);
  return { panel, field };
}

async function huyLoc(page, panel) {
  await dongLocUI(page, { panel, tieuDe: panel.getByRole("heading", { name: /^Filter\b/i }).first() });
}

// Đợi danh sách được tải bằng HTMX; không skip chỉ vì DOM chưa render.
async function doiDanhSach(page, cot) {
  const main = page.locator("#ohMainContent");
  // Tiêu đề accessibility có thể chứa glyph sắp xếp như "  Date".
  const header = main.getByRole("columnheader", {
    name: new RegExp(cot.source.replace(/\^/g, "").replace(/\$/g, ""), cot.flags)
  });
  const rong = main.getByText(/^no (?:filtered |matching )?(?:records?|search results?|candidates?|data)(?: found| available)?(?: at the moment)?[.!]?$/i);
  await expect.poll(async () => (await hienThi(header)) !== null || (await hienThi(rong)) !== null, { message: "Chờ bảng hoặc thông báo rỗng" }).toBe(true);
}

const selectorTab = '.oh-tabs__tab[data-target^="#pipelinePane"], .oh-tabs__tab[data-target^="#tab_"], .oh-tabs__tab[data-target^="#Offboarding"]';
const selectorStage = '.oh-tabs__movable, [id^="onboarding_stage"], .oh-accordion-meta__item, .oh-kanban__section, .oh-kanban__column, .kanban-title, [data-stage-id]';

// Horilla lưu kiểu hiển thị của admin. Tham số view=list trên URL chưa đủ.
async function moDanhSachPipeline(page, route) {
  await page.goto(route);
  const list = page.locator('#ohMainContent li[data-type="list"]');
  await expect(list).toBeVisible();
  await capNhat(page, () => list.click());
  await expect(page.locator("#ohMainContent .oh-tabs__movable-header:visible, #ohMainContent .oh-accordion-meta__header:visible").first()).toBeVisible();
}

async function docTab(page) {
  const tabs = page.locator("#ohMainContent").locator(selectorTab);
  await expect.poll(async () => (await hienThi(tabs)) !== null || (await hienThi(page.locator("#ohMainContent").getByText(/^No records available at the moment$/i))) !== null).toBe(true);
  const ds = [];
  for (const tab of await tabs.all()) {
    if (!(await tab.isVisible())) continue;
    const ten = await tab.evaluate(el => Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join(" ").trim());
    const target = await tab.getAttribute("data-target");
    if (ten && target) ds.push({ ten, target, tab });
  }
  return ds;
}

async function moTab(page, info) {
  await info.tab.click();
  const content = page.locator(info.target);
  await expect(content).toBeVisible();
  await expect.poll(async () =>
    (await hienThi(content.locator(selectorStage))) !== null
    || (await hienThi(content.locator("table, [role=table], .task-card, .oh-card, [class*=card]"))) !== null
    || (await hienThi(content.getByText(/^no (?:records?|data)(?: found| available)?(?: at the moment)?[.!]?$/i))) !== null
  ).toBe(true);
  return content;
}

async function moStage(stage) {
  const body = stage.locator(".oh-tabs__movable-body, .oh-accordion-meta__body").first();
  if (await body.count()) {
    if (!(await body.isVisible())) await stage.locator(".oh-tabs__movable-header, .oh-accordion-meta__header").first().click();
    await expect(body).toBeVisible();
    await expect.poll(async () =>
      (await hienThi(body.locator("table, [role=table], [data-total-count], .oh-sticky-table, .oh-card, [class*=card]"))) !== null
      || (await hienThi(body.getByRole("heading"))) !== null
      || (await hienThi(body.getByText(/^no (?:filtered )?(?:records?|data|candidates?|employees?)(?: found| available)?(?: at the moment)?[.!]?$/i))) !== null
    ).toBe(true);
    return body;
  }

  // Ở giao diện mới, stage là một cột Kanban với thẻ nhân viên ngay bên trong.
  await expect(stage).toBeVisible();
  await expect.poll(async () => (await hienThi(stage.locator(".oh-card, [class*=card], [data-instance-id]"))) !== null
    || (await hienThi(stage.getByRole("heading"))) !== null).toBe(true);
  return stage;
}

async function moTatCaStage(content) {
  for (const stage of await content.locator(selectorStage).all()) {
    if (!(await stage.isVisible())) continue;
    const body = stage.locator(".oh-tabs__movable-body, .oh-accordion-meta__body");
    if (await body.count()) await moStage(stage);
  }
}

// Chỉ sử dụng các nút đọc dữ liệu / mở form; tuyệt đối không lưu, xóa,
// gửi email, đổi stage hoặc trạng thái nhân viên trên demo dùng chung.
async function moChiTiet(page, dong, selector) {
  const nut = await hienThi(dong.locator(selector));
  const trenDong = await dong.evaluate((el, sel) => el.matches(sel), selector);
  can(nut || trenDong, "control xem chi tiết đúng dòng");
  // Dòng CBV có hx-get chi tiết; bấm ô dữ liệu, tránh checkbox và nút sửa/xóa.
  const cell = dong.getByRole("cell").filter({ hasNot: dong.page().getByRole("checkbox") }).first();
  await expect(cell).toBeVisible();
  await (nut || cell).click();
  const modal = page.locator("#ohMainContent #genericModal:visible, #genericModal:visible").last();
  await expect(modal).toBeVisible();
  return modal;
}

async function moForm(page, scope, selector, tenTruong) {
  let nut = null;
  await expect(scope.locator(selector).first(), "Chờ trang tải nút mở form").toBeAttached();
  const matches = await scope.locator(selector).all();
  for (const item of matches) {
    if (await item.isVisible()) {
      nut = item;
      break;
    }
    // Nút tạo Stage/Task thường nằm trong đúng menu Actions của stage đó.
    const menu = item.locator("xpath=ancestor::details[contains(@class,'ohActGroup')][1]");
    if (await menu.count()) {
      const summary = menu.locator(":scope > summary").first();
      if (await summary.count() && !(await menu.evaluate(el => el.open))) await summary.click();
      if (await item.isVisible()) {
        nut = item;
        break;
      }
    }
    const dropdown = item.locator("xpath=ancestor::div[contains(@class,'dropdown-wrapper')][1]");
    if (await dropdown.count()) {
      const toggle = dropdown.locator(":scope > button").first();
      if (await toggle.count()) await toggle.click();
      // Chờ menu hoàn tất hiệu ứng mở trước khi kiểm tra link bên trong.
      const daMoMenu = await item.waitFor({ state: "visible", timeout: 1500 }).then(() => true).catch(() => false);
      if (daMoMenu) {
        nut = item;
        break;
      }
    }
  }
  if (!nut) {
    // Một số trang đặt Add Stage trong menu Actions của cả process pane,
    // thay vì trong menu riêng của từng stage.
    for (const action of await scope.getByRole("button", { name: /^Actions$/i }).all()) {
      if (!(await action.isVisible())) continue;
      await action.click();
      nut = await hienThi(scope.locator(selector));
      if (nut) break;
    }
  }
  can(nut, "không tìm thấy nút tạo mới " + tenTruong + " trong trang hoặc menu Actions");
  await expect(nut, "nút tạo mới " + tenTruong).toBeVisible();
  await nut.click();
  const modal = page.locator('[role=dialog]:visible, .oh-modal--show:visible, .oh-modal.show:visible, .oh-modal[aria-hidden=false]:visible').last();
  await expect(modal).toBeVisible();
  const field = modal.locator(tenTruong);
  await expect(field).toHaveCount(1);
  await expect(field).toBeEditable();
  return { modal, field };
}

async function dongForm(modal) {
  const nut = await hienThi(modal.getByRole("button", { name: /^(cancel|close)$/i })
    .or(modal.locator("button.oh-modal__close, .oh-modal__dialog-close, button[data-dismiss=modal], [aria-label=Close]")));
  if (nut) {
    await nut.click();
  } else {
    // Giao diện mới đóng dialog bằng phím Escape, không hiển thị nút Close.
    await modal.page().keyboard.press("Escape");
  }
  await expect(modal).toBeHidden();
}

async function dienTruongBatBuocKhac(form) {
  // Chỉ điền các trường bắt buộc trong form tạo mới, không gửi biểu mẫu.
  const truong = form.modal.locator("form input[required], form select[required], form textarea[required]");
  const name = await form.field.getAttribute("name");
  for (const o of await truong.all()) {
    if (await o.getAttribute("name") === name) continue;
    if (await o.evaluate(el => !el.willValidate || el.validity.valid)) continue;
    const tag = await o.evaluate(el => el.tagName.toLowerCase());
    const type = await o.getAttribute("type");
    // Không kích hoạt control có request riêng hay chức năng tự lưu.
    can(!(await o.getAttribute("hx-post")) && !(await o.getAttribute("hx-put")) && !(await o.getAttribute("hx-get")), "trường bắt buộc có request riêng");
    if (tag === "select") {
      const option = o.locator('option:not([disabled]):not([value=""])').first();
      can(await option.count() > 0, "có tùy chọn cho trường bắt buộc");
      const nhan = (await option.innerText()).trim();
      await chonLoc(o.page(), o, nhan);
    } else if (await o.isVisible() && ["text", "search", null].includes(type)) {
      await o.fill("QA validation only");
    } else {
      can(false, "không thể điền an toàn trường bắt buộc " + (await o.getAttribute("name")));
    }
    expect(await o.evaluate(el => el.validity.valid)).toBe(true);
  }
}

async function tenRong(form) {
  // checkValidity() là kiểm tra HTML5, không gửi POST. Nếu form chỉ validate
  // phía server thì không thể xác minh an toàn trên demo chung.
  // Kiểm tra riêng constraint của tên; không cần thay đổi các trường khác
  // nếu trình duyệt đã đánh dấu valueMissing. Không gửi request lưu.
  await form.field.fill("");
  const required = await form.field.evaluate(el => el.required && el.willValidate);
  can(required, "form chỉ có validation server hoặc thiếu required; không gửi POST trên demo dùng chung");
  const ketQua = await form.field.evaluate(el => ({
    hopLe: el.checkValidity(),
    thieu: el.validity.valueMissing,
    thongBao: el.validationMessage
  }));
  expect(ketQua.hopLe).toBe(false);
  expect(ketQua.thieu).toBe(true);
  expect(ketQua.thongBao.length).toBeGreaterThan(0);
  await dongForm(form.modal);
}

function ngayISO(giaTri) {
  const s = giaTri.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Chỉ chuyển định dạng có tên tháng tiếng Anh (không đoán DD/MM hay MM/DD).
  if (/[a-z]{3,}/i.test(s) && /\d{4}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
  }
  return null;
}

async function tabTheoTen(page, prefix, ten) {
  const info = (await docTab(page)).find(t => chuanHoa(t.ten) === chuanHoa(ten));
  expect(info, "tab " + ten).toBeTruthy();
  return moTab(page, info);
}

async function tabDau(page, prefix) {
  const ds = await docTab(page);
  can(ds.length > 0, "không có quy trình/đợt tuyển dụng");
  return { ten: ds[0].ten, content: await moTab(page, ds[0]) };
}

module.exports = { moDanhSachPipeline, moLoc, doiDanhSach, docTab, moTab, moStage, moTatCaStage, selectorStage, can, hienThi, canNut, chuanHoa, tenKhop, docBang, giaTriBang, capNhat, oTimKiem, tim, thongBaoRong, moAccordion, truongLoc, apDungLoc, chonLoc, boLoc, huyLoc, moChiTiet, moForm, dongForm, tenRong, ngayISO, tabTheoTen, tabDau };
