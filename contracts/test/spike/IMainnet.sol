// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Minimal read-only interfaces for the QIE mainnet contracts the spike probes. Written for this repo.

interface IRouterV2Like {
    function WETH() external view returns (address);
    function factory() external view returns (address);
    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory);
}

interface IFactoryV2Like {
    function allPairsLength() external view returns (uint256);
    function getPair(address a, address b) external view returns (address);
}

interface IPairV2Like {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112 r0, uint112 r1, uint32 ts);
}

interface IErc20Like {
    function decimals() external view returns (uint8);
    function totalSupply() external view returns (uint256);
}

interface IPriceFeedLike {
    function decimals() external view returns (uint8);
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}

interface ICTokenLike {
    function underlying() external view returns (address);
    function comptroller() external view returns (address);
}

interface INameRegistryLike {
    function domainOwnerByName(string calldata label, string calldata parent) external view returns (address);
    function balanceOf(address owner) external view returns (uint256);
    function tokenOfOwnerByIndex(address owner, uint256 index) external view returns (uint256);
}
