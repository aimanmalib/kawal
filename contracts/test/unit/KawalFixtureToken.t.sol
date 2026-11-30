// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {KawalFixtureToken} from "../../src/KawalFixtureToken.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {FixtureTokens} from "../utils/FixtureTokens.sol";

/// @dev The demo fixture tokens (PRD 4.3 D): fixed lists, 15% tax, blocked sells, and how KawalRouter reacts to them.
contract KawalFixtureTokenTest is FixtureTokens {
    address internal constant OUTSIDER = address(0x0B5E);

    function setUp() public override {
        super.setUp();
        _deployFixtures();
        vm.deal(DEMO, 1_000e18);
        vm.deal(OUTSIDER, 1_000e18);
    }

    // ----- construction -----

    function test_constructionAndLabels() public view {
        assertEq(fxTax.name(), "Kawal Fixture Tax (test, do not buy)");
        assertEq(fxTrap.name(), "Kawal Fixture Trap (test, do not buy)");
        assertEq(fxTax.TAX_BPS(), FIXTURE_TAX_BPS);
        assertEq(fxTrap.TAX_BPS(), 0);
        assertEq(fxTax.DEPLOYER(), address(this));
        assertEq(fxTax.PAIR(), factory.getPair(address(fxTax), address(wqie)));
        assertTrue(fxTrap.PAIR() != address(0) && fxTrap.PAIR() != fxTax.PAIR());
        for (uint256 i; i < 2; ++i) {
            KawalFixtureToken t = i == 0 ? fxTax : fxTrap;
            assertTrue(t.canReceiveFromPair(address(kr)));
            assertTrue(t.canReceiveFromPair(DEMO));
            assertTrue(t.canReceiveFromPair(address(this)));
            assertFalse(t.canReceiveFromPair(OUTSIDER));
            assertTrue(t.canSell(address(this)));
            // KawalRouter is deliberately not a seller, so its trial sell fails.
            assertFalse(t.canSell(address(kr)));
            assertFalse(t.canSell(DEMO));
        }
    }

    function test_constructorReusesAnExistingPair() public {
        // Predict the next contract address of a fresh deployer and create its pool first.
        address deployer = address(0xD3);
        address predicted = vm.computeCreateAddress(deployer, vm.getNonce(deployer));
        address pair = factory.createPair(predicted, address(wqie));
        address[] memory sellers = new address[](1);
        sellers[0] = address(0x5E11);
        vm.prank(deployer);
        KawalFixtureToken t = _token(0, new address[](0), sellers);
        assertEq(address(t), predicted);
        assertEq(t.PAIR(), pair);
        // The deployer is always on both lists; extra sellers come from the constructor.
        assertTrue(t.canSell(deployer) && t.canReceiveFromPair(deployer));
        assertTrue(t.canSell(address(0x5E11)));
        assertFalse(t.canReceiveFromPair(address(0x5E11)));
    }

    // One rejected constructor input per test: forge coverage records only the first expected constructor revert of
    // a test, so a combined test would leave the later checks unmeasured.

    function test_constructorTaxLimitIsFiftyPercent() public {
        address[] memory none = new address[](0);
        assertEq(_token(5000, none, none).TAX_BPS(), 5000);
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.BadTax.selector, uint16(5001)));
        _token(5001, none, none);
    }

    function test_constructorRejectsZeroFactoryOrWqie() public {
        address[] memory none = new address[](0);
        vm.expectRevert(KawalFixtureToken.ZeroAddress.selector);
        new KawalFixtureToken("x", "x", 0, 1, address(0), address(wqie), none, none);
        vm.expectRevert(KawalFixtureToken.ZeroAddress.selector);
        new KawalFixtureToken("x", "x", 0, 1, address(factory), address(0), none, none);
    }

    function test_constructorRejectsZeroReceiver() public {
        address[] memory receivers = new address[](2);
        receivers[0] = DEMO; // a valid entry first: every entry is checked, not only the first
        vm.expectRevert(KawalFixtureToken.ZeroAddress.selector);
        _token(0, receivers, new address[](0));
    }

    function test_constructorRejectsZeroSeller() public {
        address[] memory sellers = new address[](2);
        sellers[0] = DEMO;
        vm.expectRevert(KawalFixtureToken.ZeroAddress.selector);
        _token(0, new address[](0), sellers);
    }

    // ----- transfer rules -----

    function test_outsiderCannotReceiveOrBuy() public {
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.ReceiveBlocked.selector, OUTSIDER));
        fxTrap.transfer(OUTSIDER, 1e18);

        vm.prank(OUTSIDER);
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.ReceiveBlocked.selector, OUTSIDER));
        dex.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 1e18}(
            0, _path(address(wqie), address(fxTrap)), OUTSIDER, _deadline()
        );

        // A listed holder cannot hand tokens to an outsider either.
        fxTrap.transfer(DEMO, 1e18);
        vm.prank(DEMO);
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.ReceiveBlocked.selector, OUTSIDER));
        fxTrap.transfer(OUTSIDER, 1e18);
    }

    function test_demoBuysDirectlyButCannotSell() public {
        vm.prank(DEMO);
        dex.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 1e18}(
            0, _path(address(wqie), address(fxTrap)), DEMO, _deadline()
        );
        uint256 held = fxTrap.balanceOf(DEMO);
        assertGt(held, 0);

        vm.startPrank(DEMO);
        fxTrap.approve(address(dex), held);
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.SellBlocked.selector, DEMO));
        dex.swapExactTokensForETHSupportingFeeOnTransferTokens(
            held, 0, _path(address(fxTrap), address(wqie)), DEMO, _deadline()
        );
        vm.stopPrank();
    }

    function test_deployerCanSellAndRemoveLiquidity() public {
        uint256 before = fxTrap.balanceOf(fxTrap.PAIR());
        fxTrap.transfer(fxTrap.PAIR(), 1e18);
        assertEq(fxTrap.balanceOf(fxTrap.PAIR()), before + 1e18);
        // Removing liquidity pays the pool's tokens out to the deployer.
        vm.prank(fxTrap.PAIR());
        fxTrap.transfer(address(this), 1e18);
    }

    function test_taxBurnsFifteenPercentExceptForDeployer() public {
        uint256 supply = fxTax.totalSupply();
        fxTax.transfer(DEMO, 100e18); // deployer → demo: exempt
        assertEq(fxTax.balanceOf(DEMO), 100e18);
        assertEq(fxTax.totalSupply(), supply);

        vm.prank(DEMO);
        fxTax.transfer(address(kr), 100e18); // demo → router: taxed and burned
        assertEq(fxTax.balanceOf(address(kr)), 85e18);
        assertEq(fxTax.totalSupply(), supply - 15e18);

        vm.prank(address(kr));
        fxTax.transfer(address(this), 85e18); // → deployer: exempt
        assertEq(fxTax.totalSupply(), supply - 15e18);
    }

    function testFuzz_taxIsExact(uint96 amount) public {
        amount = uint96(bound(amount, 0, fxTax.balanceOf(address(this))));
        fxTax.transfer(DEMO, amount);
        vm.prank(DEMO);
        fxTax.transfer(address(kr), amount);
        assertEq(fxTax.balanceOf(address(kr)), amount - (uint256(amount) * FIXTURE_TAX_BPS) / 10_000);
    }

    // ----- KawalRouter against the fixtures (the on-chain evidence script repeats these on mainnet) -----

    function test_routerRefusesTaxBuyWithLowLimit() public {
        vm.prank(DEMO);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.TaxTooHigh.selector, FIXTURE_TAX_BPS, uint16(500)));
        kr.buy{value: 1e18}(_path(address(wqie), address(fxTax)), _guard(0, 500, 10_000, 0, 0), DEMO, _deadline());
        _assertClean(address(fxTax));
    }

    function test_routerBuysTaxTokenWhenLimitAllowsIt() public {
        vm.prank(DEMO);
        KawalRouter.Result memory r =
            kr.buy{value: 1e18}(_path(address(wqie), address(fxTax)), _guard(0, 2000, 10_000, 0, 0), DEMO, _deadline());
        assertEq(r.buyTaxBps, FIXTURE_TAX_BPS);
        assertEq(fxTax.balanceOf(DEMO), r.delivered);
        _assertClean(address(fxTax));
    }

    function test_routerProbeRefusesTrap() public {
        vm.prank(DEMO);
        vm.expectRevert(KawalRouter.SellProbeFailed.selector);
        kr.buy{value: 1e18}(_path(address(wqie), address(fxTrap)), _guard(0, 10_000, 10_000, 100, 0), DEMO, _deadline());
        _assertClean(address(fxTrap));
    }

    function test_routerBuysTrapWithoutProbeThenSellFails() public {
        vm.prank(DEMO);
        KawalRouter.Result memory r =
            kr.buy{value: 1e18}(_path(address(wqie), address(fxTrap)), _open(), DEMO, _deadline());
        assertGt(r.delivered, 0);
        assertEq(fxTrap.balanceOf(DEMO), r.delivered);
        _assertClean(address(fxTrap));

        vm.startPrank(DEMO);
        fxTrap.approve(address(kr), r.delivered);
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.SellBlocked.selector, address(kr)));
        kr.sell(r.delivered, _path(address(fxTrap), address(wqie)), _open(), DEMO, _deadline());
        vm.stopPrank();
    }

    function test_routerCannotDeliverToOutsider() public {
        vm.prank(OUTSIDER);
        vm.expectRevert(abi.encodeWithSelector(KawalFixtureToken.ReceiveBlocked.selector, OUTSIDER));
        kr.buy{value: 1e18}(_path(address(wqie), address(fxTrap)), _open(), OUTSIDER, _deadline());
    }

    function _token(uint16 taxBps, address[] memory receivers, address[] memory sellers)
        private
        returns (KawalFixtureToken)
    {
        return new KawalFixtureToken("x", "x", taxBps, 1e18, address(factory), address(wqie), receivers, sellers);
    }
}
