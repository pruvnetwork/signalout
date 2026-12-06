// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// TapeOut processor, read-only part (TAP-02 §6).
interface ITapeOutProcessor {
    function step(uint256 id, bytes calldata state, bytes calldata inputs)
        external
        view
        returns (bytes memory newState, bytes memory outputs);

    function netlist(uint256 id) external view returns (bytes memory);
}

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title SignalOut: payments that work when the signal is out.
/// @notice A payer locks a spendable balance and a bond. Offline, the payer's phone
/// runs the TapeOut rule chip locally and signs a chained payment slip; the receiver's
/// phone runs the same chip to check it. When anyone is back online, this contract
/// replays the slip on the same chip (`step`) and pays the receiver.
///
/// Honest slips can never spend more than the spendable balance: the chip caps the
/// running offline total, and the slips of one tab form a chain whose totals only grow.
/// Paying more than the balance therefore requires two slips that contradict each
/// other (same sequence number, or totals that do not fit the chain). The contract
/// detects that in `settle`, marks the tab as fraudulent and pays the shortfall
/// from the bond. Nobody holds the money but this contract; it has no owner.
contract SignalOut {
    // ------------------------------------------------------------------ chip
    ITapeOutProcessor public immutable processor;
    uint256 public immutable chipId;
    bytes32 public immutable chipHash; // keccak256 of the netlist bytes, pinned at deploy
    uint16 public immutable offlineCapCents; // the chip's OFFLINE_CAP
    uint8 public constant MAX_SEQ = 16; // count is a 4-bit field in the chip state

    // ----------------------------------------------------------------- money
    IERC20 public immutable token; // USD₮0 on X Layer (6 decimals)
    uint256 public immutable unit; // token units per cent
    uint256 public constant BOND_MULTIPLE = 2;
    uint256 public constant SETTLE_WINDOW = 3 days; // after expiry, for receivers to sync
    /// Where a cheater's remaining bond goes. Not to any participant: a cheater could
    /// play that participant. Burned by default.
    address public constant PENALTY_SINK = 0x000000000000000000000000000000000000dEaD;

    struct Tab {
        address owner;
        address deviceKey; // the phone's signing key
        uint64 expiry;
        bool fraud;
        address reporter; // first account whose settle exposed the fraud
        uint256 spendableLeft;
        uint256 bondLeft;
        bool closed;
    }

    struct Rec {
        bytes32 hash;
        bytes32 prevHash;
        uint16 prevTotal;
        uint16 newTotal;
    }

    struct Slip {
        uint256 tabId;
        uint8 seq; // == the chip's payment count before this payment
        uint16 prevTotal; // the chip's running total before this payment (cents)
        uint16 amount; // cents
        bytes32 prevHash; // hash of slip seq-1, zero for seq 0
        address payee;
    }

    uint256 public tabCount;
    mapping(uint256 => Tab) public tabs;
    mapping(uint256 => mapping(uint8 => Rec)) public recs;
    mapping(bytes32 => bool) public settled;
    mapping(address => bool) public cheater;

    event Opened(uint256 indexed tabId, address indexed owner, address deviceKey, uint256 spendable, uint256 bond, uint64 expiry);
    event Settled(uint256 indexed tabId, uint8 seq, address indexed payee, uint256 amount, uint256 fromBond, bytes32 slipHash);
    event FraudProven(uint256 indexed tabId, uint8 seq, address indexed reporter, bytes32 slipHash);
    event Closed(uint256 indexed tabId, uint256 toOwner, uint256 slashed);

    error BadTab();
    error Expired();
    error NotYet();
    error BadSignature();
    error Replay();
    error ChipSaysNo(bytes outputs);
    error BadSeq();
    error Cheater();
    error BadParams();

    constructor(
        ITapeOutProcessor processor_,
        uint256 chipId_,
        bytes32 chipHash_,
        uint16 offlineCapCents_,
        IERC20 token_,
        uint256 unit_
    ) {
        if (keccak256(processor_.netlist(chipId_)) != chipHash_) revert BadParams();
        processor = processor_;
        chipId = chipId_;
        chipHash = chipHash_;
        offlineCapCents = offlineCapCents_;
        token = token_;
        unit = unit_;
    }

    // ------------------------------------------------------------- payer side

    /// Lock the offline balance (exactly the chip's cap) and the bond (2x).
    function open(address deviceKey, uint64 expiry) external returns (uint256 tabId) {
        if (cheater[msg.sender] || cheater[deviceKey]) revert Cheater();
        if (deviceKey == address(0) || expiry < block.timestamp + 1 hours || expiry > block.timestamp + 30 days) {
            revert BadParams();
        }
        uint256 spendable = uint256(offlineCapCents) * unit;
        uint256 bond = spendable * BOND_MULTIPLE;
        tabId = ++tabCount;
        tabs[tabId] = Tab(msg.sender, deviceKey, expiry, false, address(0), spendable, bond, false);
        require(token.transferFrom(msg.sender, address(this), spendable + bond), "transfer");
        emit Opened(tabId, msg.sender, deviceKey, spendable, bond, expiry);
    }

    /// After expiry and the settle window: the owner gets what is left. If the tab
    /// was caught cheating, the remaining bond is slashed to PENALTY_SINK.
    function close(uint256 tabId) external {
        Tab storage t = tabs[tabId];
        if (t.owner == address(0) || t.closed) revert BadTab();
        if (block.timestamp <= uint256(t.expiry) + SETTLE_WINDOW) revert NotYet();
        t.closed = true;
        uint256 toOwner = t.spendableLeft;
        uint256 slashed;
        if (t.fraud) slashed = t.bondLeft;
        else toOwner += t.bondLeft;
        t.spendableLeft = 0;
        t.bondLeft = 0;
        if (toOwner > 0) require(token.transfer(t.owner, toOwner), "transfer");
        if (slashed > 0) require(token.transfer(PENALTY_SINK, slashed), "transfer");
        emit Closed(tabId, toOwner, slashed);
    }

    // ---------------------------------------------------------- receiver side

    function slipHash(Slip calldata s) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("SignalOut.Slip.v1"), block.chainid, address(this),
                s.tabId, s.seq, s.prevTotal, s.amount, s.prevHash, s.payee
            )
        );
    }

    /// The chip, as the contract runs it: (state, amount) -> (allow, newTotal).
    function runChip(uint16 prevTotal, uint8 count, uint16 amount)
        public
        view
        returns (bool allow, uint16 newTotal, uint8 newCount, bytes memory outputs)
    {
        bytes memory st = abi.encodePacked(uint8(prevTotal), uint8(prevTotal >> 8), count);
        bytes memory inp = abi.encodePacked(uint8(amount), uint8(amount >> 8));
        bytes memory ns;
        (ns, outputs) = processor.step(chipId, st, inp);
        allow = uint8(outputs[0]) & 1 == 1;
        newTotal = uint16(uint8(ns[0])) | (uint16(uint8(ns[1])) << 8);
        newCount = uint8(ns[2]) & 0x0f;
    }

    /// Anyone can submit a slip; the money always goes to the payee named in it.
    function settle(Slip calldata s, bytes calldata sig) external {
        Tab storage t = tabs[s.tabId];
        if (t.owner == address(0) || t.closed) revert BadTab();
        if (block.timestamp > uint256(t.expiry) + SETTLE_WINDOW) revert Expired();
        if (s.seq >= MAX_SEQ) revert BadSeq();

        bytes32 h = slipHash(s);
        if (settled[h]) revert Replay();
        if (_recover(h, sig) != t.deviceKey) revert BadSignature();

        // 1. The same chip the phones ran must allow this payment from the claimed state.
        (bool allow, uint16 newTotal,, bytes memory outs) = runChip(s.prevTotal, s.seq, s.amount);
        if (!allow) revert ChipSaysNo(outs);

        // 2. The slip must fit every slip of this tab already settled.
        bool fraud = _contradicts(s, h, newTotal);
        settled[h] = true;
        if (recs[s.tabId][s.seq].hash == bytes32(0)) {
            recs[s.tabId][s.seq] = Rec(h, s.prevHash, s.prevTotal, newTotal);
        } else {
            fraud = true; // two different slips with the same sequence number
        }
        if (fraud && !t.fraud) {
            t.fraud = true;
            t.reporter = msg.sender;
            cheater[t.owner] = true;
            cheater[t.deviceKey] = true;
            emit FraudProven(s.tabId, s.seq, msg.sender, h);
        }

        // 3. Pay: from the spendable balance, then (only possible after fraud) from the bond.
        uint256 owed = uint256(s.amount) * unit;
        uint256 fromSpendable = owed <= t.spendableLeft ? owed : t.spendableLeft;
        t.spendableLeft -= fromSpendable;
        uint256 fromBond;
        if (owed > fromSpendable) {
            // Honest slips fit in the spendable balance, so a shortfall implies fraud.
            assert(t.fraud);
            uint256 short = owed - fromSpendable;
            fromBond = short <= t.bondLeft ? short : t.bondLeft;
            t.bondLeft -= fromBond;
        }
        require(token.transfer(s.payee, fromSpendable + fromBond), "transfer");
        emit Settled(s.tabId, s.seq, s.payee, fromSpendable + fromBond, fromBond, h);
    }

    /// True if the slip cannot belong to the same honest chain as the settled ones.
    function _contradicts(Slip calldata s, bytes32 h, uint16 newTotal) internal view returns (bool) {
        if (s.seq == 0 && (s.prevTotal != 0 || s.prevHash != bytes32(0))) return true;
        mapping(uint8 => Rec) storage r = recs[s.tabId];
        for (uint8 j = 0; j < MAX_SEQ; j++) {
            if (j == s.seq) continue;
            Rec storage o = r[j];
            if (o.hash == bytes32(0)) continue;
            if (j < s.seq) {
                // totals only grow along the chain
                if (o.newTotal > s.prevTotal) return true;
                if (j + 1 == s.seq && (o.hash != s.prevHash || o.newTotal != s.prevTotal)) return true;
            } else {
                if (newTotal > o.prevTotal) return true;
                if (j == s.seq + 1 && (o.prevHash != h || o.prevTotal != newTotal)) return true;
            }
        }
        return false;
    }

    function _recover(bytes32 h, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 eh = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h));
        bytes32 r = bytes32(sig[0:32]);
        bytes32 sv = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        // reject malleable signatures
        if (uint256(sv) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        return ecrecover(eh, v, r, sv);
    }
}
