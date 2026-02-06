# @spectr/base-frames-builder

A production-grade toolkit for building interactive [Farcaster Frames](https://docs.farcaster.xyz/reference/frames/spec) on the [Base](https://base.org) chain. Ship onchain experiences -- mints, swaps, transfers -- as embeddable social cards, in minutes.

**Built by [SPECTR](https://github.com/spectr)**

---

## Features

- **Chainable Frame Builder** -- construct valid Farcaster Frame v2 meta tags with a fluent API
- **Express Server Utilities** -- frame-action middleware, signature verification, ready-to-deploy endpoints
- **Base Transaction Builders** -- pre-built helpers for NFT mints, Uniswap V3 swaps, and ERC-20 transfers
- **Dynamic Image Generation** -- create text cards and stats images on the fly with Sharp (no browser required)
- **Full Spec Compliance** -- emits `fc:frame`, `fc:frame:image`, `fc:frame:button:N`, `fc:frame:button:N:action`, `fc:frame:post_url`, and transaction response objects per the Farcaster Frames specification

## Install

```bash
npm install @spectr/base-frames-builder
```

## Quick Start

```js
const {
  Frame,
  renderFrameMeta,
  createFrameServer,
  buildMintFrame,
  generateTextImage,
} = require("@spectr/base-frames-builder");

// 1. Build a frame
const frame = new Frame()
  .image("https://example.com/preview.png")
  .button("Mint NFT", "tx")
  .postUrl("https://example.com/api/mint")
  .build();

// 2. Render to HTML meta tags
const html = renderFrameMeta(frame);

// 3. Spin up a server that serves the frame
createFrameServer({
  port: 3000,
  frames: {
    "/": frame,
  },
});
```

## API Reference

### Frame Builder (`src/frame.js`)

```js
const { Frame, renderFrameMeta, validateFrame } = require("@spectr/base-frames-builder");

const frame = new Frame()
  .image("https://example.com/img.png")          // required -- frame image URL
  .imageAspectRatio("1.91:1")                     // "1.91:1" (default) or "1:1"
  .button("Click Me", "post")                     // up to 4 buttons
  .button("Visit", "link", "https://example.com") // link button with target
  .button("Mint", "tx", "https://ex.com/api/tx")  // transaction button
  .postUrl("https://example.com/api/action")       // POST target for button presses
  .inputText("Enter a value...")                   // optional text input
  .state(JSON.stringify({ step: 1 }))              // serialized state
  .build();

const html = renderFrameMeta(frame);              // full <html> document with meta tags
const { valid, errors } = validateFrame(html);     // validate any frame HTML
```

### Server Utilities (`src/server.js`)

```js
const {
  createFrameServer,
  handleFrameAction,
  verifyFrameMessage,
  frameActionMiddleware,
} = require("@spectr/base-frames-builder");

// Full server
createFrameServer({
  port: 3000,
  host: "https://myframe.example.com",
  frames: { "/": frame },
  onAction: async (action, res) => { /* handle button press */ },
});

// Or use middleware in your own Express app
app.post("/action", frameActionMiddleware(), async (req, res) => {
  const action = req.frameAction; // parsed & verified
});
```

### Transaction Builders (`src/transactions.js`)

```js
const {
  buildMintFrame,
  buildSwapFrame,
  buildTransferFrame,
  buildTransactionResponse,
} = require("@spectr/base-frames-builder");

// NFT mint on Base
const mintFrame = buildMintFrame(
  "0xContractAddress",
  abi,
  "mint",
  [1],                   // function args
  { imageUrl: "https://example.com/nft.png" }
);

// ERC-20 swap via Uniswap V3 Router
const swapFrame = buildSwapFrame(
  "0xTokenIn",
  "0xTokenOut",
  "1000000",             // amount in smallest unit
  { imageUrl: "https://example.com/swap.png" }
);

// ERC-20 transfer
const transferFrame = buildTransferFrame(
  "0xTokenAddress",
  "0xRecipient",
  "500000000000000000",  // 0.5 tokens (18 decimals)
  { imageUrl: "https://example.com/send.png" }
);

// Low-level tx response
const txResponse = buildTransactionResponse(
  "eip155:8453",          // Base chain
  "0xTo",
  "0xCalldata",
  "0"
);
```

### Image Generation (`src/image.js`)

```js
const { generateTextImage, generateStatsImage } = require("@spectr/base-frames-builder");

// Simple text card (returns a PNG Buffer)
const buf = await generateTextImage("Hello Farcaster!", {
  width: 1200,
  height: 628,
  backgroundColor: "#0052FF",
  textColor: "#FFFFFF",
  fontSize: 64,
});

// Stats card
const stats = await generateStatsImage({
  title: "My NFT Collection",
  items: [
    { label: "Floor", value: "0.05 ETH" },
    { label: "Holders", value: "1,204" },
    { label: "Volume", value: "34.7 ETH" },
  ],
});
```

## Examples

Run the included examples to see complete working frames:

```bash
# NFT Mint frame
cp .env.example .env        # fill in RPC_URL, FRAME_HOST_URL
node examples/mint-frame.js

# Token Swap frame
node examples/swap-frame.js
```

## Environment Variables

| Variable | Description |
|---|---|
| `RPC_URL` | Base chain JSON-RPC endpoint (e.g. `https://mainnet.base.org`) |
| `FRAME_HOST_URL` | Public URL where your frame server is reachable |

## Requirements

- Node.js >= 18
- An RPC endpoint for Base (public or Alchemy / Infura)

## License

MIT

---

*Built by SPECTR -- onchain tools for the social layer.*
