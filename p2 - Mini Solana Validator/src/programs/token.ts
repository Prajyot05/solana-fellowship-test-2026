import { Ledger } from "../ledger";
import { TOKEN_PROGRAM_ID, MINT_SIZE, TOKEN_ACCOUNT_SIZE } from "../types";

export function executeTokenInstruction(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (data.length < 1) {
    throw new Error("Token instruction data too short");
  }

  const discriminator = data.readUInt8(0);

  switch (discriminator) {
    case 0:
    case 20:
      return initializeMint2(ledger, data, accountKeys, accountIndexes);
    case 1:
      return initializeAccount(ledger, accountKeys, accountIndexes);
    case 16:
    case 18:
      return initializeAccount3(ledger, data, accountKeys, accountIndexes);
    case 7:
      return mintTo(ledger, data, accountKeys, accountIndexes, signers);
    case 3:
      return tokenTransfer(ledger, data, accountKeys, accountIndexes, signers);
    case 12:
      return transferChecked(ledger, data, accountKeys, accountIndexes, signers);
    case 8:
      return burn(ledger, data, accountKeys, accountIndexes, signers);
    case 9:
      return closeAccount(ledger, accountKeys, accountIndexes, signers);
    default:
      throw new Error(`Unknown token instruction: ${discriminator}`);
  }
}

// --- Mint/Account data helpers ---

function readMint(data: Buffer) {
  return {
    mintAuthorityOption: data.readUInt32LE(0),
    mintAuthority: data.subarray(4, 36),
    supply: data.readBigUInt64LE(36),
    decimals: data.readUInt8(44),
    isInitialized: data.readUInt8(45),
    freezeAuthorityOption: data.readUInt32LE(46),
    freezeAuthority: data.subarray(50, 82),
  };
}

function writeMintSupply(data: Buffer, supply: bigint): void {
  data.writeBigUInt64LE(supply, 36);
}

function readTokenAccount(data: Buffer) {
  return {
    mint: data.subarray(0, 32),
    owner: data.subarray(32, 64),
    amount: data.readBigUInt64LE(64),
    delegateOption: data.readUInt32LE(72),
    delegate: data.subarray(76, 108),
    state: data.readUInt8(108),
    isNativeOption: data.readUInt32LE(109),
    isNative: data.readBigUInt64LE(113),
    delegatedAmount: data.readBigUInt64LE(121),
    closeAuthorityOption: data.readUInt32LE(129),
    closeAuthority: data.subarray(133, 165),
  };
}

function writeTokenAccountAmount(data: Buffer, amount: bigint): void {
  data.writeBigUInt64LE(amount, 64);
}

function pubkeyFromBytes(bytes: Buffer): string {
  const { PublicKey } = require("@solana/web3.js");
  return new PublicKey(bytes).toBase58();
}

// --- Instructions ---

function initializeAccount(
  ledger: Ledger,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 3) throw new Error("InitializeAccount requires at least 3 accounts");

  const tokenAccountKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];

  const tokenAccount = ledger.getAccount(tokenAccountKey);
  if (!tokenAccount) throw new Error("Token account does not exist");

  const { PublicKey } = require("@solana/web3.js");
  const mintPubkey = new PublicKey(mintKey);
  const ownerPubkey = new PublicKey(ownerKey);

  const tokenData = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  mintPubkey.toBuffer().copy(tokenData, 0);
  ownerPubkey.toBuffer().copy(tokenData, 32);
  tokenData.writeBigUInt64LE(0n, 64);
  tokenData.writeUInt32LE(0, 72);
  tokenData.writeUInt8(1, 108);
  tokenData.writeUInt32LE(0, 109);
  tokenData.writeBigUInt64LE(0n, 113);
  tokenData.writeBigUInt64LE(0n, 121);
  tokenData.writeUInt32LE(0, 129);

  tokenAccount.data = tokenData;
}

function initializeMint2(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 1) throw new Error("InitializeMint2 requires 1 account");
  if (data.length < 35) throw new Error("InitializeMint2 data too short");

  const mintKey = accountKeys[accountIndexes[0]];
  const mintAccount = ledger.getAccount(mintKey);
  if (!mintAccount) throw new Error("Mint account does not exist");
  if (mintAccount.data.length >= MINT_SIZE && mintAccount.data.readUInt8(45) === 1) {
    throw new Error("Mint already initialized");
  }

  const decimals = data.readUInt8(1);
  const mintAuthority = data.subarray(2, 34);
  const hasFreezeAuth = data.length > 35 ? data.readUInt8(34) : 0;
  const freezeAuthority = data.length >= 67 ? data.subarray(35, 67) : null;

  const mintData = Buffer.alloc(MINT_SIZE);
  mintData.writeUInt32LE(1, 0); // mintAuthorityOption = Some
  mintAuthority.copy(mintData, 4);
  mintData.writeBigUInt64LE(0n, 36); // supply
  mintData.writeUInt8(decimals, 44);
  mintData.writeUInt8(1, 45); // isInitialized
  mintData.writeUInt32LE(hasFreezeAuth ? 1 : 0, 46);
  if (hasFreezeAuth && freezeAuthority) {
    freezeAuthority.copy(mintData, 50);
  }

  mintAccount.data = mintData;
}

function initializeAccount3(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[]
): void {
  if (accountIndexes.length < 2) throw new Error("InitializeAccount3 requires 2 accounts");
  if (data.length < 33) throw new Error("InitializeAccount3 data too short");

  const tokenAccountKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const ownerBytes = data.subarray(1, 33);

  const tokenAccount = ledger.getAccount(tokenAccountKey);
  if (!tokenAccount) throw new Error("Token account does not exist");

  const { PublicKey } = require("@solana/web3.js");
  const mintPubkey = new PublicKey(mintKey);
  const ownerPubkey = new PublicKey(ownerBytes);

  const tokenData = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  mintPubkey.toBuffer().copy(tokenData, 0);
  ownerPubkey.toBuffer().copy(tokenData, 32);
  tokenData.writeBigUInt64LE(0n, 64); // amount
  tokenData.writeUInt32LE(0, 72); // delegateOption = None
  tokenData.writeUInt8(1, 108); // state = Initialized
  tokenData.writeUInt32LE(0, 109); // isNativeOption = None
  tokenData.writeBigUInt64LE(0n, 113); // isNative
  tokenData.writeBigUInt64LE(0n, 121); // delegatedAmount
  tokenData.writeUInt32LE(0, 129); // closeAuthorityOption = None

  tokenAccount.data = tokenData;
}

function mintTo(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("MintTo requires 3 accounts");
  if (data.length < 9) throw new Error("MintTo data too short");

  const mintKey = accountKeys[accountIndexes[0]];
  const destKey = accountKeys[accountIndexes[1]];
  const authorityKey = accountKeys[accountIndexes[2]];
  const amount = data.readBigUInt64LE(1);

  if (!signers.has(authorityKey)) {
    throw new Error("Mint authority must be a signer");
  }

  const mintAccount = ledger.getAccount(mintKey);
  if (!mintAccount || mintAccount.data.length < MINT_SIZE) {
    throw new Error("Invalid mint account");
  }

  const mint = readMint(mintAccount.data);
  if (mint.isInitialized !== 1) throw new Error("Mint not initialized");

  const expectedAuthority = pubkeyFromBytes(Buffer.from(mint.mintAuthority));
  if (expectedAuthority !== authorityKey) {
    throw new Error("Mint authority mismatch");
  }

  const destAccount = ledger.getAccount(destKey);
  if (!destAccount || destAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid destination token account");
  }

  const destToken = readTokenAccount(destAccount.data);
  const newAmount = destToken.amount + amount;
  writeTokenAccountAmount(destAccount.data, newAmount);

  const newSupply = mint.supply + amount;
  writeMintSupply(mintAccount.data, newSupply);
}

function tokenTransfer(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("Transfer requires 3 accounts");
  if (data.length < 9) throw new Error("Transfer data too short");

  const sourceKey = accountKeys[accountIndexes[0]];
  const destKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];
  const amount = data.readBigUInt64LE(1);

  if (!signers.has(ownerKey)) {
    throw new Error("Owner must be a signer");
  }

  const sourceAccount = ledger.getAccount(sourceKey);
  if (!sourceAccount || sourceAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid source token account");
  }

  const source = readTokenAccount(sourceAccount.data);
  if (pubkeyFromBytes(Buffer.from(source.owner)) !== ownerKey) {
    throw new Error("Source owner mismatch");
  }
  if (source.amount < amount) {
    throw new Error("Insufficient token balance");
  }

  const destAccount = ledger.getAccount(destKey);
  if (!destAccount || destAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid destination token account");
  }

  const dest = readTokenAccount(destAccount.data);
  writeTokenAccountAmount(sourceAccount.data, source.amount - amount);
  writeTokenAccountAmount(destAccount.data, dest.amount + amount);
}

function transferChecked(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 4) throw new Error("TransferChecked requires 4 accounts");
  if (data.length < 10) throw new Error("TransferChecked data too short");

  const sourceKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const destKey = accountKeys[accountIndexes[2]];
  const ownerKey = accountKeys[accountIndexes[3]];
  const amount = data.readBigUInt64LE(1);
  const decimals = data.readUInt8(9);

  const mintAccount = ledger.getAccount(mintKey);
  if (!mintAccount || mintAccount.data.length < MINT_SIZE) {
    throw new Error("Invalid mint account");
  }
  const mint = readMint(mintAccount.data);
  if (mint.decimals !== decimals) {
    throw new Error("Decimals mismatch");
  }

  if (!signers.has(ownerKey)) {
    throw new Error("Owner must be a signer");
  }

  const sourceAccount = ledger.getAccount(sourceKey);
  if (!sourceAccount || sourceAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid source token account");
  }

  const source = readTokenAccount(sourceAccount.data);
  if (pubkeyFromBytes(Buffer.from(source.owner)) !== ownerKey) {
    throw new Error("Source owner mismatch");
  }
  if (source.amount < amount) {
    throw new Error("Insufficient token balance");
  }

  const destAccount = ledger.getAccount(destKey);
  if (!destAccount || destAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid destination token account");
  }

  const dest = readTokenAccount(destAccount.data);
  writeTokenAccountAmount(sourceAccount.data, source.amount - amount);
  writeTokenAccountAmount(destAccount.data, dest.amount + amount);
}

function burn(
  ledger: Ledger,
  data: Buffer,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("Burn requires 3 accounts");
  if (data.length < 9) throw new Error("Burn data too short");

  const tokenAccountKey = accountKeys[accountIndexes[0]];
  const mintKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];
  const amount = data.readBigUInt64LE(1);

  if (!signers.has(ownerKey)) {
    throw new Error("Owner must be a signer");
  }

  const tokenAccount = ledger.getAccount(tokenAccountKey);
  if (!tokenAccount || tokenAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid token account");
  }

  const token = readTokenAccount(tokenAccount.data);
  if (pubkeyFromBytes(Buffer.from(token.owner)) !== ownerKey) {
    throw new Error("Token account owner mismatch");
  }
  if (token.amount < amount) {
    throw new Error("Insufficient token balance for burn");
  }

  writeTokenAccountAmount(tokenAccount.data, token.amount - amount);

  const mintAccount = ledger.getAccount(mintKey);
  if (!mintAccount || mintAccount.data.length < MINT_SIZE) {
    throw new Error("Invalid mint account");
  }
  const mint = readMint(mintAccount.data);
  writeMintSupply(mintAccount.data, mint.supply - amount);
}

function closeAccount(
  ledger: Ledger,
  accountKeys: string[],
  accountIndexes: number[],
  signers: Set<string>
): void {
  if (accountIndexes.length < 3) throw new Error("CloseAccount requires 3 accounts");

  const accountKey = accountKeys[accountIndexes[0]];
  const destKey = accountKeys[accountIndexes[1]];
  const ownerKey = accountKeys[accountIndexes[2]];

  if (!signers.has(ownerKey)) {
    throw new Error("Owner must be a signer");
  }

  const account = ledger.getAccount(accountKey);
  if (!account || account.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error("Invalid token account");
  }

  const token = readTokenAccount(account.data);
  if (pubkeyFromBytes(Buffer.from(token.owner)) !== ownerKey) {
    throw new Error("Token account owner mismatch");
  }
  if (token.amount > 0n) {
    throw new Error("Token account balance must be 0 to close");
  }

  const destAccount = ledger.getOrCreateAccount(destKey);
  destAccount.lamports += account.lamports;

  ledger.deleteAccount(accountKey);
}
