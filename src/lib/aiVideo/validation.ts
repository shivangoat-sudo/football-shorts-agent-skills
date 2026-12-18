import {
  AI_VIDEO_ASPECT_RATIOS,
  AI_VIDEO_CONTRACT_VERSION,
  AI_VIDEO_MAX_DURATION_SEC,
  AI_VIDEO_MIN_DURATION_SEC,
  type AIVideoDraft,
  type AIVideoGenerationRequest,
  type AIVideoModelCapabilities,
  type AIVideoValidationIssue,
} from "./types";

export function validateAIVideoDraft(
  draft: AIVideoDraft
): AIVideoValidationIssue[] {
  const issues: AIVideoValidationIssue[] = [];
  const add = (
    path: string,
    code: AIVideoValidationIssue["code"],
    message: string
  ) => issues.push({ path, code, message });

  if (!draft.prompt.trim()) {
    add("prompt", "required", "Vul een hoofdprompt in.");
  }

  if (
    !Number.isInteger(draft.durationSec) ||
    draft.durationSec < AI_VIDEO_MIN_DURATION_SEC ||
    draft.durationSec > AI_VIDEO_MAX_DURATION_SEC
  ) {
    add(
      "durationSec",
      "out_of_range",
      `De videoduur moet een geheel aantal seconden tussen ${AI_VIDEO_MIN_DURATION_SEC} en ${AI_VIDEO_MAX_DURATION_SEC} zijn.`
    );
  }

  if (!AI_VIDEO_ASPECT_RATIOS.includes(draft.aspectRatio)) {
    add("aspectRatio", "invalid_value", "Deze beeldverhouding wordt niet ondersteund.");
  }

  if (!draft.language.trim()) {
    add("language", "required", "Kies een taal.");
  }

  const characterIds = new Set<string>();
  for (const [index, character] of draft.characters.entries()) {
    const path = `characters[${index}]`;
    if (!character.id.trim() || characterIds.has(character.id)) {
      add(`${path}.id`, "duplicate_id", "Personage-ID ontbreekt of is dubbel.");
    }
    characterIds.add(character.id);

    if (!character.name.trim()) {
      add(`${path}.name`, "required", "Geef ieder personage een naam.");
    }
    if (character.referenceImages.length === 0) {
      add(
        `${path}.referenceImages`,
        "required",
        "Voeg minimaal één referentieafbeelding toe aan ieder personage."
      );
    }
    const imageIds = new Set<string>();
    for (const image of character.referenceImages) {
      if (!image.id.trim() || imageIds.has(image.id)) {
        add(
          `${path}.referenceImages`,
          "duplicate_id",
          "Referentieafbeelding-ID ontbreekt of is dubbel."
        );
      }
      imageIds.add(image.id);
    }
  }

  if (draft.scenes.length === 0) {
    add("scenes", "required", "Voeg minimaal één scène toe.");
    return issues;
  }

  let expectedStart = 0;
  const sceneIds = new Set<string>();
  for (const [index, scene] of draft.scenes.entries()) {
    const path = `scenes[${index}]`;

    if (!scene.id.trim() || sceneIds.has(scene.id)) {
      add(`${path}.id`, "duplicate_id", "Scène-ID ontbreekt of is dubbel.");
    }
    sceneIds.add(scene.id);

    if (
      !Number.isFinite(scene.startSec) ||
      !Number.isFinite(scene.endSec) ||
      scene.startSec < 0 ||
      scene.endSec <= scene.startSec ||
      scene.endSec > draft.durationSec
    ) {
      add(
        `${path}.time`,
        "invalid_timeline",
        "De scène moet een geldige start- en eindtijd binnen de totale videoduur hebben."
      );
    }

    if (Math.abs(scene.startSec - expectedStart) > 0.001) {
      add(
        `${path}.startSec`,
        "invalid_timeline",
        "Scènes moeten chronologisch aansluiten, zonder overlap of tijdsgat."
      );
    }
    expectedStart = scene.endSec;

    if (!scene.action.trim()) {
      add(`${path}.action`, "required", "Beschrijf de actie in deze scène.");
    }

    for (const characterId of scene.characterIds) {
      if (!characterIds.has(characterId)) {
        add(
          `${path}.characterIds`,
          "invalid_reference",
          `Scène verwijst naar een onbekend personage: ${characterId}.`
        );
      }
    }
  }

  if (Math.abs(expectedStart - draft.durationSec) > 0.001) {
    add(
      "scenes",
      "invalid_timeline",
      "De scènes moeten samen exact de volledige gevraagde videoduur afdekken."
    );
  }

  return issues;
}

/**
 * Validates the server-bound request against live model metadata.
 * The final video may be longer than one model clip: every scene must fit
 * the model's declared per-clip limit and the worker assembles the timeline.
 */
export function validateAIVideoGenerationRequest(
  request: AIVideoGenerationRequest,
  capabilities: AIVideoModelCapabilities
): AIVideoValidationIssue[] {
  const issues: AIVideoValidationIssue[] = [];
  const add = (
    path: string,
    code: AIVideoValidationIssue["code"],
    message: string
  ) => issues.push({ path, code, message });

  if (request.contractVersion !== AI_VIDEO_CONTRACT_VERSION) {
    add("contractVersion", "invalid_value", "De generatiecontractversie wordt niet ondersteund.");
  }
  if (!request.prompt.trim()) add("prompt", "required", "Vul een hoofdprompt in.");
  if (!request.language.trim()) add("language", "required", "Kies een taal.");
  if (
    !Number.isInteger(request.durationSec) ||
    request.durationSec < AI_VIDEO_MIN_DURATION_SEC ||
    request.durationSec > AI_VIDEO_MAX_DURATION_SEC
  ) {
    add("durationSec", "out_of_range", "De eindvideo moet 10–300 gehele seconden duren.");
  }
  if (!AI_VIDEO_ASPECT_RATIOS.includes(request.aspectRatio)) {
    add("aspectRatio", "invalid_value", "Deze beeldverhouding wordt niet ondersteund.");
  }

  if (!request.modelId.trim() || request.modelId !== capabilities.modelId || !capabilities.modelId.trim()) {
    add("modelId", "unsupported_model", "Het gekozen model komt niet overeen met de opgehaalde modelmetadata.");
  }
  if (!capabilities.supportsVideo) {
    add("modelId", "unsupported_model", "Het gekozen model heeft geen geverifieerde video-output.");
  }
  if (!capabilities.supportedAspectRatios.includes(request.aspectRatio)) {
    add("aspectRatio", "unsupported_aspect_ratio", "Het model ondersteunt deze beeldverhouding niet.");
  }
  if (
    !request.resolution.trim() ||
    !capabilities.supportedResolutions.includes(request.resolution)
  ) {
    add("resolution", "unsupported_resolution", "Deze resolutie staat niet in de modelmogelijkheden.");
  }
  if (
    !Number.isFinite(capabilities.maxSingleClipDurationSec) ||
    capabilities.maxSingleClipDurationSec <= 0 ||
    !capabilities.metadataVersion.trim()
  ) {
    add("capabilities", "invalid_value", "De modelmetadata is onvolledig of ongeldig.");
  }

  const characterIds = new Set<string>();
  let totalReferenceImages = 0;
  for (const [index, character] of request.characters.entries()) {
    const path = `characters[${index}]`;
    if (!character.id.trim() || characterIds.has(character.id)) {
      add(`${path}.id`, "duplicate_id", "Personage-ID ontbreekt of is dubbel.");
    }
    characterIds.add(character.id);
    if (!character.name.trim()) add(`${path}.name`, "required", "Geef ieder personage een naam.");
    if (character.referenceUploadIds.length === 0) {
      add(`${path}.referenceUploadIds`, "required", "Upload minimaal één referentiebeeld per personage.");
    }
    const uniqueUploadIds = new Set(character.referenceUploadIds);
    if (uniqueUploadIds.size !== character.referenceUploadIds.length || [...uniqueUploadIds].some((id) => !id.trim())) {
      add(`${path}.referenceUploadIds`, "duplicate_id", "Referentie-upload-ID's ontbreken of zijn dubbel.");
    }
    totalReferenceImages += character.referenceUploadIds.length;
  }

  if (totalReferenceImages > 0 && !capabilities.supportsReferenceImages) {
    add("characters", "unsupported_feature", "Het model ondersteunt geen referentiebeelden.");
  }
  if (
    request.characters.some((character) => character.referenceUploadIds.length > 1) &&
    !capabilities.supportsMultipleReferenceImages
  ) {
    add("characters", "unsupported_feature", "Het model ondersteunt niet meerdere referentiebeelden per personage.");
  }
  if (
    request.characters.some((character) =>
      character.referenceUploadIds.length > capabilities.maxReferenceImagesPerCharacter
    )
  ) {
    add("characters", "unsupported_feature", "Een personage heeft meer referentiebeelden dan het model toestaat.");
  }

  if (request.scenes.length === 0) {
    add("scenes", "required", "Voeg minimaal één scène toe.");
    return issues;
  }

  let expectedStart = 0;
  const sceneIds = new Set<string>();
  for (const [index, scene] of request.scenes.entries()) {
    const path = `scenes[${index}]`;
    if (!scene.id.trim() || sceneIds.has(scene.id)) {
      add(`${path}.id`, "duplicate_id", "Scène-ID ontbreekt of is dubbel.");
    }
    sceneIds.add(scene.id);

    const sceneDuration = scene.endSec - scene.startSec;
    if (
      !Number.isFinite(scene.startSec) ||
      !Number.isFinite(scene.endSec) ||
      scene.startSec < 0 ||
      sceneDuration <= 0 ||
      scene.endSec > request.durationSec
    ) {
      add(`${path}.time`, "invalid_timeline", "De scène heeft ongeldige tijdcodes.");
    } else if (sceneDuration > capabilities.maxSingleClipDurationSec) {
      add(
        `${path}.time`,
        "unsupported_feature",
        `Deze scène duurt langer dan de modelgrens van ${capabilities.maxSingleClipDurationSec} seconden.`
      );
    }
    if (Math.abs(scene.startSec - expectedStart) > 0.001) {
      add(`${path}.startSec`, "invalid_timeline", "Scènes moeten aansluiten zonder overlap of tijdsgat.");
    }
    expectedStart = scene.endSec;
    if (!scene.action.trim()) add(`${path}.action`, "required", "Beschrijf de actie in deze scène.");
    for (const characterId of scene.characterIds) {
      if (!characterIds.has(characterId)) {
        add(`${path}.characterIds`, "invalid_reference", `Onbekend personage: ${characterId}.`);
      }
    }
  }
  if (Math.abs(expectedStart - request.durationSec) > 0.001) {
    add("scenes", "invalid_timeline", "Scènes moeten de volledige eindvideoduur afdekken.");
  }

  return issues;
}
