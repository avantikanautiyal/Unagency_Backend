/**
 * Multi-page documents (carousel slides, storyboard frames, brochure pages)
 * are drawn one image per page. Some image models still draw every page of
 * the set as one grid/collage — and the first page is then the style anchor
 * for every other page, so the grid spreads through the whole route.
 *
 * After a page render, detect a grid and redraw once with a hard
 * single-image instruction. Pixel panel detection (free) runs on every page;
 * it misses edge-to-edge collages, so the first page — the anchor every other
 * page copies — also gets a vision yes/no check. Fails open: any error keeps the first
 * render. Kill switch: CDF_SINGLE_PAGE_CHECK=off.
 */

import type { Result } from "../../../core/result";
import type { ProviderExecutionRequest } from "../../runtime/contracts/provider-execution-request";
import type { ProviderExecutionResponse } from "../../runtime/contracts/provider-execution-response";
import {
  firstOutputImage,
  geminiAttempt,
  openAiAttempt,
  toInline,
  type Attempt,
  type InlineImage,
} from "./approved-design-fidelity";
import { downscaleForVision } from "./downscale-image";
import { imageBytesToPng, detectPanels } from "../../video/common/storyboard-shot-plan";

/** A grid of this many panels or more is a collage, not one designed page. */
const GRID_PANEL_MIN = 4;
const FETCH_TIMEOUT_MS = 20_000;

/** Page 1 of a document: the anchor the other pages copy (pagePrompt wording). */
const FIRST_PAGE_MARKER =
  /Design the first slide|Design the front cover|storyboard frame 1 of|it sets the design every other/i;

const VISION_INSTRUCTION = [
  "You check one generated image.",
  "Answer whether it is ONE single designed page/post/frame, or a grid/collage/contact sheet showing SEVERAL separate pages, slides or frames side by side (e.g. 2x2, 2x3, 3x3 tiles, often each with its own headline or a counter like 01/06).",
  "A single page that merely contains a few photos or icons in its layout is still ONE page.",
  'Reply with JSON only: {"multiplePages": true|false, "pageCount": <number of separate pages you see>}',
].join("\n");

/** Every page-document prompt says this (page-document.ts pagePrompt). */
const PAGE_PART_MARKER = /no other (slides|frames|pages|posts|views|panels) visible/i;

function promptOf(request: ProviderExecutionRequest): string {
  const p = request.payload as Record<string, unknown> | undefined;
  for (const f of ["prompt", "text", "input"] as const) {
    if (typeof p?.[f] === "string") return p[f] as string;
  }
  return "";
}

export function singlePageCheckApplies(request: ProviderExecutionRequest): boolean {
  if ((process.env.CDF_SINGLE_PAGE_CHECK ?? "on").trim().toLowerCase() === "off") return false;
  if (request.metadata?.cdfSinglePageCorrection === true) return false;
  return PAGE_PART_MARKER.test(promptOf(request));
}

/** Number of separated picture panels in the image (1 = a single design). */
export async function countImagePanels(bytes: Buffer): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PNG } = require("pngjs") as typeof import("pngjs");
  const png = PNG.sync.read(await imageBytesToPng(bytes));
  return detectPanels(png).length;
}

export function withSinglePageCorrection(request: ProviderExecutionRequest): ProviderExecutionRequest {
  const note =
    "CORRECTION — the previous render drew several pages as a grid/collage. Draw exactly ONE page filling the whole canvas: no grid, no panels, no thumbnails, no other slides or frames, no slide counters.";
  const payload: Record<string, unknown> = { ...request.payload };
  for (const field of ["prompt", "text", "input"] as const) {
    if (typeof payload[field] === "string") payload[field] = `${note}\n\n${payload[field]}\n\n${note}`;
  }
  return {
    ...request,
    payload,
    metadata: { ...(request.metadata ?? {}), cdfSinglePageCorrection: true },
  };
}

/** Vision verdict: number of separate pages drawn (1 = fine); null = could not check. */
async function visionPageCount(img: InlineImage, signal: AbortSignal): Promise<number | null> {
  const image = downscaleForVision(img);
  const attempts = [geminiAttempt(VISION_INSTRUCTION, [image]), openAiAttempt(VISION_INSTRUCTION, [image])].filter(
    (a): a is Attempt => a != null,
  );
  for (const attempt of attempts) {
    try {
      const raw = (await attempt(signal)).replace(/^```(?:json)?|```$/g, "").trim();
      const parsed = JSON.parse(raw) as { multiplePages?: unknown; pageCount?: unknown };
      if (typeof parsed.multiplePages !== "boolean") continue;
      if (!parsed.multiplePages) return 1;
      const n = Number(parsed.pageCount);
      return Number.isFinite(n) && n >= 2 ? n : GRID_PANEL_MIN;
    } catch {
      if (signal.aborted) return null;
    }
  }
  return null;
}

/** Pages drawn in the response image (1 = a single page); null = could not check. */
async function panelsIn(response: ProviderExecutionResponse, useVision: boolean): Promise<number | null> {
  const img = firstOutputImage(response);
  if (!img) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const inline = await toInline(img, controller.signal);
    if (!inline) return null;
    const pixels = await countImagePanels(Buffer.from(inline.base64, "base64")).catch(() => 0);
    if (pixels >= GRID_PANEL_MIN || !useVision) return pixels;
    const seen = await visionPageCount(inline, controller.signal);
    return seen === null ? pixels : seen >= 2 ? Math.max(seen, GRID_PANEL_MIN) : pixels;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function log(event: string, fields: Record<string, unknown>): void {
  try {
    console.info(JSON.stringify({ scope: "cdf.single_page", event, ...fields, ts: new Date().toISOString() }));
  } catch {
    // ignore
  }
}

/** Render; if the page came out as a grid, redraw once and keep the better one. */
export async function dispatchWithSinglePageCheck(
  request: ProviderExecutionRequest,
  dispatch: (request: ProviderExecutionRequest) => Promise<Result<ProviderExecutionResponse>>,
  isCancelled: () => boolean = () => false,
): Promise<Result<ProviderExecutionResponse>> {
  const first = await dispatch(request);
  if (!first.ok) return first;
  const useVision = FIRST_PAGE_MARKER.test(promptOf(request));
  const panels = await panelsIn(first.value, useVision);
  if (panels === null || panels < GRID_PANEL_MIN || isCancelled()) return first;

  const requestId = request.requestId;
  const second = await dispatch(withSinglePageCorrection(request));
  if (!second.ok) {
    log("redraw_failed", { requestId, panels });
    return first;
  }
  const after = await panelsIn(second.value, useVision);
  log("redrawn", { requestId, panels, after });
  // Keep the redraw unless it is measurably worse.
  return after !== null && after > panels ? first : second;
}
