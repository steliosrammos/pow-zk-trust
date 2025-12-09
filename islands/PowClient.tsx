import { useEffect, useMemo, useState } from "preact/hooks";
import {
  autoSweepIfRequested,
  buildProof as buildProofArtifact,
  calculateFee,
  classifyWorkTier,
  fetchAddressTxs,
  generateSession,
  MockProver,
  type Prover,
  type GeneratedSession,
  type MempoolTx,
} from "../client_core.ts";

interface FundingStatus {
  found: boolean;
  tx?: MempoolTx;
  fee?: number;
  workTier?: string;
}

interface ProofResult {
  proof: string;
  event: unknown;
  workTier: string;
  txid: string;
  sweepTxid?: string | null;
  sweepNote?: string;
}

const defaultMessage = "hello nostr pow";

export default function PowClient() {
  const [message, setMessage] = useState(defaultMessage);
  const [session, setSession] = useState<GeneratedSession | null>(null);
  const [funding, setFunding] = useState<FundingStatus>({ found: false });
  const [polling, setPolling] = useState(false);
  const [proof, setProof] = useState<ProofResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoSweep, setAutoSweep] = useState("");
  const [feeRate, setFeeRate] = useState("2");
  const [usingMockProver, setUsingMockProver] = useState(false);

  const canBuildProof = useMemo(() => funding.found && session, [funding.found, session]);

  const createSession = () => {
    setError(null);
    setProof(null);
    setFunding({ found: false });
    setSession(generateSession(message));
  };

  const checkFunding = async () => {
    if (!session) return;
    setPolling(true);
    setError(null);
    try {
      const txs = await fetchAddressTxs(session.address);
      const match = txs.find((tx) => tx.vout.some((v) => v.scriptpubkey_address === session.address));
      if (!match) {
        setFunding({ found: false });
      } else {
        const fee = calculateFee(match);
        const workTier = classifyWorkTier(fee);
        setFunding({ found: true, tx: match, fee, workTier });
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setPolling(false);
    }
  };

  const buildProof = async () => {
    if (!session || !funding.tx || !funding.workTier) return;
    setError(null);
    try {
      let prover: Prover = new MockProver();
      try {
        const { ZkKitProver } = await import("../client_core.ts");
        prover = new ZkKitProver();
        setUsingMockProver(false);
      } catch (err) {
        console.warn("ZK prover unavailable, falling back to mock", err);
        setUsingMockProver(true);
      }

      const { proof, event } = await buildProofArtifact(prover, {
        tx: funding.tx,
        workTier: funding.workTier,
        tweakHex: session.tweakHex,
        message,
      });

      let sweepTxid: string | null | undefined;
      let sweepNote: string | undefined;
      if (autoSweep) {
        const sweepResult = await autoSweepIfRequested(
          session.privKeyHex,
          session.address,
          autoSweep,
          Number(feeRate) || 2,
        );
        sweepTxid = sweepResult.sweepTxid;
        sweepNote = sweepResult.note;
      }

      setProof({
        proof,
        event,
        workTier: funding.workTier,
        txid: funding.tx.txid,
        sweepTxid,
        sweepNote,
      });
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    createSession();
  }, []);

  return (
    <section>
      <label>
        Message m
        <input
          type="text"
          value={message}
          onInput={(e) => setMessage((e.target as HTMLInputElement).value)}
        />
      </label>
      <button onClick={createSession}>Generate address</button>

      {session && (
        <div>
          <h2>Taproot P2C (testnet v4)</h2>
          <p><strong>Address:</strong> {session.address}</p>
          <p><strong>Internal pubkey:</strong> {session.internalPubkeyHex}</p>
          <p><strong>Tweaked pubkey:</strong> {session.tweakedPubkeyHex}</p>
          <p><strong>Tweak:</strong> {session.tweakHex}</p>
          <p class="note">Private key (keep safe): {session.privKeyHex}</p>
        </div>
      )}

      <div>
        <button onClick={checkFunding} disabled={!session || polling}>
          {polling ? "Checking..." : "Check funding"}
        </button>
        {funding.found && funding.tx && (
          <div>
            <h3>Funding detected</h3>
            <p><strong>txid:</strong> {funding.tx.txid}</p>
            <p><strong>Work tier:</strong> {funding.workTier}</p>
            <p><strong>Fee (sats):</strong> {funding.fee}</p>
          </div>
        )}
        {!funding.found && session && <p>No funding detected yet.</p>}
      </div>

      <div>
        <h3>Optional sweep</h3>
        <label>
          Destination address
          <input
            type="text"
            value={autoSweep}
            onInput={(e) => setAutoSweep((e.target as HTMLInputElement).value)}
            placeholder="tb1..."
          />
        </label>
        <label>
          Fee rate (sats/vbyte)
          <input
            type="number"
            value={feeRate}
            onInput={(e) => setFeeRate((e.target as HTMLInputElement).value)}
            min={1}
          />
        </label>
      </div>

      <div>
        <button onClick={buildProof} disabled={!canBuildProof}>Build proof + event</button>
      </div>

      {proof && (
        <div>
          <h3>Proof outputs</h3>
          {usingMockProver && (
            <p class="error">Warning: real Circom/SnarkJS artifacts not found; mock proof emitted.</p>
          )}
          <p><strong>Txid:</strong> {proof.txid}</p>
          <p><strong>Work tier:</strong> {proof.workTier}</p>
          {proof.sweepTxid && <p><strong>Sweep txid:</strong> {proof.sweepTxid}</p>}
          {proof.sweepNote && <p><strong>Sweep note:</strong> {proof.sweepNote}</p>}
          <details open>
            <summary>Proof (base64)</summary>
            <pre>{proof.proof}</pre>
          </details>
          <details open>
            <summary>Nostr-like event</summary>
            <pre>{JSON.stringify(proof.event, null, 2)}</pre>
          </details>
        </div>
      )}

      {error && <p class="error">{error}</p>}
    </section>
  );
}
