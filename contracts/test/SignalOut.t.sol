// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console} from "forge-std/Test.sol";
import {SignalOut, ITapeOutProcessor, IERC20} from "../src/SignalOut.sol";

interface IFactory {
    function createCPU(string calldata, string calldata, string calldata, uint256, uint256)
        external
        payable
        returns (address transistors, address circuits);
    function deployFee() external view returns (uint256);
    function bem() external view returns (address);
}

interface ITransistors {
    function mint(uint256 id, uint256 amount) external payable;
    function mintPrice() external view returns (uint256);
    function protocolFee() external view returns (uint256);
    function balanceOf(address, uint256) external view returns (uint256);
}

interface ICircuits is ITapeOutProcessor {
    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external payable returns (uint256);
    function TAPEOUT_FEE() external view returns (uint256);
    function circuitInfo(uint256) external view returns (uint32, uint32, uint32, uint32);
    function setApprovalForAll(address, bool) external;
}

interface IERC20x is IERC20 {
    function approve(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

/// Runs on a fork of X Layer mainnet: the real TapeOut factory, a real processor,
/// the real `step()`, and the real USD₮0 token.
contract SignalOutForkTest is Test {
    IFactory constant FACTORY = IFactory(0x1f09DAeFA827f02CBb40967cc91b259763760761);
    IERC20x constant USDT0 = IERC20x(0x779Ded0c9e1022225f8E0630b35a9b54bE713736);

    ICircuits circuits;
    uint256 chipId;
    SignalOut so;

    uint256 devicePk = 0xD3B1CE;
    address device;
    address payer = address(0xA11CE);
    address courierA = address(0xC0A);
    address courierB = address(0xC0B);
    address relayer = address(0x5E7);

    uint256 constant UNIT = 1e4; // 1 cent of a 6-decimal token

    function setUp() public {
        vm.createSelectFork(vm.envOr("XLAYER_RPC", string("https://rpc.xlayer.tech")));
        device = vm.addr(devicePk);

        bytes memory nl = vm.parseBytes(vm.parseJsonString(vm.readFile("../circuit/build/signalout-demo.json"), ".hex"));

        // 1. Our own processor (0.1 BEM), 2. transistors, 3. tape-out.
        IERC20x bem = IERC20x(FACTORY.bem());
        deal(address(bem), address(this), 1e9);
        bem.approve(address(FACTORY), type(uint256).max);
        (address tr, address ci) = FACTORY.createCPU{value: 0}("SignalOut", "SOUT", "Offline payment rule chips", 210000, 0);
        circuits = ICircuits(ci);
        ITransistors t = ITransistors(tr);
        uint256 pf = t.protocolFee();
        console.log("mintPrice", t.mintPrice(), "protocolFee", pf);
        bem.approve(tr, type(uint256).max);
        t.mint(0, 430);
        t.mint(1, 20);
        console.log("BEM spent (1e-8)", 1e9 - bem.balanceOf(address(this)));
        chipId = circuits.tapeout{value: circuits.TAPEOUT_FEE()}(nl, 16, 4);
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = circuits.circuitInfo(chipId);
        console.log("chip id", chipId);
        console.log("nIn/nOut/nState/gates", nIn, nOut, nState);
        console.log("gates", gates);

        so = new SignalOut(circuits, chipId, keccak256(nl), 100, USDT0, UNIT);

        deal(address(USDT0), payer, 100e6);
        vm.prank(payer);
        USDT0.approve(address(so), type(uint256).max);
    }

    receive() external payable {}

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    // ---------------------------------------------------------------- helpers
    function _open() internal returns (uint256 id) {
        vm.prank(payer);
        id = so.open(device, uint64(block.timestamp + 1 days));
    }

    function _slip(uint256 tab, uint8 seq, uint16 prevTotal, uint16 amount, bytes32 prevHash, address payee)
        internal
        view
        returns (SignalOut.Slip memory s, bytes memory sig, bytes32 h)
    {
        s = SignalOut.Slip(tab, seq, prevTotal, amount, prevHash, payee);
        h = so.slipHash(s);
        (uint8 v, bytes32 r, bytes32 ss) =
            vm.sign(devicePk, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)));
        sig = abi.encodePacked(r, ss, v);
    }

    function _settle(SignalOut.Slip memory s, bytes memory sig) internal {
        vm.prank(relayer);
        so.settle(s, sig);
    }

    // ------------------------------------------------------------------ tests
    function test_chip_on_chain_matches_policy() public view {
        (bool ok, uint16 nt, uint8 nc,) = so.runChip(0, 0, 30);
        assertTrue(ok);
        assertEq(nt, 30);
        assertEq(nc, 1);
        (ok,,,) = so.runChip(0, 0, 41); // over the single-payment limit
        assertFalse(ok);
        (ok,,,) = so.runChip(80, 2, 30); // over the offline cap
        assertFalse(ok);
        (ok,,,) = so.runChip(0, 5, 10); // sixth payment
        assertFalse(ok);
        (ok,,,) = so.runChip(0, 0, 0); // zero
        assertFalse(ok);
    }

    function test_gas_of_step() public view {
        uint256 g = gasleft();
        so.runChip(30, 1, 36);
        console.log("runChip gas", g - gasleft());
    }

    function test_honest_offline_session() public {
        uint256 tab = _open();
        uint16[4] memory amts = [uint16(30), 36, 24, 10];
        bytes32 prev;
        uint16 total;
        for (uint8 i = 0; i < 4; i++) {
            (SignalOut.Slip memory s, bytes memory sig, bytes32 h) =
                _slip(tab, i, total, amts[i], prev, i % 2 == 0 ? courierA : courierB);
            uint256 g = gasleft();
            _settle(s, sig);
            if (i == 0) console.log("settle gas", g - gasleft());
            prev = h;
            total += amts[i];
        }
        assertEq(USDT0.balanceOf(courierA), (30 + 24) * UNIT);
        assertEq(USDT0.balanceOf(courierB), (36 + 10) * UNIT);
        (,,, bool fraud,,,,) = so.tabs(tab);
        assertFalse(fraud);

        vm.warp(block.timestamp + 1 days + 3 days + 1);
        uint256 before = USDT0.balanceOf(payer);
        so.close(tab);
        assertEq(USDT0.balanceOf(payer) - before, (100 - 100) * UNIT + 200 * UNIT);
    }

    function test_out_of_order_sync_is_fine() public {
        uint256 tab = _open();
        (SignalOut.Slip memory s0, bytes memory g0, bytes32 h0) = _slip(tab, 0, 0, 40, 0, courierA);
        (SignalOut.Slip memory s1, bytes memory g1,) = _slip(tab, 1, 40, 40, h0, courierB);
        _settle(s1, g1); // courier B is online first
        _settle(s0, g0);
        (,,, bool fraud,,,,) = so.tabs(tab);
        assertFalse(fraud);
    }

    function test_replay_rejected() public {
        uint256 tab = _open();
        (SignalOut.Slip memory s, bytes memory sig,) = _slip(tab, 0, 0, 20, 0, courierA);
        _settle(s, sig);
        vm.expectRevert(SignalOut.Replay.selector);
        _settle(s, sig);
    }

    function test_chip_refuses_tampered_slip() public {
        uint256 tab = _open();
        // a hacked phone signs a slip over the single-payment limit
        (SignalOut.Slip memory s, bytes memory sig,) = _slip(tab, 0, 0, 60, 0, courierA);
        vm.expectRevert();
        _settle(s, sig);
    }

    function test_wrong_signer_rejected() public {
        uint256 tab = _open();
        SignalOut.Slip memory s = SignalOut.Slip(tab, 0, 0, 20, 0, courierA);
        bytes32 h = so.slipHash(s);
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(0xBAD, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)));
        vm.expectRevert(SignalOut.BadSignature.selector);
        _settle(s, abi.encodePacked(r, ss, v));
    }

    /// The classic offline attack: the same money to two receivers.
    function test_double_spend_caught_and_paid_from_bond() public {
        uint256 tab = _open();
        bytes32 prev;
        uint16 total;
        // Courier A receives a full honest chain: 40 + 40 + 20 = 100 (the cap).
        uint16[3] memory a = [uint16(40), 40, 20];
        SignalOut.Slip[3] memory sa;
        bytes[3] memory ga;
        for (uint8 i = 0; i < 3; i++) {
            bytes32 h;
            (sa[i], ga[i], h) = _slip(tab, i, total, a[i], prev, courierA);
            prev = h;
            total += a[i];
        }
        // The hacked phone rewinds to the start and pays courier B again.
        (SignalOut.Slip memory sb0, bytes memory gb0, bytes32 hb0) = _slip(tab, 0, 0, 40, 0, courierB);
        (SignalOut.Slip memory sb1, bytes memory gb1,) = _slip(tab, 1, 40, 30, hb0, courierB);

        for (uint8 i = 0; i < 3; i++) _settle(sa[i], ga[i]);
        _settle(sb0, gb0); // same seq 0, different slip -> fraud
        _settle(sb1, gb1);

        assertEq(USDT0.balanceOf(courierA), 100 * UNIT);
        assertEq(USDT0.balanceOf(courierB), 70 * UNIT, "courier B is made whole from the bond");
        (,,, bool fraud, address reporter,, uint256 bondLeft,) = so.tabs(tab);
        assertTrue(fraud);
        assertEq(reporter, relayer);
        assertEq(bondLeft, (200 - 70) * UNIT);
        assertTrue(so.cheater(payer));
        assertTrue(so.cheater(device));

        // the cheater cannot open a new tab, and the rest of the bond is slashed
        vm.prank(payer);
        vm.expectRevert(SignalOut.Cheater.selector);
        so.open(address(0xBEEF), uint64(block.timestamp + 1 days));
        vm.warp(block.timestamp + 5 days);
        uint256 before = USDT0.balanceOf(payer);
        uint256 sinkBefore = USDT0.balanceOf(so.PENALTY_SINK());
        so.close(tab);
        assertEq(USDT0.balanceOf(payer), before, "cheater gets nothing back");
        assertEq(USDT0.balanceOf(so.PENALTY_SINK()) - sinkBefore, 130 * UNIT);
    }

    /// Subtler attack: skip sequence numbers and lie about the running total.
    function test_rewound_total_with_gaps_caught() public {
        uint256 tab = _open();
        (SignalOut.Slip memory s0, bytes memory g0,) = _slip(tab, 0, 0, 40, 0, courierA);
        (SignalOut.Slip memory s2, bytes memory g2,) = _slip(tab, 2, 0, 40, bytes32(uint256(1)), courierB);
        (SignalOut.Slip memory s4, bytes memory g4,) = _slip(tab, 4, 0, 40, bytes32(uint256(2)), courierB);
        _settle(s0, g0);
        _settle(s2, g2); // claims total 0 after seq 0 already reached 40 -> fraud
        _settle(s4, g4);
        (,,, bool fraud,,,,) = so.tabs(tab);
        assertTrue(fraud);
        assertEq(USDT0.balanceOf(courierA) + USDT0.balanceOf(courierB), 120 * UNIT);
    }

    /// Fuzz: whatever a cheater signs, honest receivers are paid while the bond lasts,
    /// and the contract never pays more than it holds for the tab.
    function testFuzz_never_pays_more_than_locked(uint8[8] memory seqs, uint16[8] memory prevs, uint16[8] memory amts)
        public
    {
        uint256 tab = _open();
        uint256 paid;
        for (uint256 i = 0; i < 8; i++) {
            uint8 sq = seqs[i] % 6;
            uint16 pt = prevs[i] % 104;
            uint16 am = amts[i] % 46;
            (SignalOut.Slip memory s, bytes memory sig,) =
                _slip(tab, sq, pt, am, sq == 0 ? bytes32(0) : bytes32(uint256(i + 1)), courierA);
            vm.prank(relayer);
            try so.settle(s, sig) {
                paid += am;
            } catch {}
        }
        (,,,,, uint256 spendLeft, uint256 bondLeft,) = so.tabs(tab);
        assertEq(USDT0.balanceOf(courierA), (300 * UNIT) - spendLeft - bondLeft);
        assertLe(USDT0.balanceOf(courierA), 300 * UNIT);
    }
}
