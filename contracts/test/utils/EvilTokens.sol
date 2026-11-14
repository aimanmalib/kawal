// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

// Hostile tokens for KawalRouter tests (PRD 4.15): taxed, sell trap, re-entry from a transfer hook,
// `false` returns, no return values (USDT style) and downward rebase. Test-only code written for this repo.

abstract contract MintableToken is ERC20 {
    constructor(string memory s) ERC20(s, s) {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Burns `taxBps` of every transfer except from exempt senders (the liquidity provider).
contract TaxToken is MintableToken {
    uint256 public taxBps;
    address public sellPair;
    uint256 public sellTaxBps;
    mapping(address => bool) public exempt;

    constructor(uint256 bps) MintableToken("TAX") {
        taxBps = bps;
    }

    function setTax(uint256 bps) external {
        taxBps = bps;
    }

    function setExempt(address a, bool on) external {
        exempt[a] = on;
    }

    /// @dev A different rate for transfers into `sellPair` (a sell), like tokens with a separate sell tax.
    function setSellTax(address pair, uint256 bps) external {
        (sellPair, sellTaxBps) = (pair, bps);
    }

    function _update(address from, address to, uint256 value) internal override {
        uint256 rate = to == sellPair && sellPair != address(0) ? sellTaxBps : taxBps;
        if (from != address(0) && to != address(0) && !exempt[from] && rate > 0) {
            uint256 tax = (value * rate) / 10_000;
            super._update(from, address(0), tax);
            value -= tax;
        }
        super._update(from, to, value);
    }
}

/// @dev Transfers INTO the pair revert unless they come from `seller`: anyone else can buy but never sell.
contract TrapToken is MintableToken {
    address public pair;
    address public immutable seller;

    constructor(address seller_) MintableToken("TRAP") {
        seller = seller_;
    }

    function setPair(address p) external {
        pair = p;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (to == pair && pair != address(0) && from != address(0) && from != seller) revert("TRAP: sell blocked");
        super._update(from, to, value);
    }
}

/// @dev When armed, every transfer out of `pair` calls `target` with `payload`; the outcome is recorded.
contract ReentrantToken is MintableToken {
    address public pair;
    address public target;
    bytes public payload;
    bool public attempted;
    bool public reentered;
    bytes public reason;

    constructor() MintableToken("REENTER") {}

    function arm(address pair_, address target_, bytes calldata payload_) external {
        (pair, target, payload) = (pair_, target_, payload_);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from == pair && target != address(0) && !attempted) {
            attempted = true;
            (bool ok, bytes memory ret) = target.call(payload);
            reentered = ok;
            reason = ret;
        }
    }
}

/// @dev Returns `false` (and moves nothing) from transfer/transferFrom while `failing` is set.
contract FalseReturnToken is MintableToken {
    bool public failing;

    constructor() MintableToken("FALSE") {}

    function setFailing(bool on) external {
        failing = on;
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        if (failing) return false;
        return super.transfer(to, value);
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (failing) return false;
        return super.transferFrom(from, to, value);
    }
}

/// @dev USDT style: no return values, and `approve` from non-zero to non-zero reverts.
contract NoReturnToken {
    string public constant symbol = "NORET";
    uint8 public constant decimals = 6;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 value) external {
        _move(msg.sender, to, value);
    }

    function transferFrom(address from, address to, uint256 value) external {
        uint256 a = allowance[from][msg.sender];
        require(a >= value, "NORET: allowance");
        if (a != type(uint256).max) allowance[from][msg.sender] = a - value;
        _move(from, to, value);
    }

    function approve(address spender, uint256 value) external {
        require(value == 0 || allowance[msg.sender][spender] == 0, "NORET: approve from non-zero");
        allowance[msg.sender][spender] = value;
    }

    function _move(address from, address to, uint256 value) private {
        require(balanceOf[from] >= value, "NORET: balance");
        balanceOf[from] -= value;
        balanceOf[to] += value;
    }
}

/// @dev Share-based balances. When armed, the first transfer out of `pair` shrinks every holder balance by `cutBps`.
///      The pair keeps plain balances so the mock DEX constant-product check stays meaningful.
contract RebaseDownToken {
    string public constant symbol = "REBASE";
    uint8 public constant decimals = 18;
    uint256 public index = 1e18;
    address public pair;
    uint256 public cutBps;
    uint256 public pairBalance;
    mapping(address => uint256) public sharesOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        _credit(to, amount);
    }

    function arm(address pair_, uint256 cut) external {
        (pair, cutBps) = (pair_, cut);
    }

    function balanceOf(address a) public view returns (uint256) {
        return a == pair ? pairBalance : (sharesOf[a] * index) / 1e18;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        require(allowance[from][msg.sender] >= value, "REBASE: allowance");
        allowance[from][msg.sender] -= value;
        _move(from, to, value);
        return true;
    }

    function _move(address from, address to, uint256 value) private {
        require(balanceOf(from) >= value, "REBASE: balance");
        if (from == pair) pairBalance -= value;
        else sharesOf[from] -= (value * 1e18 + index - 1) / index;
        _credit(to, value);
        if (from == pair && cutBps > 0) {
            index = (index * (10_000 - cutBps)) / 10_000;
            cutBps = 0;
        }
    }

    function _credit(address to, uint256 value) private {
        if (to == pair) pairBalance += value;
        else sharesOf[to] += (value * 1e18) / index;
    }
}
