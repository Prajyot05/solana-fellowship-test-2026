import { Transaction, PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Ledger } from "./ledger";
import {
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ATA_PROGRAM_ID,
} from "./types";
import { executeSystemInstruction } from "./programs/system";
import { executeTokenInstruction } from "./programs/token";
import { executeAtaInstruction } from "./programs/ata";

export function processTransaction(
  store: Ledger,
  encodedTx: string
): string {
  const txBytes = Buffer.from(encodedTx, "base64");
  const tx = Transaction.from(txBytes);

  const txMessage = tx.serializeMessage();
  const signers = new Set<string>();

  const numSignatures = tx.signatures.length;
  for (let i = 0; i < numSignatures; i++) {
    const sig = tx.signatures[i];
    const pubkeyStr = sig.publicKey.toBase58();
    const signatureBytes = sig.signature;

    if (!signatureBytes || signatureBytes.every((b) => b === 0)) {
      throw new Error(`Missing signature for ${pubkeyStr}`);
    }

    const valid = nacl.sign.detached.verify(
      txMessage,
      signatureBytes,
      sig.publicKey.toBytes()
    );
    if (!valid) {
      throw new Error(`Invalid signature for ${pubkeyStr}`);
    }

    signers.add(pubkeyStr);
  }

  const recentBlockhash = tx.recentBlockhash;
  if (!recentBlockhash || !store.isValidBlockhash(recentBlockhash)) {
    throw new Error("Invalid or unknown blockhash");
  }

  const accountKeyStrings = tx.compileMessage().accountKeys.map((k) => k.toBase58());

  const snapshot = store.snapshotAccounts();
  try {
    for (const instruction of tx.instructions) {
    const programIdStr = instruction.programId.toBase58();
    const instrData = instruction.data;
    const instrAccountIndexes = instruction.keys.map((k) => {
      const idx = accountKeyStrings.indexOf(k.pubkey.toBase58());
      if (idx === -1) throw new Error(`Account ${k.pubkey.toBase58()} not in message`);
      return idx;
    });

    switch (programIdStr) {
      case SYSTEM_PROGRAM_ID:
        executeSystemInstruction(
          store,
          instrData,
          accountKeyStrings,
          instrAccountIndexes,
          signers
        );
        break;
      case TOKEN_PROGRAM_ID:
        executeTokenInstruction(
          store,
          instrData,
          accountKeyStrings,
          instrAccountIndexes,
          signers
        );
        break;
      case ATA_PROGRAM_ID:
        executeAtaInstruction(
          store,
          instrData,
          accountKeyStrings,
          instrAccountIndexes,
          signers
        );
        break;
      default:
        throw new Error(`Unknown program: ${programIdStr}`);
    }
  }
    store.restoreAccounts(snapshot);
    ledger.restoreAccounts(snapshot);
    throw err;
  }
  store.incrementSlot();

  const firstSig = bs58.encode(tx.signatures[0].signature!);
  store.recordSignature(firstSig, null);
  return firstSig;
  return firstSig;
}
