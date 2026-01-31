import { createServer, ServerConfig } from './server';

// Default configuration
const config: ServerConfig = {
  port: parseInt(process.env.PORT || '3402', 10),
  paymentConfig: {
    asset: process.env.PAYMENT_ASSET || 'USDC',
    amount: process.env.PAYMENT_AMOUNT || '0.01',
    destination: process.env.PAYMENT_DESTINATION || '0x742d35Cc6634C0532925a3b844Bc9e7595f5bE21',
    chain: process.env.PAYMENT_CHAIN || 'base-sepolia',
    expirySeconds: parseInt(process.env.PAYMENT_EXPIRY || '900', 10),
    description: 'Payment for x402 resource access',
  },
  useMockVerifier: process.env.USE_MOCK_VERIFIER === 'true',
};

const app = createServer(config);

app.listen(config.port, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║                    x402 Payment Server                        ║
╠═══════════════════════════════════════════════════════════════╣
║  Server running on: http://localhost:${config.port}                   ║
║  Verifier mode: ${config.useMockVerifier ? 'MOCK (for testing)' : 'EVM (production)'}                         ║
╠═══════════════════════════════════════════════════════════════╣
║  Endpoints:                                                   ║
║    GET  /resource        - Protected resource (402 flow)      ║
║    POST /verify          - Verify payment proof               ║
║    POST /payment-request - Get new payment instructions       ║
║    GET  /health          - Health check                       ║
║    GET  /stats           - Store statistics                   ║
╠═══════════════════════════════════════════════════════════════╣
║  Payment Config:                                              ║
║    Asset: ${config.paymentConfig.asset.padEnd(50)}║
║    Amount: ${config.paymentConfig.amount.padEnd(49)}║
║    Chain: ${config.paymentConfig.chain.padEnd(50)}║
║    Destination: ${config.paymentConfig.destination.slice(0, 20)}...            ║
╚═══════════════════════════════════════════════════════════════╝
  `);
});

// Handle graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('Shutting down...');
  process.exit(0);
});
