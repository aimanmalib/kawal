// /plans (decision 0069): Kawal's plans as GET /v1/plans words them, and paying for one in QUSDC on chain. The
// connected wallet approves exactly the price to KawalPlans, then calls subscribe(planId, 1, account, price); the page
// waits for both receipts and shows the payment and the paid-until time from its Subscribed event. Until
// config/mainnet.json names KawalPlans the page says payments are not open and offers no button. A wallet whose paid plan
// is active gets an API key here (decision 0073, components/PlanKey).
import { useState } from 'react';
import limits from '../../../../config/limits.json';
import pricing from '../../../../config/pricing.json';
import { Icon } from '../components/Icon';
import { Outbound } from '../components/Link';
import { PlanKey } from '../components/PlanKey';
import { accountPlans, plansList, type ApiAccountPlans, type ApiPlan, type ApiPlans } from '../lib/api';
import { chain, explorerAddress, explorerTx } from '../lib/chain';
import { formatUnits, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { approveData, paidUntilFromReceipt, receiptOk, sendCall, subscribeData, waitReceipt } from '../lib/plans';
import { useFetch } from '../lib/useFetch';
import { useWallet } from '../lib/useWallet';
import { ensureChain } from '../lib/wallet';

type Step =
  | { kind: 'approving' }
  | { kind: 'approveSent'; approve: string }
  | { kind: 'subscribing'; approve: string }
  | { kind: 'subscribeSent'; approve: string; hash: string }
  | { kind: 'done'; approve: string; hash: string; until: number | null }
  | { kind: 'failed'; key: string; hash: string }
  | { kind: 'noReceipt'; hash: string }
  | { kind: 'error'; key: string };

type Live = Extract<ApiAccountPlans, { deployed: true }>;

const WAITING: Partial<Record<Step['kind'], string>> = {
  approving: 'web.plans.approving',
  approveSent: 'web.plans.approveSent',
  subscribing: 'web.plans.subscribing',
  subscribeSent: 'web.plans.subscribeSent',
};

/** Where one payment stands: what the wallet is asked now, then the outcome and the explorer links. */
function PayStep({ s, plan, price, symbol, when }: { s: Step; plan: ApiPlan; price: string; symbol: string; when: (sec: number) => string }) {
  const { t } = useT();
  const wait = WAITING[s.kind];
  const links: [string, string][] = [];
  if ('approve' in s) links.push(['web.plans.approval', s.approve]);
  if (s.kind === 'subscribeSent' || s.kind === 'done') links.push(['web.plans.payment', s.hash]);
  if (s.kind === 'failed' || s.kind === 'noReceipt') links.push(['web.swap.tx', s.hash]);
  return (
    <div className="plan-step" data-testid="plan-step">
      {wait && (
        <p className="note" role="status">
          {t(wait, { price, symbol })}
        </p>
      )}
      {s.kind === 'done' && (
        <p className="alert tone-ok" role="status" data-testid="plan-paid">
          {s.until === null ? t('web.plans.paidNoDate') : t('web.plans.paid', { plan: plan.name, date: when(s.until) })}
        </p>
      )}
      {s.kind === 'failed' && (
        <p className="alert tone-danger" role="alert">
          {t(s.key, { price, symbol })}
        </p>
      )}
      {s.kind === 'noReceipt' && (
        <p className="note" role="status">
          {t('web.plans.noReceipt')}
        </p>
      )}
      {s.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {t(s.key)}
        </p>
      )}
      {links.length > 0 && (
        <dl className="plan-tx">
          {links.map(([label, hash]) => (
            <div key={label}>
              <dt>{t(label)}</dt>
              <dd>
                <Outbound href={explorerTx(hash)} className="addr mono">
                  {shortAddress(hash)}
                </Outbound>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function PlansBody({ c }: { c: ApiPlans }) {
  const { t, locale } = useT();
  const wallet = useWallet();
  // The connected wallet's plans are read only once KawalPlans exists.
  const account = c.contract ? wallet.account : null;
  const [reads, setReads] = useState(0);
  const status = useFetch((lang) => (account ? accountPlans(account, lang) : Promise.resolve(null)), locale, `${account}|${reads}`);
  // While a new reading loads (after a payment or a language switch), the last one for the same wallet stays shown.
  const fresh = status.kind === 'done' && status.data?.deployed ? status.data : null;
  const [kept, setKept] = useState<Live | null>(null);
  if (fresh && fresh !== kept) setKept(fresh);
  const live = fresh ?? (kept && kept.account === account?.toLowerCase() ? kept : null);
  const [paying, setPaying] = useState<{ planId: number; step: Step } | null>(null);
  // paidUntil from receipts this page waited for: newer than the cached reading until the next one.
  const [paid, setPaid] = useState<Record<number, number>>({});

  const symbol = c.token.symbol;
  const units = (raw: string) => formatUnits(raw, c.token.decimals);
  const when = (sec: number) => new Date(sec * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const held = (planId: number) => {
    const row = live?.plans.find((p) => p.planId === planId);
    const mine = paid[planId];
    if (mine !== undefined && mine > (row?.paidUntil ?? 0)) return { until: mine, active: true };
    return row ? { until: row.paidUntil, active: row.active } : null;
  };
  /** Why a paid plan cannot be paid from this wallet now (the contract asks another price, or too little QUSDC). */
  const blocked = (plan: ApiPlan): string | null => {
    if (!live) return null;
    const price = units(plan.priceBaseUnits);
    const onChain = live.plans.find((p) => p.planId === plan.planId)?.price;
    if (onChain !== undefined && onChain !== plan.priceBaseUnits) return t('web.plans.priceDiffers', { chain: units(onChain), symbol, plan: plan.name, price });
    if (BigInt(live.balance) < BigInt(plan.priceBaseUnits)) return t('web.plans.short', { amount: units(live.balance), symbol, plan: plan.name, price });
    return null;
  };
  const busy = paying !== null && WAITING[paying.step.kind] !== undefined;
  const current = [...c.plans].reverse().find((p) => p.paid && held(p.planId)?.active) ?? c.plans[0];

  const pay = async (plan: ApiPlan) => {
    const p = wallet.provider;
    const contract = c.contract;
    if (!p || !account || !contract) return;
    const amount = BigInt(plan.priceBaseUnits);
    const blockMs = chain.blockTimeSeconds * 1000;
    const show = (step: Step) => setPaying({ planId: plan.planId, step });
    show({ kind: 'approving' });
    let approve: string;
    try {
      if (!(await ensureChain(p))) return show({ kind: 'error', key: 'web.swap.wrongChain' });
      approve = await sendCall(p, { from: account, to: c.token.address, data: approveData(contract, amount) });
    } catch {
      return show({ kind: 'error', key: 'web.swap.rejected' });
    }
    show({ kind: 'approveSent', approve });
    const approved = await waitReceipt(p, approve, limits.plans.waitBlocks, blockMs);
    if (!approved) return show({ kind: 'noReceipt', hash: approve });
    if (!receiptOk(approved)) return show({ kind: 'failed', key: 'web.plans.approveFailed', hash: approve });
    show({ kind: 'subscribing', approve });
    let hash: string;
    try {
      hash = await sendCall(p, { from: account, to: contract, data: subscribeData(plan.planId, 1n, account, amount) });
    } catch {
      return show({ kind: 'error', key: 'web.swap.rejected' });
    }
    show({ kind: 'subscribeSent', approve, hash });
    const receipt = await waitReceipt(p, hash, limits.plans.waitBlocks, blockMs);
    if (!receipt) return show({ kind: 'noReceipt', hash });
    if (!receiptOk(receipt)) return show({ kind: 'failed', key: 'web.plans.payFailed', hash });
    const until = paidUntilFromReceipt(receipt, contract, account, plan.planId);
    if (until !== null) setPaid((m) => ({ ...m, [plan.planId]: until }));
    show({ kind: 'done', approve, hash, until });
    // Read the wallet again once the API's cached reading has expired, for the balance after the payment.
    setTimeout(() => setReads((n) => n + 1), (limits.plans.cacheSeconds + 1) * 1000);
  };

  return (
    <>
      {!c.contract && (
        <p className="note" data-testid="plans-closed">
          {t('web.plans.closed')}
        </p>
      )}
      {c.contract && !wallet.account && (
        <div className="plans-connect">
          <p className="note">{t('web.plans.connect')}</p>
          <button type="button" className="btn btn-quiet" onClick={() => void wallet.start()} data-testid="plans-connect">
            <Icon name="wallet" size={16} />
            {t('web.wallet.connect')}
          </button>
        </div>
      )}
      {account && status.kind === 'error' && (
        <div className="plans-connect">
          <p className="alert tone-danger" role="alert">
            {t('web.plans.readError')}
          </p>
          <button type="button" className="btn btn-quiet" onClick={() => setReads((n) => n + 1)}>
            {t('web.plans.retry')}
          </button>
        </div>
      )}
      {live && current && (
        <section aria-labelledby="plans-wallet-h" data-testid="plans-account">
          <h2 id="plans-wallet-h" className="sec">
            {t('web.plans.walletTitle')}
          </h2>
          <dl className="docs-addr">
            <div>
              <dt>{t('web.plans.current')}</dt>
              <dd data-testid="plans-current">{current.name}</dd>
            </div>
            <div>
              <dt>{t('web.plans.balance', { symbol })}</dt>
              <dd className="mono">{units(live.balance)}</dd>
            </div>
          </dl>
        </section>
      )}
      {live && current?.paid && account && wallet.provider && (
        <PlanKey provider={wallet.provider} account={account} plan={current.name} times={current.limitsTimes} when={when} />
      )}
      <ul className="plans-grid" data-testid="plans-list">
        {c.plans.map((plan) => {
          const price = units(plan.priceBaseUnits);
          const h = plan.paid ? held(plan.planId) : null;
          const note = plan.paid ? blocked(plan) : null;
          const step = paying?.planId === plan.planId ? paying.step : null;
          return (
            <li key={plan.id} className="plan" data-testid="plan" data-plan={plan.id}>
              <h2>{plan.name}</h2>
              <p className="plan-price">
                {plan.paid ? (
                  <>
                    <strong className="mono">{t('web.plans.price', { price, symbol })}</strong>
                    <span className="muted">{t('web.plans.every', { days: c.period.days })}</span>
                  </>
                ) : (
                  <strong>{t('web.plans.noPayment')}</strong>
                )}
              </p>
              <p className="muted">{t('web.plans.forWho', { who: plan.for })}</p>
              <ul className="plan-adds">
                {plan.limitsTimes > 1 && <li>{t('web.plans.times', { n: plan.limitsTimes })}</li>}
                <li>{plan.adds}</li>
              </ul>
              {h && h.until > 0 && (
                <p className={'plan-state ' + (h.active ? 'tone-ok' : 'muted')} data-testid="plan-state" data-until={h.until}>
                  {h.active && <Icon name="ok" />}
                  <span>{t(h.active ? 'web.plans.until' : 'web.plans.ended', { date: when(h.until) })}</span>
                </p>
              )}
              {note && (
                <p className="muted small" data-testid="plan-note">
                  {note}
                </p>
              )}
              {plan.paid && live && (
                <button type="button" className="btn btn-accent btn-wide" disabled={busy || note !== null} onClick={() => void pay(plan)}>
                  {t('web.plans.pay', { price, symbol, plan: plan.name })}
                </button>
              )}
              {step && <PayStep s={step} plan={plan} price={price} symbol={symbol} when={when} />}
            </li>
          );
        })}
      </ul>
      <section aria-labelledby="plans-how-h">
        <h2 id="plans-how-h" className="sec">
          {t('web.plans.howTitle')}
        </h2>
        <ol className="docs-steps">
          <li>{t('web.plans.how.approve', { symbol })}</li>
          <li>{t('web.plans.how.subscribe', { symbol })}</li>
          <li>{t('web.plans.how.read')}</li>
        </ol>
        <dl className="docs-addr" data-testid="plans-facts">
          <div>
            <dt>{t('web.plans.contract')}</dt>
            <dd className="mono">
              {c.contract ? <Outbound href={explorerAddress(c.contract)}>{c.contract}</Outbound> : <span className="muted">{t('web.plans.notDeployed')}</span>}
            </dd>
          </div>
          <div>
            <dt>{t('web.plans.treasury')}</dt>
            <dd className="mono">
              <Outbound href={explorerAddress(c.treasury)}>{c.treasury}</Outbound>
            </dd>
          </div>
          <div>
            <dt>{t('web.plans.token')}</dt>
            <dd className="mono">
              <Outbound href={explorerAddress(c.token.address)}>{symbol + ' ' + c.token.address}</Outbound>
            </dd>
          </div>
          <div>
            <dt>{t('web.plans.period')}</dt>
            <dd>{t('web.plans.days', { days: c.period.days })}</dd>
          </div>
        </dl>
      </section>
      <p className="muted small">{t('web.plans.beta')}</p>
    </>
  );
}

export function Plans() {
  const { t, locale } = useT();
  const list = useFetch((lang) => plansList(lang), locale, 'plans');
  return (
    <div className="page plans">
      <h1>{t('web.plans.title')}</h1>
      <p className="lede">{t('web.plans.lede', { symbol: pricing.currency })}</p>
      {list.kind === 'loading' && (
        <p className="note" role="status">
          {t('web.plans.loading')}
        </p>
      )}
      {list.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {list.msg || t('web.common.offline')}
        </p>
      )}
      {list.kind === 'done' && <PlansBody c={list.data} />}
    </div>
  );
}
