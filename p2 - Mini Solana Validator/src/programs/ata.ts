import { PublicKey } from "@solana/web3.js";
import { Ledger } from "../ledger";
import {
  TOKEN_PROGRAM_ID,
  ATA_PROGRAM_ID,
  TOKEN_ACCOUNT_SIZE,
} from "../types";

export function executeAtaInstruction(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 6) {
    throw new Error("Create ATA requires 6 accounts");
  }

  const isIdempotent = data.length >= 1 && data.readUInt8(0) === 1;

  const payerKey = accountKeys[accountIndexes[0]];
  const ataKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];
  const mintKey = accountKeys[accountIndexes[3]];

  if (!signers.has(payerKey)) {
    throw new Error("Payer must be a signer");
  }

  const [derivedAta] = PublicKey.findProgramAddressSync(
    [
      new PublicKey(ownerKey).toBuffer(),
      new PublicKey(TOKEN_PROGRAM_ID).toBuffer(),
      new PublicKey(mintKey).toBuffer(),
    ],
    new PublicKey(ATA_PROGRAM_ID)
  );

  if (derivedAta.toBase58() !== ataKey) {
    throw new Error("Derived ATA address does not match provided account");
  }

  const existing = ledger.getAccount(ataKey);
  if (existing && (existing.lamports > 0 || existing.data.length > 0)) {
    if (isIdempotent) return;
    throw new Error("ATA already exists");
  }

  const rentExemptLamports = (TOKEN_ACCOUNT_SIZE + 128) * 2;
  const payerAccount = ledger.getOrCreateAccount(payerKey);
  if (payerAccount.lamports < rentExemptLamports) {
    throw new Error("Insufficient funds to create ATA");
  }
  payerAccount.lamports -= rentExemptLamports;

  const mintPubkey = new PublicKey(mintKey);
  const ownerPubkey = new PublicKey(ownerKey);

  const tokenData = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  mintPubkey.toBuffer().copy(tokenData, 0);
  ownerPubkey.toBuffer().copy(tokenData, 32);
  tokenData.writeBigUInt64LE(0n, 64); // amount
  tokenData.writeUInt32LE(0, 72); // delegateOption = None
  tokenData.writeUInt8(1, 108); // state = Initialized
  tokenData.writeUInt32LE(0, 109); // isNativeOption = None
  tokenData.writeBigUInt64LE(0n, 113);
  tokenData.writeBigUInt64LE(0n, 121); // delegatedAmount
  tokenData.writeUInt32LE(0, 129); // closeAuthorityOption = None

  ledger.setAccount(ataKey, {
    lamports: rentExemptLamports,
    data: tokenData,
    owner: TOKEN_PROGRAM_ID,
    executable: false,
    rentEpoch: 0,
  });
}
