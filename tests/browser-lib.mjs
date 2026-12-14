// Opens the installed Chrome for browser tests, and collects anything that goes wrong.
import { chromium } from "playwright-core";

export async function openBrowser({ width = 1280, height = 900, phone = false, ...options } = {}) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: phone ? { width: 375, height: 812 } : { width, height }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, ...options,
  });
  const problems = [];
  context.on("page", (page) => {
    page.on("console", (message) => { if (message.type() === "error") problems.push(`${page.url()}: ${message.text()}`); });
    page.on("pageerror", (error) => problems.push(`${page.url()}: ${error.message}`));
  });
  return { browser, context, problems };
}
