# Taproot P2C Proof-of-Work Client (Testnet v4)

A Deno-first client that guides a user through generating a Taproot pay-to-contract (P2C) address for an arbitrary message `m`, watching for incoming funds on Bitcoin testnet v4, classifying the fee into privacy-preserving work tiers, and emitting a Nostr-like event containing a Circom/SnarkJS Groth16 proof (with a mock fallback when proving artifacts are missing).

This repo now includes both a CLI and a Fresh-powered browser UI that runs the entire flow in-browser (no server API calls).

## Requirements

- Deno v1.44+
- Node/npm if you want to compile the Circom circuit with `@solarity/hardhat-zkit`
- Network access to `https://mempool.space/testnet4/api`

## CLI usage

```
deno run --allow-net pow_client.ts --message "<m>" [--auto-sweep <dest>] [--poll 10000] [--fee-rate 2]
```

- Generates a new Taproot P2C address committing to `m`
- Waits for a funding transaction
- Computes the work tier from the fee and emits the Nostr-like event
- Optionally sweeps via Taproot key spend to `--auto-sweep`

## Browser UI (Fresh)

```
deno task dev
```

Open `http://localhost:8000` and walk through the same flow fully client-side in the browser:

1. Enter `m` and generate a fresh Taproot address.
2. Send testnet v4 funds to it.
3. Click **Check funding** to detect the spend and fee tier (directly from mempool.space).
4. Build the proof/event (optionally sweeping to another Taproot address with a chosen fee rate) entirely client-side.

Both the proof (base64) and the final Nostr-like event JSON are displayed. The frontend imports the same primitives as the CLI and executes everything client-side (address derivation, mempool polling, proof building, and optional sweeps). If the Groth16 artifacts are unavailable, the UI marks the proof as mock-only.

## Prover integration

`client_core.ts` exposes a `Prover` interface. The default `MockProver` emits a base64 JSON payload that includes the fee tier, P2C tweak, and raw transaction for debugging. The `ZkKitProver` uses the `groth16` bindings shipped with `@solarity/hardhat-zkit` to run Circom/SnarkJS proofs in the browser.

To ship a real proof path:

1. Install the Hardhat ZK toolkit:
   ```
   npm install --save-dev @solarity/hardhat-zkit
   ```
2. Author your circuit (a starter lives at `circuits/pow.circom`).
3. Generate the proving/verification artifacts (WASM + zkey) using the toolkit, then place them in `static/zk/pow.wasm` and `static/zk/pow.zkey` so the browser can fetch them.
4. The CLI and Fresh island will automatically prefer `ZkKitProver` and fall back to the mock if the artifacts cannot be loaded.
