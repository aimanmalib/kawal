// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

// A small constant-product DEX (0.3% fee, fee-on-transfer aware) used to unit test KawalRouter without a fork.
// Written for this repo; it follows the public Uniswap V2 behaviour, not its code.

contract MockWQIE is ERC20 {
    constructor() ERC20("Wrapped QIE (mock)", "WQIE") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        _burn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "WQIE: send");
    }
}

contract MockDexPair {
    using SafeERC20 for IERC20;

    address public immutable token0;
    address public immutable token1;
    uint112 private reserve0;
    uint112 private reserve1;

    constructor(address a, address b) {
        (token0, token1) = a < b ? (a, b) : (b, a);
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, 0);
    }

    function sync() public {
        reserve0 = uint112(IERC20(token0).balanceOf(address(this)));
        reserve1 = uint112(IERC20(token1).balanceOf(address(this)));
    }

    function swap(uint256 out0, uint256 out1, address to) external {
        require(out0 > 0 || out1 > 0, "PAIR: no output");
        require(out0 < reserve0 && out1 < reserve1, "PAIR: liquidity");
        if (out0 > 0) IERC20(token0).safeTransfer(to, out0);
        if (out1 > 0) IERC20(token1).safeTransfer(to, out1);
        uint256 b0 = IERC20(token0).balanceOf(address(this));
        uint256 b1 = IERC20(token1).balanceOf(address(this));
        uint256 in0 = b0 > reserve0 - out0 ? b0 - (reserve0 - out0) : 0;
        uint256 in1 = b1 > reserve1 - out1 ? b1 - (reserve1 - out1) : 0;
        require(in0 > 0 || in1 > 0, "PAIR: no input");
        uint256 adj0 = b0 * 1000 - in0 * 3;
        uint256 adj1 = b1 * 1000 - in1 * 3;
        require(adj0 * adj1 >= uint256(reserve0) * reserve1 * 1e6, "PAIR: K");
        sync();
    }
}

contract MockDexFactory {
    mapping(address => mapping(address => address)) public getPair;

    function createPair(address a, address b) external returns (address pair) {
        pair = address(new MockDexPair(a, b));
        getPair[a][b] = pair;
        getPair[b][a] = pair;
    }
}

contract MockDexRouter {
    using SafeERC20 for IERC20;

    MockDexFactory public immutable factory;
    MockWQIE public immutable WETH;

    constructor(MockDexFactory f, MockWQIE w) {
        factory = f;
        WETH = w;
    }

    receive() external payable {
        require(msg.sender == address(WETH), "ROUTER: only WQIE");
    }

    function getAmountsOut(uint256 amountIn, address[] memory path) public view returns (uint256[] memory amounts) {
        require(path.length >= 2, "ROUTER: path");
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i; i + 1 < path.length; ++i) {
            (uint256 rIn, uint256 rOut) = _reserves(path[i], path[i + 1]);
            amounts[i + 1] = _out(amounts[i], rIn, rOut);
        }
    }

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 minOut,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable {
        require(deadline >= block.timestamp, "ROUTER: expired");
        require(path[0] == address(WETH), "ROUTER: path");
        WETH.deposit{value: msg.value}();
        IERC20(address(WETH)).safeTransfer(_pair(path[0], path[1]), msg.value);
        address last = path[path.length - 1];
        uint256 before = IERC20(last).balanceOf(to);
        _swap(path, to);
        require(IERC20(last).balanceOf(to) - before >= minOut, "ROUTER: min out");
    }

    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 minOut,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external {
        require(deadline >= block.timestamp, "ROUTER: expired");
        require(path[path.length - 1] == address(WETH), "ROUTER: path");
        IERC20(path[0]).safeTransferFrom(msg.sender, _pair(path[0], path[1]), amountIn);
        _swap(path, address(this));
        uint256 out = WETH.balanceOf(address(this));
        require(out >= minOut, "ROUTER: min out");
        WETH.withdraw(out);
        (bool ok,) = to.call{value: out}("");
        require(ok, "ROUTER: send");
    }

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 minOut,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external {
        require(deadline >= block.timestamp, "ROUTER: expired");
        IERC20(path[0]).safeTransferFrom(msg.sender, _pair(path[0], path[1]), amountIn);
        address last = path[path.length - 1];
        uint256 before = IERC20(last).balanceOf(to);
        _swap(path, to);
        require(IERC20(last).balanceOf(to) - before >= minOut, "ROUTER: min out");
    }

    function _swap(address[] calldata path, address to) private {
        for (uint256 i; i + 1 < path.length; ++i) {
            (address input, address output) = (path[i], path[i + 1]);
            MockDexPair pair = MockDexPair(_pair(input, output));
            (uint256 rIn, uint256 rOut) = _reserves(input, output);
            uint256 amountIn = IERC20(input).balanceOf(address(pair)) - rIn;
            uint256 amountOut = _out(amountIn, rIn, rOut);
            (uint256 out0, uint256 out1) = input == pair.token0() ? (uint256(0), amountOut) : (amountOut, uint256(0));
            address next = i + 2 < path.length ? _pair(output, path[i + 2]) : to;
            pair.swap(out0, out1, next);
        }
    }

    function _pair(address a, address b) private view returns (address p) {
        p = factory.getPair(a, b);
        require(p != address(0), "ROUTER: no pair");
    }

    function _reserves(address a, address b) private view returns (uint256 rA, uint256 rB) {
        MockDexPair pair = MockDexPair(_pair(a, b));
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (rA, rB) = a == pair.token0() ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
    }

    function _out(uint256 amountIn, uint256 rIn, uint256 rOut) private pure returns (uint256) {
        require(amountIn > 0 && rIn > 0 && rOut > 0, "ROUTER: amount");
        uint256 inFee = amountIn * 997;
        return (inFee * rOut) / (rIn * 1000 + inFee);
    }
}

/// @dev Plain token with chosen decimals, used for stables and priced tokens.
contract MockToken is ERC20 {
    uint8 private immutable dec;

    constructor(string memory s, uint8 d) ERC20(s, s) {
        dec = d;
    }

    function decimals() public view override returns (uint8) {
        return dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
