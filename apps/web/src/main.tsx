import { lazy, StrictMode, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk/index.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/pages.css';
import './styles/swap.css';
import './styles/chain-read.css';
import './styles/home.css';
import './styles/home-story.css';
import './styles/approvals.css';
import './styles/watch.css';
import './styles/lend.css';
import './styles/status.css';
import './styles/docs.css';
import './styles/judge.css';
import './styles/pitch.css';
import './styles/plans.css';
import './styles/tap.css';
import { Layout } from './components/Layout';
import { Link } from './components/Link';
import { LocaleProvider, useT } from './lib/locale';
import { pageTitle } from './lib/pages';
import { useLocation } from './lib/router';
import { WalletProvider } from './lib/useWallet';
import { Home } from './pages/Home';
import { Token } from './pages/Token';
import { Tokens } from './pages/Tokens';
import { Tx } from './pages/Tx';

// The first screen (home, preview, token pages) ships in the main bundle; the other pages load when opened.
const Swap = lazy(() => import('./pages/Swap').then((m) => ({ default: m.Swap })));
const Approvals = lazy(() => import('./pages/Approvals').then((m) => ({ default: m.Approvals })));
const Watch = lazy(() => import('./pages/Watch').then((m) => ({ default: m.Watch })));
const Lend = lazy(() => import('./pages/Lend').then((m) => ({ default: m.Lend })));
const Stats = lazy(() => import('./pages/Stats').then((m) => ({ default: m.Stats })));
const Status = lazy(() => import('./pages/Status').then((m) => ({ default: m.Status })));
const Docs = lazy(() => import('./pages/Docs').then((m) => ({ default: m.Docs })));
const Judge = lazy(() => import('./pages/Judge').then((m) => ({ default: m.Judge })));
const TxRecord = lazy(() => import('./pages/TxRecord').then((m) => ({ default: m.TxRecord })));
const Pitch = lazy(() => import('./pages/Pitch').then((m) => ({ default: m.Pitch })));
const Plans = lazy(() => import('./pages/Plans').then((m) => ({ default: m.Plans })));

function Opening() {
  const { t } = useT();
  return (
    <div className="page">
      <p className="note" role="status">
        {t('web.common.loadingPage')}
      </p>
    </div>
  );
}

function NotFound() {
  const { t } = useT();
  return (
    <div className="page">
      <h1>{t('web.notFound.title')}</h1>
      <p className="lede">{t('web.notFound.body')}</p>
      <Link href="/" className="btn btn-quiet">
        {t('web.nav.home')}
      </Link>
    </div>
  );
}

function App() {
  const { route, search } = useLocation();
  const { t } = useT();
  useEffect(() => {
    document.title = pageTitle(route, t);
  }, [route, t]);
  return (
    <Layout route={route}>
      <Suspense fallback={<Opening />}>
        {route.page === 'home' && <Home />}
        {route.page === 'tx' && <Tx key={search.toString()} search={search} />}
        {route.page === 'txRecord' && <TxRecord key={route.hash} hash={route.hash} />}
        {route.page === 'token' && <Token key={route.address} address={route.address} />}
        {route.page === 'tokens' && <Tokens />}
        {route.page === 'swap' && <Swap />}
        {route.page === 'approvals' && <Approvals key={route.owner ?? ''} owner={route.owner} />}
        {route.page === 'lend' && <Lend key={route.owner ?? ''} owner={route.owner} />}
        {route.page === 'watch' && <Watch />}
        {route.page === 'status' && <Status />}
        {route.page === 'stats' && <Stats />}
        {route.page === 'docs' && <Docs />}
        {route.page === 'judge' && <Judge />}
        {route.page === 'pitch' && <Pitch />}
        {route.page === 'plans' && <Plans />}
        {route.page === 'notFound' && <NotFound />}
      </Suspense>
    </Layout>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <LocaleProvider>
        <WalletProvider>
          <App />
        </WalletProvider>
      </LocaleProvider>
    </StrictMode>,
  );
}
