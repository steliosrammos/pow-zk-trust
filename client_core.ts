import { bech32m } from "https://deno.land/x/bech32@v1.1.4/index.ts";
import { sha256 as nobleSha256, utils as nobleUtils, getPublicKey, Point } from "npm:@noble/secp256k1";

export const MEMPOOL_BASE = "https://mempool.space/testnet4/api";
export const FEE_BUCKETS = [
  { threshold: 1_000_000, label: "≥1M" },
  { threshold: 200_000, label: "≥200k" },
  { threshold: 50_000, label: "≥50k" },
  { threshold: 10_000, label: "≥10k" },
];

const textEncoder = new TextEncoder();

export type Hex = string;

export interface MempoolTx {
  txid: string;
  vin: Array<{ prevout: { value: number } }>;
  vout: Array<{ value: number; scriptpubkey_address?: string }>;
}

export interface GeneratedSession {
  message: string;
  privKeyHex: string;
  internalPubkeyHex: string;
  tweakedPubkeyHex: string;
  tweakHex: string;
  address: string;
}

export interface ProofContext {
  tx: MempoolTx;
  workTier: string;
  tweakHex: string;
  message: string;
}

export interface Prover {
  prove(ctx: ProofContext): Promise<string>;
  description: string;
}

export class MockProver implements Prover {
  description = "Mock base64-encoded JSON proof (replace with real prover)";

  async prove(ctx: ProofContext): Promise<string> {
    const privateView = {
      tx: ctx.tx,
      workTier: ctx.workTier,
      tweak: ctx.tweakHex,
      message: ctx.message,
      note: "Stub proof. Integrate an actual prover by implementing the Prover interface.",
    };
    const bytes = textEncoder.encode(JSON.stringify(privateView));
    return btoa(String.fromCharCode(...bytes));
  }
}

export interface ZkKitArtifacts {
  wasmUrl: string;
  zkeyUrl: string;
}

export class ZkKitProver implements Prover {
  description = "Circom/SnarkJS Groth16 prover via @solarity/hardhat-zkit";
  constructor(private artifacts: ZkKitArtifacts = { wasmUrl: "/zk/pow.wasm", zkeyUrl: "/zk/pow.zkey" }) {}

  async prove(ctx: ProofContext): Promise<string> {
    const snarkjsModule = await import("npm:@solarity/hardhat-zkit/snarkjs.js").catch(() =>
      import("npm:@solarity/hardhat-zkit/dist/snarkjs.js")
    );
    const groth16: any = (snarkjsModule as any).groth16 ?? (snarkjsModule as any).snarkjs?.groth16;
    if (!groth16) {
      throw new Error("groth16 bindings unavailable from @solarity/hardhat-zkit");
    }

    const witness = {
      fee: calculateFee(ctx.tx),
      threshold: Number(ctx.workTier.replace(/[^0-9]/g, "")) || 0,
      tweak: ctx.tweakHex,
      message: ctx.message,
      txid: ctx.tx.txid,
    };

    const { proof, publicSignals } = await groth16.fullProve(witness, this.artifacts.wasmUrl, this.artifacts.zkeyUrl);
    return btoa(JSON.stringify({ proof, publicSignals }));
  }
}

export function hexToBytes(hex: string): Uint8Array {
  return nobleUtils.hexToBytes(hex);
}

export function bytesToHex(bytes: Uint8Array): string {
  return nobleUtils.bytesToHex(bytes);
}

async function sha256(data: Uint8Array | string): Promise<Uint8Array> {
  const input = typeof data === "string" ? textEncoder.encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", input);
  return new Uint8Array(digest);
}

function xOnly(pub: Uint8Array): Uint8Array {
  return pub.slice(1);
}

function bech32mEncode(words: number[]): string {
  return bech32m.encode("tb", words, 90);
}

export function createTaprootAddress(internalPub: Uint8Array, message: string) {
  const tweakHash = nobleSha256(bytesToHex(internalPub) + bytesToHex(textEncoder.encode(message)));
  const tweakScalar = BigInt("0x" + tweakHash);
  const tweaked = Point.fromHex(internalPub).add(Point.BASE.multiply(tweakScalar));
  const taprootPub = tweaked.toRawBytes(true);
  const data = xOnly(taprootPub);
  const words = bech32m.toWords(data);
  const address = bech32mEncode([1, ...words]);
  return { address, tweakedPubkey: taprootPub, tweakHex: tweakHash };
}

export function classifyWorkTier(fee: number): string {
  const bucket = FEE_BUCKETS.find((b) => fee >= b.threshold);
  return bucket?.label ?? "<10k";
}

export async function buildEvent(message: string, txid: string, work: string, proof: string) {
  const txhInput = bytesToHex(await sha256(txid));
  const pownInput = bytesToHex(await sha256(txid + message));
  return {
    kind: 39001,
    tags: [
      ["m", message],
      ["pown", pownInput],
      ["txh", txhInput],
      ["work", work],
    ],
    content: proof,
  };
}

export function pretty(obj: unknown) {
  return JSON.stringify(obj, null, 2);
}

export async function fetchAddressTxs(address: string): Promise<MempoolTx[]> {
  const res = await fetch(`${MEMPOOL_BASE}/address/${address}/txs`);
  if (!res.ok) {
    throw new Error(`Failed to query mempool.space: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<MempoolTx[]>;
}

export async function fetchTx(txid: string): Promise<MempoolTx> {
  const res = await fetch(`${MEMPOOL_BASE}/tx/${txid}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch tx ${txid}: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<MempoolTx>;
}

export async function detectFundingTx(address: string, intervalMs: number): Promise<MempoolTx> {
  for (;;) {
    const txs = await fetchAddressTxs(address);
    const match = txs.find((tx) => tx.vout.some((v) => v.scriptpubkey_address === address));
    if (match) {
      return match;
    }
    console.log(`Waiting for funds to ${address}...`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export function calculateFee(tx: MempoolTx): number {
  const inputs = tx.vin.reduce((sum, vin) => sum + vin.prevout.value, 0);
  const outputs = tx.vout.reduce((sum, vout) => sum + vout.value, 0);
  return inputs - outputs;
}

export function generateSession(message: string): GeneratedSession {
  const privKeyHex = bytesToHex(nobleUtils.randomPrivateKey());
  const pubKey = getPublicKey(privKeyHex, true);
  const { address, tweakedPubkey, tweakHex } = createTaprootAddress(pubKey, message);
  return {
    message,
    privKeyHex,
    internalPubkeyHex: bytesToHex(pubKey),
    tweakedPubkeyHex: bytesToHex(tweakedPubkey),
    tweakHex,
    address,
  };
}

export async function buildProof(
  prover: Prover,
  ctx: ProofContext,
) {
  const proof = await prover.prove(ctx);
  const event = await buildEvent(ctx.message, ctx.tx.txid, ctx.workTier, proof);
  return { proof, event, prover: prover.description };
}

export async function autoSweepIfRequested(
  privKeyHex: string,
  sourceAddress: string,
  destination: string,
  feeRate: number,
) {
  const { default: bitcoin } = await import("npm:bitcoinjs-lib");
  const tinySecp = await import("npm:@bitcoinerlab/secp256k1");
  bitcoin.initEccLib(tinySecp); // enable schnorr

  const utxoRes = await fetch(`${MEMPOOL_BASE}/address/${sourceAddress}/utxo`);
  if (!utxoRes.ok) {
    throw new Error(`Failed to fetch UTXOs: ${utxoRes.status} ${utxoRes.statusText}`);
  }
  const utxos: Array<{ txid: string; vout: number; value: number }> = await utxoRes.json();
  if (utxos.length === 0) {
    console.log("No UTXOs to sweep.");
    return { sweepTxid: null, note: "No UTXOs available" };
  }

  const network = bitcoin.networks.testnet;
  const keyPair = bitcoin.ECPair.fromPrivateKey(Buffer.from(privKeyHex, "hex"), { network });
  const p2tr = bitcoin.payments.p2tr({ internalPubkey: Buffer.from(getPublicKey(privKeyHex).slice(1)) });

  const psbt = new bitcoin.Psbt({ network });

  let totalIn = 0;
  for (const utxo of utxos) {
    psbt.addInput({
      hash: utxo.txid,
      index: utxo.vout,
      witnessUtxo: {
        script: p2tr.output as Buffer,
        value: utxo.value,
      },
      tapInternalKey: p2tr.internalPubkey,
    });
    totalIn += utxo.value;
  }

  const estimatedSize = 180 + 68 * utxos.length;
  const fee = Math.ceil(estimatedSize * feeRate);
  const sendValue = totalIn - fee;
  if (sendValue <= 0) {
    console.log("Insufficient funds to cover fee for sweep.");
    return { sweepTxid: null, note: "Insufficient funds for sweep" };
  }

  psbt.addOutput({ address: destination, value: sendValue });
  psbt.signAllInputs(keyPair);
  psbt.finalizeAllInputs();
  const txHex = psbt.extractTransaction().toHex();

  const broadcast = await fetch(`${MEMPOOL_BASE}/tx`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: txHex,
  });

  if (broadcast.ok) {
    const txid = await broadcast.text();
    console.log(`Sweep broadcasted: ${txid}`);
    return { sweepTxid: txid };
  } else {
    console.log(`Failed to broadcast sweep: ${broadcast.status} ${broadcast.statusText}`);
    const body = await broadcast.text();
    console.log(body);
    return { sweepTxid: null, note: body || "Broadcast failed" };
  }
}
