"use strict";

/**
 * Example: Farcaster Frame that shows a token price and lets users swap on Base.
 *
 * Endpoints:
 *   GET  /           -- serves the swap frame (embed this URL in a cast)
 *   POST /action     -- handles button clicks / navigation
 *   POST /tx         -- returns the swap transaction for the wallet
 *   GET  /image      -- dynamically generated price card
 *
 * Usage:
 *   cp .env.example .env
 *   node examples/swap-frame.js
 */

require("dotenv/config");

const express = require("express");
const { createPublicClient, http, formatUnits, parseAbi } = require("viem");
const { base } = require("viem/chains");

const {
  Frame,
  renderFrameMeta,
  handleFrameAction,
  buildSwapFrame,
  generateStatsImage,
  generateTextImage,
  WETH_BASE,
} = require("../src/index");

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3001;
const HOST = process.env.FRAME_HOST_URL || `http://localhost:${PORT}`;
const RPC_URL = process.env.RPC_URL || "https://mainnet.base.org";

// USDC on Base
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const USDC_DECIMALS = 6;

// Uniswap V3 pool: WETH/USDC 0.05% on Base (for price reads)
const POOL_ADDRESS = "0xd0b53D9277642d899DF5C87A3966A349A798F224";
const POOL_ABI = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
]);

// ---------------------------------------------------------------------------
// Viem client (read-only, for fetching price)
// ---------------------------------------------------------------------------

const client = createPublicClient({
  chain: base,
  transport: http(RPC_URL),
});

/**
 * Fetch the current ETH price in USDC from the Uniswap V3 pool on Base.
 * Returns a human-readable string like "$3,241.72".
 */
async function fetchEthPrice() {
  try {
    const [sqrtPriceX96] = await client.readContract({
      address: POOL_ADDRESS,
      abi: POOL_ABI,
      functionName: "slot0",
    });

    // sqrtPriceX96 encodes price as sqrt(token1/token0) * 2^96
    // For WETH(token0) / USDC(token1) pool:
    //   price = (sqrtPriceX96 / 2^96)^2 * 10^(token0Decimals - token1Decimals)
    const sqrtPrice = Number(sqrtPriceX96) / 2 ** 96;
    const price = sqrtPrice ** 2 * 10 ** (18 - USDC_DECIMALS);

    return {
      price: price.toFixed(2),
      formatted: `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    };
  } catch (err) {
    console.error("[swap-frame] Price fetch failed:", err.message);
    return { price: "0", formatted: "$---.--" };
  }
}

// ---------------------------------------------------------------------------
// Swap builder
// ---------------------------------------------------------------------------

// Pre-build the swap helper (ETH -> USDC, 0.01 ETH)
const SWAP_AMOUNT_WEI = "10000000000000000"; // 0.01 ETH

const { txResponse: swapTx } = buildSwapFrame(
  WETH_BASE,
  USDC_BASE,
  SWAP_AMOUNT_WEI,
  {
    imageUrl: `${HOST}/image`,
    postUrl: `${HOST}/action`,
    buttonLabel: "Swap 0.01 ETH -> USDC",
    fee: 500, // 0.05% pool
  }
);

// ---------------------------------------------------------------------------
// Express server
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json());

// Serve the landing frame
app.get("/", async (_req, res) => {
  const frame = new Frame()
    .image(`${HOST}/image`)
    .button("Swap 0.01 ETH -> USDC", "tx", `${HOST}/tx`)
    .button("Refresh Price", "post")
    .button("Uniswap", "link", "https://app.uniswap.org")
    .postUrl(`${HOST}/action`)
    .build();

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(renderFrameMeta(frame));
});

// Dynamic price image
app.get("/image", async (_req, res) => {
  try {
    const ethPrice = await fetchEthPrice();

    const buf = await generateStatsImage(
      {
        title: "ETH / USDC on Base",
        items: [
          { label: "ETH Price", value: ethPrice.formatted },
          { label: "Swap Amount", value: "0.01 ETH" },
          { label: "Network", value: "Base" },
        ],
      },
      {
        backgroundColor: "#0A0E1A",
        cardColor: "#151B2E",
        accentColor: "#0052FF",
      }
    );

    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=30");
    res.send(buf);
  } catch (err) {
    console.error("[swap-frame] Image error:", err);
    // Fallback: simple text image
    const buf = await generateTextImage("ETH / USDC", {
      backgroundColor: "#0052FF",
      subtitle: "Swap on Base",
    });
    res.setHeader("Content-Type", "image/png");
    res.send(buf);
  }
});

// Handle button actions
app.post("/action", async (req, res) => {
  try {
    const action = handleFrameAction(req);
    console.log(`[swap-frame] Button ${action.buttonIndex} by FID ${action.fid}`);

    // Button 2 = Refresh Price -> re-show the frame (image will re-render with new price)
    if (action.buttonIndex === 2) {
      const frame = new Frame()
        .image(`${HOST}/image?t=${Date.now()}`) // cache-bust
        .button("Swap 0.01 ETH -> USDC", "tx", `${HOST}/tx`)
        .button("Refresh Price", "post")
        .button("Uniswap", "link", "https://app.uniswap.org")
        .postUrl(`${HOST}/action`)
        .build();

      return res.setHeader("Content-Type", "text/html").send(renderFrameMeta(frame));
    }

    // After tx completes, Farcaster sends back with transactionId
    if (action.transactionId) {
      console.log(`[swap-frame] Swap tx: ${action.transactionId}`);

      const successFrame = new Frame()
        .image(`${HOST}/image/success`)
        .button("View on BaseScan", "link", `https://basescan.org/tx/${action.transactionId}`)
        .button("Swap Again", "post")
        .postUrl(`${HOST}/action`)
        .build();

      return res.setHeader("Content-Type", "text/html").send(renderFrameMeta(successFrame));
    }

    // Default: re-show landing
    const frame = new Frame()
      .image(`${HOST}/image`)
      .button("Swap 0.01 ETH -> USDC", "tx", `${HOST}/tx`)
      .button("Refresh Price", "post")
      .button("Uniswap", "link", "https://app.uniswap.org")
      .postUrl(`${HOST}/action`)
      .build();

    res.setHeader("Content-Type", "text/html").send(renderFrameMeta(frame));
  } catch (err) {
    console.error("[swap-frame] Action error:", err.message);
    res.status(400).json({ error: err.message });
  }
});

// Success image
app.get("/image/success", async (_req, res) => {
  try {
    const buf = await generateTextImage("Swap Submitted!", {
      width: 1200,
      height: 628,
      backgroundColor: "#16A34A",
      textColor: "#FFFFFF",
      fontSize: 72,
      subtitle: "Your USDC is on the way",
      logoText: "SPECTR",
    });
    res.setHeader("Content-Type", "image/png");
    res.send(buf);
  } catch (err) {
    res.status(500).send("Image error");
  }
});

// Transaction endpoint -- returns the swap calldata
app.post("/tx", (req, res) => {
  try {
    const action = handleFrameAction(req);
    const userAddress = action.address;

    console.log(`[swap-frame] Building swap tx for FID ${action.fid}, address ${userAddress}`);

    const txData = swapTx(userAddress || "0x0000000000000000000000000000000000000001");
    res.json(txData);
  } catch (err) {
    console.error("[swap-frame] TX error:", err.message);
    res.status(400).json({ error: err.message });
  }
});

// Health
app.get("/health", (_req, res) => res.json({ status: "ok" }));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log("");
  console.log("  ========================================");
  console.log("   SPECTR -- Base Frames Builder");
  console.log("   Token Swap Frame Example");
  console.log("  ========================================");
  console.log("");
  console.log(`  Frame URL:     ${HOST}/`);
  console.log(`  Action URL:    ${HOST}/action`);
  console.log(`  TX URL:        ${HOST}/tx`);
  console.log(`  Image URL:     ${HOST}/image`);
  console.log(`  Health check:  ${HOST}/health`);
  console.log("");
  console.log("  Paste the Frame URL into a Farcaster cast to test.");
  console.log("");
});
