"use strict";

/**
 * @spectr/base-frames-builder
 *
 * Production-grade toolkit for building interactive Farcaster Frames on Base.
 * Built by SPECTR.
 */

const {
  Frame,
  renderFrameMeta,
  validateFrame,
  VALID_BUTTON_ACTIONS,
  MAX_BUTTONS,
} = require("./frame");

const {
  createFrameServer,
  handleFrameAction,
  verifyFrameMessage,
  frameActionMiddleware,
} = require("./server");

const {
  buildTransactionResponse,
  buildMintFrame,
  buildSwapFrame,
  buildTransferFrame,
  BASE_CHAIN_ID,
  UNISWAP_SWAP_ROUTER,
  WETH_BASE,
} = require("./transactions");

const {
  generateTextImage,
  generateStatsImage,
} = require("./image");

module.exports = {
  // Frame builder & utilities
  Frame,
  renderFrameMeta,
  validateFrame,
  VALID_BUTTON_ACTIONS,
  MAX_BUTTONS,

  // Server
  createFrameServer,
  handleFrameAction,
  verifyFrameMessage,
  frameActionMiddleware,

  // Transactions
  buildTransactionResponse,
  buildMintFrame,
  buildSwapFrame,
  buildTransferFrame,
  BASE_CHAIN_ID,
  UNISWAP_SWAP_ROUTER,
  WETH_BASE,

  // Image generation
  generateTextImage,
  generateStatsImage,
};
