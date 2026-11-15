// The part of KawalRouter's ABI the quote uses (contracts/src/KawalRouter.sol, PRD 4.3 A). A unit test checks
// it against the compiled contract so the two cannot drift.
import { parseAbi } from 'viem';

export const routerAbi = parseAbi([
  'struct Guard { uint256 minOut; uint16 maxTaxBps; uint16 maxOracleDevBps; uint16 probeBps; uint32 maxOracleAge; }',
  'struct Result { uint256 delivered; uint16 buyTaxBps; uint16 sellTaxBps; uint16 oracleDevBps; }',
  'function buy(address[] path, Guard g, address to, uint256 deadline) payable returns (Result)',
  'function feedOf(address token) view returns (address)',
  'function isStable(address token) view returns (bool)',
  'event GuardedSwap(address indexed user, address indexed tokenIn, address indexed tokenOut, address to, uint256 amountIn, uint256 delivered, uint16 buyTaxBps, uint16 sellTaxBps, uint16 oracleDevBps, uint16 probeBps)',
  'error Expired()',
  'error BadPath()',
  'error TaxTooHigh(uint16 measured, uint16 max)',
  'error SellProbeFailed()',
  'error OracleDeviation(uint16 measured, uint16 max)',
  'error OracleStale(address feed, uint256 age)',
  'error NoOracle(address token)',
  'error MinOut(uint256 delivered, uint256 minOut)',
  'error ZeroAmount()',
  'error BadRecipient()',
  'error BadGuard()',
  'error UnexpectedSender()',
  'error NativeTransferFailed()',
  'error ZeroAddress()',
  'error LengthMismatch()',
]);

export const dexQuoteAbi = parseAbi(['function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)']);
