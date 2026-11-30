// The message a wallet signs to get an API key (decision 0073): a Sign-In with Ethereum (EIP-4361) message for the
// site's own domain and chain, with the account, a nonce and an expiry. The server keeps nothing when it hands one out:
// the nonce carries an HMAC of the account, the statement, the random part and both times under a server secret, so only messages
// this server wrote are accepted. That they are used once is the key store's job (KeyStore.useNonce).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getAddress } from 'viem';
import { createSiweMessage, parseSiweMessage } from 'viem/siwe';

export interface ChallengeOptions {
  /** HMAC key; KAWAL_KEY_SECRET, or random bytes for this process. */
  secret: Buffer;
  /** The site's public origin (config/share.json), e.g. https://kawal.sasateguh.com. */
  origin: string;
  chainId: number;
  /** How long a message stays valid (limits.json keys.challengeSeconds, at most 600). */
  ttlSeconds: number;
  now: () => number;
}

export interface Challenge {
  account: string;
  message: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}

export type ChallengeCheck =
  | { ok: true; nonce: string; expiresAt: number }
  | { ok: false; error: 'bad_message' | 'wrong_account' | 'message_expired' };

const RANDOM_HEX = 16;
const TAG_HEX = 32;
const NONCE = new RegExp(`^[0-9a-f]{${RANDOM_HEX + TAG_HEX}}$`);

function tag(o: ChallengeOptions, account: string, statement: string, random: string, issuedAt: string, expiresAt: string): string {
  return createHmac('sha256', o.secret).update(`${account.toLowerCase()}\n${statement}\n${random}\n${issuedAt}\n${expiresAt}`).digest('hex').slice(0, TAG_HEX);
}

function message(o: ChallengeOptions, account: string, statement: string, nonce: string, issuedAt: Date, expiresAt: Date): string {
  const origin = new URL(o.origin);
  return createSiweMessage({
    domain: origin.host,
    address: getAddress(account),
    statement,
    uri: origin.origin,
    version: '1',
    chainId: o.chainId,
    nonce,
    issuedAt,
    expirationTime: expiresAt,
  });
}

/** A new message for `account` to sign, worded with `statement` (the caller's language). */
export function createChallenge(o: ChallengeOptions, account: string, statement: string): Challenge {
  const issued = new Date(o.now());
  const expires = new Date(issued.getTime() + o.ttlSeconds * 1000);
  const random = randomBytes(RANDOM_HEX / 2).toString('hex');
  const nonce = random + tag(o, account, statement, random, issued.toISOString(), expires.toISOString());
  return { account: account.toLowerCase(), message: message(o, account, statement, nonce, issued, expires), nonce, issuedAt: issued.toISOString(), expiresAt: expires.toISOString() };
}

/**
 * Whether `text` is a message this server wrote for `account`, with one of `statements`, and still fresh. The text
 * must be exactly what createChallenge returned: it is parsed, written again from its parts and compared.
 */
export function checkChallenge(o: ChallengeOptions, text: string, account: string, statements: readonly string[]): ChallengeCheck {
  const bad = { ok: false, error: 'bad_message' } as const;
  if (typeof text !== 'string' || text.length > 2000) return bad;
  const m = parseSiweMessage(text);
  const { address, nonce, issuedAt, expirationTime, statement } = m;
  if (!address || !nonce || !NONCE.test(nonce) || !issuedAt || !expirationTime || !statement || !statements.includes(statement)) return bad;
  if (Number.isNaN(issuedAt.getTime()) || Number.isNaN(expirationTime.getTime())) return bad;
  let again: string;
  try {
    again = message(o, address, statement, nonce, issuedAt, expirationTime);
  } catch {
    return bad;
  }
  if (again !== text) return bad;
  const want = Buffer.from(tag(o, address, statement, nonce.slice(0, RANDOM_HEX), issuedAt.toISOString(), expirationTime.toISOString()), 'hex');
  if (!timingSafeEqual(want, Buffer.from(nonce.slice(RANDOM_HEX), 'hex'))) return bad;
  if (expirationTime.getTime() - issuedAt.getTime() > o.ttlSeconds * 1000) return bad;
  if (address.toLowerCase() !== account.toLowerCase()) return { ok: false, error: 'wrong_account' };
  if (expirationTime.getTime() <= o.now()) return { ok: false, error: 'message_expired' };
  return { ok: true, nonce, expiresAt: expirationTime.getTime() };
}
