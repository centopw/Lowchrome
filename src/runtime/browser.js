import { chromium, errors } from 'playwright-core';

const LOAD_TIMEOUT = 15_000;
const IDLE_TIMEOUT = 1_500;

export async function launchBrowser() {
  try {
    return await chromium.launch({ channel: 'chrome', timeout: LOAD_TIMEOUT });
  } catch (chromeError) {
    try {
      return await chromium.launch({ timeout: LOAD_TIMEOUT });
    } catch (chromiumError) {
      throw new Error('Could not launch a browser. Install Google Chrome or run npx playwright-core install chromium.', {
        cause: new AggregateError([chromeError, chromiumError]),
      });
    }
  }
}

export async function withPage(browser, url, { width, height }, read) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: width < 768,
    reducedMotion: 'reduce',
  });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const styles = new CSSStyleSheet();
      styles.replaceSync(`
        *, *::before, *::after {
          animation: none !important;
          transition: none !important;
          scroll-behavior: auto !important;
        }
      `);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, styles];
    });
    let status;
    const recordStatus = response => {
      const request = response.request();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) status = response.status();
    };
    page.on('response', recordStatus);
    try {
      const response = await page.goto(url, { waitUntil: 'load', timeout: LOAD_TIMEOUT });
      status = response?.status() ?? status;
    } catch (error) {
      // Chrome may abort an HTTP error document with an empty body before goto returns.
      if (status >= 400) throw new Error(`HTTP ${status}`, { cause: error });
      throw error;
    } finally {
      page.off('response', recordStatus);
    }
    if (status >= 400) throw new Error(`HTTP ${status}`);
    try {
      await page.waitForLoadState('networkidle', { timeout: IDLE_TIMEOUT });
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
    }
    await page.waitForFunction(() => document.fonts.status === 'loaded', null, { timeout: LOAD_TIMEOUT });
    return await read(page);
  } catch (error) {
    throw new Error(`Could not read ${url}: ${error.message.split('\n')[0]}`, { cause: error });
  } finally {
    await context.close();
  }
}
