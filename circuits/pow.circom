pragma circom 2.1.6;

include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/poseidon.circom";

// A minimal placeholder circuit: enforces fee >= threshold and derives a Poseidon-based
// nullifier-like output from txid and message hashes. Replace with a full transaction
// verification circuit when ready.
template PowCircuit() {
    // Private inputs
    signal input fee;
    signal input txid;
    signal input message;

    // Public inputs
    signal input threshold;
    signal output workTierOk;
    signal output pown;

    component cmp = GreaterEqThan(64);
    cmp.in[0] <== fee;
    cmp.in[1] <== threshold;
    workTierOk <== cmp.out;

    component poseidon = Poseidon(2);
    poseidon.inputs[0] <== txid;
    poseidon.inputs[1] <== message;
    pown <== poseidon.out;
}

component main = PowCircuit();
