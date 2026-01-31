import { PaymentRequestStore } from './store';

describe('PaymentRequestStore', () => {
  let store: PaymentRequestStore;

  beforeEach(() => {
    store = new PaymentRequestStore({
      asset: 'USDC',
      amount: '0.01',
      destination: '0x742d35Cc6634C0532925a3b844Bc9e7595f5bE21',
      chain: 'base-sepolia',
      expirySeconds: 900,
    });
  });

  describe('createPaymentRequest', () => {
    it('should create a payment request with unique reference ID', () => {
      const instructions = store.createPaymentRequest();

      expect(instructions.referenceId).toBeDefined();
      expect(instructions.asset).toBe('USDC');
      expect(instructions.amount).toBe('0.01');
      expect(instructions.chain).toBe('base-sepolia');
      expect(instructions.expiresAt).toBeGreaterThan(Date.now() / 1000);
    });

    it('should create unique reference IDs for each request', () => {
      const instructions1 = store.createPaymentRequest();
      const instructions2 = store.createPaymentRequest();

      expect(instructions1.referenceId).not.toBe(instructions2.referenceId);
    });

    it('should allow overriding default config', () => {
      const instructions = store.createPaymentRequest({
        amount: '1.00',
        asset: 'ETH',
      });

      expect(instructions.amount).toBe('1.00');
      expect(instructions.asset).toBe('ETH');
      expect(instructions.chain).toBe('base-sepolia'); // Not overridden
    });
  });

  describe('isValidReference', () => {
    it('should return valid for new unexpired reference', () => {
      const instructions = store.createPaymentRequest();
      const result = store.isValidReference(instructions.referenceId);

      expect(result.valid).toBe(true);
    });

    it('should return invalid for unknown reference', () => {
      const result = store.isValidReference('unknown-ref');

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Unknown reference ID');
    });

    it('should return invalid for expired reference', () => {
      const instructions = store.createPaymentRequest({
        expirySeconds: -1, // Already expired
      });
      const result = store.isValidReference(instructions.referenceId);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Payment request expired');
    });

    it('should return invalid for already used reference', () => {
      const instructions = store.createPaymentRequest();
      store.markAsUsed(instructions.referenceId, '0xtesthash');
      
      const result = store.isValidReference(instructions.referenceId);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Payment reference already used');
    });
  });

  describe('replay protection', () => {
    it('should track used transaction hashes', () => {
      const instructions = store.createPaymentRequest();
      const txHash = '0x1234567890abcdef';

      expect(store.isTxHashUsed(txHash)).toBe(false);
      
      store.markAsUsed(instructions.referenceId, txHash);
      
      expect(store.isTxHashUsed(txHash)).toBe(true);
      expect(store.isTxHashUsed(txHash.toUpperCase())).toBe(true); // Case insensitive
    });
  });

  describe('getStats', () => {
    it('should return correct statistics', () => {
      store.createPaymentRequest();
      const ref2 = store.createPaymentRequest();
      store.createPaymentRequest({ expirySeconds: -1 }); // Expired

      store.markAsUsed(ref2.referenceId, '0xhash');

      const stats = store.getStats();

      expect(stats.total).toBe(3);
      expect(stats.used).toBe(1);
      expect(stats.expired).toBe(1);
    });
  });
});
