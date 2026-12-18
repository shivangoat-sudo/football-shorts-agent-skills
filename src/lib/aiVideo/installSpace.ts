import { createRepo, uploadFiles, whoAmI } from "@huggingface/hub";
import engineApp from "../../../touchline-video-engine/app.py?raw";
import engineRequirements from "../../../touchline-video-engine/requirements.txt?raw";
import engineReadme from "../../../touchline-video-engine/README.md?raw";

export interface InstalledEngine {
  spaceId: string;
  url: string;
}

export async function installTouchlineEngine(accessToken: string): Promise<InstalledEngine> {
  const token = accessToken.trim();
  if (!token) throw new Error("Vul een Hugging Face-token met schrijfrechten in om jouw Space aan te maken.");
  const identity = await whoAmI({ accessToken: token });
  const username = identity.name;
  if (!username) throw new Error("Hugging Face kon je gebruikersnaam niet vaststellen.");
  const spaceId = `${username}/touchline-video-engine`;

  try {
    await createRepo({
      repo: { type: "space", name: spaceId },
      accessToken: token,
      sdk: "gradio",
      visibility: "public",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/already exists|already_created|409/i.test(message)) {
      if (/403|forbidden|not allowed|permission/i.test(message)) {
        throw new Error("Hugging Face heeft het aanmaken van de Space geweigerd. Controleer of je token schrijfrechten heeft en of je account in aanmerking komt voor ZeroGPU-hosting (persoonlijk account, geverifieerd e-mailadres en ouder dan 30 dagen). Anders is een communitygrant of betaald plan nodig.");
      }
      throw new Error(`De eigen Space kon niet worden aangemaakt: ${message}`);
    }
  }

  const hardwareResponse = await fetch(`https://huggingface.co/api/spaces/${spaceId}/hardware`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ flavor: "zero-a10g" }),
  });
  if (!hardwareResponse.ok) {
    const detail = await hardwareResponse.text();
    if (hardwareResponse.status === 403 || hardwareResponse.status === 401) {
      throw new Error("Hugging Face heeft het aanvragen van ZeroGPU geweigerd. Gratis persoonlijke accounts in goede staat (geverifieerd e-mailadres en ouder dan 30 dagen) mogen maximaal twee ZeroGPU-Spaces hosten. Controleer die voorwaarden of vraag een communitygrant aan. Ik installeer geen CPU-only engine die niet bruikbaar is.");
    }
    throw new Error(`ZeroGPU-hardware kon niet worden ingesteld (HTTP ${hardwareResponse.status}): ${detail.slice(0, 240)}`);
  }

  await uploadFiles({
    repo: { type: "space", name: spaceId },
    accessToken: token,
    files: [
      { path: "README.md", content: new Blob([engineReadme], { type: "text/markdown" }) },
      { path: "app.py", content: new Blob([engineApp], { type: "text/x-python" }) },
      { path: "requirements.txt", content: new Blob([engineRequirements], { type: "text/plain" }) },
    ],
    commitTitle: "Install Touchline Wan2.1 Video Engine",
    commitDescription: "Deploy Touchline's own open-weight Wan2.1 inference code.",
  });
  return { spaceId, url: `https://huggingface.co/spaces/${spaceId}` };
}
