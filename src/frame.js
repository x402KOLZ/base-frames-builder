"use strict";

/**
 * @module frame
 * Core Frame builder, renderer, and validator for Farcaster Frames v2.
 *
 * Spec reference: https://docs.farcaster.xyz/reference/frames/spec
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const VALID_BUTTON_ACTIONS = ["post", "post_redirect", "link", "mint", "tx"];
const MAX_BUTTONS = 4;
const MAX_IMAGE_URL_LENGTH = 2048;
const MAX_POST_URL_LENGTH = 2048;
const MAX_INPUT_TEXT_LENGTH = 32;
const MAX_STATE_LENGTH = 4096;
const VALID_ASPECT_RATIOS = ["1.91:1", "1:1"];

// ---------------------------------------------------------------------------
// Frame builder
// ---------------------------------------------------------------------------

class Frame {
  constructor() {
    this._version = "vNext";
    this._image = null;
    this._imageAspectRatio = "1.91:1";
    this._buttons = [];
    this._postUrl = null;
    this._inputText = null;
    this._state = null;
    this._ogImage = null;
    this._title = null;
  }

  /**
   * Set the frame version string.
   * @param {string} version
   * @returns {Frame}
   */
  version(version) {
    this._version = version;
    return this;
  }

  /**
   * Set the frame image URL.  Must be <= 2048 chars, https or data URI.
   * @param {string} url
   * @returns {Frame}
   */
  image(url) {
    if (!url || typeof url !== "string") {
      throw new Error("Frame image URL must be a non-empty string.");
    }
    if (url.length > MAX_IMAGE_URL_LENGTH) {
      throw new Error(`Frame image URL must be <= ${MAX_IMAGE_URL_LENGTH} characters.`);
    }
    this._image = url;
    return this;
  }

  /**
   * Set image aspect ratio.
   * @param {"1.91:1"|"1:1"} ratio
   * @returns {Frame}
   */
  imageAspectRatio(ratio) {
    if (!VALID_ASPECT_RATIOS.includes(ratio)) {
      throw new Error(`Invalid aspect ratio "${ratio}". Use "1.91:1" or "1:1".`);
    }
    this._imageAspectRatio = ratio;
    return this;
  }

  /**
   * Add a button (up to 4).
   *
   * @param {string}  label   Button label text (max 256 chars).
   * @param {string}  [action="post"]  One of: post, post_redirect, link, mint, tx.
   * @param {string}  [target]  Required for link / mint / tx actions.
   * @returns {Frame}
   */
  button(label, action = "post", target) {
    if (this._buttons.length >= MAX_BUTTONS) {
      throw new Error(`Cannot add more than ${MAX_BUTTONS} buttons to a frame.`);
    }
    if (!label || typeof label !== "string") {
      throw new Error("Button label must be a non-empty string.");
    }
    if (label.length > 256) {
      throw new Error("Button label must be <= 256 characters.");
    }
    if (!VALID_BUTTON_ACTIONS.includes(action)) {
      throw new Error(
        `Invalid button action "${action}". Must be one of: ${VALID_BUTTON_ACTIONS.join(", ")}`
      );
    }
    if (["link", "mint", "tx"].includes(action) && !target) {
      throw new Error(`Button action "${action}" requires a target URL.`);
    }
    this._buttons.push({ label, action, target: target || undefined });
    return this;
  }

  /**
   * Set the POST URL that receives frame action payloads.
   * @param {string} url
   * @returns {Frame}
   */
  postUrl(url) {
    if (!url || typeof url !== "string") {
      throw new Error("postUrl must be a non-empty string.");
    }
    if (url.length > MAX_POST_URL_LENGTH) {
      throw new Error(`postUrl must be <= ${MAX_POST_URL_LENGTH} characters.`);
    }
    this._postUrl = url;
    return this;
  }

  /**
   * Enable a text input field shown above the buttons.
   * @param {string} placeholder
   * @returns {Frame}
   */
  inputText(placeholder) {
    if (placeholder && placeholder.length > MAX_INPUT_TEXT_LENGTH) {
      throw new Error(`inputText placeholder must be <= ${MAX_INPUT_TEXT_LENGTH} characters.`);
    }
    this._inputText = placeholder || "";
    return this;
  }

  /**
   * Attach serialized state to the frame (max 4096 bytes).
   * @param {string} serialized
   * @returns {Frame}
   */
  state(serialized) {
    if (serialized && serialized.length > MAX_STATE_LENGTH) {
      throw new Error(`State must be <= ${MAX_STATE_LENGTH} characters.`);
    }
    this._state = serialized;
    return this;
  }

  /**
   * Set an Open Graph image (falls back to frame image if not set).
   * @param {string} url
   * @returns {Frame}
   */
  ogImage(url) {
    this._ogImage = url;
    return this;
  }

  /**
   * Set a page title (used in the <title> tag and og:title).
   * @param {string} title
   * @returns {Frame}
   */
  title(title) {
    this._title = title;
    return this;
  }

  /**
   * Finalize and return a plain object describing the frame.
   * @returns {object}
   */
  build() {
    if (!this._image) {
      throw new Error("A frame must have an image. Call .image(url) before .build().");
    }

    const frame = {
      version: this._version,
      image: this._image,
      imageAspectRatio: this._imageAspectRatio,
      buttons: this._buttons.map((b, i) => ({ index: i + 1, ...b })),
    };

    if (this._postUrl) frame.postUrl = this._postUrl;
    if (this._inputText !== null) frame.inputText = this._inputText;
    if (this._state !== null) frame.state = this._state;
    if (this._ogImage) frame.ogImage = this._ogImage;
    if (this._title) frame.title = this._title;

    return frame;
  }
}

// ---------------------------------------------------------------------------
// Renderer -- frame object  -->  HTML string with <meta> tags
// ---------------------------------------------------------------------------

/**
 * Render a built frame object into a complete HTML document containing the
 * required `fc:frame` Open Graph meta tags per the Farcaster Frames spec.
 *
 * @param {object} frame  The object returned by `new Frame().....build()`.
 * @returns {string}  A full HTML document string.
 */
function renderFrameMeta(frame) {
  if (!frame || !frame.image) {
    throw new Error("renderFrameMeta requires a valid frame object with at least an image.");
  }

  const meta = [];

  // Required tags
  meta.push(tag("fc:frame", frame.version || "vNext"));
  meta.push(tag("fc:frame:image", frame.image));

  // Aspect ratio
  if (frame.imageAspectRatio) {
    meta.push(tag("fc:frame:image:aspect_ratio", frame.imageAspectRatio));
  }

  // Buttons (1-indexed)
  if (frame.buttons && frame.buttons.length > 0) {
    for (const btn of frame.buttons) {
      const idx = btn.index;
      meta.push(tag(`fc:frame:button:${idx}`, btn.label));
      meta.push(tag(`fc:frame:button:${idx}:action`, btn.action));
      if (btn.target) {
        meta.push(tag(`fc:frame:button:${idx}:target`, btn.target));
      }
    }
  }

  // Post URL
  if (frame.postUrl) {
    meta.push(tag("fc:frame:post_url", frame.postUrl));
  }

  // Input text
  if (frame.inputText !== undefined && frame.inputText !== null) {
    meta.push(tag("fc:frame:input:text", frame.inputText));
  }

  // State
  if (frame.state !== undefined && frame.state !== null) {
    meta.push(tag("fc:frame:state", frame.state));
  }

  // Open Graph fallback
  const ogImg = frame.ogImage || frame.image;
  const pageTitle = frame.title || "Farcaster Frame";

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta property="og:title" content="${escapeAttr(pageTitle)}" />
  <meta property="og:image" content="${escapeAttr(ogImg)}" />
  ${meta.join("\n  ")}
</head>
<body></body>
</html>`;

  return html;
}

// ---------------------------------------------------------------------------
// Validator
// ---------------------------------------------------------------------------

/**
 * Validate an HTML string against the Farcaster Frames spec.
 *
 * @param {string} html  The raw HTML to validate.
 * @returns {{ valid: boolean, errors: string[], warnings: string[], tags: object }}
 */
function validateFrame(html) {
  const errors = [];
  const warnings = [];
  const tags = {};

  if (!html || typeof html !== "string") {
    return { valid: false, errors: ["Input must be an HTML string."], warnings, tags };
  }

  // Simple meta-tag parser (no DOM dependency)
  const metaRegex = /<meta\s+(?:[^>]*?\s)?(?:property|name)=["']([^"']+)["']\s+content=["']([^"']*)["'][^>]*\/?>/gi;
  let match;
  while ((match = metaRegex.exec(html)) !== null) {
    tags[match[1]] = match[2];
  }

  // Also try content-first ordering
  const metaRegex2 = /<meta\s+content=["']([^"']*)["']\s+(?:property|name)=["']([^"']+)["'][^>]*\/?>/gi;
  while ((match = metaRegex2.exec(html)) !== null) {
    if (!tags[match[2]]) {
      tags[match[2]] = match[1];
    }
  }

  // fc:frame (required)
  if (!tags["fc:frame"]) {
    errors.push('Missing required meta tag "fc:frame" (version).');
  }

  // fc:frame:image (required)
  if (!tags["fc:frame:image"]) {
    errors.push('Missing required meta tag "fc:frame:image".');
  } else {
    const imgUrl = tags["fc:frame:image"];
    if (imgUrl.length > MAX_IMAGE_URL_LENGTH) {
      errors.push(`fc:frame:image URL exceeds ${MAX_IMAGE_URL_LENGTH} characters.`);
    }
    if (!imgUrl.startsWith("https://") && !imgUrl.startsWith("data:")) {
      warnings.push("fc:frame:image should use https:// or a data URI.");
    }
  }

  // Aspect ratio
  const ratio = tags["fc:frame:image:aspect_ratio"];
  if (ratio && !VALID_ASPECT_RATIOS.includes(ratio)) {
    errors.push(`Invalid fc:frame:image:aspect_ratio "${ratio}". Must be "1.91:1" or "1:1".`);
  }

  // Buttons (1-4)
  let buttonCount = 0;
  for (let i = 1; i <= 4; i++) {
    if (tags[`fc:frame:button:${i}`]) {
      buttonCount = i;
    }
  }

  // Ensure sequential
  for (let i = 1; i <= buttonCount; i++) {
    if (!tags[`fc:frame:button:${i}`]) {
      errors.push(`Button ${i} is missing but button ${buttonCount} exists. Buttons must be sequential.`);
    }
  }

  // Validate button actions
  for (let i = 1; i <= buttonCount; i++) {
    const action = tags[`fc:frame:button:${i}:action`];
    if (action && !VALID_BUTTON_ACTIONS.includes(action)) {
      errors.push(`Button ${i} has invalid action "${action}".`);
    }
    if (action && ["link", "mint", "tx"].includes(action)) {
      if (!tags[`fc:frame:button:${i}:target`]) {
        errors.push(`Button ${i} with action "${action}" requires a target.`);
      }
    }
  }

  // Post URL length
  const postUrl = tags["fc:frame:post_url"];
  if (postUrl && postUrl.length > MAX_POST_URL_LENGTH) {
    errors.push(`fc:frame:post_url exceeds ${MAX_POST_URL_LENGTH} characters.`);
  }

  // Input text length
  const inputText = tags["fc:frame:input:text"];
  if (inputText && inputText.length > MAX_INPUT_TEXT_LENGTH) {
    errors.push(`fc:frame:input:text exceeds ${MAX_INPUT_TEXT_LENGTH} characters.`);
  }

  // State length
  const state = tags["fc:frame:state"];
  if (state && state.length > MAX_STATE_LENGTH) {
    errors.push(`fc:frame:state exceeds ${MAX_STATE_LENGTH} characters.`);
  }

  // og:image recommended
  if (!tags["og:image"]) {
    warnings.push("Missing og:image -- recommended for non-frame clients.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    tags,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tag(property, content) {
  return `<meta property="${escapeAttr(property)}" content="${escapeAttr(content)}" />`;
}

function escapeAttr(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtml(str) {
  return escapeAttr(str);
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  Frame,
  renderFrameMeta,
  validateFrame,
  VALID_BUTTON_ACTIONS,
  MAX_BUTTONS,
};
