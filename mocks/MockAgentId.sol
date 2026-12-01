// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Mock registry Agent ID untuk pengujian lokal SAJA.
///         Bukan bagian dari kontrak produksi. (Pola jajal.)
contract MockAgentId {
    mapping(address => uint256) public balanceOf;

    function give(address account) external {
        balanceOf[account] = 1;
    }

    function giveMany(address[] calldata accounts) external {
        for (uint256 i = 0; i < accounts.length; i++) {
            balanceOf[accounts[i]] = 1;
        }
    }
}
