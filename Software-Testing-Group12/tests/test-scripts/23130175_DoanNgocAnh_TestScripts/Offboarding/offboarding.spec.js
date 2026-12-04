const { test, expect } = require("../Support/fixture");
const { moLocUI, kiemTraTruongLocUI } = require("../Support/helpers-ui");
const { moTrang, dongDuLieu, cotTheoTen, bangCoCot, kiemTraNgayISO, canDuLieu, kiemTraTieuDe, kiemTraDanhSach, kiemTraKhongLoi } = require("../Support/helpers");

async function cacBangNhanVien(page) {
  // Mở List để các cột ngày và tiến độ xuất hiện kể cả khi lần trước dùng Card.
  await bs.moDanhSachPipeline(page, duongDanNghiViec);
  const tab = await bs.tabDau(page, "#Offboarding");
  await bs.moTatCaStage(tab.content);
  const bang = tab.content.locator("table:visible").filter({ has: page.locator("th").filter({ hasText: /Notice Period/i }) });
  await expect(bang.first()).toBeVisible();
  return bang.all();
}

async function docCacCapGiaTri(page, tenCotA, tenCotB) {
  const ketQua = [];
  for (const bang of await cacBangNhanVien(page)) {
    const a = await cotTheoTen(bang, tenCotA);
    const b = await cotTheoTen(bang, tenCotB);
    for (const dong of await dongDuLieu(bang).all()) {
      const o = dong.getByRole("cell");
      if (await o.count() <= 1) continue;
      ketQua.push([(await o.nth(a).innerText()).trim(), (await o.nth(b).innerText()).trim()]);
    }
  }
  return ketQua;
}

test("OF-01 Thứ tự ngày báo trước", async ({ page }) => {
  const duLieu = await docCacCapGiaTri(page, /^Start Date$/i, /^End Date$/i);
  const coNgay = duLieu.filter(cap => cap.every(x => !["", "-", "None", "—"].includes(x)));
  canDuLieu(coNgay.length, "hồ sơ có đủ hai ngày");
  for (const [batDau, ketThuc] of coNgay) {
    kiemTraNgayISO(batDau);
    kiemTraNgayISO(ketThuc);
    // Ngày ở dạng YYYY-MM-DD nên thứ tự chuỗi cũng là thứ tự thời gian.
    expect(ketThuc >= batDau, batDau + " đến " + ketThuc).toBe(true);
  }
});

test("OF-02 Tiến độ nhiệm vụ trong giới hạn", async ({ page }) => {
  let soDong = 0;
  for (const bang of await cacBangNhanVien(page)) {
    const cot = await cotTheoTen(bang, /^Task Status$/i);
    for (const dong of await dongDuLieu(bang).all()) {
      const o = dong.getByRole("cell");
      if (await o.count() <= 1) continue;
      const tienDo = (await o.nth(cot).innerText()).trim();
      expect(tienDo).toMatch(/^\d+\s*\/\s*\d+$/);
      const [daXong, tong] = tienDo.split("/").map(Number);
      expect(daXong).toBeLessThanOrEqual(tong);
      soDong++;
    }
  }
  canDuLieu(soDong, "hồ sơ có tiến độ nhiệm vụ");
});

test("OF-03 Chọn đúng một nhân viên", async ({ page }) => {
  for (const bang of await cacBangNhanVien(page)) {
    const dong = bang.locator("tbody tr[data-instance-id]");
    if (await dong.count() < 2) continue;
    // Chọn hai hồ sơ trong cùng một stage để xác nhận thao tác chọn không lan sang hồ sơ khác.
    const dau = dong.nth(0).getByRole("checkbox");
    const sau = dong.nth(1).getByRole("checkbox");
    await expect(dau).not.toBeChecked();
    await expect(sau).not.toBeChecked();
    await dau.check();
    await expect(dau).toBeChecked();
    await expect(sau).not.toBeChecked();
    await dau.uncheck();
    await expect(dau).not.toBeChecked();
    return;
  }
  expect(false, "Không tìm thấy stage có ít nhất hai nhân viên để kiểm tra chọn dòng").toBe(true);
});

test("OF-04 Khoảng báo trước đã kết thúc", async ({ page }) => {
  const homNay = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  const duLieu = await docCacCapGiaTri(page, /^End Date$/i, /^Notice Period$/i);
  const daHet = duLieu.filter(([ngay]) => /^\d{4}-\d{2}-\d{2}$/.test(ngay) && ngay < homNay);
  canDuLieu(daHet.length, "hồ sơ có ngày kết thúc trong quá khứ");
  for (const [, trangThai] of daHet) expect(trangThai).toMatch(/notice period ended/i);
});


const duongDanNghiViec = process.env.OFFBOARDING_EXIT_PROCESS_ROUTE || "/offboarding/offboarding-pipeline/";

test("UI-OF-01 Exit Process hiển thị và tải lại được", async ({ page }) => {
  await moTrang(page, duongDanNghiViec);
  await kiemTraTieuDe(page, /exit process|offboarding/i);
  await kiemTraDanhSach(page);
  // Mở lại URL Exit Process vì Horilla thay đổi URL qua HTMX.
  await moTrang(page, duongDanNghiViec);
  await kiemTraTieuDe(page, /exit process|offboarding/i);
  await kiemTraDanhSach(page);
});

test("UI-OF-02 Nhập và xóa từ khóa tìm kiếm", async ({ page }) => {
  await moTrang(page, duongDanNghiViec);
  const oTim = page.locator('input[placeholder*="search" i]:visible, input[name="search"]:visible, input[type="search"]:visible').first();
  await expect(oTim).toBeEditable();
  // Chỉ kiểm tra thao tác nhập/xóa và không lỗi, không khẳng định tính đúng của kết quả lọc.
  await oTim.fill("QA_NO_EMPLOYEE_91744");
  await oTim.press("Enter");
  await expect(oTim).toHaveValue("QA_NO_EMPLOYEE_91744");
  await kiemTraKhongLoi(page);
  await oTim.fill("");
  await oTim.press("Enter");
  await expect(oTim).toHaveValue("");
  await kiemTraDanhSach(page);
});

test("UI-OF-03 Thao tác chuyển List và Card", async ({ page }) => {
  await moTrang(page, duongDanNghiViec);
  await kiemTraDanhSach(page);
  const main = page.locator("#ohMainContent");
  for (const ten of ["Card", "List"]) {
    const nut = main.locator(`[title="${ten}"]:visible, [aria-label="${ten}"]:visible`).first();
    await bs.capNhat(page, () => nut.click());
    await kiemTraDanhSach(page);
  }
});

test("UI-OF-04 Mở bộ lọc Exit Process", async ({ page }) => {
  await moTrang(page, duongDanNghiViec);
  const { panel } = await moLocUI(page);
  await kiemTraTruongLocUI(panel);
});


// 12 ca bổ sung từ Excel 60TC.
const bs = require("../Support/helpers-bo-sung");

test("OF-05 Khoảng báo trước còn hiệu lực", async ({ page }) => {
  const homNay = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  const ds = await docDongOF(page, [/^End Date$/i, /^Notice Period$/i]);
  const conHan = ds.filter(d => bs.ngayISO(d.giaTri[0]) && bs.ngayISO(d.giaTri[0]) > homNay);
  canDuLieu(conHan.length, "hồ sơ có ngày kết thúc tương lai trong mọi quy trình");
  for (const d of conHan) expect(d.giaTri[1]).not.toMatch(/notice period ended/i);
});

async function docDongOF(page, cacCot) {
  await bs.moDanhSachPipeline(page, duongDanNghiViec);
  await expect.poll(() => new URL(page.url()).pathname).toBe(duongDanNghiViec);
  const ds = [];
  for (const info of await bs.docTab(page)) {
    const content = await bs.moTab(page, info);
    await bs.moTatCaStage(content);
    for (const d of await bs.docBang(content, cacCot, true)) ds.push({ ...d, info });
  }
  return ds;
}

async function chiTietOF(page, dong) {
  // Bấm ô tên để mở hồ sơ. Ô này có thêm mã nhân viên trong ngoặc.
  const cell = dong.locator("td.stickyleft-second");
  const ten = (await cell.innerText()).trim().replace(/\s*\([^()]+\)$/, "");
  await cell.click();
  const modal = page.locator("#genericModal:visible").filter({ hasText: ten });
  await expect(modal).toHaveCount(1);
  return modal;
}

test("OF-06 Ngày bắt đầu bằng ngày kết thúc", async ({ page }) => {
  await moTrang(page, duongDanNghiViec);
  const dot = await bs.tabDau(page, "#Offboarding");
  const form = await bs.moForm(page, dot.content, 'a[hx-get*="add-offboarding-employee"]', 'input[name="notice_period_starts"]');
  const ketThuc = form.modal.locator('input[name="notice_period_ends"]');
  const ngay = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  await form.field.fill(ngay);
  await ketThuc.fill(ngay);
  await expect(form.field).toHaveValue(ngay);
  await expect(ketThuc).toHaveValue(ngay);
  expect(await ketThuc.evaluate(el => el.checkValidity())).toBe(true);
  // Chỉ kiểm tra form rồi đóng, không tạo hồ sơ trên demo.
  await bs.dongForm(form.modal);
});

async function tienDoChiTietOF(page, dieuKien) {
  const ds = await docDongOF(page, [/^Employee$/i, /^Task Status$/i]);
  const mau = ds.find(d => {
    if (!/^\d+\s*\/\s*\d+$/.test(d.giaTri[1])) return false;
    return dieuKien(...d.giaTri[1].split("/").map(Number));
  });
  bs.can(mau, "hồ sơ có mức tiến độ yêu cầu");
  const [x, y] = mau.giaTri[1].split("/").map(Number);
  await bs.moTab(page, mau.info);
  const modal = await chiTietOF(page, mau.dong);
  const task = modal.locator('select[name="task_status"], select[name="task"]');
  bs.can(await task.count() > 0, "danh sách trạng thái task trong chi tiết");
  const nhan = await task.locator("option:checked").allTextContents();
  expect(nhan.length).toBe(y);
  // Dựa vào nhãn trạng thái hoàn thành của từng task, không thay đổi select.
  const hoanTat = nhan.filter(s => /^(completed|complete|done|finished)$/i.test(s.trim())).length;
  expect(hoanTat).toBe(x);
  expect(nhan.length - hoanTat).toBe(y - x);
}

test("OF-08 Task hoàn tất đủ", async ({ page }) => {
  await tienDoChiTietOF(page, (x, y) => x === y && y > 0);
});

test("OF-09 Task hoàn tất một phần", async ({ page }) => {
  await tienDoChiTietOF(page, (x, y) => x > 0 && x < y);
});

async function tenQuyTrinhOF(page) {
  const tabs = page.locator("#ohMainContent").locator('.oh-tabs__tab[data-target^="#pipelinePane"], .oh-tabs__tab[data-target^="#Offboarding"]');
  const ds = [];
  for (const t of await tabs.all()) {
    if (!(await t.isVisible())) continue;
    const ten = await t.evaluate(el => Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join(" ").trim());
    if (ten) ds.push(ten);
  }
  return ds;
}

async function moQuyTrinhOF(page) {
  await moTrang(page, duongDanNghiViec);
  const ds = await bs.docTab(page);
  bs.can(ds.length > 0, "quy trình có tên phân biệt");
  return ds[0].ten;
}

test("OF-11 Hiển thị qua List và Card", async ({ page }) => {
  const a = await moQuyTrinhOF(page);
  const main = page.locator("#ohMainContent");
  const list = main.locator('[title="List"], [aria-label="List"]').first();
  const card = main.locator('[title="Card"], [aria-label="Card"]').first();
  await expect(list).toBeVisible();
  await expect(card).toBeVisible();
  await bs.capNhat(page, () => list.click());
  await bs.tabTheoTen(page, "#Offboarding", a);
  await bs.capNhat(page, () => card.click());
  // Card của v2 là kanban nhân viên; tab quy trình vẫn tồn tại.
  const info = (await bs.docTab(page)).find(t => t.ten === a);
  expect(info).toBeTruthy();
  await info.tab.click();
  const content = page.locator(info.target);
  await expect(content).toBeVisible();
  // Card view hiển thị nhân viên theo từng stage. Xác nhận card có nội dung
  // nghiệp vụ, không giả định rằng nhấn card sẽ mở modal chi tiết.
  await expect(content.locator("h5").filter({ hasText: /notice period|exit interview|work handover/i }).first()).toBeVisible();
  await expect(content.locator(".task-card, [hx-get*='offboarding-individual-view']").first()).toBeVisible();
});

test("OF-12 Tìm quy trình theo tên", async ({ page }) => {
  const a = await moQuyTrinhOF(page);
  const o = await bs.oTimKiem(page);
  await bs.tim(page, o, "QA_NO_PROCESS_91744");
  await expect.poll(() => tenQuyTrinhOF(page)).toEqual([]);
  await bs.tim(page, o, a);
  await expect.poll(async () => {
    const ds = await tenQuyTrinhOF(page);
    return ds.includes(a) && ds.every(v => bs.tenKhop(v, a));
  }).toBe(true);
});

async function timRongOF(page) {
  const a = await moQuyTrinhOF(page);
  const o = await bs.oTimKiem(page);
  await bs.tim(page, o, "QA_NO_PROCESS_91744");
  await expect.poll(() => tenQuyTrinhOF(page)).toEqual([]);
  await bs.thongBaoRong(page);
  return { a, o };
}

test("OF-13 Không tìm thấy quy trình", async ({ page }) => {
  const { a } = await timRongOF(page);
  expect(await tenQuyTrinhOF(page)).not.toContain(a);
});

test("OF-14 Xóa tìm kiếm để khôi phục", async ({ page }) => {
  const { a, o } = await timRongOF(page);
  await bs.tim(page, o, "");
  await expect.poll(() => tenQuyTrinhOF(page)).toContain(a);
});

test("OF-15 Lọc theo stage", async ({ page }) => {
  await moQuyTrinhOF(page);
  const cot = [/^Stage$/i];
  const rows = await docDongOF(page, cot);
  const stages = [...new Set(rows.map(d => d.giaTri[0]).filter(Boolean))];
  expect(stages.map(bs.chuanHoa)).toContain("notice period");
  expect(stages.length).toBeGreaterThan(1);
  const panel = await bs.moLoc(page);
  await bs.moAccordion(panel, /^stage$/i);
  // Trên demo, bộ lọc Stage dùng Stage Type. Chọn Notice period rồi đối chiếu các dòng.
  const field = panel.locator('select[name="type"]');
  await bs.chonLoc(page, field, "Notice period");
  await bs.apDungLoc(page, panel);
  const content = (await bs.tabDau(page, "#Offboarding")).content;
  await bs.moTatCaStage(content);
  await expect.poll(async () => {
    const sau = await bs.giaTriBang(content, cot, true);
    return sau.length > 0 && sau.every(d => bs.chuanHoa(d[0]) === "notice period");
  }).toBe(true);
});

async function moFormQuyTrinhOF(page) {
  await moTrang(page, duongDanNghiViec);
  return bs.moForm(page, page, '[hx-get*="create-offboarding"]:not([hx-get*="instance_id"]):not([hx-get*="stage"])', 'input[name="title"]');
}

async function moFormStageOF(page) {
  await moTrang(page, duongDanNghiViec);
  const dot = await bs.tabDau(page, "#Offboarding");
  return bs.moForm(page, dot.content, '[hx-get*="create-offboarding-stage"]:not([hx-get*="instance_id"])', 'input[name="title"]');
}

async function moFormTaskOF(page) {
  await bs.moDanhSachPipeline(page, duongDanNghiViec);
  const dot = await bs.tabDau(page, "#Offboarding");
  for (const stage of await dot.content.locator(bs.selectorStage).all()) {
    const body = stage.locator(".oh-tabs__movable-body, .oh-accordion-meta__body");
    if (await body.count() && !(await body.isVisible())) {
      const head = await bs.hienThi(stage.locator(".oh-tabs__movable-header, .oh-accordion-meta__header"));
      if (head) await head.click();
    }
    const selector = '[hx-get*="offboarding-add-task"]:not([hx-get*="instance_id"])';
    if (await stage.locator(selector).count()) return bs.moForm(page, stage, selector, 'input[name="title"]');
  }
  bs.can(false, "nút tạo task trong stage");
}

test("OF-17 Thiếu tên quy trình", async ({ page }) => {
  await bs.tenRong(await moFormQuyTrinhOF(page));
});

test("OF-19 Thiếu tên giai đoạn", async ({ page }) => {
  await bs.tenRong(await moFormStageOF(page));
});

test("OF-23 Thiếu tên nhiệm vụ", async ({ page }) => {
  await bs.tenRong(await moFormTaskOF(page));
});
