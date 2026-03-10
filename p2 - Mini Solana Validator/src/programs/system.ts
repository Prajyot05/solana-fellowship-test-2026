import { Ledger } from "../ledger";
import { SYSTEM_PROGRAM_ID } from "../types";

export function executeSystemInstruction(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (data.length < 4) {
    throw new Error("System instruction data too short");
  }

  const discriminator = data.readUInt32LE(0);

  switch (discriminator) {
    case 0:
      return createAccount(ledger, data, accountKeys, accountIndexes, signers);
    case 2:
      return transfer(ledger, data, accountKeys, accountIndexes, signers);
    default:
      throw new Error(`Unknown system instruction: ${discriminator}`);
  }
}

function createAccount(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 2) {
    throw new Error("CreateAccount requires 2 accounts");
  }
  if (data.length < 52) {
    throw new Error("CreateAccount data too short");
  }

  const payer = accountKeys[accountIndexes[0]];
  const newAccount = accountKeys[accountIndexes[1]];

  const lamports = Number(data.readBigUInt64LE(4));
  const space = Number(data.readBigUInt64LE(12));
  const ownerBytes = data.subarray(20, 52);

  const { PublicKey } = require("@solana/web3.js");
  const owner = new PublicKey(ownerBytes).toBase58();

  if (!signers.has(payer)) {
    throw new Error("Payer must be a signer");
  }
  if (!signers.has(newAccount)) {
    throw new Error("New account must be a signer");
  }

  const existing = ledger.getAccount(newAccount);
  if (existing && (existing.lamports > 0 || existing.data.length > 0)) {
    throw new Error("Account already exists");
  }

  const payerAccount = ledger.getOrCreateAccount(payer);
  if (payerAccount.lamports < lamports) {
    throw new Error("Insufficient funds for CreateAccount");
  }

  payerAccount.lamports -= lamports;

  ledger.setAccount(newAccount, {
    lamports,
    data: Buffer.alloc(space),
    owner,
    executable: false,
    rentEpoch: 0,
  });
}

function transfer(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 2) {
    throw new Error("Transfer requires 2 accounts");
  }
  if (data.length < 12) {
    throw new Error("Transfer data too short");
  }

  const from = accountKeys[accountIndexes[0]];
  const to = accountKeys[accountIndexes[1]];
  const lamports = Number(data.readBigUInt64LE(4));

  if (!signers.has(from)) {
    throw new Error("Source must be a signer");
  }

  const fromAccount = ledger.getOrCreateAccount(from);
  if (fromAccount.lamports < lamports) {
    throw new Error("Insufficient funds for transfer");
  }

  const toAccount = ledger.getOrCreateAccount(to);

  fromAccount.lamports -= lamports;
  toAccount.lamports += lamports;
}
