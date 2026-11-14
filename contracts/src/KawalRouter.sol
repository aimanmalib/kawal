// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IDexFactory, IDexRouter, IPriceFeed} from "./interfaces/IKawalRouterDeps.sol";

/// @title KawalRouter
/// @notice Guarded swaps on QIEDEX. A swap is refused on-chain when the result is worse than the caller's preview:
///         measured transfer tax above a limit, a trial sell that fails, a price far below the oracle fair value,
///         or less than `minOut` arriving at `to`.
/// @dev No owner, no admin, no fees, no proxy. The contract holds no QIE, no tokens and no router approval after any
///      call. The token → feed map and the stable list are set once in the constructor and never change.
contract KawalRouter is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Guard {
        uint256 minOut; // absolute floor that MUST arrive at `to`
        uint16 maxTaxBps; // highest measured transfer tax allowed (buy and sell), 0..10000
        uint16 maxOracleDevBps; // largest shortfall against the oracle fair value; 10000 = check off
        uint16 probeBps; // 0 = no trial sell; 1..500 = share of the bought amount sold back to prove it can be sold
        uint32 maxOracleAge; // seconds; an older feed reverts (when the oracle check is on)
    }

    struct Result {
        uint256 delivered;
        uint16 buyTaxBps;
        uint16 sellTaxBps;
        uint16 oracleDevBps;
    }

    uint16 public constant BPS = 10_000;
    uint16 public constant MAX_PROBE_BPS = 500;
    /// @notice `maxOracleDevBps` value that turns the oracle check off.
    uint16 public constant ORACLE_OFF = 10_000;

    IDexRouter public immutable ROUTER;
    address public immutable FACTORY;
    address public immutable WQIE;

    /// @notice Price feed for a token (USD answer). Set in the constructor only.
    mapping(address token => address feed) public feedOf;
    /// @notice Tokens valued at exactly USD 1.00. Set in the constructor only.
    mapping(address token => bool) public isStable;

    event GuardedSwap(
        address indexed user,
        address indexed tokenIn,
        address indexed tokenOut,
        address to,
        uint256 amountIn,
        uint256 delivered,
        uint16 buyTaxBps,
        uint16 sellTaxBps,
        uint16 oracleDevBps,
        uint16 probeBps
    );

    error Expired();
    error BadPath();
    error TaxTooHigh(uint16 measured, uint16 max);
    error SellProbeFailed();
    error OracleDeviation(uint16 measured, uint16 max);
    error OracleStale(address feed, uint256 age);
    error NoOracle(address token);
    error MinOut(uint256 delivered, uint256 minOut);
    // Input errors beyond the PRD list (docs/decisions/0010-guarded-router.md).
    error ZeroAmount();
    error BadRecipient();
    error BadGuard();
    error UnexpectedSender();
    error NativeTransferFailed();
    error ZeroAddress();
    error LengthMismatch();

    constructor(
        address router,
        address factory,
        address wqie,
        address[] memory feedTokens,
        address[] memory feeds,
        address[] memory stables
    ) {
        if (router == address(0) || factory == address(0) || wqie == address(0)) {
            revert ZeroAddress();
        }
        if (feedTokens.length != feeds.length) revert LengthMismatch();
        ROUTER = IDexRouter(router);
        FACTORY = factory;
        WQIE = wqie;
        for (uint256 i; i < feeds.length; ++i) {
            if (feedTokens[i] == address(0) || feeds[i] == address(0)) revert ZeroAddress();
            feedOf[feedTokens[i]] = feeds[i];
        }
        for (uint256 i; i < stables.length; ++i) {
            if (stables[i] == address(0)) revert ZeroAddress();
            isStable[stables[i]] = true;
        }
    }

    /// @notice Only wrapped QIE and the DEX router send QIE here (unwrapping inside a swap).
    receive() external payable {
        if (msg.sender != WQIE && msg.sender != address(ROUTER)) revert UnexpectedSender();
    }

    /// @notice Buy tokens with QIE (`path[0]` = WQIE). Trial sell proceeds (QIE) go back to `msg.sender`.
    function buy(address[] calldata path, Guard calldata g, address to, uint256 deadline)
        external
        payable
        nonReentrant
        returns (Result memory r)
    {
        _checkCall(path, g, to, deadline, msg.value);
        if (path[0] != WQIE) revert BadPath();
        address tokenOut = path[path.length - 1];
        uint256 quote = _quoteLast(msg.value, path);

        uint256 before = _bal(tokenOut);
        ROUTER.swapExactETHForTokensSupportingFeeOnTransferTokens{value: msg.value}(0, path, address(this), deadline);
        uint256 received = _bal(tokenOut) - before;

        r.buyTaxBps = _checkTax(quote, received, g.maxTaxBps);
        if (g.probeBps > 0) r.sellTaxBps = _probe(tokenOut, received, path, g, true);
        r.oracleDevBps = _checkOracle(WQIE, msg.value, tokenOut, received, g);
        r.delivered = _payToken(tokenOut, to, g.minOut);
        _payNative(msg.sender);
        _emitSwap(WQIE, tokenOut, to, msg.value, r, g.probeBps);
    }

    /// @notice Sell `amountIn` of `path[0]` for QIE (`path[last]` = WQIE), delivered to `to`. `probeBps` is not used.
    function sell(uint256 amountIn, address[] calldata path, Guard calldata g, address to, uint256 deadline)
        external
        nonReentrant
        returns (Result memory r)
    {
        _checkCall(path, g, to, deadline, amountIn);
        if (path[path.length - 1] != WQIE) revert BadPath();
        address tokenIn = path[0];
        uint256 quote = _quoteLast(amountIn, path);
        uint256 pulled = _pull(tokenIn, amountIn);

        uint256 before = address(this).balance;
        IERC20(tokenIn).forceApprove(address(ROUTER), pulled);
        ROUTER.swapExactTokensForETHSupportingFeeOnTransferTokens(pulled, 0, path, address(this), deadline);
        IERC20(tokenIn).forceApprove(address(ROUTER), 0);
        uint256 received = address(this).balance - before;

        r.sellTaxBps = _checkTax(quote, received, g.maxTaxBps);
        r.oracleDevBps = _checkOracle(tokenIn, amountIn, WQIE, received, g);
        r.delivered = _payNativeTo(to, g.minOut);
        _refundToken(tokenIn);
        _emitSwap(tokenIn, WQIE, to, amountIn, r, 0);
    }

    /// @notice Swap `amountIn` of `path[0]` for `path[last]`. Trial sell proceeds (`path[0]`) go back to `msg.sender`.
    function swap(uint256 amountIn, address[] calldata path, Guard calldata g, address to, uint256 deadline)
        external
        nonReentrant
        returns (Result memory r)
    {
        _checkCall(path, g, to, deadline, amountIn);
        address tokenIn = path[0];
        address tokenOut = path[path.length - 1];
        uint256 quote = _quoteLast(amountIn, path);
        uint256 received = _swapTokens(tokenIn, tokenOut, _pull(tokenIn, amountIn), path, deadline);

        r.buyTaxBps = _checkTax(quote, received, g.maxTaxBps);
        if (g.probeBps > 0) r.sellTaxBps = _probe(tokenOut, received, path, g, false);
        r.oracleDevBps = _checkOracle(tokenIn, amountIn, tokenOut, received, g);
        r.delivered = _payToken(tokenOut, to, g.minOut);
        _refundToken(tokenIn);
        _emitSwap(tokenIn, tokenOut, to, amountIn, r, g.probeBps);
    }

    // ----- checks -----

    function _checkCall(address[] calldata path, Guard calldata g, address to, uint256 deadline, uint256 amount)
        private
        view
    {
        if (block.timestamp > deadline) revert Expired();
        if (amount == 0) revert ZeroAmount();
        if (to == address(0) || to == address(this)) revert BadRecipient();
        if (g.probeBps > MAX_PROBE_BPS || g.maxTaxBps > BPS || g.maxOracleDevBps > BPS) revert BadGuard();
        uint256 n = path.length;
        if (n < 2 || n > 3 || path[0] == path[n - 1]) revert BadPath();
        for (uint256 i; i + 1 < n; ++i) {
            address a = path[i];
            address b = path[i + 1];
            if (a == address(0) || b == address(0) || a == b) revert BadPath();
            if (IDexFactory(FACTORY).getPair(a, b) == address(0)) revert BadPath();
        }
    }

    function _checkTax(uint256 quote, uint256 got, uint16 max) private pure returns (uint16 tax) {
        tax = _shortfallBps(quote, got);
        if (tax > max) revert TaxTooHigh(tax, max);
    }

    /// @dev Shortfall of `amountOut` against the oracle fair value of `amountIn`. Stables count as USD 1.00.
    function _checkOracle(address tokenIn, uint256 amountIn, address tokenOut, uint256 amountOut, Guard calldata g)
        private
        view
        returns (uint16 dev)
    {
        if (g.maxOracleDevBps >= ORACLE_OFF) return 0;
        uint256 pIn = _price(tokenIn, g.maxOracleAge);
        uint256 pOut = _price(tokenOut, g.maxOracleAge);
        uint256 fair = Math.mulDiv(
            amountIn, pIn * 10 ** IERC20Metadata(tokenOut).decimals(), pOut * 10 ** IERC20Metadata(tokenIn).decimals()
        );
        dev = _shortfallBps(fair, amountOut);
        if (dev > g.maxOracleDevBps) revert OracleDeviation(dev, g.maxOracleDevBps);
    }

    /// @dev USD price scaled to 18 decimals.
    function _price(address token, uint32 maxAge) private view returns (uint256) {
        if (isStable[token]) return 1e18;
        address feed = feedOf[token];
        if (feed == address(0)) revert NoOracle(token);
        (, int256 answer,, uint256 updatedAt,) = IPriceFeed(feed).latestRoundData();
        if (answer <= 0) revert NoOracle(token);
        uint256 age = block.timestamp > updatedAt ? block.timestamp - updatedAt : 0;
        if (age > maxAge) revert OracleStale(feed, age);
        uint8 dec = IPriceFeed(feed).decimals();
        // forge-lint: disable-next-line(unsafe-typecast) answer > 0 was checked above
        uint256 p = uint256(answer);
        return dec <= 18 ? p * 10 ** (18 - dec) : p / 10 ** (dec - 18);
    }

    /// @dev Sell `probeBps` of the bought amount back along the reversed path; it must succeed.
    function _probe(address token, uint256 received, address[] calldata path, Guard calldata g, bool native)
        private
        returns (uint16 tax)
    {
        uint256 amount = (received * g.probeBps) / BPS;
        if (amount == 0) revert SellProbeFailed();
        address[] memory back = _reverse(path);
        uint256 expected = _probeQuote(amount, back);
        address home = back[back.length - 1];
        uint256 before = native ? address(this).balance : _bal(home);
        IERC20(token).forceApprove(address(ROUTER), amount);
        if (native) {
            try ROUTER.swapExactTokensForETHSupportingFeeOnTransferTokens(
                amount, 0, back, address(this), block.timestamp
            ) {}
            catch {
                revert SellProbeFailed();
            }
        } else {
            try ROUTER.swapExactTokensForTokensSupportingFeeOnTransferTokens(
                amount, 0, back, address(this), block.timestamp
            ) {}
            catch {
                revert SellProbeFailed();
            }
        }
        IERC20(token).forceApprove(address(ROUTER), 0);
        uint256 got = (native ? address(this).balance : _bal(home)) - before;
        tax = _checkTax(expected, got, g.maxTaxBps);
    }

    function _probeQuote(uint256 amount, address[] memory back) private view returns (uint256) {
        try ROUTER.getAmountsOut(amount, back) returns (uint256[] memory outs) {
            return outs[outs.length - 1];
        } catch {
            revert SellProbeFailed();
        }
    }

    // ----- moves -----

    function _swapTokens(address tokenIn, address tokenOut, uint256 amount, address[] calldata path, uint256 deadline)
        private
        returns (uint256 received)
    {
        uint256 before = _bal(tokenOut);
        IERC20(tokenIn).forceApprove(address(ROUTER), amount);
        ROUTER.swapExactTokensForTokensSupportingFeeOnTransferTokens(amount, 0, path, address(this), deadline);
        IERC20(tokenIn).forceApprove(address(ROUTER), 0);
        received = _bal(tokenOut) - before;
    }

    /// @dev Pull `amount` from the caller; returns what actually arrived (taxed tokens deliver less).
    function _pull(address token, uint256 amount) private returns (uint256) {
        uint256 before = _bal(token);
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        return _bal(token) - before;
    }

    /// @dev Send the whole token balance to `to`; `delivered` is what `to` actually gained.
    function _payToken(address token, address to, uint256 minOut) private returns (uint256 delivered) {
        uint256 before = IERC20(token).balanceOf(to);
        IERC20(token).safeTransfer(to, _bal(token));
        uint256 afterBal = IERC20(token).balanceOf(to);
        delivered = afterBal > before ? afterBal - before : 0;
        if (delivered < minOut) revert MinOut(delivered, minOut);
    }

    function _payNativeTo(address to, uint256 minOut) private returns (uint256 delivered) {
        uint256 before = to.balance;
        _payNative(to);
        delivered = to.balance > before ? to.balance - before : 0;
        if (delivered < minOut) revert MinOut(delivered, minOut);
    }

    function _payNative(address to) private {
        uint256 amount = address(this).balance;
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
    }

    /// @dev Any input token left (normally none) goes back to the caller so nothing stays in the contract.
    function _refundToken(address token) private {
        uint256 left = _bal(token);
        if (left > 0) IERC20(token).safeTransfer(msg.sender, left);
    }

    function _emitSwap(address tokenIn, address tokenOut, address to, uint256 amountIn, Result memory r, uint16 probe)
        private
    {
        emit GuardedSwap(
            msg.sender, tokenIn, tokenOut, to, amountIn, r.delivered, r.buyTaxBps, r.sellTaxBps, r.oracleDevBps, probe
        );
    }

    // ----- views -----

    function _quoteLast(uint256 amount, address[] calldata path) private view returns (uint256) {
        uint256[] memory outs = ROUTER.getAmountsOut(amount, path);
        return outs[outs.length - 1];
    }

    function _bal(address token) private view returns (uint256) {
        return IERC20(token).balanceOf(address(this));
    }

    function _reverse(address[] calldata path) private pure returns (address[] memory back) {
        uint256 n = path.length;
        back = new address[](n);
        for (uint256 i; i < n; ++i) {
            back[i] = path[n - 1 - i];
        }
    }

    /// @dev Rounded UP, so a measured tax or deviation is never understated against its limit.
    function _shortfallBps(uint256 expected, uint256 got) private pure returns (uint16) {
        if (expected == 0 || got >= expected) return 0;
        // forge-lint: disable-next-line(unsafe-typecast) the result is at most 10000
        return uint16(Math.mulDiv(expected - got, BPS, expected, Math.Rounding.Ceil));
    }
}
