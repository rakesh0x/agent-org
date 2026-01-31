# x402 Payment Server

An x402-style "paid verification" HTTP endpoint that uses an HTTP 402 flow to request payment, verify proof-of-payment, and return protected resources.

## Features

- **HTTP 402 Payment Required Flow**: First request without payment returns 402 with payment instructions
- **Payment Verification**: Supports EVM on-chain transfer verification (Base, Base Sepolia, Ethereum, Sepolia)
- **Replay Protection**: Both reference IDs and transaction hashes are tracked to prevent replay attacks
- **Expiry Support**: Payment requests expire after a configurable time (default: 15 minutes)
- **Modular Architecture**: `PaymentVerifier` interface with EVM and Mock implementations
- **TypeScript**: Fully typed codebase

## Quick Start

```bash
# Install dependencies
npm install

# Run in development mode with mock verifier
USE_MOCK_VERIFIER=true npm run dev

# Run demo script (in another terminal)
npm run demo

# Run tests
npm test
```

## Protocol Overview

### 1. Request Protected Resource (No Payment)

```bash
curl http://localhost:3402/resource
```

**Response (HTTP 402):**
```json
{
  "error": "Payment Required",
  "message": "Please submit payment and retry with proof",
  "paymentInstructions": {
    "referenceId": "550e8400-e29b-41d4-a716-446655440000",
    "asset": "USDC",
    "amount": "0.01",
    "destination": "0x742d35Cc6634C0532925a3b844Bc9e7595f5bE21",
    "chain": "base-sepolia",
    "memo": "x402-550e8400-e29b-41d4-a716-446655440000",
    "expiresAt": 1706745600,
    "description": "Payment for x402 resource access"
  }
}
```

### 2. Make Payment

Transfer the specified `amount` of `asset` to the `destination` address on the specified `chain`. Include the `memo` in the transaction if possible.

### 3. Submit Payment Proof

```bash
# Using colon-separated format
curl -H "X-Payment-Proof: <referenceId>:<txHash>:<chain>" \
  http://localhost:3402/resource

# Or using JSON format
curl -H 'X-Payment-Proof: {"referenceId":"...","txHash":"0x...","chain":"base-sepolia"}' \
  http://localhost:3402/resource
```

**Response (HTTP 200):**
```json
{
  "message": "Access granted",
  "resource": {
    "data": "This is the protected resource content!",
    "timestamp": "2026-01-31T12:00:00.000Z",
    "accessedWith": "550e8400-e29b-41d4-a716-446655440000"
  },
  "verification": {
    "valid": true,
    "referenceId": "550e8400-e29b-41d4-a716-446655440000",
    "data": {
      "txHash": "0x...",
      "from": "0x...",
      "to": "0x742d35Cc6634C0532925a3b844Bc9e7595f5bE21",
      "amount": "0.01",
      "asset": "USDC"
    }
  }
}
```

## API Endpoints

### `GET /resource`
Protected resource endpoint implementing the 402 flow.

**Headers:**
- `X-Payment-Proof` (optional): Payment proof in format `referenceId:txHash:chain` or JSON

**Responses:**
- `402`: Payment Required (includes payment instructions)
- `200`: Access granted (includes resource and verification)
- `400`: Invalid payment proof format

### `POST /verify`
Explicit payment verification endpoint.

**Body:**
```json
{
  "referenceId": "string",
  "txHash": "string",
  "chain": "string"
}
```

**Responses:**
- `200`: Payment verified successfully
- `402`: Payment verification failed
- `400`: Missing required fields

### `POST /payment-request`
Pre-fetch payment instructions without accessing a resource.

**Body (optional overrides):**
```json
{
  "amount": "1.00",
  "asset": "ETH"
}
```

### `GET /health`
Health check endpoint.

### `GET /stats`
Payment request store statistics.

## Configuration

Environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3402` | Server port |
| `PAYMENT_ASSET` | `USDC` | Default payment asset |
| `PAYMENT_AMOUNT` | `0.01` | Default payment amount |
| `PAYMENT_DESTINATION` | `0x742d...` | Payment destination address |
| `PAYMENT_CHAIN` | `base-sepolia` | Default chain |
| `PAYMENT_EXPIRY` | `900` | Expiry time in seconds |
| `USE_MOCK_VERIFIER` | `false` | Use mock verifier for testing |

## Supported Chains

- `base` (Base Mainnet)
- `base-sepolia` (Base Sepolia Testnet)
- `ethereum` (Ethereum Mainnet)
- `sepolia` (Ethereum Sepolia Testnet)

## Supported Assets

- `USDC` (on all chains)
- `ETH` (native transfers)

## Replay Protection

The server implements two levels of replay protection:

1. **Reference ID**: Each payment request has a unique reference ID that can only be used once
2. **Transaction Hash**: Each transaction hash can only be used once, even with different reference IDs

## Architecture

```
src/
├── types.ts       # TypeScript interfaces
├── store.ts       # PaymentRequestStore with replay protection
├── verifiers.ts   # PaymentVerifier implementations (EVM, Mock)
├── server.ts      # Express server with 402 flow
├── index.ts       # Entry point
└── lib.ts         # Library exports

src/*.test.ts      # Jest tests
scripts/demo.sh    # Curl-based demo script
```

## Testing

```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage

# Run demo against running server
USE_MOCK_VERIFIER=true npm run dev &
npm run demo
```

## Example: Full Flow with curl

```bash
# 1. Start server in mock mode
USE_MOCK_VERIFIER=true npm run dev &

# 2. Request resource (get 402)
curl -s http://localhost:3402/resource | jq .

# 3. Extract reference ID
REF=$(curl -s http://localhost:3402/resource | jq -r '.paymentInstructions.referenceId')

# 4. Submit with valid mock proof (txHash starting with "0xvalid")
curl -s -H "X-Payment-Proof: $REF:0xvalid123:base-sepolia" \
  http://localhost:3402/resource | jq .

# 5. Try replay (should fail)
curl -s -H "X-Payment-Proof: $REF:0xvalid123:base-sepolia" \
  http://localhost:3402/resource | jq .
```

## License

MIT
