---
title: Solidity
about: Contracts that hold money: calls outside, permissions, prices, upgrades, rounding, and the tests that try to break them.
language: solidity
checked: 2026-12
versions: 0.9.0 (December 2026) drops ABI coder v1 and virtual modifiers; the last of the 0.8 line is 0.8.39. transfer and send are deprecated since 0.8.31. Read solc and evm_version in foundry.toml or hardhat.config.
---
What is deployed cannot be corrected, everybody reads it, and whoever finds a fault is paid for using it. Others' contracts are called in
the middle of yours, and in one transaction anybody can borrow millions.

## How a contract is written
kind: idiom
when: pragma solidity, contract, import, event, error, immutable, constant, modifier, mapping, OpenZeppelin, NatSpec
```solidity
contract Vault {
    error NotEnough(uint256 asked, uint256 has);
    event Withdrawn(address indexed who, uint256 amount);
    mapping(address => uint256) public balanceOf;

    function withdraw(uint256 amount) external {
        uint256 has = balanceOf[msg.sender];
        require(amount <= has, NotEnough(amount, has));
        balanceOf[msg.sender] = has - amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
        emit Withdrawn(msg.sender, amount);
    }
}
```
- One exact version for what is deployed (`pragma solidity 0.8.39;`).
- ERC-20, roles, proxies, signatures from OpenZeppelin, imported at a fixed version, not copied.
- `error` with its values in place of long texts; with `require(x, MyError(y))` from 0.8.27 (0.8.26 only through IR).
- `evm_version`: set the one of your chain. The newest compilers aim at `osaka`, and a chain that is behind refuses it.

## Calls outside and reentrancy
kind: concurrency
when: .call{, call(, transfer(, send(, nonReentrant, ReentrancyGuard, delegatecall, onERC721Received, safeTransferFrom, receive(, fallback(
- Order: check, write your state, and only then call outside. At the moment of the call the other contract can call back any of your functions.
- The guard on one function does not protect the others that read the same state: `nonReentrant` on all of them, or the right order everywhere.
- Functions that only read count as well: during the call `totalAssets()` or a price give a value half changed, and another protocol trusts it.
- ERC-721, ERC-1155 (`safeTransferFrom`, `_safeMint`) and ERC-777 call who receives: they are calls outside too.
- Send ether with `call{value: x}("")` and check the result. `transfer` and `send` give 2300 gas, not enough for many wallets that are contracts.
- `delegatecall` runs the code of others on your storage: only to a fixed, known address.
- `ReentrancyGuardTransient` costs less where the chain has transient storage (Cancun). For `transient` variables, 0.8.34 or later.

## Who may do what
kind: security
when: onlyOwner, Ownable, AccessControl, tx.origin, msg.sender, initialize, ecrecover, ECDSA, permit, isContract, selfdestruct, code.length
- Each function that moves money, creates tokens, changes addresses or parameters has its check. Look for the ones that lack it, `initialize` and helpers for tests included.
- `msg.sender`, never `tx.origin`. Since EIP-7702 (2025) an ordinary account can have code: `tx.origin == msg.sender` and `code.length == 0` do not prove that there is a person.
- `Ownable2Step` in place of `Ownable`: a wrong address does not take the contract away for good. The owner is a multisig, and important changes go through a `TimelockController`.
- Signatures: EIP-712 with address of the contract and chain, a `nonce` that is consumed, an expiry; `ECDSA.recover`, because `ecrecover` gives address 0 for a wrong one, and accepts a second form of the same.
- `abi.encodePacked` with two texts or two lists beside each other gives the same hash for different values: `abi.encode`.
- `private` hides nothing: every value in storage can be read.
- `block.timestamp` and `prevrandao` are not chance: a VRF, or commit and then reveal.

## Prices and order of the transactions
kind: web
when: oracle, latestRoundData, getReserves, slot0, balanceOf(address(this)), amountOutMin, deadline, swap, TWAP, Chainlink, flash loan
```solidity
(, int256 answer, , uint256 updatedAt, ) = feed.latestRoundData();
require(answer > 0 && block.timestamp - updatedAt <= MAX_AGE, StalePrice());
```
- The price of a pool in this moment (`getReserves`, `slot0`, the ratio of two balances) is chosen by who made a big exchange a moment before with borrowed money. An oracle with more sources, or an average over a time long enough.
- `MAX_AGE` is the heartbeat of that feed; look at `decimals()`, never 8 by habit. On an L2 test also the feed that says whether the sequencer is up.
- Every exchange has a minimum received, computed outside the chain and given by the user, and a `deadline`. `amountOutMin = 0`, or a minimum computed in the same transaction, protects nobody.

## Numbers and tokens
kind: data
when: unchecked, 1e18, decimals, SafeCast, mulDiv, SafeERC20, approve, ERC4626, uint128, transferFrom, address(this).balance
- Division cuts: multiply first, `a * b / c`, and with `Math.mulDiv` when the product may not fit. Say for each division who gains from the rounding: it must be the contract, not the caller.
- `uint128(x)` cuts in silence, also from 0.8: `SafeCast.toUint128(x)`. `unchecked` only with the reason written beside it.
- Tokens have 6, 8 or 18 decimals. Read `decimals()` and bring everything to one scale.
- `SafeERC20`: some tokens (USDT) return nothing or refuse an `approve` over another: `safeTransfer`, `forceApprove`.
- Some take a fee or change balances by themselves: count what really arrived, balance after minus before, or refuse them.
- Ether and tokens can be sent to you without calling you: keep your own accounts, not `address(this).balance`.
- In a vault with shares, the first deposit of 1 and a gift can empty the second one: ERC4626 of OpenZeppelin with `_decimalsOffset`, or a first deposit made by you.

## Contracts that can be changed
kind: resources
when: proxy, UUPSUpgradeable, _authorizeUpgrade, initializer, _disableInitializers, reinitializer, __gap, ERC1967, TransparentUpgradeableProxy, storage slot, erc7201
- A proxy does not run the `constructor` nor the values given to variables where they are declared: all goes in `initialize() initializer`, in the same transaction as the deployment. `constant` and `immutable` are fine.
- The implementation has `constructor() { _disableInitializers(); }`: otherwise anybody becomes its owner.
- UUPS: `_authorizeUpgrade` with its check. Without it anybody replaces the code. A new version without that function cannot be changed any more.
- New variables only at the end: never change order or type, never remove, never put a parent in the middle. Better a namespace (ERC-7201), as OpenZeppelin 5 does.
- `Upgrades.validateUpgrade` of the OpenZeppelin plugin in CI, and a test that upgrades a fork of the real contract and reads the old values.

## Errors and gas
kind: errors
when: require, revert, assert, try, catch, for (, gas, returndata, custom error, staticcall
- `call`, `delegatecall` and `staticcall` to an address without code succeed: test `target.code.length > 0`.
- Who calls can give too little gas on purpose, so that the inner call fails and `catch` hides it: after a failure revert, unless going on does no harm.
- A loop over a list that anybody can lengthen ends above the gas of a block, and one receiver that refuses stops all the others: pages, or each one withdraws what is theirs.

## Tests with Foundry
kind: testing
when: forge, vm.prank, vm.expectRevert, invariant_, testFuzz_, bound(, createSelectFork, setUp, slither, echidna, foundry.toml
- For each function: the normal case, the caller without the right (`vm.prank(stranger); vm.expectRevert(…)`, with the exact error), 0, the maximum, twice in a row.
- `testFuzz_Withdraw(uint256 amount)` with `amount = bound(amount, 1, max)`, not `vm.assume`, which throws away nearly everything.
- `invariant_SumOfBalancesNeverExceedsEther()` with a handler that calls the functions in any order: this is what finds the faults nobody thought of. Look at how many calls revert: if all, it tests nothing.
- `vm.createSelectFork(url, block)` with a fixed block for real tokens and oracles; `vm.warp` for time. A receiver that calls back, and a token that takes a fee, among the fakes.
- `testFail…` no longer exists since Foundry 1.0: `vm.expectRevert`.
- In CI: `forge fmt --check`, `forge build --sizes` (24576 bytes at most, unless the chain has raised it), `forge test`, `slither .`.

## Where people go wrong
kind: pitfalls
- `Order memory o = orders[id]; o.paid = true;` changes a copy: `storage`.
- A `mapping` gives 0 for what does not exist: keep a field that says it does. `delete` of a struct does not clear the mappings inside.
- Keys: `--account` with an encrypted keystore or a hardware wallet, never `PRIVATE_KEY` in `.env` for the real network.
