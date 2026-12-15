import { Router } from "express";
import type { Model } from "mongoose";
import { z } from "zod";
import { asyncHandler, authenticate, HttpError, parseObjectId, routeParam } from "./middleware.js";

type OwnedModel = Model<unknown>;
type OwnershipValidator = (input: Record<string, unknown>, userId: string) => Promise<void>;

export function createOwnedResourceRouter(
  model: OwnedModel,
  inputSchema: z.ZodObject<z.ZodRawShape>,
  validateOwnership?: OwnershipValidator,
) {
  const router = Router();
  router.use(authenticate);

  router.get("/", asyncHandler(async (request, response) => {
    const page = Math.max(1, Number(request.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 50));
    const records = await model.find({ userId: request.user!.sub })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
    response.json({ data: records, page, limit });
  }));

  router.post("/", asyncHandler(async (request, response) => {
    const input = inputSchema.parse(request.body);
    await validateOwnership?.(input as Record<string, unknown>, request.user!.sub);
    const record = await model.create({ ...input, userId: request.user!.sub });
    response.status(201).json(record);
  }));

  router.get("/:id", asyncHandler(async (request, response) => {
    const record = await model.findOne({ _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub }).lean();
    if (!record) throw new HttpError(404, "Record not found", "NOT_FOUND");
    response.json(record);
  }));

  router.patch("/:id", asyncHandler(async (request, response) => {
    const patchSchema = inputSchema.partial();
    const input = patchSchema.parse(request.body);
    if (Object.keys(input).length === 0) throw new HttpError(400, "Provide at least one field to update", "EMPTY_UPDATE");
    await validateOwnership?.(input as Record<string, unknown>, request.user!.sub);
    const record = await model.findOneAndUpdate(
      { _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub },
      { $set: input },
      { new: true, runValidators: true },
    ).lean();
    if (!record) throw new HttpError(404, "Record not found", "NOT_FOUND");
    response.json(record);
  }));

  router.delete("/:id", asyncHandler(async (request, response) => {
    const result = await model.deleteOne({ _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub });
    if (result.deletedCount === 0) throw new HttpError(404, "Record not found", "NOT_FOUND");
    response.status(204).end();
  }));

  return router;
}
