const { test, expect } = require("../Support/fixture");
const { moLocUI, kiemTraTruongLocUI, kiemTraUngVienUI } = require("../Support/helpers-ui");
const { moTrang, dongDuLieu, cotTheoTen, bangCoCot, kiemTraTieuDe, kiemTraDanhSach, taiLaiTrang, moBoLoc } = require("../Support/helpers");

const tuKhoaKhongTonTai = "QA_NO_CANDIDATE_91744";

async function moDanhSach(page) {
  const oTim = await moUngVienON(page);
  const ds = await tenUngVienON(page);
  bs.can(ds.length, "cần một ứng viên làm dữ liệu đối chứng");
  return { ten: ds[0], oTim };
}

async function timDenKhiRong(page, danhSach) {
  await bs.tim(page, danhSach.oTim, tuKhoaKhongTonTai);
  await bs.thongBaoRong(page);
  await expect.poll(() => tenUngVienON(page)).toEqual([]);
}

test("ON-01 Tìm ứng viên không tồn tại", async ({ page }) => {
  await timDenKhiRong(page, await moDanhSach(page));
});

test("ON-02 Khôi phục danh sách ứng viên", async ({ page }) => {
  const ds = await moDanhSach(page);
  await timDenKhiRong(page, ds);
  await bs.tim(page, ds.oTim, "");
  await expect.poll(() => tenUngVienON(page)).toContain(ds.ten);
});

test("ON-03 Tìm ứng viên theo tên đầy đủ", async ({ page }) => {
  const ds = await moDanhSach(page);
  await timDenKhiRong(page, ds);
  await bs.tim(page, ds.oTim, ds.ten);
  await kiemTraTenON(page, ds.ten, ds.ten);
});

const duongDanOnboarding = {
  quyTrinh: process.env.ONBOARDING_VIEW_ROUTE || "/onboarding/onboarding-view/",
  ungVien: process.env.ONBOARDING_CANDIDATE_VIEW_ROUTE || "/onboarding/candidates-view/"
};

test("UI-ON-01 Hiển thị quy trình Onboarding", async ({ page }) => {
  await moTrang(page, duongDanOnboarding.quyTrinh);
  await kiemTraTieuDe(page, /onboarding/i);
  await kiemTraDanhSach(page);
});

test("UI-ON-02 Hiển thị danh sách và thông tin ứng viên", async ({ page }) => {
  await moTrang(page, duongDanOnboarding.ungVien);
  await kiemTraUngVienUI(page);
});

test("UI-ON-03 Mở bộ lọc ứng viên", async ({ page }) => {
  await moTrang(page, duongDanOnboarding.ungVien);
  const { panel } = await moLocUI(page);
  await kiemTraTruongLocUI(panel);
});

test("UI-ON-04 Tải lại hai trang Onboarding", async ({ page }) => {
  // Kiểm tra cả Candidate View và Onboarding View.
  for (const duongDan of [duongDanOnboarding.ungVien, duongDanOnboarding.quyTrinh]) {
    await moTrang(page, duongDan);
    if (duongDan === duongDanOnboarding.ungVien) await kiemTraUngVienUI(page);
    else await kiemTraDanhSach(page);
    await taiLaiTrang(page, duongDan);
    if (duongDan === duongDanOnboarding.ungVien) await kiemTraUngVienUI(page);
    else await kiemTraDanhSach(page);
  }
});


// 13 ca bổ sung từ Excel 60TC.
const bs = require("../Support/helpers-bo-sung");
const cotTenON = /^(candidate( name)?|name)$/i;
const cotDotON = /^recruitment$/i;

async function moUngVienON(page) {
  await moTrang(page, duongDanOnboarding.ungVien);
  await bs.doiDanhSach(page, cotTenON);
  return bs.oTimKiem(page);
}

async function tenUngVienON(page) {
  return (await bs.giaTriBang(page, [cotTenON])).map(d => d[0]).filter(Boolean);
}

async function kiemTraTenON(page, tuKhoa, tenDoiChung) {
  await expect.poll(async () => {
    const ds = await tenUngVienON(page);
    return ds.includes(tenDoiChung) && ds.every(v => bs.tenKhop(v, tuKhoa));
  }).toBe(true);
}

test("ON-04 Tìm hai ứng viên liên tiếp", async ({ page }) => {
  const o = await moUngVienON(page);
  const ds = await tenUngVienON(page);
  const a = ds[0];
  const b = ds.find(v => a && !bs.tenKhop(v, a) && !bs.tenKhop(a, v));
  bs.can(a && b, "hai tên không chứa nhau");
  await bs.tim(page, o, a);
  await kiemTraTenON(page, a, a);
  await bs.tim(page, o, b);
  await kiemTraTenON(page, b, b);
  expect(await tenUngVienON(page)).not.toContain(a);
});

test("ON-07 Tìm theo một phần tên", async ({ page }) => {
  const o = await moUngVienON(page);
  const ds = await tenUngVienON(page);
  const a = ds.find(v => v.length >= 5);
  bs.can(a, "tên ứng viên đủ dài");
  const tuKhoa = a.slice(0, Math.max(3, Math.floor(a.length / 2))).trim();
  await bs.tim(page, o, tuKhoaKhongTonTai);
  await expect.poll(async () => (await tenUngVienON(page)).length).toBe(0);
  await bs.tim(page, o, tuKhoa);
  await kiemTraTenON(page, tuKhoa, a);
});

async function haiDotON(page) {
  const ds = await bs.giaTriBang(page, [cotTenON, cotDotON]);
  const a = ds.find(d => d.every(Boolean));
  const b = a && ds.find(d => d.every(Boolean) && bs.chuanHoa(d[1]) !== bs.chuanHoa(a[1]) && !bs.tenKhop(d[0], a[0]) && !bs.tenKhop(a[0], d[0]));
  bs.can(a && b, "hai ứng viên có tên phân biệt thuộc hai đợt tuyển dụng");
  return { a, b };
}

async function locDotON(page, dot) {
  return bs.boLoc(page, 'select[name="recruitment_id"]', /candidate filter/i, dot);
}

async function kiemTraDotON(page, dot) {
  await expect.poll(async () => {
    const ds = await bs.giaTriBang(page, [cotTenON, cotDotON]);
    return ds.length > 0 && ds.every(d => bs.chuanHoa(d[1]) === bs.chuanHoa(dot));
  }).toBe(true);
}

test("ON-08 Hủy điều kiện lọc", async ({ page }) => {
  await moUngVienON(page);
  const { a, b } = await haiDotON(page);
  const truoc = await bs.giaTriBang(page, [cotTenON, cotDotON]);
  const loc = await locDotON(page, b[1]);
  await bs.huyLoc(page, loc.panel);
  const sau = await bs.giaTriBang(page, [cotTenON, cotDotON]);
  expect(sau).toEqual(truoc);
  expect(sau).toContainEqual(a);
});

test("ON-09 Lọc theo đợt tuyển dụng", async ({ page }) => {
  await moUngVienON(page);
  const ds = await bs.giaTriBang(page, [cotTenON, cotDotON]);
  const a = ds.find(d => d.every(Boolean));
  bs.can(a, "ứng viên có thông tin Recruitment");
  const loc = await locDotON(page, a[1]);
  await bs.apDungLoc(page, loc.panel);
  await kiemTraDotON(page, a[1]);
});

async function locVaTimON(page) {
  const o = await moUngVienON(page);
  const { a, b } = await haiDotON(page);
  const loc = await locDotON(page, b[1]);
  await bs.apDungLoc(page, loc.panel);
  await kiemTraDotON(page, b[1]);
  await bs.tim(page, o, a[0]);
  await expect.poll(async () => (await tenUngVienON(page)).length).toBe(0);
  await bs.thongBaoRong(page);
  return { a, o };
}

test("ON-10 Kết hợp lọc và tìm", async ({ page }) => {
  const { a } = await locVaTimON(page);
  expect(await tenUngVienON(page)).not.toContain(a[0]);
});

test("ON-11 Bỏ lọc sau kết quả rỗng", async ({ page }) => {
  const o = await moUngVienON(page);
  const { a, b } = await haiDotON(page);
  const loc = await locDotON(page, b[1]);
  await bs.apDungLoc(page, loc.panel);
  await kiemTraDotON(page, b[1]);
  await bs.tim(page, o, tuKhoaKhongTonTai);
  await bs.thongBaoRong(page);
  const panel = await bs.moLoc(page);
  // Clear all là thao tác thật của drawer; sau đó nhập lại tên A.
  const clear = panel.getByRole("button", { name: /^Clear all$/i });
  await expect(clear).toBeVisible();
  await bs.capNhat(page, () => clear.click());
  const apply = panel.getByRole("button", { name: /^Apply( Filters?)?$/i });
  if (await apply.isVisible() && await apply.evaluate(e => { const r=e.getBoundingClientRect(); return r.x < innerWidth && r.right > 0; })) await bs.apDungLoc(page, panel);
  await bs.tim(page, o, a[0]);
  await kiemTraTenON(page, a[0], a[0]);
});

test("ON-13 Đối chiếu ứng viên với pipeline", async ({ page }) => {
  await moUngVienON(page);
  // Candidate View hiển thị tên và đợt tuyển dụng. Tìm ứng viên trong các stage của chính đợt đó.
  const [[ten, dot]] = await bs.giaTriBang(page, [cotTenON, cotDotON]);
  await bs.moDanhSachPipeline(page, duongDanOnboarding.quyTrinh);
  const content = await bs.tabTheoTen(page, "#tab_", dot);
  await bs.moTatCaStage(content);
  await expect(content.locator("tbody").getByText(ten, { exact: true })).toBeVisible();
});

async function cacStageON(page) {
  await bs.moDanhSachPipeline(page, duongDanOnboarding.quyTrinh);
  await expect.poll(() => new URL(page.url()).pathname).toBe(duongDanOnboarding.quyTrinh);
  const ds = [];
  // Quét mọi đợt tuyển dụng thay vì chỉ lấy tab đầu tiên.
  for (const info of await bs.docTab(page)) {
    const content = await bs.moTab(page, info);
    const dot = { ten: info.ten, content };
    const stages = content.locator(bs.selectorStage);
    for (const stage of await stages.all()) {
      const dem = stage.locator(".stage-count-badge, .stage_count").first();
      if (!(await dem.count())) continue;
      const n = Number((await dem.innerText()).trim());
      if (Number.isInteger(n) && n >= 0) ds.push({ stage, dem, n, dot, info });
    }
  }
  return ds;
}

async function moStageON(stage) {
  return bs.moStage(stage);
}

test("ON-15 Số lượng ứng viên trong stage", async ({ page }) => {
  const ds = await cacStageON(page);
  const mau = ds.find(s => s.n > 0);
  bs.can(mau, "stage có bộ đếm và ứng viên");
  await bs.moTab(page, mau.info);
  const body = await moStageON(mau.stage);
  const rows = body.locator("tbody tr[data-instance-id], .candidate-container .oh-sticky-table__tr");
  await expect(rows.first()).toBeVisible();
  // Đếm bản ghi thật; nếu nhiều trang, dùng Next của chính bảng stage.
  const ids = new Set();
  let tong = 0;
  for (let i = 0; i < 100; i++) {
    const batch = await rows.all();
    let moi = 0;
    for (const row of batch) {
      const id = (await row.getAttribute("data-instance-id")) || (await row.innerText()).trim();
      if (!ids.has(id)) { ids.add(id); moi++; }
    }
    expect(moi, "Trang kế tiếp phải có bản ghi mới").toBeGreaterThan(0);
    tong += moi;
    if (tong >= mau.n) break;
    const next = body.getByRole("button", { name: /^(next|next page)$/i }).or(body.getByRole("link", { name: /^(next|next page)$/i })).first();
    if (!(await next.isVisible()) || !(await next.isEnabled())) break;
    const cu = await rows.first().innerText();
    await bs.capNhat(page, () => next.click());
    await expect(rows.first()).not.toHaveText(cu);
  }
  expect(tong).toBe(mau.n);
});

test("ON-16 Stage chưa có ứng viên", async ({ page }) => {
  const ds = await cacStageON(page);
  const co = ds.find(s => s.n > 0 && ds.some(r => r.n === 0 && r.info.target === s.info.target));
  const rong = co && ds.find(r => r.n === 0 && r.info.target === co.info.target);
  bs.can(co && rong, "stage có dữ liệu và stage rỗng trong cùng đợt");
  await bs.moTab(page, co.info);
  const b1 = await moStageON(co.stage);
  await expect(b1.locator("tbody tr[data-instance-id], .candidate-container .oh-sticky-table__tr").first()).toBeVisible();
  const b2 = await moStageON(rong.stage);
  await expect(rong.dem).toHaveText("0");
  await expect(b2.locator("tbody tr[data-instance-id], .candidate-container .oh-sticky-table__tr")).toHaveCount(0);
});

async function formStageON(page) {
  await bs.moDanhSachPipeline(page, duongDanOnboarding.quyTrinh);
  await expect.poll(() => new URL(page.url()).pathname).toBe(duongDanOnboarding.quyTrinh);
  const dot = await bs.tabDau(page, "#tab_");
  const form = await bs.moForm(page, dot.content, '[hx-get*="stage-creation"], [hx-get*="stage-form"]', 'input[name="stage_title"]');
  return { ...form, dot };
}

async function formTaskON(page) {
  const ds = await cacStageON(page);
  for (const s of ds) {
    await bs.moTab(page, s.info);
    await moStageON(s.stage);
    const nut = await s.stage.locator('[hx-get*="task-creation"], [hx-get*="task-form"]').count();
    if (!nut) continue;
     const stageName = await s.stage.locator(".oh-tabs__movable-title, .oh-accordion-meta__title").first().evaluate(el => Array.from(el.childNodes).filter(n => n.nodeType===3).map(n=>n.textContent).join(" ").trim());
    const form = await bs.moForm(page, s.stage, '[hx-get*="task-creation"], [hx-get*="task-form"]', 'input[name="task_title"]');
    return { ...form, dot: s.dot, stageName };
  }
  bs.can(false, "form tạo Task trong stage");
}

test("ON-21 Thiếu tên stage", async ({ page }) => {
  await bs.tenRong(await formStageON(page));
});

test("ON-22 Hủy stage trong đúng đợt", async ({ page }) => {
  const form = await formStageON(page);
  const ten = "QA_STAGE_ON_" + Date.now();
  await form.field.fill(ten);
  await expect(form.field).toHaveValue(ten);
  await bs.dongForm(form.modal);
  await taiLaiTrang(page, duongDanOnboarding.quyTrinh);
  const dot = await bs.tabTheoTen(page, "#tab_", form.dot.ten);
  await expect(dot.getByText(ten, { exact: true })).toHaveCount(0);
});

test("ON-28 Thiếu tên nhiệm vụ", async ({ page }) => {
  await bs.tenRong(await formTaskON(page));
});

test("ON-29 Hủy nhiệm vụ mới", async ({ page }) => {
  const form = await formTaskON(page);
  const ten = "QA_TASK_ON_" + Date.now();
  await form.field.fill(ten);
  await expect(form.field).toHaveValue(ten);
  await bs.dongForm(form.modal);
  await taiLaiTrang(page, duongDanOnboarding.quyTrinh);
  const dot = await bs.tabTheoTen(page, "#tab_", form.dot.ten);
  const stage = dot.locator(bs.selectorStage).filter({ has: page.locator(".oh-tabs__movable-title, .oh-accordion-meta__title").filter({ hasText: form.stageName }) }).first();
  await expect(stage).toBeVisible();
  await moStageON(stage);
  await expect(stage.getByText(ten, { exact: true })).toHaveCount(0);
});
