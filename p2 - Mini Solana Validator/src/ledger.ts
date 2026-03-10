import { AccountInfo, LedgerState, SYSTEM_PROGRAM_ID } from "./types";
import bs58 from "bs58";
import { randomBytes } from "crypto";

export class Ledger {
  private state: LedgerState;

  constructor() {
    this.state = {
      accounts: new Map(),
      slot: 1,
      blockHeight: 1,
      blockhashes: new Set(),
      signatures: new Map(),
    };
  }

  getSlot(): number {
    return this.state.slot;
  }

  getBlockHeight(): number {
    return this.state.blockHeight;
  }

  incrementSlot(): void {
    this.state.slot++;
    this.state.blockHeight++;
  }

  generateBlockhash(): string {
    const blockhash = bs58.encode(randomBytes(32));
    this.state.blockhashes.add(blockhash);
    return blockhash;
  }

  isValidBlockhash(blockhash: string): boolean {
    return this.state.blockhashes.has(blockhash);
  }

  getAccount(pubkey: string): AccountInfo | null {
    return this.state.accounts.get(pubkey) ?? null;
  }

  setAccount(pubkey: string, account: AccountInfo): void {
    this.state.accounts.set(pubkey, account);
  }

  deleteAccount(pubkey: string): void {
    this.state.accounts.delete(pubkey);
  }

  getOrCreateAccount(pubkey: string): AccountInfo {
    let account = this.state.accounts.get(pubkey);
    if (!account) {
      account = {
        lamports: 0,
        data: Buffer.alloc(0),
        owner: SYSTEM_PROGRAM_ID,
        executable: false,
        rentEpoch: 0,
      };
      this.state.accounts.set(pubkey, account);
    }
    return account;
  }

  recordSignature(signature: string, err: any | null): void {
    this.state.signatures.set(signature, {
      slot: this.state.slot,
      err,
    });
  }

  getSignatureStatus(
    signature: string
  ): { slot: number; err: any | null } | null {
    return this.state.signatures.get(signature) ?? null;
  }

  getAllAccounts(): Map<string, AccountInfo> {
    return this.state.accounts;
  }

  snapshotAccounts(): Map<string, AccountInfo> {
    const snap = new Map<string, AccountInfo>();
    for (const [key, acct] of this.state.accounts) {
      snap.set(key, {
        lamports: acct.lamports,
        data: Buffer.from(acct.data),
        owner: acct.owner,
        executable: acct.executable,
        rentEpoch: acct.rentEpoch,
      });
    }
    return snap;
  }

  restoreAccounts(snap: Map<string, AccountInfo>): void {
    this.state.accounts = new Map();
    for (const [key, acct] of snap) {
      this.state.accounts.set(key, acct);
    }
  }
}
