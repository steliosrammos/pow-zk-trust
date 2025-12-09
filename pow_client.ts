#!/usr/bin/env -S deno run --allow-net
import { getPublicKey } from "npm:@noble/secp256k1";
import { parse } from "https://deno.land/std@0.224.0/flags/mod.ts";
import {
  autoSweepIfRequested,
  buildProof,
  bytesToHex,
  calculateFee,
  classifyWorkTier,
  detectFundingTx,
  generateSession,
  MockProver,
  pretty,
} from "./client_core.ts";

async function main() {
  const args = parse(Deno.args, {
    string: ["message", "auto-sweep", "poll", "fee-rate"],
    boolean: ["help"],
    default: { poll: "10000", "fee-rate": "2" },
  });

  if (args.help || !args.message) {
    console.log(`Usage: deno run --allow-net pow_client.ts --message "<m>" [--auto-sweep <dest>] [--poll 10000] [--fee-rate 2]\n\n` +
      "Options:\n" +
      "  --message     Message m to commit to.\n" +
      "  --auto-sweep  Destination address for optional Taproot key-spend sweep.\n" +
      "  --poll        Poll interval (ms) for mempool checks; default 10000.\n" +
      "  --fee-rate    Fee rate (sats/vbyte) used for sweep estimation; default 2.\n" +
      "  --help        Show this help.\n");
    return;
  }

  const message = String(args.message);
  const poll = Number(args.poll);
  const feeRate = Number(args["fee-rate"]);

  const session = generateSession(message);
  console.log("=== Taproot P2C Details ===");
  console.log(`Internal pubkey: ${session.internalPubkeyHex}`);
  console.log(`Tweaked pubkey:  ${session.tweakedPubkeyHex}`);
  console.log(`Tweak (H(P||m)): ${session.tweakHex}`);
  console.log(`Address (testnet v4): ${session.address}`);
  console.log("Send testnet funds to this address to continue.\n");

  const tx = await detectFundingTx(session.address, poll);
  const fee = calculateFee(tx);
  const workTier = classifyWorkTier(fee);

  console.log("=== Proof Inputs ===");
  console.log(pretty({
    message,
    internalPubkey: session.internalPubkeyHex,
    tweakedPubkey: session.tweakedPubkeyHex,
    fundingTx: tx.txid,
    feeSats: fee,
    workTier,
  }));

  let prover = new MockProver();
  try {
    const { ZkKitProver } = await import("./client_core.ts");
    prover = new ZkKitProver();
    console.log("Using Circom/SnarkJS prover (artifacts fetched from /zk/pow.{wasm,zkey})");
  } catch (err) {
    console.log("Falling back to mock prover:", err);
  }

  const { proof, event } = await buildProof(prover, {
    tx,
    workTier,
    tweakHex: session.tweakHex,
    message,
  });

  console.log("\n=== Nostr-like Event ===");
  console.log(pretty(event));

  if (args["auto-sweep"]) {
    console.log("\nAttempting auto-sweep...");
    await autoSweepIfRequested(session.privKeyHex, session.address, String(args["auto-sweep"]), feeRate);
  }

  console.log("\nPrivate key (for sweep or prover testing):", session.privKeyHex);
  console.log("Internal pubkey re-derivation check:", bytesToHex(getPublicKey(session.privKeyHex, true)));
}

if (import.meta.main) {
  main();
}
