// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title KawalPlans
/// @notice Takes payment for Kawal's paid API plans in QUSDC on chain. `subscribe` moves the payment from the payer
///         straight to the treasury and extends the account's paid-until time for that plan; the `Subscribed` event is
///         what unlocks the plan. Plan ids are indexes into the price list; a plan priced 0 (plan 0, the free plan)
///         cannot be bought. Anyone may pay for any account, so a plan can be a gift.
/// @dev No owner, no admin, no proxy, no setter, no fee of its own. The token, the treasury, the period length and
///      the price list are set in the constructor and nothing changes them afterwards. The contract never holds
///      tokens: each payment is one `transferFrom` from the payer to the treasury, and the treasury must gain exactly
///      the amount due, so a fee-on-transfer token (or any token that delivers a different amount) is refused.
///      State is written before the token call, and a payment that re-enters through the token reaches the treasury
///      during the outer call, so the outer exact-amount check fails and the whole call reverts.
contract KawalPlans {
    using SafeERC20 for IERC20;

    /// @notice Most periods one call can buy (twelve 30-day periods on mainnet).
    uint256 public constant MAX_PERIODS = 12;

    /// @notice Payment token (QUSDC on QIE mainnet, 6 decimals).
    IERC20 public immutable TOKEN;
    /// @notice Receives every payment directly from the payer.
    address public immutable TREASURY;
    /// @notice Length of one paid period in seconds (30 days on mainnet).
    uint64 public immutable PERIOD;

    /// @dev Price of one period of each plan in token units; the plan id is the index. Written in the constructor only.
    uint256[] private _prices;

    /// @notice First second at which `account` no longer has `planId` paid; 0 when it was never paid.
    mapping(address account => mapping(uint256 planId => uint256 until)) public paidUntil;

    event Subscribed(
        address indexed account,
        address indexed payer,
        uint256 indexed planId,
        uint256 periods,
        uint256 amount,
        uint256 paidUntil
    );

    error ZeroAddress();
    error ZeroPeriod();
    error ZeroAccount();
    error UnknownPlan(uint256 planId);
    error FreePlan(uint256 planId);
    error BadPeriods(uint256 periods);
    error AboveMax(uint256 amount, uint256 maxAmount);
    /// @dev The treasury gained `received` instead of `amount` (a fee-on-transfer or rebasing token, or a re-entry).
    error ShortTransfer(uint256 received, uint256 amount);

    constructor(IERC20 token, address treasury, uint64 periodSeconds, uint256[] memory prices) {
        if (address(token) == address(0) || treasury == address(0)) revert ZeroAddress();
        if (periodSeconds == 0) revert ZeroPeriod();
        TOKEN = token;
        TREASURY = treasury;
        PERIOD = periodSeconds;
        _prices = prices;
    }

    /// @notice Pay for `periods` periods (1 to MAX_PERIODS) of plan `planId` for `account`. The caller pays
    ///         `price(planId) * periods` and must have approved this contract for at least that much. A plan that is
    ///         still active is extended from its current end; an expired or new one starts now.
    /// @param maxAmount Most the caller agrees to pay; the call reverts when the amount due is higher.
    /// @return until The account's new paid-until time for the plan.
    function subscribe(uint256 planId, uint256 periods, address account, uint256 maxAmount)
        external
        returns (uint256 until)
    {
        if (account == address(0)) revert ZeroAccount();
        if (periods == 0 || periods > MAX_PERIODS) revert BadPeriods(periods);
        uint256 unit = price(planId);
        if (unit == 0) revert FreePlan(planId);
        uint256 amount = unit * periods;
        if (amount > maxAmount) revert AboveMax(amount, maxAmount);

        uint256 current = paidUntil[account][planId];
        // forge-lint: disable-next-line(block-timestamp) seconds of drift do not matter against periods of days
        until = (current > block.timestamp ? current : block.timestamp) + periods * PERIOD;
        paidUntil[account][planId] = until;
        // Logged before the token calls (checks-effects-interactions); a payment that fails reverts the log as well.
        emit Subscribed(account, msg.sender, planId, periods, amount, until);

        uint256 before = TOKEN.balanceOf(TREASURY);
        TOKEN.safeTransferFrom(msg.sender, TREASURY, amount);
        uint256 afterBal = TOKEN.balanceOf(TREASURY);
        uint256 received = afterBal > before ? afterBal - before : 0;
        if (received != amount) revert ShortTransfer(received, amount);
    }

    /// @notice Price of one period of `planId` in token units; 0 for the free plan.
    function price(uint256 planId) public view returns (uint256) {
        if (planId >= _prices.length) revert UnknownPlan(planId);
        return _prices[planId];
    }

    /// @notice Number of plans, free plan included; valid plan ids are 0 to planCount() - 1.
    function planCount() external view returns (uint256) {
        return _prices.length;
    }

    /// @notice Whether `account` has `planId` paid at this block.
    function active(address account, uint256 planId) external view returns (bool) {
        // forge-lint: disable-next-line(block-timestamp) seconds of drift do not matter against periods of days
        return block.timestamp < paidUntil[account][planId];
    }
}
