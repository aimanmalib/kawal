// Page frame: wordmark, the main places, language switch and wallet. No glass, no blur: a solid header.
// Below the menu breakpoint the places and the wallet fold into a menu under a button; the page behind it does not scroll
// while it is open (the lock sits on <html>, the one WebKit honours, and only applies below the breakpoint).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { locales } from '../lib/i18n';
import { useT } from '../lib/locale';
import { shortAddress } from '../lib/format';
import { useSwapConfig } from '../lib/useSwapConfig';
import { useWallet } from '../lib/useWallet';
import { isQieWallet } from '../lib/wallet';
import { chain } from '../lib/chain';
import { Icon } from './Icon';
import { Mark } from './Mark';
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
              {isQieWallet(x) && <span className="wallet-tag">{t('web.wallet.qie')}</span>}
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
          {w.status === 'none' && (
            <>
              {' '}
              <Outbound href={chain.qieWallet.url}>{t('web.wallet.get', { wallet: chain.qieWallet.name })}</Outbound>
            </>
          )}
        </p>
      )}
    </div>
  );
}

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  const { t, locale, setLocale } = useT();
  const here = (p: string) => (route.page === p ? 'page' : undefined);
  const swap = useSwapConfig(locale);
  // The menu is open on the page it was opened on; a new page (a new route object) closes it.
  const [openOn, setOpenOn] = useState<Route | null>(null);
  const menu = openOn === route;
  // A wallet choice or a wallet message is shown by the wallet button, which on a phone sits in the menu: open it then
  // (adjusting state while rendering, React's pattern for reacting to a changed value without an effect).
  const wallet = useWallet();
  const [walletSeen, setWalletSeen] = useState(wallet.status);
  if (wallet.status !== walletSeen) {
    setWalletSeen(wallet.status);
    if (['choosing', 'none', 'error'].includes(wallet.status)) setOpenOn(route);
  }
  const menuBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('menu-open', menu);
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpenOn(null);
      menuBtn.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      html.classList.remove('menu-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);
  return (
    <div className="frame">
      <a className="skip" href="#main">
        {t('web.nav.skip')}
      </a>
      <header className="hdr">
        <div className="hdr-row">
          <Link href="/" className="mark" aria-label={t('web.nav.home')}>
            <Mark size={24} />
            <span>Kawal</span>
          </Link>
          <div className="lang" role="group" aria-label={t('web.nav.language')}>
            {locales.map((l) => (
              <button key={l} type="button" lang={l} aria-pressed={l === locale} onClick={() => setLocale(l)} title={t('lang.' + l)}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            ref={menuBtn}
            type="button"
            className="btn btn-quiet menu-btn"
            aria-expanded={menu}
            aria-controls="site-menu"
            onClick={() => setOpenOn(menu ? null : route)}
          >
            <Icon name={menu ? 'close' : 'menu'} />
            <span>{t('web.nav.menu')}</span>
          </button>
          <div className="hdr-menu" id="site-menu" data-open={menu || undefined}>
            <nav className="nav" id="site-nav" aria-label={t('web.nav.label')}>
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
            <p className="nav-more">
              <Link href="/judge" aria-current={here('judge')}>
                {t('web.nav.judge')}
              </Link>
              <Link href="/docs" aria-current={here('docs')}>
                {t('web.nav.docs')}
              </Link>
              <Link href="/stats" aria-current={here('stats')}>
                {t('web.nav.stats')}
              </Link>
              <Link href="/status" aria-current={here('status')}>
                {t('web.nav.status')}
              </Link>
            </p>
            <WalletButton />
          </div>
        </div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        {children}
      </main>
      <footer className="ftr">
        <p className="ftr-brand">
          <Mark size={20} />
          <span>Kawal</span>
        </p>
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
          <Link href="/plans" aria-current={here('plans')}>
            {t('web.nav.plans')}
          </Link>
          <Outbound href={judge.docsBase + (judge.guide[locale as keyof typeof judge.guide] ?? judge.guide.en)}>{t('web.nav.guide')}</Outbound>
        </p>
        <p className="ftr-small">{t('web.footer.disclaimer')}</p>
      </footer>
    </div>
  );
}
