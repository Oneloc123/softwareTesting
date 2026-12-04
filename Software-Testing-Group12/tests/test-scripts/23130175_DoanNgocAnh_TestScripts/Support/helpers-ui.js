const { expect } = require("@playwright/test");

// Snapshot Admin trong ALL-ERROR-CONTEXT.md: nút có tên "Filter Filter"
// vì ảnh Filter cũng góp vào accessible name. Không tìm exact "Filter".
async function moLocUI(page) {
  // ID và class drawer lấy từ snapshot Admin + template modern_filter.
  // Tên accessible của nút có thể là Filter, Filter Filter hoặc kèm badge.
  const main = page.locator("#ohMainContent");
  const nut = main.locator("#modernFilterTrigger:visible").first();
  const panel = main.locator("#modernFilterPanel").first();
  await expect(nut).toBeVisible();
  await expect(panel).toBeAttached();
  if (!(await panel.evaluate(el => el.classList.contains("oh-filter-panel--open")))) {
    await nut.click();
  }
  await expect(panel).toHaveClass(/(?:^|\s)oh-filter-panel--open(?:\s|$)/);
  const tieuDe = panel.getByRole("heading", { name: /^Filter\b/i }).first();
  await expect(tieuDe).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Apply( Filters?)?$/i }).first()).toBeEnabled();
  return { panel, tieuDe };
}

async function dongLocUI(page, loc) {
  const close = loc.panel.locator(".oh-filter-panel__close").first();
  await expect(close).toBeVisible();
  await close.click();
  // Drawer vẫn trong DOM sau khi đóng. Kiểm tra class, không dùng toBeHidden.
  await expect(loc.panel).not.toHaveClass(/(?:^|\s)oh-filter-panel--open(?:\s|$)/);
  await expect(page.locator("#ohMainContent #modernFilterTrigger:visible").first()).toBeVisible();
}

async function kiemTraTruongLocUI(panel) {
  const truong = panel.locator('input:visible:not([type=hidden]):not([type=submit]):not([type=button]), select:visible, textarea:visible, [role=combobox]:visible');
  await expect.poll(async () => {
    for (const o of await truong.all()) {
      if (await o.isEnabled()) return true;
    }
    return false;
  }, { message: "Bộ lọc phải có ít nhất một trường thao tác được" }).toBe(true);
}

async function kiemTraUngVienUI(page) {
  const main = page.locator("#ohMainContent");
  // Sort icon/font của Horilla có thể nằm trong accessible name của tiêu đề.
  // Giới hạn tìm kiếm trong th của bảng Candidate để bỏ qua biểu tượng và menu.
  const cot = main.locator("table thead th, .oh-sticky-table__th").filter({ hasText: /candidate/i });
  const rong = main.getByText(/^(no (?:filtered |matching )?(?:search results?|records?|candidates?|data|results?)(?: found| available)?(?: at the moment)?)[.!]?$/i);
  await expect.poll(async () => {
    for (const o of await cot.all()) if (await o.isVisible()) return true;
    for (const o of await rong.all()) if (await o.isVisible()) return true;
    return false;
  }, { message: "Candidate View phải có cột tên ứng viên hoặc thông báo danh sách rỗng" }).toBe(true);
  await expect(main).not.toContainText(/500 server error|traceback|application error|internal server error/i);
}

module.exports = { moLocUI, dongLocUI, kiemTraTruongLocUI, kiemTraUngVienUI };
