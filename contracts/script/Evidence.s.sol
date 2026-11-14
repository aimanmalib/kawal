// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalRouter} from "../src/KawalRouter.sol";
import {IQiedexRouter} from "./IQiedexRouter.sol";
import {KawalConfig} from "./KawalConfig.sol";

/// @notice The public evidence of PRD 4.3 "Skrip", sent from the demo wallet:
///         1. a guarded buy WQIE -> QUSDC that succeeds;
///         2. a buy of the tax fixture with a low tax limit, refused (`TaxTooHigh`);
///         3. a buy of the trap fixture with a trial sell, refused (`SellProbeFailed`);
///         4. a buy of the trap fixture without the trial sell, which succeeds, then a plain QIEDEX sell that fails.
/// @dev Refused calls are sent with a fixed gas limit so they are mined and recorded on chain as reverts instead of
///      being dropped at gas estimation. Forge stops broadcasting at the first reverted transaction, so each
///      scenario is its own run (`--sig "run(uint8)" <1..4>`, with `--skip-simulation`) and the refused transaction
///      is always the last of its run. Env at run time: KAWAL_DEMO_KEY, KAWAL_ROUTER, KAWAL_TAX, KAWAL_TRAP.
contract Evidence is Script, KawalConfig {
    /// @dev Gas limit for the transactions expected to revert (a guarded buy with a trial sell uses about 300k).
    uint256 internal constant REFUSED_GAS = 800_000;
    uint256 internal constant DEADLINE_WINDOW = 600;

    KawalRouter internal kr;
    IQiedexRouter internal qiedex;
    address internal wqie;

    error NotRefused(string scenario);
    error UnknownScenario(uint8 scenario);
    error WrongRefusal(string scenario, bytes reason);

    function run(uint8 scenario) external {
        loadConfig();
        kr = KawalRouter(payable(vm.envAddress("KAWAL_ROUTER")));
        qiedex = IQiedexRouter(cfgAddress(".qiedex.router"));
        wqie = token("wqie");
        address tax = vm.envAddress("KAWAL_TAX");
        address trap = vm.envAddress("KAWAL_TRAP");
        uint256 key = vm.envUint("KAWAL_DEMO_KEY");
        address demo = vm.addr(key);
        uint256 deadline = block.timestamp + DEADLINE_WINDOW;

        vm.startBroadcast(key);

        if (scenario == 1) _guardedBuy(demo, deadline);
        else if (scenario == 2) _taxRefused(tax, demo, deadline);
        else if (scenario == 3) _trapProbeRefused(trap, demo, deadline);
        else if (scenario == 4) _trapBoughtThenUnsellable(trap, demo, deadline);
        else revert UnknownScenario(scenario);

        vm.stopBroadcast();
    }

    /// @dev 1. Guarded buy that succeeds: slippage floor, tax limit, oracle band and a trial sell, all on.
    function _guardedBuy(address demo, uint256 deadline) internal {
        address[] memory path = _path(wqie, token("qusdc"));
        uint256 quote = _quote(EVIDENCE_BUY_QIE, path);
        KawalRouter.Result memory r = kr.buy{value: EVIDENCE_BUY_QIE}(
            path,
            KawalRouter.Guard(
                quote * (10_000 - EVIDENCE_SLIPPAGE_BPS) / 10_000,
                EVIDENCE_MAX_TAX_BPS,
                EVIDENCE_MAX_DEV_BPS,
                EVIDENCE_PROBE_BPS,
                EVIDENCE_MAX_ORACLE_AGE
            ),
            demo,
            deadline
        );
        console2.log("1 guarded buy QUSDC delivered", r.delivered, "oracle dev bps", r.oracleDevBps);
    }

    /// @dev 2. Tax fixture with a low tax limit: refused on chain.
    function _taxRefused(address tax, address demo, uint256 deadline) internal {
        _refused(
            "2 tax fixture",
            address(kr),
            EVIDENCE_FIXTURE_QIE,
            abi.encodeCall(
                kr.buy, (_path(wqie, tax), KawalRouter.Guard(0, EVIDENCE_LOW_TAX_BPS, 10_000, 0, 0), demo, deadline)
            ),
            KawalRouter.TaxTooHigh.selector
        );
    }

    /// @dev 3. Trap fixture with a trial sell: refused on chain.
    function _trapProbeRefused(address trap, address demo, uint256 deadline) internal {
        _refused(
            "3 trap fixture with trial sell",
            address(kr),
            EVIDENCE_FIXTURE_QIE,
            abi.encodeCall(
                kr.buy, (_path(wqie, trap), KawalRouter.Guard(0, 10_000, 10_000, EVIDENCE_PROBE_BPS, 0), demo, deadline)
            ),
            KawalRouter.SellProbeFailed.selector
        );
    }

    /// @dev 4. Same token without the trial sell: the buy goes through and the demo wallet cannot sell it back.
    function _trapBoughtThenUnsellable(address trap, address demo, uint256 deadline) internal {
        KawalRouter.Result memory r = kr.buy{value: EVIDENCE_FIXTURE_QIE}(
            _path(wqie, trap), KawalRouter.Guard(0, 10_000, 10_000, 0, 0), demo, deadline
        );
        console2.log("4 trap bought without trial sell, delivered", r.delivered);
        IERC20(trap).approve(address(qiedex), r.delivered);
        _refused(
            "4 plain sell of the trap fixture",
            address(qiedex),
            0,
            abi.encodeCall(
                qiedex.swapExactTokensForETHSupportingFeeOnTransferTokens,
                (r.delivered, 0, _path(trap, wqie), demo, deadline)
            ),
            bytes4(0)
        );
    }

    /// @dev Sends a call expected to revert with a fixed gas limit. `expected` = 0 accepts any revert reason.
    function _refused(string memory scenario, address target, uint256 value, bytes memory data, bytes4 expected)
        internal
    {
        (bool ok, bytes memory reason) = target.call{value: value, gas: REFUSED_GAS}(data);
        if (ok) revert NotRefused(scenario);
        if (expected != bytes4(0) && (reason.length < 4 || bytes4(reason) != expected)) {
            revert WrongRefusal(scenario, reason);
        }
        console2.log(string.concat(scenario, " refused: ", _describe(reason)));
    }

    /// @dev Readable revert reason for the evidence log.
    function _describe(bytes memory reason) internal pure returns (string memory) {
        if (reason.length < 4) return "(no reason)";
        bytes4 selector = bytes4(reason);
        bytes memory args = new bytes(reason.length - 4);
        for (uint256 i; i < args.length; ++i) {
            args[i] = reason[i + 4];
        }
        if (selector == KawalRouter.TaxTooHigh.selector) {
            (uint16 measured, uint16 max) = abi.decode(args, (uint16, uint16));
            return string.concat("TaxTooHigh(measured ", vm.toString(measured), " bps, max ", vm.toString(max), " bps)");
        }
        if (selector == KawalRouter.SellProbeFailed.selector) return "SellProbeFailed()";
        if (selector == bytes4(keccak256("Error(string)"))) {
            return string.concat("Error(\"", abi.decode(args, (string)), "\")");
        }
        return vm.toString(reason);
    }
}
