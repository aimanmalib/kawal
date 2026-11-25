// Serves every page with the same Content-Security-Policy the live API sends (config/limits.json web), because
// `vite preview` sends none. Returns the console errors and CSP violations seen, so a spec can require none:
// an inline style or script that the live site would refuse fails here too. Playwright's screenshots add a <style>
// of their own, which the policy also refuses; take them through `quietly` so those refusals are not counted.
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const limits = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config', 'limits.json'), 'utf8')) as {
  web: { contentSecurityPolicy: string };
};

export interface Csp {
  problems: string[];
  quietly: (work: () => Promise<unknown>) => Promise<void>;
}

export async function enforceCsp(page: Page): Promise<Csp> {
  const problems: string[] = [];
  let quiet = false;
  page.on('console', (m) => {
    if (m.type() === 'error' && !quiet) problems.push(`${m.text()} ${m.location().url}`.trim());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript(() => {
    // Runs in the page: reports each refusal on the console, where the listener above collects it.
    // eslint-disable-next-line no-console
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP refused ${e.violatedDirective}: ${e.blockedURI}`));
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    return route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': limits.web.contentSecurityPolicy } });
  });
  const quietly = async (work: () => Promise<unknown>) => {
    quiet = true;
    try {
      await work();
      // Console messages arrive in protocol order, so this round trip lands after any the screenshot raised.
      await page.evaluate(() => 0);
    } finally {
      quiet = false;
    }
  };
  return { problems, quietly };
}
