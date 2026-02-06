"use strict";

/**
 * Example: Farcaster Frame that lets users mint an NFT on Base.
 *
 * This spins up a local Express server with:
 *   GET  /          -- serves the frame HTML (embed this URL in a cast)
 *   POST /action    -- handles button clicks
 *   POST /tx        -- returns the mint transaction for the wallet
 *   GET  /image     -- dynamically generated frame image
 *
 * Usage:
 *   cp .env.example .env   # set RPC_URL and FRAME_HOST_URL
 *   node examples/mint-frame.js
 */

require("dotenv/config");

const express = require("express");
const { parseAbi } = require("viem");

const {
  Frame,
  renderFrameMeta,
  createFrameServer,
  handleFrameAction,
  buildMintFrame,
  buildTransactionResponse,
  generateTextImage,
  BASE_CHAIN_ID,
} = require("../src/index");

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3000;
const HOST = process.env.FRAME_HOST_URL || `http://localhost:${PORT}`;

// Example NFT contract on Base (replace with your own)
const NFT_CONTRACT = "0x1234567890abcdef1234567890abcdef12345678";
const MINT_PRICE_WEI = "690000000000000"; // 0.00069 ETH

const NFT_ABI = parseAbi([
  "function mint(address to, uint256 quantity) payable",
]);

// ---------------------------------------------------------------------------
// Build the frame & transaction helper
// ---------------------------------------------------------------------------

const { frame: mintFrame, txResponse: mintTx } = buildMintFrame(
  NFT_CONTRACT,
  NFT_ABI,
  "mint",
  ["0x0000000000000000000000000000000000000000", 1], // placeholder recipient, qty 1
  {
    imageUrl: `${HOST}/image`,
    postUrl: `${HOST}/action`,
    buttonLabel: "Mint for 0.00069 ETH",
    value: MINT_PRICE_WEI,
  }
);

// Override the frame to add a second informational button
const landingFrame = new Frame()
  .image(`${HOST}/image`)
  .button("Mint for 0.00069 ETH", "tx", `${HOST}/tx`)
  .button("View Collection", "link", "https://basescan.org/address/" + NFT_CONTRACT)
  .postUrl(`${HOST}/action`)
  .build();

// Frame shown after a successful mint
const successFrame = new Frame()
  .image(`${HOST}/image/success`)
  .button("View on BaseScan", "link", "https://basescan.org")
  .button("Mint Another", "post")
  .postUrl(`${HOST}/action`)
  .build();

// ---------------------------------------------------------------------------
// Express server
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json());

// Serve the landing frame
app.get("/", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(renderFrameMeta(landingFrame));
});

// Dynamic frame image
app.get("/image", async (_req, res) => {
  try {
    const buf = await generateTextImage("SPECTR NFT", {
      width: 1200,
      height: 628,
      backgroundColor: "#0052FF",
      textColor: "#FFFFFF",
      fontSize: 72,
      subtitle: "Mint on Base -- 0.00069 ETH",
      logoText: "SPECTR",
    });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=60");
    res.send(buf);
  } catch (err) {
    console.error("Image generation failed:", err);
    res.status(500).send("Image generation error");
  }
});

// Success image
app.get("/image/success", async (_req, res) => {
  try {
    const buf = await generateTextImage("Minted!", {
      width: 1200,
      height: 628,
      backgroundColor: "#16A34A",
      textColor: "#FFFFFF",
      fontSize: 80,
      subtitle: "Your NFT is on its way",
      logoText: "SPECTR",
    });
    res.setHeader("Content-Type", "image/png");
    res.send(buf);
  } catch (err) {
    res.status(500).send("Image generation error");
  }
});

// Handle frame button actions (POST from Farcaster client)
app.post("/action", (req, res) => {
  try {
    const action = handleFrameAction(req);
    console.log(`[mint-frame] Button ${action.buttonIndex} pressed by FID ${action.fid}`);

    // If the user already completed a mint and clicks "Mint Another", show landing again
    if (action.buttonIndex === 2 && action.transactionId) {
      return res.setHeader("Content-Type", "text/html").send(renderFrameMeta(landingFrame));
    }

    // After a tx completes, Farcaster POSTs back with transactionId
    if (action.transactionId) {
      console.log(`[mint-frame] Mint tx confirmed: ${action.transactionId}`);
      return res.setHeader("Content-Type", "text/html").send(renderFrameMeta(successFrame));
    }

    // Default: re-show landing frame
    res.setHeader("Content-Type", "text/html").send(renderFrameMeta(landingFrame));
  } catch (err) {
    console.error("[mint-frame] Action error:", err.message);
    res.status(400).json({ error: err.message });
  }
});

// Transaction endpoint -- returns the mint calldata for the wallet
app.post("/tx", (req, res) => {
  try {
    const action = handleFrameAction(req);
    const userAddress = action.address;

    console.log(`[mint-frame] Building mint tx for FID ${action.fid}, address ${userAddress}`);

    // Build the transaction with the user's address as the recipient
    const recipient = userAddress || "0x0000000000000000000000000000000000000000";
    const txData = mintTx(recipient);

    res.json(txData);
  } catch (err) {
    console.error("[mint-frame] TX error:", err.message);
    res.status(400).json({ error: err.message });
  }
});

// Health check
app.get("/health", (_req, res) => res.json({ status: "ok" }));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log("");
  console.log("  ========================================");
  console.log("   SPECTR -- Base Frames Builder");
  console.log("   NFT Mint Frame Example");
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
