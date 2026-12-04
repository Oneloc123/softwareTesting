const { expect, test } = require("@playwright/test");

async function moTrang(page, duongDan) {
  await page.goto(duongDan);
  // Phiên Admin hết hạn sẽ dẫn tới trang đăng nhập. Báo ngay tại bước này.
  await expect.poll(() => new URL(page.url()).pathname).toBe(duongDan);
}

function dongDuLieu(bang) {
  // Ô tiêu đề cũng nằm trong một hàng. Chỉ lấy hàng có ô dữ liệu.
  return bang.getByRole("row").filter({ has: bang.page().getByRole("cell") });
}

async function cotTheoTen(bang, tenCot) {
  // Người dùng có thể đổi thứ tự cột. Tra vị trí bằng tiêu đề đang hiển thị.
  const tieuDe = await bang.getByRole("columnheader").allTextContents();
  const viTri = tieuDe.findIndex(ten => tenCot.test(ten.replace(/[\uE000-\uF8FF]/g, "").trim()));
  expect(viTri, "Không tìm thấy cột " + tenCot).toBeGreaterThanOrEqual(0);
  return viTri;
}

async function bangCoCot(page, tenCot) {
  const bang = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: tenCot }) });
  await expect(bang.first()).toBeVisible();
  return bang;
}

function kiemTraNgayISO(giaTri) {
  expect(giaTri).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const ngay = new Date(giaTri + "T00:00:00Z");
  expect(Number.isNaN(ngay.getTime()), "Ngày không hợp lệ: " + giaTri).toBe(false);
  expect(ngay.toISOString().slice(0, 10)).toBe(giaTri);
}

function canDuLieu(soLuong, moTa) {
  test.skip(soLuong === 0, "Thiếu dữ liệu tiên quyết: " + moTa);
}


// Các hàm dùng chung cho nhóm kiểm thử giao diện (UI).

async function kiemTraKhongLoi(page) {
  await expect(page.locator("body")).not.toContainText(/500 server error|traceback|application error|internal server error/i);
}

async function kiemTraTieuDe(page, ten) {
  // Chỉ tìm heading, không lấy chữ trùng trong menu điều hướng.
  const tieuDe = page.getByRole("heading", { name: ten });
  await expect(tieuDe.first()).toBeVisible();
  await kiemTraKhongLoi(page);
}

async function kiemTraDanhSach(page) {
  // Chấp nhận bảng, pipeline có dữ liệu hoặc thông báo rỗng; không lấy nút Filter làm bằng chứng.
  const danhSach = page.locator("table:visible, [role=table]:visible, [role=grid]:visible, .oh-sticky-table:visible, [class*=kanban]:visible, [class*=pipeline]:visible, [class*=card-container]:visible");
  const thongBaoRong = page.getByText(/^(no (?:matching )?(?:data|records?|results?|employees?|candidates?|attendance records?|offboarding processes?) (?:found|available)|no (?:data|records?|results?|employees?|candidates?)|không có dữ liệu)[.!]?$/i);
  await expect.poll(async () => {
    if (await danhSach.count() > 0) return true;
    for (const thongBao of await thongBaoRong.all()) {
      if (await thongBao.isVisible()) return true;
    }
    return false;
  }, { message: "Cần bảng, danh sách hoặc thông báo không có dữ liệu" }).toBe(true);
  await kiemTraKhongLoi(page);
}

async function taiLaiTrang(page, duongDan) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect.poll(() => new URL(page.url()).pathname).toBe(duongDan);
  await kiemTraKhongLoi(page);
}

async function moBoLoc(page) {
  // Drawer Horilla có thể vẫn nằm trong DOM khi đóng; kiểm tra class mở thật.
  const bangLoc = page.locator(".oh-filter-panel--open");
  if (await bangLoc.count() === 0) {
    await page.getByRole("button", { name: "Filter", exact: true }).click();
  }
  await expect(bangLoc).toHaveCount(1);
  await expect(bangLoc).toBeVisible();
  return bangLoc;
}

async function dongBoLoc(page, bangLoc) {
  await bangLoc.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".oh-filter-panel--open")).toHaveCount(0);
}

async function timOChucNang(page, ten) {
  // Chỉ dùng nút hoặc liên kết có tên chính xác; không bấm nhầm chữ trong nội dung.
  const cacNut = page.getByRole("button", { name: ten, exact: true }).or(page.getByRole("link", { name: ten, exact: true }));
  for (const nut of await cacNut.all()) {
    if (await nut.isVisible()) return nut;
  }
  return null;
}

module.exports = { moTrang, dongDuLieu, cotTheoTen, bangCoCot, kiemTraNgayISO, canDuLieu, kiemTraKhongLoi, kiemTraTieuDe, kiemTraDanhSach, taiLaiTrang, moBoLoc, dongBoLoc, timOChucNang };
