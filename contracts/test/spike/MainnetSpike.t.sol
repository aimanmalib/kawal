// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {MainnetConfig} from "../utils/MainnetConfig.sol";
import {
    IRouterV2Like,
    IFactoryV2Like,
    IPairV2Like,
    IErc20Like,
    IPriceFeedLike,
    ICTokenLike,
    INameRegistryLike
} from "./IMainnet.sol";

/// @notice Read-only spike against a fork of QIE mainnet. Confirms every address and interface in
/// config/mainnet.json before contracts are built on top of them. Needs network; not part of the offline gate.
/// Run: scripts/spike.sh (writes evidence/spike.md).
contract MainnetSpikeTest is MainnetConfig {
    IRouterV2Like internal router;
    IFactoryV2Like internal factory;
    address internal wqie;

    function setUp() public {
        loadConfig();
        uint256 pinned = vm.envOr("SPIKE_BLOCK", uint256(0));
        if (pinned == 0) vm.createSelectFork(rpcUrl());
        else vm.createSelectFork(rpcUrl(), pinned);
        assertEq(block.chainid, cfgUint(".chainId"), "fork chain id");
        router = IRouterV2Like(cfgAddress(".qiedex.router"));
        factory = IFactoryV2Like(cfgAddress(".qiedex.factory"));
        wqie = token("wqie");
        console2.log("fork block", block.number);
    }

    function test_spike_routerWiring() public view {
        assertEq(router.WETH(), wqie, "router.WETH() is WQIE");
        assertEq(router.factory(), address(factory), "router.factory()");
        uint256 n = factory.allPairsLength();
        assertGt(n, 0);
        console2.log("factory.allPairsLength", n);
    }

    function test_spike_quoteMatchesFeeFormula() public view {
        address qusdc = token("qusdc");
        IPairV2Like pair = IPairV2Like(cfgAddress(".qiedex.pairs.wqieQusdc"));
        assertEq(factory.getPair(wqie, qusdc), address(pair), "WQIE/QUSDC pair");

        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 rIn, uint256 rOut) = pair.token0() == wqie ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 amountIn = 10 ether;
        uint256 num = cfgUint(".qiedex.feeNumerator");
        uint256 den = cfgUint(".qiedex.feeDenominator");
        uint256 expected = (amountIn * num * rOut) / (rIn * den + amountIn * num);

        address[] memory path = new address[](2);
        path[0] = wqie;
        path[1] = qusdc;
        uint256[] memory amounts = router.getAmountsOut(amountIn, path);
        assertEq(amounts[1], expected, "getAmountsOut follows the fee formula");
        console2.log("10 QIE -> QUSDC (6 dp)", amounts[1]);
    }

    function test_spike_stablesAndPairs() public view {
        string[] memory ids = vm.parseJsonStringArray(cfg, ".stables");
        for (uint256 i; i < ids.length; ++i) {
            address t = token(ids[i]);
            assertEq(IErc20Like(t).decimals(), tokenDecimals(ids[i]), ids[i]);
            assertGt(IErc20Like(t).totalSupply(), 0, ids[i]);
            assertTrue(factory.getPair(wqie, t) != address(0), ids[i]);
            console2.log(ids[i], t);
        }
        assertEq(factory.getPair(wqie, token("wusdcEth")), cfgAddress(".qiedex.pairs.wqieWusdcEth"));
        assertEq(factory.getPair(wqie, token("wusdtEth")), cfgAddress(".qiedex.pairs.wqieWusdtEth"));
    }

    function test_spike_oracleFeeds() public view {
        uint256 want = cfgUint(".oracle.decimals");
        string[] memory names = vm.parseJsonKeys(cfg, ".oracle.feeds");
        for (uint256 i; i < names.length; ++i) {
            IPriceFeedLike feed = IPriceFeedLike(cfgAddress(string.concat(".oracle.feeds.", names[i])));
            assertEq(feed.decimals(), want, names[i]);
            (, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
            assertGt(answer, 0, names[i]);
            assertLe(updatedAt, block.timestamp, names[i]);
            console2.log(names[i], uint256(answer), "age seconds", block.timestamp - updatedAt);
        }
    }

    function test_spike_lendMarketsUnderlying() public view {
        address comptroller = cfgAddress(".lend.comptroller");
        string[] memory ids = vm.parseJsonKeys(cfg, ".lend.markets");
        for (uint256 i; i < ids.length; ++i) {
            string memory base = string.concat(".lend.markets.", ids[i]);
            ICTokenLike c = ICTokenLike(cfgAddress(string.concat(base, ".market")));
            address u = token(cfgString(string.concat(base, ".underlying")));
            assertEq(c.underlying(), u, ids[i]);
            assertEq(c.comptroller(), comptroller, ids[i]);
            assertEq(IErc20Like(u).decimals(), tokenDecimals(cfgString(string.concat(base, ".underlying"))), ids[i]);
        }
    }

    /// @dev Tokens priced by a feed must also be tradable against WQIE, directly or through one stable hop.
    /// Measured: WETH and WBNB have no WQIE pair; they trade only against QUSDC (3-token paths).
    function test_spike_tokenFeedMapping() public view {
        string[] memory ids = vm.parseJsonKeys(cfg, ".oracle.tokenFeeds");
        string[] memory stables = vm.parseJsonStringArray(cfg, ".stables");
        for (uint256 i; i < ids.length; ++i) {
            address t = token(ids[i]);
            assertGt(t.code.length, 0, ids[i]);
            if (t == wqie || factory.getPair(wqie, t) != address(0)) continue;
            bool viaStable;
            for (uint256 j; j < stables.length && !viaStable; ++j) {
                address s = token(stables[j]);
                viaStable = factory.getPair(t, s) != address(0) && factory.getPair(wqie, s) != address(0);
            }
            assertTrue(viaStable, ids[i]);
            console2.log("no WQIE pair, routes via a stable:", ids[i]);
        }
    }

    function test_spike_namesReadOnly() public view {
        INameRegistryLike names = INameRegistryLike(cfgAddress(".names.registry"));
        address owner = names.domainOwnerByName("qkulk75527", cfgString(".names.tld"));
        assertTrue(owner != address(0), "sample name resolves");
        uint256 held = names.balanceOf(owner);
        assertGt(held, 0);
        uint256 firstId = names.tokenOfOwnerByIndex(owner, 0);
        assertGt(firstId, 0);
        // Owner address is not logged: names are display-only and the evidence file is public.
        console2.log("sample name resolves; names held by its owner", held);
    }

    /// @dev Asks the RPC, not the fork EVM: Foundry injects its own CREATE2 deployer into every fork, so a local
    /// code-size check would wrongly report it as present on mainnet.
    function test_spike_canonicalHelpersAbsent() public {
        string[] memory keys = vm.parseJsonKeys(cfg, ".absentCanonical");
        for (uint256 i; i < keys.length; ++i) {
            address a = cfgAddress(string.concat(".absentCanonical.", keys[i]));
            string memory params = string.concat('["', vm.toString(a), '","latest"]');
            bytes memory code = vm.rpc("eth_getCode", params);
            assertEq(code.length, 0, keys[i]);
        }
    }

    function test_spike_shanghaiOpcodes() public {
        // PUSH0 (0x5f) runs; MCOPY (0x5e) must not, matching evm_version = "shanghai".
        bytes memory push0Code = hex"5f5ff3"; // PUSH0 PUSH0 RETURN
        bytes memory mcopyCode = hex"5f5f5f5e00"; // PUSH0 x3 MCOPY STOP
        address a = makeAddr("push0");
        address b = makeAddr("mcopy");
        vm.etch(a, push0Code);
        vm.etch(b, mcopyCode);
        (bool okPush0,) = a.call("");
        (bool okMcopy,) = b.call("");
        assertTrue(okPush0, "PUSH0 available");
        assertFalse(okMcopy, "MCOPY unavailable");
    }
}
