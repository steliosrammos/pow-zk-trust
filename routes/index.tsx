import PowClient from "../islands/PowClient.tsx";

export default function Home() {
  return (
    <div>
      <h1>Taproot P2C PoW Client (Testnet v4)</h1>
      <p>
        Drive the Taproot pay-to-contract flow in a browser UI. Generate an address for message <code>m</code>,
        monitor mempool.space testnet v4 for funding, view proof inputs, and emit the Nostr-like proof/event JSON.
      </p>
      <PowClient />
    </div>
  );
}
