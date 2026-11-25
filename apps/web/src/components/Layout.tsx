// Page frame: wordmark, the two main places, language switch and wallet. No glass, no blur: a solid header.
import { useEffect, type ReactNode } from 'react';
import { locales } from '../lib/i18n';
import { useT } from '../lib/locale';
import { shortAddress } from '../lib/format';
import { useSwapConfig } from '../lib/useSwapConfig';
import { useWallet } from '../lib/useWallet';
import { Icon } from './Icon';
import judge from '../../../../config/judge.json';
import { Link, Outbound } from './Link';
import type { Route } from '../lib/router';

function WalletButton() {
  const { t } = useT();
  const w = useWallet();
  const label =
    w.status === 'connected' && w.account
      ? shortAddress(w.account)
      : w.status === 'connecting'
        ? t('web.wallet.connecting')
        : w.status === 'wrongChain'
          ? t('web.wallet.wrongChain')
          : t('web.wallet.connect');
  return (
    <div className="wallet">
      <button type="button" className="btn btn-quiet wallet-btn" onClick={() => void w.start()} disabled={w.status === 'connecting'} data-testid="wallet">
        <Icon name="wallet" />
        <span className={w.account ? 'mono' : undefined}>{label}</span>
      </button>
      {w.status === 'choosing' && (
        <div className="wallet-pick" role="group" aria-label={t('web.wallet.choose')}>
          {w.wallets.map((x) => (
            <button key={x.uuid} type="button" className="btn btn-quiet" onClick={() => void w.choose(x)}>
              {x.icon && <img src={x.icon} alt="" width={18} height={18} />}
              <span>{x.name}</span>
            </button>
          ))}
          <button type="button" className="btn btn-text" onClick={w.cancel}>
            {t('web.common.cancel')}
          </button>
        </div>
      )}
      {(w.status === 'none' || w.status === 'error') && (
        <p className="wallet-note" role="status">
          {t(w.status === 'none' ? 'web.wallet.none' : 'web.wallet.error')}
        </p>
      )}
    </div>
  );
}

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  const { t, locale, setLocale } = useT();
  const here = (p: string) => (route.page === p ? 'page' : undefined);
  const swap = useSwapConfig(locale);
  // On a narrow screen the nav row scrolls; keep the current page's link in view (the row only, not the page),
  // again after a language switch changes the link widths, and once the Swap link appears (it waits for /v1/swap/config).
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.nav');
    const link = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (nav && link) nav.scrollLeft = Math.max(0, link.offsetLeft - nav.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2);
  }, [route.page, locale, swap.kind]);
  return (
    <div className="frame">
      <a className="skip" href="#main">
        {t('web.nav.skip')}
      </a>
      <header className="hdr">
        <div className="hdr-row">
          <Link href="/" className="mark" aria-label={t('web.nav.home')}>
            <Icon name="shield" size={22} />
            <span>Kawal</span>
          </Link>
          <nav className="nav" aria-label={t('web.nav.label')}>
            <Link href="/tx" aria-current={here('tx')}>
              {t('web.nav.preview')}
            </Link>
            <Link href="/tokens" aria-current={here('tokens') ?? here('token')}>
              {t('web.nav.tokens')}
            </Link>
            <Link href="/approvals" aria-current={here('approvals')}>
              {t('web.nav.approvals')}
            </Link>
            <Link href="/lend" aria-current={here('lend')}>
              {t('web.nav.lend')}
            </Link>
            <Link href="/watch" aria-current={here('watch')}>
              {t('web.nav.watch')}
            </Link>
            {swap.kind === 'open' && (
              <Link href="/swap" aria-current={here('swap')}>
                {t('web.nav.swap')}
              </Link>
            )}
          </nav>
          <div className="hdr-tools">
            <div className="lang" role="group" aria-label={t('web.nav.language')}>
              {locales.map((l) => (
                <button key={l} type="button" lang={l} aria-pressed={l === locale} onClick={() => setLocale(l)} title={t('lang.' + l)}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <WalletButton />
          </div>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="ftr">
        <p>{t('web.footer.what')}</p>
        <p className="ftr-links">
          <Link href="/status" aria-current={here('status')}>
            {t('web.nav.status')}
          </Link>
          <Link href="/stats" aria-current={here('stats')}>
            {t('web.nav.stats')}
          </Link>
          <Link href="/docs" aria-current={here('docs')}>
            {t('web.nav.docs')}
          </Link>
          <Link href="/judge" aria-current={here('judge')}>
            {t('web.nav.judge')}
          </Link>
          <Link href="/pitch" aria-current={here('pitch')}>
            {t('web.nav.pitch')}
          </Link>
          <Outbound href={judge.docsBase + (judge.guide[locale as keyof typeof judge.guide] ?? judge.guide.en)}>{t('web.nav.guide')}</Outbound>
        </p>
        <p className="ftr-small">{t('web.footer.disclaimer')}</p>
      </footer>
    </div>
  );
}
