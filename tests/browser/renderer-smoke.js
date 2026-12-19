import { renderLongFormVideo } from "../../src/lib/aiVideo/longFormRenderer.ts";

const button = document.querySelector("#render");
const status = document.querySelector("#status");
const progress = document.querySelector("#progress");
const preview = document.querySelector("#preview");

window.__touchlineRenderState = "ready";
button.addEventListener("click", async () => {
  button.disabled = true;
  status.textContent = "RENDERING";
  window.__touchlineRenderState = "rendering";
  try {
    const result = await renderLongFormVideo({
      prompt: "A continuous football match under stadium lights. Red team builds an attack against white team.",
      durationSec: 30,
      aspectRatio: "16:9",
      onProgress: (item) => { progress.value = item.percent; status.textContent = item.message; },
    });
    const url = URL.createObjectURL(result.blob);
    preview.dataset.mime = result.blob.type;
    preview.dataset.bytes = String(result.blob.size);
    const metadataReady = new Promise((resolve, reject) => {
      preview.addEventListener("loadedmetadata", resolve, { once: true });
      preview.addEventListener("error", () => reject(new Error("MP4 preview could not load")), { once: true });
    });
    preview.src = url;
    preview.load();
    await metadataReady;
    preview.dataset.duration = String(preview.duration);
    status.textContent = "MP4_OK";
    window.__touchlineRenderState = "success";
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error);
    window.__touchlineRenderState = "failed";
    window.__touchlineRenderError = status.textContent;
  } finally {
    button.disabled = false;
  }
});
