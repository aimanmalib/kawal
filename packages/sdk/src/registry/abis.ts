// Hand-written ABI fragments for the QIE contracts Kawal reads, typed through viem's parseAbi.
// QIEDEX is a Uniswap V2 fork; QIE Oracle feeds use the Chainlink aggregator interface; QIELend
// follows Compound v2. Only the functions an integrator needs to read state or quote are listed.
import { parseAbi } from 'viem';

export { erc20Abi } from 'viem';

export const qiedexRouterAbi = parseAbi([
  'function factory() view returns (address)',
  'function WETH() view returns (address)',
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function getAmountsIn(uint256 amountOut, address[] path) view returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
]);

export const qiedexFactoryAbi = parseAbi([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
  'function allPairs(uint256 index) view returns (address pair)',
  'function allPairsLength() view returns (uint256)',
]);

export const qiedexPairAbi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);

export const oracleFeedAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function description() view returns (string)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

export const lendMarketAbi = parseAbi([
  'function underlying() view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function exchangeRateStored() view returns (uint256)',
  'function borrowBalanceStored(address account) view returns (uint256)',
  'function getAccountSnapshot(address account) view returns (uint256 errorCode, uint256 cTokenBalance, uint256 borrowBalance, uint256 exchangeRate)',
]);

export const lendComptrollerAbi = parseAbi([
  'function getAssetsIn(address account) view returns (address[])',
  'function getAccountLiquidity(address account) view returns (uint256 errorCode, uint256 liquidity, uint256 shortfall)',
  'function markets(address market) view returns (bool isListed, uint256 collateralFactorMantissa, bool isComped)',
  'function oracle() view returns (address)',
]);
