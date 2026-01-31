import { v4 as uuidv4 } from 'uuid';
import { PaymentInstructions, StoredPaymentRequest } from './types';

/**
 * Configuration for payment requests
 */
export interface PaymentConfig {
  asset: string;
  amount: string;
  destination: string;
  chain: string;
  /** Expiry time in seconds (default: 15 minutes) */
  expirySeconds?: number;
  description?: string;
}

/**
 * PaymentRequestStore manages payment requests with replay protection
 */
export class PaymentRequestStore {
  private requests: Map<string, StoredPaymentRequest> = new Map();
  private usedTxHashes: Set<string> = new Set();

  constructor(private defaultConfig: PaymentConfig) {}

  /**
   * Create a new payment request with unique reference ID
   */
  createPaymentRequest(overrides?: Partial<PaymentConfig>): PaymentInstructions {
    const config = { ...this.defaultConfig, ...overrides };
    const referenceId = uuidv4();
    const expirySeconds = config.expirySeconds ?? 900; // 15 minutes default
    const expiresAt = Math.floor(Date.now() / 1000) + expirySeconds;

    const instructions: PaymentInstructions = {
      referenceId,
      asset: config.asset,
      amount: config.amount,
      destination: config.destination,
      chain: config.chain,
      memo: `x402-${referenceId}`,
      expiresAt,
      description: config.description ?? 'Payment required for resource access',
    };

    const stored: StoredPaymentRequest = {
      instructions,
      createdAt: Date.now(),
      used: false,
    };

    this.requests.set(referenceId, stored);
    return instructions;
  }

  /**
   * Get a stored payment request by reference ID
   */
  getRequest(referenceId: string): StoredPaymentRequest | undefined {
    return this.requests.get(referenceId);
  }

  /**
   * Check if a reference ID is valid (exists and not expired)
   */
  isValidReference(referenceId: string): { valid: boolean; error?: string } {
    const stored = this.requests.get(referenceId);
    
    if (!stored) {
      return { valid: false, error: 'Unknown reference ID' };
    }

    const now = Math.floor(Date.now() / 1000);
    if (now > stored.instructions.expiresAt) {
      return { valid: false, error: 'Payment request expired' };
    }

    if (stored.used) {
      return { valid: false, error: 'Payment reference already used' };
    }

    return { valid: true };
  }

  /**
   * Check if a transaction hash has already been used (replay protection)
   */
  isTxHashUsed(txHash: string): boolean {
    return this.usedTxHashes.has(txHash.toLowerCase());
  }

  /**
   * Mark a payment request as used after successful verification
   */
  markAsUsed(referenceId: string, txHash: string): void {
    const stored = this.requests.get(referenceId);
    if (stored) {
      stored.used = true;
      stored.usedAt = Date.now();
      stored.usedTxHash = txHash.toLowerCase();
    }
    this.usedTxHashes.add(txHash.toLowerCase());
  }

  /**
   * Clean up expired requests (call periodically)
   */
  cleanup(): number {
    const now = Math.floor(Date.now() / 1000);
    let cleaned = 0;

    for (const [id, request] of this.requests.entries()) {
      // Remove requests that expired more than 1 hour ago
      if (now > request.instructions.expiresAt + 3600) {
        this.requests.delete(id);
        cleaned++;
      }
    }

    return cleaned;
  }

  /**
   * Get statistics about the store
   */
  getStats(): { total: number; used: number; expired: number } {
    const now = Math.floor(Date.now() / 1000);
    let used = 0;
    let expired = 0;

    for (const request of this.requests.values()) {
      if (request.used) used++;
      if (now > request.instructions.expiresAt) expired++;
    }

    return { total: this.requests.size, used, expired };
  }
}