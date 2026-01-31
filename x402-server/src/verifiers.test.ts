import { MockPaymentVerifier } from './verifiers';
import { PaymentInstructions, PaymentProof } from './types';

describe('MockPaymentVerifier', () => {
  let verifier: MockPaymentVerifier;
  let mockInstructions: PaymentInstructions;

  beforeEach(() => {
    verifier = new MockPaymentVerifier();
    mockInstructions = {
      referenceId: 'test-ref-123',
      asset: 'USDC',
      amount: '0.01',
      destination: '0x742d35Cc6634C0532925a3b844Bc9e7595f5bE21',
      chain: 'base-sepolia',
      expiresAt: Math.floor(Date.now() / 1000) + 900,
      description: 'Test payment',
    };
  });

  it('should have type "mock"', () => {
    expect(verifier.type).toBe('mock');
  });

  it('should accept txHash starting with "0xvalid"', async () => {
    const proof: PaymentProof = {
      referenceId: mockInstructions.referenceId,
      txHash: '0xvalid1234567890abcdef',
      chain: 'base-sepolia',
    };

    const result = await verifier.verify(proof, mockInstructions);

    expect(result.valid).toBe(true);
    expect(result.referenceId).toBe(proof.referenceId);
    expect(result.data).toBeDefined();
    expect((result.data as any).mock).toBe(true);
  });

  it('should reject txHash not starting with "0xvalid"', async () => {
    const proof: PaymentProof = {
      referenceId: mockInstructions.referenceId,
      txHash: '0xinvalid1234567890abcdef',
      chain: 'base-sepolia',
    };

    const result = await verifier.verify(proof, mockInstructions);

    expect(result.valid).toBe(false);
    expect(result.error).toContain('Mock verification failed');
  });

  it('should be case insensitive for "0xvalid" prefix', async () => {
    const proof: PaymentProof = {
      referenceId: mockInstructions.referenceId,
      txHash: '0xVALID1234567890abcdef',
      chain: 'base-sepolia',
    };

    const result = await verifier.verify(proof, mockInstructions);

    expect(result.valid).toBe(true);
  });
});
