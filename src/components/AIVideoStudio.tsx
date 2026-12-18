import { useMemo, useState } from "react";
import { importColabMp4 } from "../lib/aiVideo/manualImport";
import type { ExportedShortResult } from "../lib/shortExporter";
import { ImagePlus, Plus, Trash2, ArrowUp, ArrowDown, Film, ShieldAlert } from "lucide-react";
import {
  AI_VIDEO_ASPECT_RATIOS,
  AI_VIDEO_MAX_DURATION_SEC,
  AI_VIDEO_MIN_DURATION_SEC,
  type AIVideoDraft,
  type AIVideoSceneDraft,
} from "../lib/aiVideo/types";
import { validateAIVideoDraft } from "../lib/aiVideo/validation";

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const initialDraft: AIVideoDraft = {
  prompt: "",
  durationSec: 30,
  aspectRatio: "16:9",
  language: "English",
  characters: [],
  scenes: [{
    id: makeId(),
    startSec: 0,
    endSec: 30,
    action: "",
    camera: "Cinematic medium shot",
    location: "",
    characterIds: [],
    dialogue: "",
    audioNotes: "",
  }],
};

function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function AIVideoStudio({ onGenerated }: { onGenerated: (result: ExportedShortResult) => void }) {
  const [draft, setDraft] = useState<AIVideoDraft>(initialDraft);
  const [selectedSceneId, setSelectedSceneId] = useState(initialDraft.scenes[0].id);
  const issues = useMemo(() => validateAIVideoDraft(draft), [draft]);
  const selectedScene = draft.scenes.find((scene) => scene.id === selectedSceneId) ?? draft.scenes[0];
  const [importing, setImporting] = useState(false);
  const [generationError, setGenerationError] = useState("");

  function downloadColabProject() {
    if (issues.length > 0) {
      setGenerationError("Los eerst de projectcontrolepunten op voordat je het project exporteert.");
      return;
    }
    if (draft.characters.length > 0) {
      setGenerationError("De huidige gratis Wan 2.1 Colab-route ondersteunt geen referentiebeelden. Verwijder eerst de personages.");
      return;
    }
    if (draft.aspectRatio !== "9:16" && draft.aspectRatio !== "16:9") {
      setGenerationError("De huidige Colab-notebook ondersteunt alleen 9:16 en 16:9.");
      return;
    }
    const project = {
      contractVersion: 1,
      prompt: draft.prompt,
      durationSec: draft.durationSec,
      aspectRatio: draft.aspectRatio,
      language: draft.language,
      scenes: draft.scenes.map(({ id, startSec, endSec, action, camera, location, dialogue, audioNotes }) => ({
        id, startSec, endSec, action, camera, location, dialogue, audioNotes,
      })),
    };
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "touchline-ai-video-project.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setGenerationError("");
  }

  async function handleImportMp4(file?: File) {
    if (!file || importing) return;
    setImporting(true);
    setGenerationError("");
    try {
      const result = await importColabMp4(file, draft.prompt.slice(0, 100));
      onGenerated(result);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : "De MP4 kon niet worden geïmporteerd.");
    } finally {
      setImporting(false);
    }
  }

  function updateScene(id: string, patch: Partial<AIVideoSceneDraft>) {
    setDraft((current) => ({
      ...current,
      scenes: current.scenes.map((scene) => scene.id === id ? { ...scene, ...patch } : scene),
    }));
  }

  function updateDuration(value: number) {
    const durationSec = Math.max(AI_VIDEO_MIN_DURATION_SEC, Math.min(AI_VIDEO_MAX_DURATION_SEC, value));
    setDraft((current) => {
      const scenes = [...current.scenes];
      if (scenes.length) scenes[scenes.length - 1] = { ...scenes[scenes.length - 1], endSec: durationSec };
      return { ...current, durationSec, scenes };
    });
  }

  function addScene() {
    const last = draft.scenes[draft.scenes.length - 1];
    const split = last ? Math.floor((last.startSec + last.endSec) / 2) : 0;
    if (last && split <= last.startSec) return;
    const next: AIVideoSceneDraft = {
      id: makeId(),
      startSec: split,
      endSec: draft.durationSec,
      action: "",
      camera: "Cinematic medium shot",
      location: "",
      characterIds: [],
      dialogue: "",
      audioNotes: "",
    };
    setDraft((current) => ({
      ...current,
      scenes: last
        ? [...current.scenes.slice(0, -1), { ...last, endSec: split }, next]
        : [next],
    }));
    setSelectedSceneId(next.id);
  }

  function removeScene(id: string) {
    if (draft.scenes.length <= 1) return;
    const index = draft.scenes.findIndex((scene) => scene.id === id);
    const next = draft.scenes.filter((scene) => scene.id !== id);
    if (index > 0) next[index - 1] = { ...next[index - 1], endSec: next[index]?.startSec ?? draft.durationSec };
    else next[0] = { ...next[0], startSec: 0 };
    setDraft((current) => ({ ...current, scenes: next }));
    setSelectedSceneId(next[Math.max(0, index - 1)].id);
  }

  function moveScene(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= draft.scenes.length) return;
    setDraft((current) => {
      const scenes = [...current.scenes];
      const first = scenes[index];
      const second = scenes[target];
      scenes[index] = { ...second, startSec: first.startSec, endSec: first.endSec };
      scenes[target] = { ...first, startSec: second.startSec, endSec: second.endSec };
      return { ...current, scenes };
    });
  }

  function addCharacter(file?: File) {
    const character = {
      id: makeId(),
      name: `Personage ${draft.characters.length + 1}`,
      appearanceNotes: "",
      continuityNotes: "",
      referenceImages: file ? [{ id: makeId(), file, label: file.name }] : [],
    };
    setDraft((current) => ({ ...current, characters: [...current.characters, character] }));
  }

  return (
    <section className="ai-studio" aria-labelledby="ai-studio-title">
      <header className="ai-studio-header">
        <div>
          <div className="ai-studio-kicker">TOUCHLINE / GENERATIVE VIDEO</div>
          <h1 id="ai-studio-title">AI Video Studio</h1>
          <p>Ontwerp een video met een hoofdprompt en een scène-voor-scène tijdlijn; genereer de video interactief in Colab.</p>
        </div>
        <span className="ai-studio-status">Studio · Preview</span>
      </header>

      <div className="ai-studio-grid">
        <div className="ai-studio-main">
          <section className="ai-panel">
            <div className="ai-panel-title">Gratis Colab-workflow</div>
            <p>1. Exporteer je project. 2. Open de Colab-notebook en upload het JSON-bestand. 3. Genereer de MP4 in je interactieve GPU-sessie. 4. Download de MP4 en importeer hem hier.</p>
            <button type="button" className="ai-button ai-button-primary" disabled={issues.length > 0 || draft.characters.length > 0 || (draft.aspectRatio !== "9:16" && draft.aspectRatio !== "16:9")} onClick={downloadColabProject}>Download project voor Colab</button>
            <label className="ai-button ai-button-secondary">
              {importing ? "MP4 controleren..." : "Importeer gegenereerde MP4"}
              <input type="file" accept="video/mp4,.mp4" hidden disabled={importing} onChange={(event) => { void handleImportMp4(event.target.files?.[0]); event.currentTarget.value = ""; }} />
            </label>
            {generationError && <p className="ai-generation-error" role="alert">{generationError}</p>}
            <p className="ai-small-note">De MP4 wordt lokaal gecontroleerd en doorgestuurd naar de bestaande YouTube-publicatiestap. Er draait geen verborgen GPU-worker of publieke Colab-server. YouTube-upload vereist nog steeds je expliciete bevestiging.</p>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-title"><ImagePlus size={17} /> Personages & referentiebeelden</div>
            <p>De gratis Wan 2.1 T2V-notebook gebruikt momenteel alleen tekstprompts. Referentieafbeeldingen en vaste personage-identiteit zijn nog niet beschikbaar in deze route.</p>
          </section>

          <section className="ai-panel">
            <div className="ai-panel-title">Generatie</div>
            <div className={`ai-worker-status ${apiConnection}`}><span className="ai-status-dot" />
              {apiConnection === "checking" ? "API-status controleren..." :
                apiConnection === "signed_out" ? "Niet aangemeld bij de API" :
                apiConnection === "ready" ? "GPU-worker bereikbaar" :
                apiConnection === "unconfigured" ? "GPU-worker niet gekoppeld" :
                "API-status niet beschikbaar"}
            </div>
            <p>{apiMessage}</p>
            {availableModels.length > 0 && <div className="ai-model-list"><strong>Beschikbare modellen</strong><ul>{availableModels.map((model) => <li key={model.modelId}>{model.displayName} · {model.supportedResolutions.join(", ")} · maximaal {model.maxSingleClipDurationSec}s per clip</li>)}</ul></div>}
            {generationJob && <div className="ai-generation-progress" role="status" aria-live="polite"><strong>{generationJob.statusMessage}</strong><div>{generationJob.progressPercent === null ? "Bezig..." : `${generationJob.progressPercent}%`}</div></div>}
            {!modelSupportsDraft && selectedModel && <p className="ai-small-note">Dit model ondersteunt alleen {selectedModel.supportedAspectRatios.join(" en ")}. Pas de beeldverhouding aan om door te gaan.</p>}
            {generationError && <p className="ai-generation-error" role="alert">{generationError}</p>}
            <button type="button" className="ai-button ai-button-primary" disabled={apiConnection !== "ready" || !selectedModel || !modelSupportsDraft || issues.length > 0 || generating || draft.characters.length > 0} onClick={handleGenerate}>{generating ? "Video wordt gegenereerd..." : "Genereer video"}</button>
            <p className="ai-small-note">Scènes worden automatisch opgesplitst in clips van maximaal {selectedModel?.maxSingleClipDurationSec ?? 5} seconden. Laat de Colab-runtime open. Na kwaliteitscontrole gaat de MP4 naar de bestaande YouTube-publicatiestap; uploaden blijft een aparte, expliciete actie.</p>
          </section>
        </aside>
      </div>
    </section>
  );
}
