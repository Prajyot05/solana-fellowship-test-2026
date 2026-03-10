import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { randomBytes } from "crypto";
import { Ledger } from "./ledger";
import { processTransaction } from "./transaction";
import { JsonRpcResponse, TOKEN_PROGRAM_ID, TOKEN_ACCOUNT_SIZE, MINT_SIZE } from "./types";

export class RpcHandler {
  private store: Ledger;

  constructor(store: Ledger) {
    this.store = store;
  }

  handle(method: string, params: any[], id: number | string | null): JsonRpcResponse {
    try {
      switch (method) {
        case "getVersion":
          return this.success(id, { "solana-core": "1.18.0", "feature-set": 1 });
        case "getSlot":
          return this.success(id, this.store.getSlot());
        case "getBlockHeight":
          return this.success(id, this.store.getBlockHeight());
        case "getHealth":
          return this.success(id, "ok");
        case "getLatestBlockhash":
          return this.getLatestBlockhash(id);
        case "getBalance":
          return this.getBalance(id, params);
        case "getAccountInfo":
          return this.getAccountInfo(id, params);
        case "getMinimumBalanceForRentExemption":
          return this.getMinimumBalanceForRentExemption(id, params);
        case "getTokenAccountBalance":
          return this.getTokenAccountBalance(id, params);
        case "getTokenAccountsByOwner":
          return this.getTokenAccountsByOwner(id, params);
        case "requestAirdrop":
          return this.requestAirdrop(id, params);
        case "sendTransaction":
          return this.sendTransaction(id, params);
        case "getSignatureStatuses":
          return this.getSignatureStatuses(id, params);
        case "simulateTransaction":
          return this.simulateTransaction(id, params);
        case "getFeeForMessage":
          return this.getFeeForMessage(id, params);
        default:
          return this.error(id, -32601, "Method not found");
      }
    } catch (e: any) {
      return this.error(id, -32603, e.message || "Internal error");
    }
  }

  private success(id: any, result: any): JsonRpcResponse {
    return { jsonrpc: "2.0", id, result };
  }

  private error(id: any, code: number, message: string): JsonRpcResponse {
    return { jsonrpc: "2.0", id, error: { code, message } };
  }

  private getLatestBlockhash(id: any): JsonRpcResponse {
    const blockhash = this.store.generateBlockhash();
    return this.success(id, {
      context: { slot: this.store.getSlot() },
      value: {
        blockhash,
        lastValidBlockHeight: this.store.getBlockHeight() + 150,
      },
    });
  }

  private getBalance(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1) {
      return this.error(id, -32602, "Invalid params: missing pubkey");
    }
    const pubkey = params[0];
    if (!this.isValidPubkey(pubkey)) {
      return this.error(id, -32602, "Invalid params: invalid pubkey");
    }

    const account = this.store.getAccount(pubkey);
    return this.success(id, {
      context: { slot: this.store.getSlot() },
      value: account ? account.lamports : 0,
    });
  }

  private getAccountInfo(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1) {
      return this.error(id, -32602, "Invalid params: missing pubkey");
    }
    const pubkey = params[0];
    if (!this.isValidPubkey(pubkey)) {
      return this.error(id, -32602, "Invalid params: invalid pubkey");
    }

    const account = this.store.getAccount(pubkey);
    if (!account) {
      return this.success(id, {
        context: { slot: this.store.getSlot() },
        value: null,
      });
    }

    return this.success(id, {
      context: { slot: this.store.getSlot() },
      value: {
        data: [account.data.toString("base64"), "base64"],
        executable: account.executable,
        lamports: account.lamports,
        owner: account.owner,
        rentEpoch: account.rentEpoch,
      },
    });
  }

  private getMinimumBalanceForRentExemption(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1) {
      return this.error(id, -32602, "Invalid params: missing dataSize");
    }
    const dataSize = params[0];
    if (typeof dataSize !== "number" || dataSize < 0) {
      return this.error(id, -32602, "Invalid params: dataSize must be a non-negative number");
    }
    return this.success(id, (dataSize + 128) * 2);
  }

  private getTokenAccountBalance(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1) {
      return this.error(id, -32602, "Invalid params: missing pubkey");
    }
    const pubkey = params[0];
    if (!this.isValidPubkey(pubkey)) {
      return this.error(id, -32602, "Invalid params: invalid pubkey");
    }

    const account = this.store.getAccount(pubkey);
    if (!account || account.data.length < TOKEN_ACCOUNT_SIZE) {
      return this.error(id, -32602, "Account not found or not a token account");
    }

    if (account.owner !== TOKEN_PROGRAM_ID) {
      return this.error(id, -32602, "Not a token account");
    }

    const mintKey = new PublicKey(account.data.subarray(0, 32)).toBase58();
    const amount = account.data.readBigUInt64LE(64);

    let decimals = 0;
    const mintAccount = this.store.getAccount(mintKey);
    if (mintAccount && mintAccount.data.length >= MINT_SIZE) {
      decimals = mintAccount.data.readUInt8(44);
    }

    const amountStr = amount.toString();
    const uiAmount = Number(amount) / Math.pow(10, decimals);
    const uiAmountString = uiAmount.toString();

    return this.success(id, {
      context: { slot: this.ledger.getSlot() },
      value: {
        amount: amountStr,
        decimals,
        uiAmount,
        uiAmountString,
      },
    });
  }

  private getTokenAccountsByOwner(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 2) {
      return this.error(id, -32602, "Invalid params");
    }
    const ownerKey = params[0];
    if (!this.isValidPubkey(ownerKey)) {
      return this.error(id, -32602, "Invalid params: invalid owner pubkey");
    }

    const filter = params[1];
    const results: any[] = [];

    for (const [pubkey, account] of this.ledger.getAllAccounts()) {
      if (account.owner !== TOKEN_PROGRAM_ID) continue;
      if (account.data.length < TOKEN_ACCOUNT_SIZE) continue;

      const tokenOwner = new PublicKey(account.data.subarray(32, 64)).toBase58();
      if (tokenOwner !== ownerKey) continue;

      if (filter.mint) {
        const tokenMint = new PublicKey(account.data.subarray(0, 32)).toBase58();
        if (tokenMint !== filter.mint) continue;
      } else if (filter.programId) {
        if (account.owner !== filter.programId) continue;
      }

      results.push({
        pubkey,
        account: {
          data: [account.data.toString("base64"), "base64"],
          executable: account.executable,
          lamports: account.lamports,
          owner: account.owner,
          rentEpoch: account.rentEpoch,
        },
      });
    }

      return this.success(id, {
        context: { slot: this.store.getSlot() },
        value: results,
      });
  }

  private requestAirdrop(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 2) {
      return this.error(id, -32602, "Invalid params: missing pubkey or lamports");
    }
    const pubkey = params[0];
    const lamports = params[1];

    if (!this.isValidPubkey(pubkey)) {
      return this.error(id, -32602, "Invalid params: invalid pubkey");
    }
    if (typeof lamports !== "number" || lamports <= 0) {
      return this.error(id, -32602, "Invalid params: lamports must be positive");
    }

    const account = this.store.getOrCreateAccount(pubkey);
    account.lamports += lamports;
    this.store.incrementSlot();

    const sig = bs58.encode(randomBytes(64));
    this.store.recordSignature(sig, null);
    return this.success(id, sig);
  }

  private sendTransaction(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1) {
      return this.error(id, -32602, "Invalid params: missing encoded transaction");
    }
    const encodedTx = params[0];
    if (typeof encodedTx !== "string") {
      return this.error(id, -32602, "Invalid params: transaction must be a string");
    }

    try {
      const signature = processTransaction(this.store, encodedTx);
      return this.success(id, signature);
    } catch (e: any) {
      return this.error(id, -32003, `Transaction failed: ${e.message}`);
    }
  }

  private getSignatureStatuses(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1 || !Array.isArray(params[0])) {
      return this.error(id, -32602, "Invalid params: expected array of signatures");
    }

    const signatures = params[0] as string[];
    const statuses = signatures.map((sig) => {
      const status = this.store.getSignatureStatus(sig);
      if (!status) return null;
      return {
        slot: status.slot,
        confirmations: null,
        err: status.err,
        confirmationStatus: "confirmed",
      };
    });

    return this.success(id, {
      context: { slot: this.store.getSlot() },
      value: statuses,
    });
  }

  private simulateTransaction(id: any, params: any[]): JsonRpcResponse {
    if (!params || params.length < 1) {
      return this.error(id, -32602, "Invalid params");
    }
    return this.success(id, {
      context: { slot: this.ledger.getSlot() },
      value: {
        err: null,
        logs: [],
        accounts: null,
        unitsConsumed: 0,
      },
    });
  }

  private getFeeForMessage(id: any, params: any[]): JsonRpcResponse {
    return this.success(id, {
      context: { slot: this.ledger.getSlot() },
      value: 5000,
    });
  }

  private isValidPubkey(pubkey: string): boolean {
    try {
      new PublicKey(pubkey);
      return true;
    } catch {
      return false;
    }
  }
}
