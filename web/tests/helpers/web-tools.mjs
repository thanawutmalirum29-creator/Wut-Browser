// The original launcher and its diagnostics are reachable through the public menu.
// Exercise that path before testing the launcher, including on an upgraded profile.
export async function webTools(page, english = false) {
  await page.locator('#room-ball').waitFor({state:'attached'});
  if (await page.isVisible('#qr-screen')) await page.click('#qr-back');
  if (await page.locator('body.app-layout').count()) {
    await page.click('#room-ball');
    await page.click('#room-panel [data-quick-action="Menu"]');
    await page.click('#app-menu [data-menu=tools]');
  }
  await page.locator('[data-nav=home]').waitFor();
  if (english && await page.getAttribute('html', 'lang') !== 'en') {
    await page.click('[data-nav=settings]');
    await page.selectOption('#language', 'en');
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    await page.click('[data-nav=home]');
  }
}
