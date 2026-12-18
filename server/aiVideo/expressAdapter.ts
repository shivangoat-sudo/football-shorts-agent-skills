import type { Express, Request, Response } from "express";
import { handleAIVideoRequest } from "./service";

export function mountAIVideoExpressRoutes(app: Express): void {
  app.use("/api/ai-video", async (req: Request, res: Response) => {
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(", "));
      }
      const method = req.method.toUpperCase();
      const body = method === "GET" || method === "HEAD"
        ? undefined
        : JSON.stringify(req.body ?? {});
      const webRequest = new Request(`https://local.invalid${req.originalUrl}`, {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
      });
      const response = await handleAIVideoRequest(webRequest);
      res.status(response.status);
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(await response.text());
    } catch {
      res.status(500).json({ error: "De AI Video Studio API kon het verzoek niet verwerken." });
    }
  });
}
