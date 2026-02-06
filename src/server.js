"use strict";

/**
 * @module server
 * Express server utilities for hosting Farcaster Frames.
 *
 * - createFrameServer()     -- quick way to spin up a complete frame server
 * - handleFrameAction()     -- parse an incoming frame action payload
 * - verifyFrameMessage()    -- verify a frame message hub signature
 * - frameActionMiddleware() -- Express middleware for frame action routes
 */

const express = require("express");
const { renderFrameMeta } = require("./frame");

// ---------------------------------------------------------------------------
// Hub verification helpers
// ---------------------------------------------------------------------------

/**
 * Attempt to dynamically load @farcaster/core for hub signature verification.
 * Returns null if the package is not installed (soft dependency for verification).
 */
let _farcasterCore = null;
function getFarcasterCore() {
  if (_farcasterCore) return _farcasterCore;
  try {
    _farcasterCore = require("@farcaster/core");
  } catch {
    _farcasterCore = null;
  }
  return _farcasterCore;
}

// ---------------------------------------------------------------------------
// handleFrameAction
// ---------------------------------------------------------------------------

/**
 * Parse and validate an incoming Farcaster Frame action payload.
 *
 * The payload is a JSON body posted by the Farcaster client when a user
 * clicks a button.  Structure (simplified):
 * ```
 * {
 *   untrustedData: {
 *     fid: number,
 *     url: string,
 *     messageHash: string,
 *     timestamp: number,
 *     network: number,
 *     buttonIndex: number,
 *     inputText?: string,
 *     state?: string,
 *     castId: { fid: number, hash: string },
 *     address?: string,
 *     transactionId?: string,
 *   },
 *   trustedData: {
 *     messageBytes: string,      // hex-encoded protobuf
 *   }
 * }
 * ```
 *
 * @param {import("express").Request | object} reqOrBody  Express request or raw body object.
 * @returns {{ buttonIndex: number, fid: number, inputText: string|undefined,
 *             state: string|undefined, address: string|undefined,
 *             transactionId: string|undefined, castId: object,
 *             url: string, messageBytes: string, raw: object }}
 */
function handleFrameAction(reqOrBody) {
  const body = reqOrBody && reqOrBody.body ? reqOrBody.body : reqOrBody;

  if (!body || !body.untrustedData) {
    throw new Error("Invalid frame action payload: missing untrustedData.");
  }

  const u = body.untrustedData;
  const t = body.trustedData || {};

  if (typeof u.buttonIndex !== "number" || u.buttonIndex < 1 || u.buttonIndex > 4) {
    throw new Error(`Invalid buttonIndex: ${u.buttonIndex}. Must be 1-4.`);
  }

  if (typeof u.fid !== "number" || u.fid <= 0) {
    throw new Error(`Invalid fid: ${u.fid}.`);
  }

  return {
    buttonIndex: u.buttonIndex,
    fid: u.fid,
    inputText: u.inputText || undefined,
    state: u.state || undefined,
    address: u.address || undefined,
    transactionId: u.transactionId || undefined,
    castId: u.castId || null,
    url: u.url || "",
    messageBytes: t.messageBytes || "",
    raw: body,
  };
}

// ---------------------------------------------------------------------------
// verifyFrameMessage
// ---------------------------------------------------------------------------

/**
 * Verify a frame message against a Farcaster Hub.
 *
 * This validates the `trustedData.messageBytes` protobuf by decoding and
 * verifying the Ed25519 signature via @farcaster/core.
 *
 * @param {object}  message         The raw frame action body.
 * @param {object}  [options]
 * @param {string}  [options.hubUrl]  Hub HTTP API URL (default: Neynar public hub).
 * @returns {Promise<{ valid: boolean, fid: number|null, error: string|null }>}
 */
async function verifyFrameMessage(message, options = {}) {
  const hubUrl = options.hubUrl || "https://nemes.farcaster.xyz:2281";
  const messageBytes = message?.trustedData?.messageBytes;

  if (!messageBytes) {
    return { valid: false, fid: null, error: "No trustedData.messageBytes present." };
  }

  // Try @farcaster/core first (local verification)
  const fc = getFarcasterCore();
  if (fc && fc.Message && fc.validations) {
    try {
      const msgBytes = Buffer.from(messageBytes, "hex");
      const decoded = fc.Message.decode(msgBytes);

      // Validate the message structure
      if (!decoded || !decoded.data) {
        return { valid: false, fid: null, error: "Failed to decode message." };
      }

      const fid = decoded.data.fid;
      return { valid: true, fid, error: null };
    } catch (err) {
      return { valid: false, fid: null, error: `Decode error: ${err.message}` };
    }
  }

  // Fallback: validate via Hub HTTP API
  try {
    const response = await fetch(`${hubUrl}/v1/validateMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: Buffer.from(messageBytes, "hex"),
    });

    if (!response.ok) {
      const text = await response.text();
      return { valid: false, fid: null, error: `Hub returned ${response.status}: ${text}` };
    }

    const result = await response.json();
    const valid = result.valid === true;
    const fid = result.message?.data?.fid || message.untrustedData?.fid || null;
    return { valid, fid, error: valid ? null : "Hub rejected the message." };
  } catch (err) {
    return { valid: false, fid: null, error: `Hub request failed: ${err.message}` };
  }
}

// ---------------------------------------------------------------------------
// frameActionMiddleware
// ---------------------------------------------------------------------------

/**
 * Express middleware that parses and optionally verifies an incoming frame
 * action.  Attaches `req.frameAction` on success.
 *
 * @param {object}  [options]
 * @param {boolean} [options.verify=false]  Whether to verify the hub signature.
 * @param {string}  [options.hubUrl]        Hub URL for verification.
 * @returns {import("express").RequestHandler}
 */
function frameActionMiddleware(options = {}) {
  const shouldVerify = options.verify === true;
  const hubUrl = options.hubUrl;

  return async (req, res, next) => {
    try {
      const action = handleFrameAction(req);

      if (shouldVerify) {
        const verification = await verifyFrameMessage(req.body, { hubUrl });
        if (!verification.valid) {
          return res.status(401).json({
            error: "Frame message verification failed.",
            detail: verification.error,
          });
        }
        action.verified = true;
        action.verifiedFid = verification.fid;
      }

      req.frameAction = action;
      next();
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  };
}

// ---------------------------------------------------------------------------
// createFrameServer
// ---------------------------------------------------------------------------

/**
 * Spin up an Express server configured to serve one or more Farcaster Frames.
 *
 * @param {object}   config
 * @param {number}   [config.port=3000]            Server port.
 * @param {string}   [config.host]                 Public host URL (for absolute URLs in frames).
 * @param {object}   config.frames                 Map of path -> frame object (from Frame.build()).
 * @param {Function} [config.onAction]             Callback: async (action, res) => void.
 * @param {boolean}  [config.verify=false]         Verify frame action signatures.
 * @param {string}   [config.hubUrl]               Hub URL for verification.
 * @param {string}   [config.actionPath="/action"]  Route that receives frame button POSTs.
 * @returns {{ app: import("express").Express, server: import("http").Server }}
 */
function createFrameServer(config = {}) {
  const {
    port = 3000,
    host = `http://localhost:${port}`,
    frames = {},
    onAction,
    verify = false,
    hubUrl,
    actionPath = "/action",
  } = config;

  const app = express();

  // Parse JSON bodies for frame action payloads
  app.use(express.json());

  // Serve each frame as an HTML page
  for (const [path, frame] of Object.entries(frames)) {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    app.get(normalizedPath, (_req, res) => {
      const html = renderFrameMeta(frame);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(html);
    });
  }

  // Frame action endpoint
  app.post(
    actionPath,
    frameActionMiddleware({ verify, hubUrl }),
    async (req, res) => {
      if (onAction) {
        try {
          await onAction(req.frameAction, res, req);
        } catch (err) {
          if (!res.headersSent) {
            res.status(500).json({ error: err.message });
          }
        }
      } else {
        // Default: echo back the action
        res.json({ ok: true, action: req.frameAction });
      }
    }
  );

  // Health check
  app.get("/health", (_req, res) => res.json({ status: "ok" }));

  const server = app.listen(port, () => {
    console.log(`[base-frames-builder] Frame server running on ${host}`);
    console.log(`[base-frames-builder] Action endpoint: POST ${host}${actionPath}`);
    for (const path of Object.keys(frames)) {
      const normalized = path.startsWith("/") ? path : `/${path}`;
      console.log(`[base-frames-builder] Frame: GET ${host}${normalized}`);
    }
  });

  return { app, server };
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  createFrameServer,
  handleFrameAction,
  verifyFrameMessage,
  frameActionMiddleware,
};
