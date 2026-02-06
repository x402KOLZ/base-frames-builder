"use strict";

/**
 * @module transactions
 * Base chain transaction builders for Farcaster Frames.
 *
 * Produces frame objects and transaction-response payloads that comply with the
 * Farcaster Frames transaction spec:
 * https://docs.farcaster.xyz/reference/frames/spec#transactions
 *
 * Uses viem for ABI encoding so calldata is correct on-chain.
 */

const { encodeFunctionData, parseAbi, erc20Abi } = require("viem");
const { Frame } = require("./frame");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Base Mainnet chain ID in CAIP-2 format. */
const BASE_CHAIN_ID = "eip155:8453";

/** Uniswap V3 SwapRouter02 on Base. */
const UNISWAP_SWAP_ROUTER = "0x2626664c2603336E57B271c5C0b26F421741e481";

/** Canonical WETH on Base. */
const WETH_BASE = "0x4200000000000000000000000000000000000006";

/** ERC-20 ABI fragments we need. */
const ERC20_TRANSFER_ABI = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
]);

/** Uniswap V3 exactInputSingle ABI fragment. */
const UNISWAP_EXACT_INPUT_SINGLE_ABI = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) external payable returns (uint256 amountOut)",
]);

// ---------------------------------------------------------------------------
// buildTransactionResponse
// ---------------------------------------------------------------------------

/**
 * Build a Farcaster Frames transaction response object.
 *
 * This is the JSON your POST endpoint returns to the Farcaster client when a
 * user clicks a `tx` button, telling the client to prompt a wallet transaction.
 *
 * @param {string}  chainId   CAIP-2 chain ID, e.g. "eip155:8453" for Base.
 * @param {string}  to        Target contract / address.
 * @param {string}  data      Hex-encoded calldata.
 * @param {string}  [value="0"]  Wei value as a decimal string.
 * @param {object}  [attribution]  Optional attribution metadata.
 * @returns {object}  The transaction response JSON.
 */
function buildTransactionResponse(chainId, to, data, value = "0", attribution) {
  const response = {
    chainId: chainId || BASE_CHAIN_ID,
    method: "eth_sendTransaction",
    params: {
      abi: [],
      to,
      data,
      value,
    },
  };
  if (attribution) {
    response.attribution = attribution;
  }
  return response;
}

// ---------------------------------------------------------------------------
// buildMintFrame
// ---------------------------------------------------------------------------

/**
 * Build a Frame + transaction endpoint for minting an NFT on Base.
 *
 * Returns an object with:
 * - `frame`   -- the frame object (from Frame.build()) to serve on GET
 * - `txResponse(recipient?)` -- function that returns the tx JSON for POST
 *
 * @param {string}       contractAddress  NFT contract address on Base.
 * @param {Array|object} abi              Contract ABI (or relevant fragment).
 * @param {string}       functionName     Mint function name (e.g. "mint").
 * @param {Array}        [args=[]]        Arguments to the mint function.
 * @param {object}       [options={}]
 * @param {string}       [options.imageUrl]       Frame image.
 * @param {string}       [options.postUrl]        POST URL for the frame action.
 * @param {string}       [options.buttonLabel]    Button text (default: "Mint").
 * @param {string}       [options.value="0"]      ETH value in wei.
 * @returns {{ frame: object, txResponse: (recipient?: string) => object }}
 */
function buildMintFrame(contractAddress, abi, functionName, args = [], options = {}) {
  const {
    imageUrl = "https://placehold.co/1200x628/0052FF/FFFFFF?text=Mint+NFT",
    postUrl,
    buttonLabel = "Mint",
    value = "0",
  } = options;

  // Encode calldata via viem
  const parsedAbi = typeof abi === "string" ? parseAbi([abi]) : abi;
  const data = encodeFunctionData({
    abi: parsedAbi,
    functionName,
    args,
  });

  // Build the visual frame
  const frameBuilder = new Frame()
    .image(imageUrl)
    .button(buttonLabel, "tx", postUrl || "");

  if (postUrl) {
    frameBuilder.postUrl(postUrl);
  }

  const frame = frameBuilder.build();

  // Transaction response generator
  const txResponse = (recipient) => {
    // If the mint function needs a recipient and it was not baked into args,
    // the caller can supply one at request time.
    let calldata = data;
    if (recipient) {
      calldata = encodeFunctionData({
        abi: parsedAbi,
        functionName,
        args: [recipient, ...args.slice(1)],
      });
    }
    return buildTransactionResponse(BASE_CHAIN_ID, contractAddress, calldata, value);
  };

  return { frame, txResponse };
}

// ---------------------------------------------------------------------------
// buildSwapFrame
// ---------------------------------------------------------------------------

/**
 * Build a Frame + tx response for swapping tokens via Uniswap V3 on Base.
 *
 * @param {string}  tokenIn    Address of the input token.
 * @param {string}  tokenOut   Address of the output token.
 * @param {string}  amount     Amount of tokenIn in its smallest unit (wei / raw).
 * @param {object}  [options={}]
 * @param {string}  [options.imageUrl]
 * @param {string}  [options.postUrl]
 * @param {string}  [options.buttonLabel]
 * @param {number}  [options.fee=3000]            Uniswap pool fee tier (500, 3000, 10000).
 * @param {string}  [options.amountOutMinimum="0"] Minimum output (set > 0 in prod for slippage).
 * @param {string}  [options.router]               Override swap router address.
 * @returns {{ frame: object, txResponse: (recipient: string) => object }}
 */
function buildSwapFrame(tokenIn, tokenOut, amount, options = {}) {
  const {
    imageUrl = "https://placehold.co/1200x628/0052FF/FFFFFF?text=Swap+Tokens",
    postUrl,
    buttonLabel = "Swap",
    fee = 3000,
    amountOutMinimum = "0",
    router = UNISWAP_SWAP_ROUTER,
  } = options;

  const frameBuilder = new Frame()
    .image(imageUrl)
    .button(buttonLabel, "tx", postUrl || "");

  if (postUrl) {
    frameBuilder.postUrl(postUrl);
  }

  const frame = frameBuilder.build();

  /**
   * Generate the swap transaction response.
   * @param {string} recipient  The user's wallet address (from frame action).
   */
  const txResponse = (recipient) => {
    const isETHIn = tokenIn.toLowerCase() === WETH_BASE.toLowerCase() ||
      tokenIn === "0x0000000000000000000000000000000000000000" ||
      tokenIn.toLowerCase() === "eth";

    const actualTokenIn = isETHIn ? WETH_BASE : tokenIn;

    const swapParams = {
      tokenIn: actualTokenIn,
      tokenOut,
      fee,
      recipient: recipient || "0x0000000000000000000000000000000000000001",
      amountIn: BigInt(amount),
      amountOutMinimum: BigInt(amountOutMinimum),
      sqrtPriceLimitX96: 0n,
    };

    const data = encodeFunctionData({
      abi: UNISWAP_EXACT_INPUT_SINGLE_ABI,
      functionName: "exactInputSingle",
      args: [swapParams],
    });

    // If the input token is ETH/WETH, send the amount as msg.value
    const value = isETHIn ? amount : "0";

    return buildTransactionResponse(BASE_CHAIN_ID, router, data, value);
  };

  return { frame, txResponse };
}

// ---------------------------------------------------------------------------
// buildTransferFrame
// ---------------------------------------------------------------------------

/**
 * Build a Frame + tx response for transferring an ERC-20 token on Base.
 *
 * @param {string}  token    ERC-20 token contract address.
 * @param {string}  to       Recipient address.
 * @param {string}  amount   Amount in the token's smallest unit.
 * @param {object}  [options={}]
 * @param {string}  [options.imageUrl]
 * @param {string}  [options.postUrl]
 * @param {string}  [options.buttonLabel]
 * @returns {{ frame: object, txResponse: () => object }}
 */
function buildTransferFrame(token, to, amount, options = {}) {
  const {
    imageUrl = "https://placehold.co/1200x628/0052FF/FFFFFF?text=Send+Tokens",
    postUrl,
    buttonLabel = "Send",
  } = options;

  const data = encodeFunctionData({
    abi: ERC20_TRANSFER_ABI,
    functionName: "transfer",
    args: [to, BigInt(amount)],
  });

  const frameBuilder = new Frame()
    .image(imageUrl)
    .button(buttonLabel, "tx", postUrl || "");

  if (postUrl) {
    frameBuilder.postUrl(postUrl);
  }

  const frame = frameBuilder.build();

  const txResponse = () => {
    return buildTransactionResponse(BASE_CHAIN_ID, token, data, "0");
  };

  return { frame, txResponse };
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  buildTransactionResponse,
  buildMintFrame,
  buildSwapFrame,
  buildTransferFrame,
  BASE_CHAIN_ID,
  UNISWAP_SWAP_ROUTER,
  WETH_BASE,
};
