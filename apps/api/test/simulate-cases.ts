// Transactions previewed by the live suite and replayed offline from what it recorded.
import { encodeFunctionData, maxUint256 } from 'viem';
import { erc20Abi, v2RouterAbi } from '../src/engine/abi.js';
import type { Address } from 'viem';
import type { Mainnet } from '../src/config.js';

// Any address works; the project's public demo address holds no QIE, which the unfunded case relies on.
export const SENDER = '0x4ddb5933824e9B77aD213eAcCa9F717eDa3B0030' as const;
const DEADLINE = 2n ** 40n; // fixed so calldata (and therefore the recording) is stable

export function cases(m: Mainnet) {
  const path = [m.tokens.wqie!.address as Address, m.tokens.qusdc!.address as Address];
  const swap = (minOut: bigint) =>
    encodeFunctionData({ abi: v2RouterAbi, functionName: 'swapExactETHForTokens', args: [minOut, path, SENDER, DEADLINE] });
  return {
    swap: { from: SENDER, to: m.qiedex.router, data: swap(1n), value: '0xde0b6b3a7640000', assumeFunded: true },
    swapReverts: { from: SENDER, to: m.qiedex.router, data: swap(2n ** 200n), value: '0xde0b6b3a7640000', assumeFunded: true },
    approveUnlimited: {
      from: SENDER,
      to: m.tokens.qusdc!.address,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [m.qiedex.router as Address, maxUint256] }),
      assumeFunded: true,
    },
    unfunded: { from: SENDER, to: m.qiedex.router, data: swap(1n), value: '0xde0b6b3a7640000' },
  };
}
export type CaseName = keyof ReturnType<typeof cases>;
