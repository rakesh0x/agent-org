import request from 'supertest';
import { createServer } from './server';
import express from 'express';

describe('x402 Server', () => {
  let app: express.Application;

  beforeEach(() => {
    app = createServer({
      port: 3402,
      paymentConfig: {
        asset: 'USDC',
        amount: '0.01',
        destination: '0x742d35Cc6634C0532925a3b844Bc9e7595f5bE21',
        chain: 'base-sepolia',
        expirySeconds: 900,
      },
      useMockVerifier: true, // Use mock verifier for tests
    });
  });

  describe('GET /health', () => {
    it('should return health status', async () => {
      const response = await request(app).get('/health');

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('ok');
      expect(response.body.verifier).toBe('mock');
    });
  });

  describe('GET /resource', () => {
    it('should return 402 without payment proof', async () => {
      const response = await request(app).get('/resource');

      expect(response.status).toBe(402);
      expect(response.body.error).toBe('Payment Required');
      expect(response.body.paymentInstructions).toBeDefined();
      expect(response.body.paymentInstructions.referenceId).toBeDefined();
      expect(response.body.paymentInstructions.asset).toBe('USDC');
      expect(response.body.paymentInstructions.amount).toBe('0.01');
      expect(response.body.paymentInstructions.chain).toBe('base-sepolia');
    });

    it('should return 200 with valid payment proof', async () => {
      // First, get payment instructions
      const paymentResponse = await request(app).get('/resource');
      expect(paymentResponse.status).toBe(402);

      const { referenceId } = paymentResponse.body.paymentInstructions;

      // Now submit with valid proof
      const proofHeader = `${referenceId}:0xvalid1234567890abcdef:base-sepolia`;
      const response = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', proofHeader);

      expect(response.status).toBe(200);
      expect(response.body.message).toBe('Access granted');
      expect(response.body.resource).toBeDefined();
      expect(response.body.verification.valid).toBe(true);
    });

    it('should reject replay of same reference ID', async () => {
      // Get payment instructions
      const paymentResponse = await request(app).get('/resource');
      const { referenceId } = paymentResponse.body.paymentInstructions;

      // First use - should succeed
      const proofHeader = `${referenceId}:0xvalid1234567890abcdef:base-sepolia`;
      const response1 = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', proofHeader);
      expect(response1.status).toBe(200);

      // Second use - should fail (replay)
      const response2 = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', proofHeader);
      expect(response2.status).toBe(402);
      expect(response2.body.message).toBe('Payment reference already used');
    });

    it('should reject replay of same txHash with different reference', async () => {
      // Get first payment instructions
      const payment1 = await request(app).get('/resource');
      const ref1 = payment1.body.paymentInstructions.referenceId;

      // Use first reference
      const txHash = '0xvalid1234567890abcdef';
      const proof1 = `${ref1}:${txHash}:base-sepolia`;
      const response1 = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', proof1);
      expect(response1.status).toBe(200);

      // Get second payment instructions
      const payment2 = await request(app).get('/resource');
      const ref2 = payment2.body.paymentInstructions.referenceId;

      // Try to use same txHash with new reference - should fail
      const proof2 = `${ref2}:${txHash}:base-sepolia`;
      const response2 = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', proof2);
      expect(response2.status).toBe(402);
      expect(response2.body.message).toBe('Transaction hash already used');
    });

    it('should reject invalid payment proof', async () => {
      const paymentResponse = await request(app).get('/resource');
      const { referenceId } = paymentResponse.body.paymentInstructions;

      // Use invalid txHash (not starting with 0xvalid)
      const proofHeader = `${referenceId}:0xinvalid1234567890:base-sepolia`;
      const response = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', proofHeader);

      expect(response.status).toBe(402);
      expect(response.body.error).toBe('Payment verification failed');
    });

    it('should support JSON format payment proof', async () => {
      const paymentResponse = await request(app).get('/resource');
      const { referenceId } = paymentResponse.body.paymentInstructions;

      const jsonProof = JSON.stringify({
        referenceId,
        txHash: '0xvalid1234567890abcdef',
        chain: 'base-sepolia',
      });

      const response = await request(app)
        .get('/resource')
        .set('X-Payment-Proof', jsonProof);

      expect(response.status).toBe(200);
    });
  });

  describe('POST /verify', () => {
    it('should verify valid payment proof', async () => {
      // Get payment instructions
      const paymentReq = await request(app).post('/payment-request').send({});
      const { referenceId } = paymentReq.body.paymentInstructions;

      const response = await request(app)
        .post('/verify')
        .send({
          referenceId,
          txHash: '0xvalid1234567890abcdef',
          chain: 'base-sepolia',
        });

      expect(response.status).toBe(200);
      expect(response.body.message).toBe('Payment verified successfully');
      expect(response.body.verification.valid).toBe(true);
    });

    it('should reject missing fields', async () => {
      const response = await request(app)
        .post('/verify')
        .send({ referenceId: 'test' });

      expect(response.status).toBe(400);
      expect(response.body.message).toContain('Missing required fields');
    });
  });

  describe('POST /payment-request', () => {
    it('should create new payment request', async () => {
      const response = await request(app).post('/payment-request').send({});

      expect(response.status).toBe(200);
      expect(response.body.paymentInstructions).toBeDefined();
      expect(response.body.paymentInstructions.referenceId).toBeDefined();
    });

    it('should allow custom amount', async () => {
      const response = await request(app)
        .post('/payment-request')
        .send({ amount: '1.00' });

      expect(response.status).toBe(200);
      expect(response.body.paymentInstructions.amount).toBe('1.00');
    });
  });

  describe('GET /stats', () => {
    it('should return store statistics', async () => {
      // Create some requests
      await request(app).post('/payment-request').send({});
      await request(app).post('/payment-request').send({});

      const response = await request(app).get('/stats');

      expect(response.status).toBe(200);
      expect(response.body.total).toBeGreaterThanOrEqual(2);
    });
  });
});
