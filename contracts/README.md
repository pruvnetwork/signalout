# SignalOut contracts

`src/SignalOut.sol`: open / settle / close. `settle` replays the TapeOut rule chip on chain with `processor.step` and detects double spends.

Tests run on a fork of X Layer mainnet (real TapeOut factory, real USD₮0):

```bash
anvil --fork-url https://rpc.xlayer.tech --chain-id 196 --port 8546
XLAYER_RPC=http://127.0.0.1:8546 forge test
```

Deployed on X Layer mainnet: `0xd88634BaD2119BCC51675Ea85DE15370649A1Ac1` (chip #1 on processor `0xFeAc623d23146f6b423d7dBF4F757D0699EF66Ba`).
