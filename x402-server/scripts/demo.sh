#!/bin/bash

# x402 Payment Flow Demo Script
# This script demonstrates the complete 402 → pay → 200 flow

set -e

BASE_URL="${X402_URL:-http://localhost:3402}"
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}╔═══════════════════════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║              x402 Payment Flow Demo                           ║${NC}"
echo -e "${BLUE}╚═══════════════════════════════════════════════════════════════╝${NC}"
echo ""

# Check if server is running
echo -e "${YELLOW}[1/6] Checking server health...${NC}"
HEALTH=$(curl -s "$BASE_URL/health" || echo '{"error":"not running"}')
echo "$HEALTH" | jq .
if echo "$HEALTH" | grep -q "error"; then
    echo -e "${RED}Server is not running. Start it with: USE_MOCK_VERIFIER=true npm run dev${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Server is healthy${NC}"
echo ""

# Step 1: Request without payment
echo -e "${YELLOW}[2/6] Requesting protected resource without payment...${NC}"
echo -e "${BLUE}→ GET $BASE_URL/resource${NC}"
RESPONSE=$(curl -s -w "\n%{http_code}" "$BASE_URL/resource")
HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
BODY=$(echo "$RESPONSE" | head -n -1)

echo -e "HTTP Status: $HTTP_CODE"
echo "$BODY" | jq .
echo ""

if [ "$HTTP_CODE" != "402" ]; then
    echo -e "${RED}Expected HTTP 402, got $HTTP_CODE${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Received HTTP 402 Payment Required${NC}"
echo ""

# Extract reference ID and payment instructions
REFERENCE_ID=$(echo "$BODY" | jq -r '.paymentInstructions.referenceId')
AMOUNT=$(echo "$BODY" | jq -r '.paymentInstructions.amount')
ASSET=$(echo "$BODY" | jq -r '.paymentInstructions.asset')
DESTINATION=$(echo "$BODY" | jq -r '.paymentInstructions.destination')
CHAIN=$(echo "$BODY" | jq -r '.paymentInstructions.chain')
EXPIRES_AT=$(echo "$BODY" | jq -r '.paymentInstructions.expiresAt')

echo -e "${YELLOW}[3/6] Payment Instructions:${NC}"
echo -e "  Reference ID: $REFERENCE_ID"
echo -e "  Amount: $AMOUNT $ASSET"
echo -e "  Destination: $DESTINATION"
echo -e "  Chain: $CHAIN"
echo -e "  Expires: $(date -r $EXPIRES_AT 2>/dev/null || date -d @$EXPIRES_AT 2>/dev/null || echo $EXPIRES_AT)"
echo ""

# Step 2: Submit with valid payment proof
echo -e "${YELLOW}[4/6] Submitting with valid payment proof...${NC}"
TX_HASH="0xvalid1234567890abcdef$(date +%s)"
PROOF_HEADER="${REFERENCE_ID}:${TX_HASH}:${CHAIN}"
echo -e "${BLUE}→ GET $BASE_URL/resource${NC}"
echo -e "   Header: X-Payment-Proof: $PROOF_HEADER"

RESPONSE=$(curl -s -w "\n%{http_code}" \
    -H "X-Payment-Proof: $PROOF_HEADER" \
    "$BASE_URL/resource")
HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
BODY=$(echo "$RESPONSE" | head -n -1)

echo -e "HTTP Status: $HTTP_CODE"
echo "$BODY" | jq .
echo ""

if [ "$HTTP_CODE" != "200" ]; then
    echo -e "${RED}Expected HTTP 200, got $HTTP_CODE${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Access granted with HTTP 200${NC}"
echo ""

# Step 3: Try replay attack with same proof
echo -e "${YELLOW}[5/6] Testing replay protection (same reference)...${NC}"
echo -e "${BLUE}→ GET $BASE_URL/resource (replay attempt)${NC}"

RESPONSE=$(curl -s -w "\n%{http_code}" \
    -H "X-Payment-Proof: $PROOF_HEADER" \
    "$BASE_URL/resource")
HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
BODY=$(echo "$RESPONSE" | head -n -1)

echo -e "HTTP Status: $HTTP_CODE"
echo "$BODY" | jq .
echo ""

if [ "$HTTP_CODE" != "402" ]; then
    echo -e "${RED}Replay protection failed! Expected 402, got $HTTP_CODE${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Replay attack blocked${NC}"
echo ""

# Step 4: Test txHash replay protection
echo -e "${YELLOW}[6/6] Testing txHash replay protection...${NC}"

# Get new payment instructions
NEW_RESPONSE=$(curl -s "$BASE_URL/resource")
NEW_REFERENCE_ID=$(echo "$NEW_RESPONSE" | jq -r '.paymentInstructions.referenceId')

# Try to use same txHash with new reference
REPLAY_PROOF="${NEW_REFERENCE_ID}:${TX_HASH}:${CHAIN}"
echo -e "${BLUE}→ GET $BASE_URL/resource (txHash replay attempt)${NC}"
echo -e "   New Reference: $NEW_REFERENCE_ID"
echo -e "   Reused TxHash: $TX_HASH"

RESPONSE=$(curl -s -w "\n%{http_code}" \
    -H "X-Payment-Proof: $REPLAY_PROOF" \
    "$BASE_URL/resource")
HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
BODY=$(echo "$RESPONSE" | head -n -1)

echo -e "HTTP Status: $HTTP_CODE"
echo "$BODY" | jq .
echo ""

if [ "$HTTP_CODE" != "402" ]; then
    echo -e "${RED}TxHash replay protection failed! Expected 402, got $HTTP_CODE${NC}"
    exit 1
fi
echo -e "${GREEN}✓ TxHash replay attack blocked${NC}"
echo ""

echo -e "${GREEN}╔═══════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║              All tests passed! ✓                              ║${NC}"
echo -e "${GREEN}╚═══════════════════════════════════════════════════════════════╝${NC}"
