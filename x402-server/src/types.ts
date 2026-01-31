/**
 * Payment Instructions returned in HTTP 402 response
 */
export interface PaymentInstructions {
  /** Unique reference ID for this payment request (for replay protection) */
  referenceId: string;
  /** Asset to pay with (e.g., "USDC", "ETH") */
  asset: string;
  /** Amount to pay (as string to preserve precision) */
  amount: string;
  /** Destination address for payment */
  destination: string;
  /** Chain identifier (e.g., "base", "base-sepolia", "ethereum") */
  chain: string;
  /** Optional memo/reference to include in transaction */
  memo?: string;
  /** Unix timestamp when this payment request expires */
  expiresAt: number;
  /** Human-readable description */
  description: string;
}

/**
 * Payment proof submitted by client to verify payment
 */
export interface PaymentProof {
  /** The reference ID from the original 402 response */
  referenceId: string;
  /** Transaction hash of the payment */
  txHash: string;
  /** Chain where the transaction was made */
  chain: string;
}

/**
 * Result of payment verification
 */
export interface VerificationResult {
  /** Whether the payment is valid */
  valid: boolean;
  /** Reference ID that was verified */
  referenceId: string;
  /** Error message if invalid */
  error?: string;
  /** The protected resource/data (returned on success) */
  data?: unknown;
}

/**
 * Stored payment request for tracking and replay protection
 */
export interface StoredPaymentRequest {
  instructions: PaymentInstructions;
  createdAt: number;
  used: boolean;
  usedAt?: number;
  usedTxHash?: string;
}

/**
 * Payment Verifier Interface
 * Implementations verify payment proofs against different payment methods
 */
export interface PaymentVerifier {
  /** Unique identifier for this verifier type */
  readonly type: string;

  /**
   * Verify a payment proof
   * @param proof - The payment proof to verify
   * @param expectedInstructions - The original payment instructions
   * @returns Promise resolving to verification result
   */
  verify(
    proof: PaymentProof,
    expectedInstructions: PaymentInstructions
  ): Promise<VerificationResult>;
}
