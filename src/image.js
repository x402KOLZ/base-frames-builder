"use strict";

/**
 * @module image
 * Dynamic image generation for Farcaster Frames using Sharp.
 *
 * Generates PNG images suitable for frame previews (1200x628 at 1.91:1 or
 * 1200x1200 at 1:1) without requiring a browser or Puppeteer.
 *
 * Sharp uses libvips under the hood which is extremely fast and runs in pure
 * native code -- ideal for serverless and edge deployments.
 */

const sharp = require("sharp");

// ---------------------------------------------------------------------------
// generateTextImage
// ---------------------------------------------------------------------------

/**
 * Generate a simple text-based frame image.
 *
 * Creates an SVG with the given text overlaid on a solid or gradient
 * background, then rasterizes it to PNG via Sharp.
 *
 * @param {string}  text             The text to render.
 * @param {object}  [options={}]
 * @param {number}  [options.width=1200]
 * @param {number}  [options.height=628]
 * @param {string}  [options.backgroundColor="#0052FF"]  Hex color or CSS gradient.
 * @param {string}  [options.textColor="#FFFFFF"]
 * @param {number}  [options.fontSize=64]
 * @param {string}  [options.fontFamily="sans-serif"]
 * @param {string}  [options.subtitle]                   Optional smaller line below main text.
 * @param {string}  [options.subtitleColor]               Defaults to textColor at 80% opacity.
 * @param {number}  [options.subtitleFontSize]             Defaults to fontSize * 0.5.
 * @param {string}  [options.logoText]                    Optional small logo text in the corner.
 * @returns {Promise<Buffer>}  PNG image buffer.
 */
async function generateTextImage(text, options = {}) {
  const {
    width = 1200,
    height = 628,
    backgroundColor = "#0052FF",
    textColor = "#FFFFFF",
    fontSize = 64,
    fontFamily = "sans-serif",
    subtitle,
    subtitleColor,
    subtitleFontSize,
    logoText,
  } = options;

  const escaped = escapeXml(text);
  const subSize = subtitleFontSize || Math.round(fontSize * 0.5);
  const subColor = subtitleColor || textColor;

  // Word-wrap the main text if it is long
  const maxCharsPerLine = Math.floor((width - 120) / (fontSize * 0.55));
  const wrappedLines = wordWrap(escaped, maxCharsPerLine);

  const lineHeight = fontSize * 1.3;
  const totalTextHeight = wrappedLines.length * lineHeight;
  const textStartY = subtitle
    ? (height - totalTextHeight - subSize * 1.5) / 2
    : (height - totalTextHeight) / 2;

  const textTspans = wrappedLines
    .map(
      (line, i) =>
        `<tspan x="${width / 2}" dy="${i === 0 ? 0 : lineHeight}">${line}</tspan>`
    )
    .join("");

  const subtitleSvg = subtitle
    ? `<text x="${width / 2}" y="${textStartY + totalTextHeight + subSize * 1.5}"
        font-family="${fontFamily}" font-size="${subSize}" fill="${subColor}"
        text-anchor="middle" opacity="0.8">${escapeXml(subtitle)}</text>`
    : "";

  const logoSvg = logoText
    ? `<text x="${width - 30}" y="${height - 20}"
        font-family="${fontFamily}" font-size="20" fill="${textColor}"
        text-anchor="end" opacity="0.5">${escapeXml(logoText)}</text>`
    : "";

  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${backgroundColor}" />
  <text x="${width / 2}" y="${textStartY + fontSize}"
    font-family="${fontFamily}" font-size="${fontSize}" fill="${textColor}"
    text-anchor="middle" font-weight="bold">
    ${textTspans}
  </text>
  ${subtitleSvg}
  ${logoSvg}
</svg>`;

  const buffer = await sharp(Buffer.from(svg))
    .resize(width, height)
    .png()
    .toBuffer();

  return buffer;
}

// ---------------------------------------------------------------------------
// generateStatsImage
// ---------------------------------------------------------------------------

/**
 * Generate a stats card image (like a dashboard card).
 *
 * @param {object}  stats
 * @param {string}  stats.title                  Card title.
 * @param {Array<{label: string, value: string}>}  stats.items  Key-value pairs to display.
 * @param {object}  [options={}]
 * @param {number}  [options.width=1200]
 * @param {number}  [options.height=628]
 * @param {string}  [options.backgroundColor="#111827"]
 * @param {string}  [options.cardColor="#1F2937"]
 * @param {string}  [options.textColor="#F9FAFB"]
 * @param {string}  [options.accentColor="#0052FF"]
 * @param {string}  [options.labelColor="#9CA3AF"]
 * @param {string}  [options.fontFamily="sans-serif"]
 * @returns {Promise<Buffer>}  PNG image buffer.
 */
async function generateStatsImage(stats, options = {}) {
  const {
    width = 1200,
    height = 628,
    backgroundColor = "#111827",
    cardColor = "#1F2937",
    textColor = "#F9FAFB",
    accentColor = "#0052FF",
    labelColor = "#9CA3AF",
    fontFamily = "sans-serif",
  } = options;

  if (!stats || !stats.title || !Array.isArray(stats.items)) {
    throw new Error("generateStatsImage requires { title, items: [{label, value}] }");
  }

  const padding = 60;
  const titleFontSize = 42;
  const valueFontSize = 48;
  const labelFontSize = 22;

  // Layout: title at top, then a row of stat cards
  const items = stats.items.slice(0, 6); // max 6 items
  const cols = Math.min(items.length, 3);
  const rows = Math.ceil(items.length / cols);

  const cardGap = 24;
  const cardAreaTop = 130;
  const cardAreaWidth = width - padding * 2;
  const cardAreaHeight = height - cardAreaTop - padding;
  const cardWidth = (cardAreaWidth - cardGap * (cols - 1)) / cols;
  const cardHeight = (cardAreaHeight - cardGap * (rows - 1)) / rows;

  let cardsSvg = "";
  items.forEach((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = padding + col * (cardWidth + cardGap);
    const cy = cardAreaTop + row * (cardHeight + cardGap);

    cardsSvg += `
    <rect x="${cx}" y="${cy}" width="${cardWidth}" height="${cardHeight}"
      rx="16" ry="16" fill="${cardColor}" />
    <text x="${cx + cardWidth / 2}" y="${cy + cardHeight * 0.42}"
      font-family="${fontFamily}" font-size="${valueFontSize}" fill="${textColor}"
      text-anchor="middle" font-weight="bold">${escapeXml(item.value)}</text>
    <text x="${cx + cardWidth / 2}" y="${cy + cardHeight * 0.72}"
      font-family="${fontFamily}" font-size="${labelFontSize}" fill="${labelColor}"
      text-anchor="middle">${escapeXml(item.label)}</text>`;
  });

  // Accent bar under the title
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="${backgroundColor}" />
  <text x="${padding}" y="${padding + titleFontSize}"
    font-family="${fontFamily}" font-size="${titleFontSize}" fill="${textColor}"
    font-weight="bold">${escapeXml(stats.title)}</text>
  <rect x="${padding}" y="${padding + titleFontSize + 12}" width="60" height="4"
    rx="2" fill="${accentColor}" />
  ${cardsSvg}
</svg>`;

  const buffer = await sharp(Buffer.from(svg))
    .resize(width, height)
    .png()
    .toBuffer();

  return buffer;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Naively word-wrap a string to `maxLen` characters per line.
 */
function wordWrap(text, maxLen) {
  if (text.length <= maxLen) return [text];
  const words = text.split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    if (current.length + word.length + 1 > maxLen) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  generateTextImage,
  generateStatsImage,
};
