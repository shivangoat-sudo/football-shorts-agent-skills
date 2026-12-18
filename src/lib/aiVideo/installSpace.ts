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
      hardware: "zero-a10g",
      visibility: "public",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/already exists|already_created|409/i.test(message)) {
      if (/403|forbidden|not allowed|permission/i.test(message)) {
        throw new Error("Hugging Face heeft het aanmaken van een eigen ZeroGPU-Space geweigerd. Een gratis account kan de publieke ZeroGPU-modellen gebruiken, maar mag niet altijd zelf ZeroGPU-hardware aanvragen. Je hebt toegang via een ZeroGPU-communitygrant of een betaald plan nodig; ik maak geen CPU-only Space aan die niet kan genereren.");
      }
      throw new Error(`De eigen Space kon niet worden aangemaakt: ${message}`);
    }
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
