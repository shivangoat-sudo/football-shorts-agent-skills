import { test, expect } from "@playwright/test";

test("records a real browser video and converts it to a playable MP4", async ({ page }) => {
  test.setTimeout(150_000);
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/renderer-smoke.html");
  expect(await page.evaluate(() => window.__touchlineRenderState)).toBe("ready");
  expect(pageErrors).toEqual([]);
  await page.getByRole("button", { name: "Render 30-second test video" }).click();
  await page.waitForFunction(
    () => window.__touchlineRenderState === "success" || window.__touchlineRenderState === "failed",
    null,
    { timeout: 130_000 },
  );
  const renderState = await page.evaluate(() => window.__touchlineRenderState);
  if (renderState !== "success") {
    const error = await page.locator("#status").innerText();
    throw new Error(`Browser renderer failed: ${error}`);
  }
  await expect(page.locator("#status")).toHaveText("MP4_OK");
  const video = page.locator("#preview");
  await expect(video).toHaveAttribute("data-mime", "video/mp4");
  const metadata = await video.evaluate(element => ({
    bytes: Number(element.dataset.bytes),
    duration: Number(element.dataset.duration),
    width: element.videoWidth,
    height: element.videoHeight,
  }));
  expect(metadata.bytes).toBeGreaterThan(10_000);
  expect(metadata.duration).toBeGreaterThanOrEqual(29);
  expect(metadata.duration).toBeLessThanOrEqual(31);
  expect(metadata.width).toBe(854);
  expect(metadata.height).toBe(480);
  expect(pageErrors).toEqual([]);
});
