---
title: Smart contracts
about: Code that holds money, that everybody can call and nobody can correct: the ten risks, the usual forms of the faults, and how to test the invariants.
group: platform
cwe: 284, 841, 682, 252, 190, 347, 294, 665
owasp: SC01:2026, SC02:2026, SC03:2026, SC04:2026, SC05:2026, SC06:2026, SC07:2026, SC08:2026, SC09:2026, SC10:2026
checked: 2026-12
---
A contract is public, holds value, and every function is an entrance for anybody, also for another contract that calls it in the middle of its
work and with a fortune borrowed for one transaction. A fault cannot be repaired in silence: it is emptied first.

## What goes wrong
kind: danger
- Access: a function that mints, withdraws, changes the owner or initialises, left open. It is the first cause of loss.
- Rules of the business: each step is right and the sequence is not. The loss is in the accounts, not in the code.
- Price: the value of a token read from a pool that anybody can move within the same transaction, with money lent and given back at the end.
- Calls outwards: the contract called calls back before the balance has been written; or it fails, and nobody looks.
- Rounding: every division loses a little; in favour of the user, repeated a million times, it empties the box.
- Proxies: storage in another order after an update, an implementation that was never initialised, a function of update without a guard.
- Severity: critical if anybody can take or block funds; high if it takes a privileged account or a rare condition; medium for losses limited to who makes the mistake.

## How to recognise it in the code
kind: signs
when: onlyOwner, initializer, delegatecall, .call{value, .send(, .transfer(, transferFrom, tx.origin, block.timestamp, blockhash, prevrandao, ecrecover, selfdestruct, getReserves, slot0, latestRoundData, balanceOf(address(this)), UUPSUpgradeable, _authorizeUpgrade, abi.encodePacked, UncheckedAccount, invoke_signed, CpiContext, init_if_needed
- `external` or `public` without a check on who calls, on a function that writes. Names such as `init`, `set…`, `mint`, `sweep`, `rescue`, `migrate` first of all.
- `tx.origin` for a permission. Since EIP-7702 (2025) an ordinary account can also run code: `msg.sender == tx.origin` and `extcodesize == 0` no longer prove that there is no contract behind.
- A call outwards (`call`, `transfer` of a token with hooks such as ERC-777, `onERC721Received`) before the state is updated. The same in another function that reads the same state, or in a view that other contracts believe.
- `(bool ok, ) = x.call(…)` with `ok` not used; `IERC20(t).transfer(…)` without looking at the result: some tokens return `false`, others return nothing.
- `getReserves()`, `slot0`, `balanceOf(address(this))` as a price or as an amount: anybody can move them, also by sending tokens without asking.
- `latestRoundData()` without looking at `updatedAt`, at the sign and at the decimals.
- `ecrecover` that returns zero for a wrong signature; signatures without `nonce`, expiry, `chainid` and address of the contract; `abi.encodePacked` with two values of variable length before a hash.
- Randomness from `block.timestamp`, `blockhash`, `prevrandao`: who produces the block, or who may cancel their own transaction, chooses.
- Loops on lists that everybody can lengthen: one day the function costs more than a block.

## The safe way
kind: safe
when: ReentrancyGuard, nonReentrant, AccessControl, Ownable2Step, SafeERC20, SafeCast, forceApprove, EIP712, permit, price oracle, TWAP, slippage, timelock, multisig, upgradeable, storage gap, checks effects interactions, solidity, anchor
- Refuse by default: each function that writes says who may call it, or a comment says why anybody may.
- Order inside a function: checks, then the state, then calls outwards. A guard on top of it, not in its place.
- Pull and not push: each one withdraws their own. One that refuses the payment must not stop the others.
- Internal accounts for the amounts, not the balance seen at that moment. For tokens that keep a fee, count the difference before and after.
- Price from an independent oracle, with a maximum age and a band outside of which the contract stops; or an average on time long enough. The user gives a minimum accepted and an expiry.
- Multiply before dividing, round against who asks. In vaults with shares, a first deposit that protects from the inflation of the share (virtual shares).
- Privileged roles behind a multisig and a delay; a pause that stops the entrances but never the withdrawal of what belongs to the users.
- The fewer lines, the better: libraries already examined, at a fixed version, not copied and changed.

### for: solidity
```solidity
function withdraw(uint256 amount) external nonReentrant {
    balances[msg.sender] -= amount;                    // reverts if there is not enough (0.8+)
    (bool ok, ) = msg.sender.call{value: amount}("");  // last
    if (!ok) revert TransferFailed();
}
```
One exact version in the `pragma`, not `^0.8.0`. OpenZeppelin 5: `Ownable2Step`, `AccessControl`, `SafeERC20` (`forceApprove`), `SafeCast`, `EIP712`, `ECDSA.recover`, which refuses the zero address and the double form of the signature. Do not count on the 2300 gas of `transfer`. With proxies: `_disableInitializers()` in the constructor, `initializer` on `initialize`, a guard on `_authorizeUpgrade`, new variables only at the end or storage with a namespace (ERC-7201), and a comparison of the two layouts before each update. `selfdestruct` no longer deletes the code, unless in the transaction that creates it (Cancun).

### for: rust
Solana with Anchor: `Signer` for who must sign, `Account<'info, T>` that checks owner and type, `has_one` and `constraint` for the links between accounts, `seeds` with `bump` for derived addresses. Every `UncheckedAccount` with a `/// CHECK:` that is true. Check the program called through CPI with `Program<'info, T>`. After a CPI that changes an account, `reload()`. `init_if_needed` allows a second initialisation: avoid it. `checked_add` and `checked_mul`: in release the sum wraps unless `overflow-checks = true`. CosmWasm: `info.sender` checked in every branch of `execute`, addresses through `addr_validate`.

## How to prove it
kind: check
- Write the invariants before reading the code: the sum of the balances never exceeds what is held; nobody takes out more than they put in plus what they have earned; only X changes Y. Then test them with random sequences: `forge test` with `invariant_…`, Echidna or Medusa; Halmos or Certora for a proof.
- For each function that writes, a call from a stranger that must fail (`vm.prank`, `vm.expectRevert`).
- A test contract that calls back at the moment of payment, one that refuses the payment, one that returns `false`, a token with a fee.
- On a copy of the network (`--fork-url`) with the real tokens and oracles; a price moved in the same transaction must not give a profit.
- Update: deploy the old version, fill it, update, read everything again. Try to initialise the implementation directly.
- `slither .` and `aderyn .` for the known forms: read all the results, write why the others are not faults. They do not see faults of the accounts.
- A finding is proved with a test that shows balances before and after, in the local network. Never on the public one.

## What looks like it and is not
kind: not
- Functions `view` or `pure` without a check: they do not write. They count only if another contract trusts them in the middle of an operation.
- `block.timestamp` for expiries of hours or days: the few seconds that can be moved do not matter.
- `unchecked` around a counter already limited by the condition of the loop.
- The owner who has great powers, when it is declared and is a multisig with a delay: a risk of trust, to be written, not a fault of the code.
- A warning of a tool about reentrancy on a call to a contract of your own that calls nobody.
