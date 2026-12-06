# SignalOut

**Payments that work when the signal is out.** An offline payment rule chip on X Layer, built on TapeOut.

> TapeOut removed the server. SignalOut removes the network.

[中文说明](#中文) · Live site: https://signalout.vercel.app · Simulator: https://signalout.vercel.app/try.html · Video (≤ 3 min): https://youtu.be/gwzFY9Kbj9A

---

## The problem

A courier hands over a parcel in a basement shop. There is no signal, the card terminal spins, the customer has no cash, and the sale becomes an IOU.

Offline payments already exist, but they make the receiver trust the payer's phone. A tampered phone can spend the same balance twice, and nobody notices until it is too late.

## The idea

SignalOut takes the spending rule out of the phone's software and puts it in a **TapeOut circuit**.

- The circuit is taped out on X Layer: 430 NAND gates and 20 latches. Nobody can change it.
- The payer's phone runs **the same netlist bytes** offline before it signs a payment.
- The courier's phone runs them again to check the payment, still offline.
- When the courier is back online, the SignalOut contract **replays the chip on chain** with `processor.step` and pays out.

One rule, two places, same bits.

**Demo tier:** 1¢ ≤ amount ≤ $0.40 per payment, at most 5 payments, at most $1.00 offline in total.

## How it works

| Step | Network | What happens |
|---|---|---|
| 1. Lock | online | The payer locks $1.00 to spend plus a $2.00 bond (USD₮0) and registers a device key. |
| 2. Pay | **offline** | The courier shows a request QR. The payer's phone runs the chip; if it allows, the phone signs a slip that is chained to the previous one (seq, prevTotal, prevHash). |
| 3. Verify | **offline** | The courier's phone checks the device signature and runs the chip on the slip. |
| 4. Collect | online | `settle` replays the chip on chain, checks the slip against every slip of the tab already settled, and pays the courier. |

### If a phone cheats

A rooted phone can rewind its counter and spend the same money twice. SignalOut does not try to stop this on the phone; **it makes it provable**:

- Two slips with the same counter, or totals that contradict each other, cannot both be honest.
- The contract flags the tab and blacklists the owner and the device key.
- It pays the second courier **from the bond**.
- At close, the cheater's remaining bond is burned.

Honest slips always fit inside the locked amount. So a shortfall can only happen after fraud has been proven, and the contract asserts exactly that.

**Honest limit:** the 2× bond always covers one forked branch. A phone that forks more than twice can exceed the bond. That is why the roadmap moves the counter into secure hardware.

## Try it in 2 minutes

| Step | Do | You see |
|---|---|---|
| 1 | Open the **simulator** (`try.html`). No wallet is needed. | A payer phone and a courier phone side by side. |
| 2 | Load the payer, request **$0.30** on the courier phone, press **Pay**. | "Chip says yes", the slip crosses the air gap, the courier shows "Payment accepted". |
| 3 | Request **$0.45**. | "Chip says no: over $0.40 per payment". |
| 4 | Pay until $1.00 is spent, press **Hack: rewind the counter**, switch to Courier B and pay $0.40. | The hacked phone pays again offline, and the courier accepts it. |
| 5 | Press **Back online: collect everything**. | Courier A is paid normally. Fraud is proven on the double-spent slip, and Courier B is paid **from the bond**. |
| ✓ | Watch the log on every payment. | "X Layer's TapeOut processor ran the same decision": a live, free `processor.step` read on mainnet. |
| ★ | On the landing page, drag the sliders in **The chip**. | 450 gates light up, and X Layer is asked the same question live. |

Want it real? Open `app.html` on two phones, load a tab with OKX Wallet, then switch the payer phone to **airplane mode** and pay by QR.

## What is real, and what is not claimed

**Real**
- The rule chip is taped out on X Layer through TapeOut. Processor [`0xFeAc623d23146f6b423d7dBF4F757D0699EF66Ba`](https://www.oklink.com/xlayer/address/0xFeAc623d23146f6b423d7dBF4F757D0699EF66Ba), circuit `#1`.
- The phone runs the same netlist. The JS evaluator (`app/src/chip.js`, about 60 lines) is checked against the official TAP-02 `reference.py`.
- **Exhaustive check.** All 2³⁶ = 68,719,476,736 combinations of (amount, total, count) match the rule (`circuit/verify.py`, log in `circuit/build/verify.log`).
- Settlement replays the chip with `processor.step` on chain. The contract's constructor refuses to deploy unless the chip's on-chain bytes match.
- Double-spend detection and the bond payout are tested on a fork of X Layer mainnet, with the real TapeOut factory and USD₮0.
- The web app pays in airplane mode and can be installed (service worker).

**Not claimed**
- Phones exchange QR codes. There is no Bluetooth or NFC yet.
- The device key lives in browser storage, not in secure hardware.
- Spending more than two forked branches can exceed the bond.
- This is the demo tier only: $0.40 per payment, $1.00 offline.
- The simulator's final "collect" step replays the contract's rules in the browser. The on-chain run is in the table below.

## On X Layer mainnet

| What | Link |
|---|---|
| SignalOut processor (TapeOut) | [`0xFeAc623d23146f6b423d7dBF4F757D0699EF66Ba`](https://www.oklink.com/xlayer/address/0xFeAc623d23146f6b423d7dBF4F757D0699EF66Ba) |
| Rule chip (circuit ID) | `#1` |
| Tape-out transaction | [`0xead20fe1…`](https://www.oklink.com/xlayer/tx/0xead20fe1ace2b99578fc295148ba0c5465d98f07e34b60dbe28dc6ee352fc866) |
| SignalOut contract | [`0xd88634BaD2119BCC51675Ea85DE15370649A1Ac1`](https://www.oklink.com/xlayer/address/0xd88634BaD2119BCC51675Ea85DE15370649A1Ac1) |
| Load an offline balance | [`0x2d0dd697…`](https://www.oklink.com/xlayer/tx/0x2d0dd69765661d9d0830ab211cb5aee201861b1d5de40e6677b5102bab236314) |
| Collect an offline payment | [`0x8aff8739…`](https://www.oklink.com/xlayer/tx/0x8aff87398c346ca111474dce652c587e93c742df6ed6808cc5ab2d0b7e2d37a3) |
| Double spend caught, paid from bond | [`0x466ad705…`](https://www.oklink.com/xlayer/tx/0x466ad705c7c5b258c39cde5d87736735ce00820b79226e9c5afa4441cf1f0fb3) |

Token: USD₮0 `0x779Ded0c9e1022225f8E0630b35a9b54bE713736`. TapeOut factory: `0x1f09DAeFA827f02CBb40967cc91b259763760761`.

## Numbers

| | |
|---|---|
| Chip | 430 NAND + 20 LATCH, 16 input bits, 20 state bits, 4 outputs, 3,090 bytes |
| `processor.step` | about 1.06M gas |
| `settle` (including chip replay) | about 1.25M gas, under $0.01 at X Layer gas prices |
| Contract tests | 10/10 on a mainnet fork, plus a fuzz test that payouts never exceed the locked amount |
| Network calls needed to pay | 0 |

## Repository

```
circuit/    gen.py (netlist builder), verify.py (reference + exhaustive check), TAP-02 reference files
contracts/  SignalOut.sol, fork tests (Foundry)
app/        landing (index.html), simulator (try.html), phone app (app.html), one-time setup (setup.html)
```

### Run it

```bash
# chip
cd circuit && python3 gen.py && python3 verify.py --quick     # drop --quick for the 2^36 check (~20 min on 8 cores)

# contracts (fork of X Layer mainnet)
anvil --fork-url https://rpc.xlayer.tech --chain-id 196 --port 8546
cd contracts && XLAYER_RPC=http://127.0.0.1:8546 forge test

# app
cd app && npm install && node build.mjs && cd dist && python3 -m http.server 8080
```

## Ecosystem use

- **TapeOut processor:** our own, created through the TapeOut factory, with transistors minted for the chip.
- **TAP-02 netlist:** checked with the official reference evaluator, and exhaustively.
- **`processor.step`:** the contract replays the chip at settlement. The site and simulator also ask it live through a free `eth_call`.
- **USD₮0 on X Layer:** balances, payouts and bonds.

## Roadmap

1. Android StrongBox key with a hardware monotonic counter, which closes the more-than-two-forks gap.
2. TAP-21 proof-verified reads for cheaper settlement.
3. Merchant tiers as separate chips ($20, $100), selectable per wallet.
4. Bluetooth / NFC handoff in place of QR.
5. A native app with on-device AI through Tether's [QVAC](https://qvac.tether.io/): the courier says "thirty cents" to create a request, and courier and customer get offline translation. The payment rule stays in the chip; voice and translation run on the phone, with no network.

## Built during the hackathon

All code in this repository was written during TapeOut Accelerate (December 2026): the circuit generator, the verifier, the contract, the tests, the site, the simulator and the app.

Third-party parts: [viem](https://viem.sh), [qrcode](https://github.com/soldair/node-qrcode), [jsQR](https://github.com/cozmo/jsQR), Inter / Space Grotesk / JetBrains Mono fonts (Fontsource), Foundry, and TAP-02 `reference.py` and test vectors from the TapeOut TAPs repository.

---

<a id="中文"></a>

## 中文

**没有信号，照样能付款。** SignalOut 是部署在 X Layer 上、基于 TapeOut 构建的离线支付规则芯片。

> TapeOut 去掉了服务器，SignalOut 去掉了网络。

### 问题
骑手在地下室的小店交付包裹，没有信号，刷卡机一直转圈，顾客没带现金。现有的离线支付要求收款方信任付款方的手机，而被篡改的手机可以把同一笔余额花两次。

### 思路
我们把消费规则从手机软件中拿出来，刻进一枚 TapeOut 电路（430 个与非门、20 个锁存器），流片到 X Layer 上，之后无人能改。
- 付款方手机离线运行**同一份网表字节**后签名。
- 骑手手机离线再运行一次进行核对。
- 骑手恢复联网后，SignalOut 合约通过 `processor.step` **在链上重放芯片**，然后付款。

一条规则，两处运行，比特相同。演示档位：单笔 1 美分至 0.40 美元，最多 5 笔，离线总额不超过 1.00 美元。

### 防作弊
被 root 的手机可以回滚计数器，把钱花两次。SignalOut 让这种行为**可被证明**：
- 两张计数器相同、或总额相互矛盾的凭证不可能同时成立。
- 合约标记账户，拉黑机主和设备密钥。
- 第二位骑手**由保证金赔付**。
- 关闭时，作弊者剩余的保证金被销毁。

坦白说明：2 倍保证金始终覆盖一次分叉；分叉超过两次可能超出保证金，因此路线图中的下一步是硬件计数器。

### 两分钟体验
1. 打开**模拟器**（`try.html`），无需钱包。
2. 充值后，在骑手手机上发起 0.30 美元收款并付款：芯片通过，骑手接收。
3. 发起 0.45 美元：芯片拒绝（超过单笔限额）。
4. 花满 1.00 美元后点击“篡改：回滚计数器”，切换到骑手 B 再付 0.40 美元。
5. 点击“恢复联网：全部收款”：链上证实作弊，骑手 B 由保证金赔付。
6. 每次付款时，日志都会显示 X Layer 上真实 TapeOut 处理器的实时判断（免费只读调用）。

### 已实现 / 未声称
**已实现**
- 芯片已通过 TapeOut 在 X Layer 流片。
- 手机端求值器已与官方 TAP-02 参考实现核对，并对全部 68,719,476,736 种输入完成穷举验证。
- 结算时在链上重放芯片。
- 双花检测与保证金赔付已在主网分叉上测试。
- 网页应用在飞行模式下可付款。

**未声称**
- 暂不支持蓝牙或 NFC。
- 设备密钥不在安全硬件中。
- 分叉超过两次可能超出保证金。
- 仅为演示档位。

### 路线图
1. Android StrongBox 密钥与硬件计数器。
2. TAP-21 证明验证读取。
3. 以独立芯片提供商户档位。
4. 以蓝牙 / NFC 替代二维码。
5. 原生应用接入 Tether 的 [QVAC](https://qvac.tether.io/) 端侧 AI：骑手说出“三十美分”即可发起收款，骑手与顾客之间离线翻译。支付规则仍在芯片中，语音与翻译在手机上运行，无需网络。

本仓库全部代码均在 TapeOut Accelerate 黑客松期间（2026 年 12 月）编写。
