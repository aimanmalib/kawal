import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk/index.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/pages.css';
import './styles/approvals.css';
import './styles/watch.css';
import './styles/lend.css';
import './styles/status.css';
import './styles/docs.css';
import { Layout } from './components/Layout';
import { Link } from './components/Link';
import { LocaleProvider, useT } from './lib/locale';
import { useLocation } from './lib/router';
import { WalletProvider } from './lib/useWallet';
import { Home } from './pages/Home';
import { Token } from './pages/Token';
import { Tokens } from './pages/Tokens';
import { Swap } from './pages/Swap';
import { Approvals } from './pages/Approvals';
import { Watch } from './pages/Watch';
import { Lend } from './pages/Lend';
import { Stats } from './pages/Stats';
import { Status } from './pages/Status';
import { Tx } from './pages/Tx';
import { Docs } from './pages/Docs';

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
  return (
    <Layout route={route}>
      {route.page === 'home' && <Home />}
      {route.page === 'tx' && <Tx key={search.toString()} search={search} />}
      {route.page === 'token' && <Token key={route.address} address={route.address} />}
      {route.page === 'tokens' && <Tokens />}
      {route.page === 'swap' && <Swap />}
      {route.page === 'approvals' && <Approvals key={route.owner ?? ''} owner={route.owner} />}
      {route.page === 'lend' && <Lend key={route.owner ?? ''} owner={route.owner} />}
      {route.page === 'watch' && <Watch />}
      {route.page === 'status' && <Status />}
      {route.page === 'stats' && <Stats />}
      {route.page === 'docs' && <Docs />}
      {route.page === 'notFound' && <NotFound />}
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
