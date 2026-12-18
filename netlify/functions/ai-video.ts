import { handleAIVideoRequest } from "../../server/aiVideo/service";

/** Netlify Functions v2 handler; all secrets remain in the server environment. */
export default async function aiVideoHandler(request: Request): Promise<Response> {
  return handleAIVideoRequest(request);
}
