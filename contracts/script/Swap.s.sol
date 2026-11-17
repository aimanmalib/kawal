// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {KawalRouter} from "../src/KawalRouter.sol";

/// @notice Sends one `KawalRouter.buy` from the demo wallet, for the swap measurement (scripts/swap-mainnet.sh).
///         `data` is the call returned by POST /v1/swap/quote. With `probeBps` 0 it is sent unchanged, exactly as
///         the app would ask the wallet to sign it. With `probeBps` > 0 the trial sale is switched on and the floor
///         lowered by the same share, so the same buy can be measured with and without the trial sale.
/// @dev Sent with the quote's gas limit and `--skip-simulation`, so a call the router refuses is still mined and
///      recorded instead of being dropped at gas estimation. Env at run time: KAWAL_DEMO_KEY.
contract Swap is Script {
    uint256 internal constant QIE_MAINNET = 1990;

    error NotABuy();
    error WrongChain(uint256 chainId);
    error WrongRecipient(address to, address demo);

    /// @notice Logs the demo wallet's address, so the caller can ask for a quote without reading the key.
    function demo() external view {
        console2.log("demo", vm.addr(vm.envUint("KAWAL_DEMO_KEY")));
    }

    function run(address router, bytes calldata data, uint256 value, uint256 gasLimit, uint16 probeBps) external {
        if (block.chainid != QIE_MAINNET) revert WrongChain(block.chainid);
        if (data.length < 4 || bytes4(data[:4]) != KawalRouter.buy.selector) revert NotABuy();
        uint256 key = vm.envUint("KAWAL_DEMO_KEY");
        (,, address to,) = abi.decode(data[4:], (address[], KawalRouter.Guard, address, uint256));
        if (to != vm.addr(key)) revert WrongRecipient(to, vm.addr(key));
        bytes memory call = probeBps == 0 ? data : withTrialSale(data, probeBps);
        vm.startBroadcast(key);
        (bool ok,) = router.call{value: value, gas: gasLimit}(call);
        vm.stopBroadcast();
        console2.log(ok ? "swap went through locally" : "swap refused locally");
    }

    /// @dev Same buy with a trial sale of `probeBps` of the amount bought; the floor drops by that share,
    ///      because the sold part does not reach the buyer.
    function withTrialSale(bytes calldata data, uint16 probeBps) public pure returns (bytes memory) {
        (address[] memory path, KawalRouter.Guard memory g, address to, uint256 deadline) =
            abi.decode(data[4:], (address[], KawalRouter.Guard, address, uint256));
        g.probeBps = probeBps;
        g.minOut = g.minOut * (10_000 - probeBps) / 10_000;
        return abi.encodeCall(KawalRouter.buy, (path, g, to, deadline));
    }
}
