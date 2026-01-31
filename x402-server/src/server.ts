import express, { Request, Response, NextFunction } from 'express';
import { PaymentRequestStore, PaymentConfig } from './store';
import { PaymentVerifier, PaymentProof, PaymentInstructions } from './types';
import { EVMPaymentVerifier, MockPaymentVerifier } from './verifiers';

/**
 * Server configuration
 */
export interface ServerConfig {
  port: number;
  paymentConfig: PaymentConfig;
  /** Use mock verifier instead of real EVM verifier */
  useMockVerifier?: boolean;
}

/**
 * Create and configure the x402 server
 */
export function createServer(config: ServerConfig): express.Application {
  const app = express();
  app.use(express.json());

  // Initialize store and verifier
  const store = new PaymentRequestStore(config.paymentConfig);
  const verifier: PaymentVerifier = config.useMockVerifier
    ? new MockPaymentVerifier()
    : new EVMPaymentVerifier();

  // Cleanup expired requests periodically (only in production)
  if (process.env.NODE_ENV !== 'test') {
    setInterval(() => {
      const cleaned = store.cleanup();
      if (cleaned > 0) {
        console.log(`Cleaned up ${cleaned} expired payment requests`);
      }
    }, 60000); // Every minute
  }

  /**
   * Health check endpoint
   */
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', verifier: verifier.type });
  });

  /**
   * Stats endpoint
   */
  app.get('/stats', (_req: Request, res: Response) => {
    res.json(store.getStats());
  });

  /**
   * Protected resource endpoint
   * Returns 402 if no payment, 200 if valid payment proof provided
   */
  app.get('/resource', async (req: Request, res: Response) => {
    const paymentProofHeader = req.headers['x-payment-proof'];

    // No payment proof - return 402 with payment instructions
    if (!paymentProofHeader) {
      const instructions = store.createPaymentRequest();
      return res.status(402).json({
        error: 'Payment Required',
        message: 'Please submit payment and retry with proof',
        paymentInstructions: instructions,
      });
    }

    // Parse and validate payment proof
    try {
      const proof = parsePaymentProof(paymentProofHeader as string);
      const result = await handlePaymentVerification(store, verifier, proof);
      
      if (result.valid) {
        return res.status(200).json({
          message: 'Access granted',
          resource: {
            data: 'This is the protected resource content!',
            timestamp: new Date().toISOString(),
            accessedWith: result.referenceId,
          },
          verification: result,
        });
      } else {
        return res.status(402).json({
          error: 'Payment verification failed',
          message: result.error,
          referenceId: result.referenceId,
        });
      }
    } catch (error) {
      return res.status(400).json({
        error: 'Invalid payment proof',
        message: error instanceof Error ? error.message : 'Parse error',
      });
    }
  });

  /**
   * POST /verify endpoint
   * Explicit verification endpoint for payment proofs
   */
  app.post('/verify', async (req: Request, res: Response) => {
    const { referenceId, txHash, chain } = req.body;

    // Validate required fields
    if (!referenceId || !txHash || !chain) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Missing required fields: referenceId, txHash, chain',
      });
    }

    const proof: PaymentProof = { referenceId, txHash, chain };

    try {
      const result = await handlePaymentVerification(store, verifier, proof);
      
      if (result.valid) {
        return res.status(200).json({
          message: 'Payment verified successfully',
          verification: result,
        });
      } else {
        return res.status(402).json({
          error: 'Payment verification failed',
          message: result.error,
          referenceId: result.referenceId,
        });
      }
    } catch (error) {
      return res.status(500).json({
        error: 'Verification error',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * Request a new payment reference (for clients that want to pre-fetch instructions)
   */
  app.post('/payment-request', (req: Request, res: Response) => {
    const overrides = req.body as Partial<PaymentConfig>;
    const instructions = store.createPaymentRequest(overrides);
    
    res.status(200).json({
      message: 'Payment request created',
      paymentInstructions: instructions,
    });
  });

  /**
   * Error handling middleware
   */
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Server error:', err);
    res.status(500).json({
      error: 'Internal Server Error',
      message: process.env.NODE_ENV === 'development' ? err.message : 'An error occurred',
    });
  });

  return app;
}

/**
 * Parse payment proof from header
 * Format: referenceId:txHash:chain
 */
function parsePaymentProof(header: string): PaymentProof {
  // Try JSON format first
  if (header.startsWith('{')) {
    const parsed = JSON.parse(header);
    if (!parsed.referenceId || !parsed.txHash || !parsed.chain) {
      throw new Error('Invalid JSON proof: missing required fields');
    }
    return parsed as PaymentProof;
  }

  // Colon-separated format
  const parts = header.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid proof format. Expected: referenceId:txHash:chain or JSON');
  }

  return {
    referenceId: parts[0],
    txHash: parts[1],
    chain: parts[2],
  };
}

/**
 * Handle payment verification with replay protection
 */
async function handlePaymentVerification(
  store: PaymentRequestStore,
  verifier: PaymentVerifier,
  proof: PaymentProof
) {
  // Check if reference ID is valid
  const refCheck = store.isValidReference(proof.referenceId);
  if (!refCheck.valid) {
    return {
      valid: false,
      referenceId: proof.referenceId,
      error: refCheck.error,
    };
  }

  // Check for txHash replay
  if (store.isTxHashUsed(proof.txHash)) {
    return {
      valid: false,
      referenceId: proof.referenceId,
      error: 'Transaction hash already used',
    };
  }

  // Get the original payment instructions
  const stored = store.getRequest(proof.referenceId);
  if (!stored) {
    return {
      valid: false,
      referenceId: proof.referenceId,
      error: 'Payment request not found',
    };
  }

  // Verify the payment
  const result = await verifier.verify(proof, stored.instructions);

  // If valid, mark as used for replay protection
  if (result.valid) {
    store.markAsUsed(proof.referenceId, proof.txHash);
  }

  return result;
}

// Export for testing
export { parsePaymentProof, handlePaymentVerification };
