const { test: base, expect } = require("@playwright/test");

// Mỗi test mở một phiên riêng và đăng nhập trực tiếp trên Horilla.
const test = base.extend({
  page: async ({ page }, use) => {
    await page.goto("/login/");
    await page.locator('input[name="username"]').fill("admin");
    await page.locator('input[type="password"]').fill("admin");
    await page.locator('form').filter({ has: page.locator('input[type="password"]') })
      .locator('[type="submit"]').click();
    await expect(page).not.toHaveURL(/\/login\/?(?:[?#]|$)/);
    await use(page);
  }
});

module.exports = { test, expect };
