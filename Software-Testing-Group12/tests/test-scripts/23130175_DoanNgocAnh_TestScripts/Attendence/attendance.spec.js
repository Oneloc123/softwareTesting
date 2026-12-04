const { test, expect } = require("../Support/fixture");
const { moLocUI, dongLocUI } = require("../Support/helpers-ui");
const { moTrang, dongDuLieu, cotTheoTen, bangCoCot, kiemTraNgayISO, canDuLieu, kiemTraTieuDe, kiemTraDanhSach, taiLaiTrang, moBoLoc, dongBoLoc } = require("../Support/helpers");

async function docCotLichSu(page, tenCot) {
  await moTrang(page, "/attendance/view-my-attendance/");
  const bang = (await bangCoCot(page, /check-in/i)).first();
  const cot = await cotTheoTen(bang, tenCot);
  const ketQua = [];
  for (const dong of await dongDuLieu(bang).all()) {
    const cacO = dong.getByRole("cell");
    if (await cacO.count() > 1) ketQua.push((await cacO.nth(cot).innerText()).trim());
  }
  canDuLieu(ketQua.length, "lịch sử chấm công cá nhân");
  return ketQua;
}

test("AT-01 Phạm vi lịch sử cá nhân", async ({ page }) => {
  const danhSach = await docCotLichSu(page, /employee/i);
  // Lấy tên từ hồ sơ của phiên hiện tại để so với từng dòng lịch sử.
  const hoSo = page.getByRole("heading", { name: /^Adam Admin$/i });
  await expect(hoSo).toBeAttached();
  const tenAdmin = (await hoSo.innerText()).trim();
  for (const ten of danhSach) expect(ten).toBe(tenAdmin);
});

test("AT-02 Ngày chấm công hợp lệ", async ({ page }) => {
  for (const ngay of await docCotLichSu(page, /date/i)) kiemTraNgayISO(ngay);
});

test("AT-03 Thời lượng làm việc hợp lệ", async ({ page }) => {
  const thoiLuong = await docCotLichSu(page, /at work/i);
  const daTinh = thoiLuong.filter(giaTri => !["", "-", "None", "—"].includes(giaTri));
  canDuLieu(daTinh.length, "dòng đã tính thời lượng");
  for (const giaTri of daTinh) expect(giaTri).toMatch(/^\d+:[0-5]\d$/);
});

test("AT-13 Tuyến Daily Work Status", async ({ page }) => {
  await page.goto("/attendance/work-status/");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/attendance/monthly-summary/");
  // Kiểm tra chế độ theo ngày trên giao diện thay vì phụ thuộc query string.
  await expect(page.getByRole("heading", { name: "Monthly Attendance Summary", exact: true })).toBeVisible();
  const bang = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: /^1\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i }) });
  await expect(bang).toBeVisible();
  const cotNgay = bang.getByRole("columnheader", { name: /^\d{1,2}\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i });
  await expect.poll(() => cotNgay.count()).toBeGreaterThanOrEqual(28);
  expect(await cotNgay.count()).toBeLessThanOrEqual(31);
});

test("AT-14 Các ngày trong lịch liên tiếp", async ({ page }) => {
  await page.goto("/attendance/monthly-summary/?view=daily");
  const cotNgay = page.getByRole("columnheader", { name: /^\d{1,2}\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i });
  await expect(cotNgay.first()).toBeVisible();
  const cacNgay = (await cotNgay.allTextContents()).map(ten => Number.parseInt(ten.trim(), 10));
  expect(cacNgay.length).toBeGreaterThanOrEqual(28);
  expect(cacNgay.length).toBeLessThanOrEqual(31);
  // Cột đầu là ngày 1. Mỗi cột kế tiếp phải tăng đúng một ngày.
  cacNgay.forEach((ngay, viTri) => expect(ngay).toBe(viTri + 1));
});


// Kiểm tra giao diện bổ sung từ ZIP. Mã UI không trùng mã nghiệp vụ trong Excel.
const duongDanChamCong = {
  dashboard: "/attendance/dashboard/",
  caNhan: "/attendance/view-my-attendance/",
  tongHop: "/attendance/monthly-summary/"
};

test("UI-AT-01 Dashboard chấm công hiển thị", async ({ page }) => {
  await moTrang(page, duongDanChamCong.dashboard);
  await kiemTraTieuDe(page, /attendance|dashboard/i);
});

test("UI-AT-02 Danh sách và cột lịch sử chấm công", async ({ page }) => {
  await moTrang(page, duongDanChamCong.caNhan);
  await kiemTraDanhSach(page);
  const bang = (await bangCoCot(page, /check.in/i)).first();
  await expect(bang.getByRole("columnheader", { name: /date/i }).first()).toBeVisible();
  await expect(bang.getByRole("columnheader", { name: /check.in/i }).first()).toBeVisible();
  await expect(bang.getByRole("columnheader", { name: /check.out/i }).first()).toBeVisible();
});

test("UI-AT-03 Mở bộ lọc và kiểm tra trường lọc", async ({ page }) => {
  await moTrang(page, duongDanChamCong.caNhan);
  const { panel } = await moLocUI(page);
  const date = panel.locator('input[name="attendance_date"]');
  await expect(date).toBeVisible();
  await expect(date).toBeEditable();
  await expect(panel).toContainText(/min hour|validated|ot approved/i);
});

test("UI-AT-04 Đóng bộ lọc chấm công", async ({ page }) => {
  await moTrang(page, duongDanChamCong.caNhan);
  const loc = await moLocUI(page);
  await dongLocUI(page, loc);
});

test("UI-AT-05 Tải lại lịch sử chấm công", async ({ page }) => {
  await moTrang(page, duongDanChamCong.caNhan);
  await kiemTraDanhSach(page);
  await taiLaiTrang(page, duongDanChamCong.caNhan);
  await kiemTraDanhSach(page);
});

test("UI-AT-06 Monthly Summary hiển thị và tải lại được", async ({ page }) => {
  await moTrang(page, duongDanChamCong.tongHop);
  await kiemTraTieuDe(page, /^Monthly Attendance Summary$/i);
  await kiemTraDanhSach(page);
  await taiLaiTrang(page, duongDanChamCong.tongHop);
  await kiemTraTieuDe(page, /^Monthly Attendance Summary$/i);
  await kiemTraDanhSach(page);
});


// 9 ca bổ sung từ Excel 60TC (Admin, chỉ đọc dữ liệu).
const bs = require("../Support/helpers-bo-sung");
const cotNgayAT = /^date$|^attendance date$/i;
const cotNhanVienAT = /^employee( name)?$/i;

async function moLichSuAT(page) {
  await moTrang(page, duongDanChamCong.caNhan);
  await expect(page.getByRole("heading", { name: "My Attendances", exact: true })).toBeVisible();
  // Dùng cùng cách định vị bảng đã chạy được ở AT-01/02/03.
  return (await bangCoCot(page, /check.in/i)).first();
}

async function docDongAT(bang, cacCot) {
  const viTri = [];
  for (const c of cacCot) viTri.push(await cotTheoTen(bang, c));
  const ds = [];
  for (const dong of await dongDuLieu(bang).all()) {
    const cells = dong.getByRole("cell");
    if (await cells.count() <= Math.max(...viTri)) continue;
    const giaTri = [];
    for (const i of viTri) giaTri.push((await cells.nth(i).innerText()).trim());
    ds.push({ dong, giaTri });
  }
  return ds;
}

function ngayAT(v) {
  // Phiên cũ dùng DD/MM/YYYY (snapshot Admin), phiên mới có ISO.
  const iso = bs.ngayISO(v);
  if (iso) return iso;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return m ? m[3] + "-" + m[2] + "-" + m[1] : null;
}

test("AT-04 Đối chiếu giờ vào trong chi tiết", async ({ page }) => {
  const bang = await moLichSuAT(page);
  const ds = await docDongAT(bang, [/employee/i, /date/i, /check.in/i]);
  const mau = ds.find(d => d.giaTri.every(v => v && !["-", "None", "—"].includes(v)));
  bs.can(mau, "không có dòng đã check-in");
  const [ten, ngay, gio] = mau.giaTri;
  // Mở chi tiết từ control của chính dòng đã chọn, tránh nhấn chữ tên nếu
  // click handler của phiên bản Horilla đang gắn trên dòng hoặc icon chi tiết.
  const modal = await bs.moChiTiet(page, mau.dong,
    '[hx-get*="my-attendance-detail"], [title*="view" i], [aria-label*="view" i]');
  const detail = modal.locator("#detailViewContainer");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(ten);
  await expect(detail).toContainText(ngay);
  await expect(detail).toContainText(gio);
});

test("AT-06 Lọc đúng ca làm", async ({ page }) => {
  // Shift là trường của Attendances dành cho Admin, không phải My Attendances.
  await moTrang(page, "/attendance/attendance-view/");
  await expect(page.getByRole("heading", { name: /^Attendances$/i }).first()).toBeVisible();
  const bang = (await bangCoCot(page, /shift/i)).first();
  const ds = await docDongAT(bang, [/shift/i]);
  const ca = [...new Set(ds.map(d => d.giaTri[0]).filter(v => v && !["-", "None", "—"].includes(v)))];
  bs.can(ca.length > 0, "không có ca làm đối chứng trên Attendances");
  const panel = await bs.moLoc(page);
  const field = panel.locator('select[name="shift_id"]');
  await expect(field).toHaveCount(1);
  await bs.chonLoc(page, field, ca[0]);
  await bs.apDungLoc(page, panel);
  // Không chấp nhận bảng rỗng và không bỏ qua bản ghi khác ca.
  await expect.poll(async () => {
    const rows = await bs.giaTriBang(page, [/^shift$/i], true);
    return rows.length > 0 && rows.every(([v]) => bs.chuanHoa(v) === bs.chuanHoa(ca[0]));
  }).toBe(true);
});

async function ngayLichSu(page) {
  return (await bs.giaTriBang(page, [cotNgayAT])).map(d => ngayAT(d[0]));
}

async function locKhoangNgay(page, tu, den) {
  const panel = await bs.moLoc(page);
  await bs.moAccordion(panel, /^advanced$/i);
  const from = panel.getByLabel("Attendance From", { exact: true });
  const to = panel.getByLabel("Attendance Till", { exact: true });
  await expect(from).toBeEditable();
  await expect(to).toBeEditable();
  await from.fill(tu);
  await to.fill(den);
  await expect(from).toHaveValue(tu);
  await expect(to).toHaveValue(den);
  return { panel, from, to };
}

async function kiemTraLocNgay(page, ngay) {
  await expect.poll(async () => {
    const ds = await ngayLichSu(page);
    return ds.length > 0 && ds.every(v => v === ngay);
  }).toBe(true);
}

test("AT-08 Lọc đúng một ngày", async ({ page }) => {
  await moLichSuAT(page);
  const ds = (await ngayLichSu(page)).filter(Boolean);
  bs.can(ds.length > 0, "không có ngày chấm công đối chứng");
  const loc = await locKhoangNgay(page, ds[0], ds[0]);
  await bs.apDungLoc(page, loc.panel);
  await kiemTraLocNgay(page, ds[0]);
});

test("AT-09 Loại ngày ngoài khoảng", async ({ page }) => {
  await moLichSuAT(page);
  const ds = [...new Set((await ngayLichSu(page)).filter(Boolean))].sort();
  // Hai ngày khác nhau là đủ để chứng minh lọc loại ngày ngoài khoảng;
  // không cần bắt buộc hai ngày liên tiếp (nghỉ cuối tuần).
  bs.can(ds.length >= 2, "cần hai ngày khác nhau để đối chứng");
  const loc = await locKhoangNgay(page, ds[1], ds[1]);
  await bs.apDungLoc(page, loc.panel);
  await kiemTraLocNgay(page, ds[1]);
  expect(await ngayLichSu(page)).not.toContain(ds[0]);
});

test("AT-10 Khoảng ngày đảo ngược", async ({ page }) => {
  await moLichSuAT(page);
  const loc = await locKhoangNgay(page, "2026-11-02", "2026-11-01");
  const invalid = await loc.from.evaluate(e => !e.checkValidity()) || await loc.to.evaluate(e => !e.checkValidity());
  if (invalid) {
    expect(invalid).toBe(true);
    return;
  }
  const apply = loc.panel.getByRole("button", { name: /^Apply$/i });
  if (!(await apply.isEnabled())) {
    await expect(apply).toBeDisabled();
    return;
  }
  await bs.apDungLoc(page, loc.panel);
  // Có thể báo lỗi validation hoặc trả kết quả rỗng; không chấp nhận hàng cũ.
  const main = page.locator("#ohMainContent");
  const loi = main.getByText(/invalid date range|start date.*(?:before|after|greater)|from.*(?:before|after|greater).*to|end date.*(?:before|after)/i);
  const rong = main.getByText(/no (?:filtered |matching )?(?:records?|attendance records?|data|results?)(?: found| available)?(?: at the moment)?[.!]?$/i);
  await expect.poll(async () => (await bs.hienThi(loi)) !== null || ((await bs.hienThi(rong)) !== null && (await ngayLichSu(page)).length === 0)).toBe(true);
});

async function kiemTraThangAT(page, thang, soNgay) {
  await page.goto(duongDanChamCong.tongHop + "?view=daily");
  await expect(page.getByRole("heading", { name: "Monthly Attendance Summary", exact: true })).toBeVisible();
  const panel = await bs.moLoc(page);
  const tu = panel.locator("#ms-from-date");
  const den = panel.locator("#ms-to-date");
  await expect(tu).toBeEditable();
  await expect(den).toBeEditable();
  await tu.fill(thang + "-01");
  await den.fill(thang + "-" + soNgay);
  await expect(tu).toHaveValue(thang + "-01");
  await expect(den).toHaveValue(thang + "-" + soNgay);
  await bs.apDungLoc(page, panel);
  // Dựa vào accessible header và title ngày thật, không đọc textContent
  // kiểu "1Sun" (số ngày và thứ nằm trong các node khác nhau).
  const cot = page.getByRole("columnheader", { name: /^\d{1,2}\s+(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i });
  const [y, m] = thang.split("-").map(Number);
  const thu = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const kyVong = Array.from({ length: soNgay }, (_, i) => (i + 1) + " " + thu[new Date(Date.UTC(y, m-1, i+1)).getUTCDay()]);
  await expect(cot).toHaveCount(soNgay);
  for (let i = 0; i < soNgay; i++) {
    await expect(cot.nth(i)).toHaveAccessibleName(kyVong[i]);
  }
  // Nếu table v2 có title ngày, kiểm tra cả năm/tháng để không đọc nhầm lịch.
  const header = page.locator("th.dv-day").first();
  if (await header.count()) {
    const tenThang = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    await expect(header).toHaveAttribute("title", new RegExp("01 " + tenThang[m-1] + " " + y));
  }
}

test("AT-15 Ngày cuối tháng 30 ngày", async ({ page }) => {
  await kiemTraThangAT(page, "2026-11", 30);
});

test("AT-16 Ngày cuối tháng nhuận", async ({ page }) => {
  await kiemTraThangAT(page, "2024-02", 29);
});

test("AT-17 Ngày cuối tháng thường", async ({ page }) => {
  await kiemTraThangAT(page, "2025-02", 28);
});

test("AT-22 Tìm người đang có trong bảng", async ({ page }) => {
  // Day-wise có selector tên riêng, không lẫn badge ID vào từ khóa.
  await page.goto(duongDanChamCong.tongHop + "?view=daily");
  await expect(page.getByRole("heading", { name: "Monthly Attendance Summary", exact: true })).toBeVisible();
  const names = page.locator("#summary-table-container .dv-emp-name");
  await expect(names.first()).toBeVisible();
  const ten = (await names.first().innerText()).trim();
  expect(ten).not.toBe("");
  const o = page.locator("#ms-search-input");
  await expect(o).toBeEditable();
  await o.fill("QA_NO_EMPLOYEE_91744");
  await expect(names).toHaveCount(0);
  await expect(page.getByText(/no employees match the filters/i)).toBeVisible();
  await o.fill(ten);
  await expect(names.filter({ hasText: ten }).first()).toBeVisible();
  const sau = await names.allInnerTexts();
  expect(sau.map(bs.chuanHoa)).toContain(bs.chuanHoa(ten));
  for (const v of sau) expect(bs.tenKhop(v, ten)).toBe(true);
});
