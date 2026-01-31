import { ethers } from 'ethers';
import {
  PaymentVerifier,
  PaymentProof,
  PaymentInstructions,
  VerificationResult,
} from './types';

/**
 * RPC endpoints for different chains
 */
const RPC_ENDPOINTS: Record<string, string> = {
  'base': 'https://mainnet.base.org',
  'base-sepolia': 'https://sepolia.base.org',
  'ethereum': 'https://eth.llamarpc.com',
  'sepolia': 'https://rpc.sepolia.org',
};

/**
 * Common ERC20 token addresses by chain
 */
const TOKEN_ADDRESSES: Record<string, Record<string, string>> = {
  'base': {
    'USDC': '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  },
  'base-sepolia': {
    'USDC': '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  },
  'ethereum': {
    'USDC': '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  },
  'sepolia': {
    'USDC': '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  },
};

/**
 * ERC20 Transfer event interface
 */
const ERC20_ABI = [
  'event Transfer(address indexed from, address indexed to, uint256 value)',
];

/**
 * EVM On-chain Payment Verifier
 * Verifies payments by looking up transaction receipts on EVM chains
 */
export class EVMPaymentVerifier implements PaymentVerifier {
  readonly type = 'evm';
  private providers: Map<string, ethers.JsonRpcProvider> = new Map();

  /**
   * Get or create a provider for a chain
   */
  private getProvider(chain: string): ethers.JsonRpcProvider {
    let provider = this.providers.get(chain);
    if (!provider) {
      const rpcUrl = RPC_ENDPOINTS[chain];
      if (!rpcUrl) {
        throw new Error(`Unsupported chain: ${chain}`);
      }
      provider = new ethers.JsonRpcProvider(rpcUrl);
      this.providers.set(chain, provider);
    }
    return provider;
  }

  /**
   * Verify a payment proof against expected instructions
   */
  async verify(
    proof: PaymentProof,
    expected: PaymentInstructions
  ): Promise<VerificationResult> {
    const { referenceId, txHash, chain } = proof;

    // Validate chain matches
    if (chain !== expected.chain) {
      return {
        valid: false,
        referenceId,
        error: `Chain mismatch: expected ${expected.chain}, got ${chain}`,
      };
    }

    try {
      const provider = this.getProvider(chain);
      const receipt = await provider.getTransactionReceipt(txHash);

      if (!receipt) {
        return {
          valid: false,
          referenceId,
          error: 'Transaction not found or not yet confirmed',
        };
      }

      if (receipt.status !== 1) {
        return {
          valid: false,
          referenceId,
          error: 'Transaction failed',
        };
      }

      // Determine if this is an ETH transfer or token transfer
      if (expected.asset === 'ETH') {
        return this.verifyETHTransfer(proof, expected, provider);
      } else {
        return this.verifyTokenTransfer(proof, expected, receipt);
      }
    } catch (error) {
      return {
        valid: false,
        referenceId,
        error: `Verification error: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }

  /**
   * Verify native ETH transfer
   */
  private async verifyETHTransfer(
    proof: PaymentProof,
    expected: PaymentInstructions,
    provider: ethers.JsonRpcProvider
  ): Promise<VerificationResult> {
    const tx = await provider.getTransaction(proof.txHash);
    
    if (!tx) {
      return {
        valid: false,
        referenceId: proof.referenceId,
        error: 'Transaction not found',
      };
    }

    const expectedDestination = expected.destination.toLowerCase();
    const actualDestination = tx.to?.toLowerCase();

    if (actualDestination !== expectedDestination) {
      return {
        valid: false,
        referenceId: proof.referenceId,
        error: `Destination mismatch: expected ${expected.destination}, got ${tx.to}`,
      };
    }

    const expectedAmount = ethers.parseEther(expected.amount);
    if (tx.value < expectedAmount) {
      return {
        valid: false,
        referenceId: proof.referenceId,
        error: `Amount insufficient: expected ${expected.amount} ETH, got ${ethers.formatEther(tx.value)} ETH`,
      };
    }

    return {
      valid: true,
      referenceId: proof.referenceId,
      data: {
        txHash: proof.txHash,
        from: tx.from,
        to: tx.to,
        amount: ethers.formatEther(tx.value),
        asset: 'ETH',
      },
    };
  }

  /**
   * Verify ERC20 token transfer
   */
  private async verifyTokenTransfer(
    proof: PaymentProof,
    expected: PaymentInstructions,
    receipt: ethers.TransactionReceipt
  ): Promise<VerificationResult> {
    const tokenAddress = TOKEN_ADDRESSES[proof.chain]?.[expected.asset];
    
    if (!tokenAddress) {
      return {
        valid: false,
        referenceId: proof.referenceId,
        error: `Unknown token ${expected.asset} on chain ${proof.chain}`,
      };
    }

    const iface = new ethers.Interface(ERC20_ABI);
    const expectedDestination = expected.destination.toLowerCase();
    
    // Parse Transfer events from the receipt
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== tokenAddress.toLowerCase()) {
        continue;
      }

      try {
        const parsed = iface.parseLog({
          topics: log.topics as string[],
          data: log.data,
        });

        if (parsed && parsed.name === 'Transfer') {
          const to = parsed.args.to.toLowerCase();
          const value = parsed.args.value;

          if (to === expectedDestination) {
            // USDC has 6 decimals
            const decimals = expected.asset === 'USDC' ? 6 : 18;
            const expectedAmount = ethers.parseUnits(expected.amount, decimals);

            if (value >= expectedAmount) {
              return {
                valid: true,
                referenceId: proof.referenceId,
                data: {
                  txHash: proof.txHash,
                  from: parsed.args.from,
                  to: parsed.args.to,
                  amount: ethers.formatUnits(value, decimals),
                  asset: expected.asset,
                },
              };
            } else {
              return {
                valid: false,
                referenceId: proof.referenceId,
                error: `Amount insufficient: expected ${expected.amount} ${expected.asset}, got ${ethers.formatUnits(value, decimals)} ${expected.asset}`,
              };
            }
          }
        }
      } catch {
        // Not a Transfer event, continue
        continue;
      }
    }

    return {
      valid: false,
      referenceId: proof.referenceId,
      error: 'No matching transfer found in transaction',
    };
  }
}

/**
 * Mock Payment Verifier for testing
 * Accepts any payment proof with txHash starting with "0xvalid"
 */
export class MockPaymentVerifier implements PaymentVerifier {
  readonly type = 'mock';

  async verify(
    proof: PaymentProof,
    expected: PaymentInstructions
  ): Promise<VerificationResult> {
    // Simulate network delay
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Mock validation: accept txHashes starting with "0xvalid"
    if (proof.txHash.toLowerCase().startsWith('0xvalid')) {
      return {
        valid: true,
        referenceId: proof.referenceId,
        data: {
          txHash: proof.txHash,
          from: '0xMockSender',
          to: expected.destination,
          amount: expected.amount,
          asset: expected.asset,
          mock: true,
        },
      };
    }

    return {
      valid: false,
      referenceId: proof.referenceId,
      error: 'Mock verification failed: txHash must start with "0xvalid"',
    };
  }
}
