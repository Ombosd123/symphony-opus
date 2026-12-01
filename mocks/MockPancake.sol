// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Mock PancakeSwap V2 (factory + pair + router) untuk
///         pengujian lokal SAJA — meniru alur nyata: router menarik
///         token ke pair, pair mencetak LP = sqrt(a×b) − 1000 (minimum
///         liquidity terkunci ke alamat nol) pada mint pertama.
///         Bukan bagian dari kontrak produksi.

interface IMockERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract MockPair {
    address public token0;
    address public token1;
    uint256 public reserve0;
    uint256 public reserve1;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;

    event Transfer(address indexed from, address indexed to, uint256 amount);
    event Mint(address indexed to, uint256 amount);

    constructor(address token0_, address token1_) {
        token0 = token0_;
        token1 = token1_;
    }

    function _sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }

    /// @notice Pola V2: LP dihitung dari saldo aktual pair.
    function mint(address to) external returns (uint256 liquidity) {
        uint256 bal0 = IMockERC20(token0).balanceOf(address(this));
        uint256 bal1 = IMockERC20(token1).balanceOf(address(this));
        uint256 amount0 = bal0 - reserve0;
        uint256 amount1 = bal1 - reserve1;
        if (totalSupply == 0) {
            liquidity = _sqrt(amount0 * amount1) - 1000;
            totalSupply = 1000;
            balanceOf[address(0)] = 1000;
        } else {
            uint256 l0 = (amount0 * totalSupply) / reserve0;
            uint256 l1 = (amount1 * totalSupply) / reserve1;
            liquidity = l0 < l1 ? l0 : l1;
        }
        require(liquidity > 0, "MockPair: insufficient liquidity minted");
        totalSupply += liquidity;
        balanceOf[to] += liquidity;
        reserve0 = bal0;
        reserve1 = bal1;
        emit Transfer(address(0), to, liquidity);
        emit Mint(to, liquidity);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "MockPair: insufficient LP");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }
}

contract MockFactory {
    mapping(address => mapping(address => address)) public getPair;

    function createPair(address tokenA, address tokenB) external returns (address pair) {
        require(getPair[tokenA][tokenB] == address(0), "MockFactory: pair exists");
        pair = address(new MockPair(tokenA, tokenB));
        getPair[tokenA][tokenB] = pair;
        getPair[tokenB][tokenA] = pair;
    }
}

contract MockRouter {
    address public immutable factory;

    constructor(address factory_) {
        factory = factory_;
    }

    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        require(block.timestamp <= deadline, "MockRouter: expired");
        require(amountADesired >= amountAMin && amountBDesired >= amountBMin, "MockRouter: slippage");
        address pair = MockFactory(factory).getPair(tokenA, tokenB);
        require(pair != address(0), "MockRouter: pair missing");
        require(
            IMockERC20(tokenA).transferFrom(msg.sender, pair, amountADesired),
            "MockRouter: transfer A failed"
        );
        require(
            IMockERC20(tokenB).transferFrom(msg.sender, pair, amountBDesired),
            "MockRouter: transfer B failed"
        );
        liquidity = MockPair(pair).mint(to);
        return (amountADesired, amountBDesired, liquidity);
    }
}
