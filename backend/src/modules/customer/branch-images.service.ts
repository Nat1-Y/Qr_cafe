import { BadRequestException, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { branchImages } from "../../db/tables/branch-images.table";
import { requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";

export type BranchImageKind = "logo" | "menu_item";

/** Owner devices shrink pictures before upload; this is only a safety cap. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** The real type of an upload, from its first bytes (never trust the header). */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

/** A short cache-busting tag for an image: changes whenever it's replaced. */
export function imageVersion(updatedAt: Date): string {
  return new Date(updatedAt).getTime().toString(36);
}

/**
 * The café's logo and menu photos (see branch_images). Writes run in the
 * owner's branch context; reads take the branch explicitly because the
 * public guest API resolves it from the café's QR code.
 */
@Injectable()
export class BranchImagesService {
  /** Store (or replace) one picture; returns its new version tag. */
  async put(kind: BranchImageKind, refId: string, body: unknown): Promise<{ version: string }> {
    const buf = Buffer.isBuffer(body) ? body : null;
    const mime = buf ? sniffImage(buf) : null;
    if (!buf || !mime) throw new BadRequestException("Choose a JPG, PNG or WebP picture.");
    if (buf.length > MAX_IMAGE_BYTES) throw new BadRequestException("That picture is too big. Choose one under 2 MB.");

    const now = new Date();
    const values = { mime, data: buf.toString("base64"), bytes: buf.length, updated_at: now };
    await db
      .insert(branchImages)
      .values({ ...tenantInsert(), kind, ref_id: refId, ...values })
      .onConflictDoUpdate({
        target: [branchImages.branch_id, branchImages.kind, branchImages.ref_id],
        set: values,
      });
    return { version: imageVersion(now) };
  }

  async remove(kind: BranchImageKind, refId: string): Promise<void> {
    await db
      .delete(branchImages)
      .where(and(eq(branchImages.branch_id, requireBranchId()), eq(branchImages.kind, kind), eq(branchImages.ref_id, refId)));
  }

  async get(branchId: string, kind: BranchImageKind, refId: string): Promise<{ mime: string; bytes: Buffer; version: string } | null> {
    const [row] = await db
      .select({ mime: branchImages.mime, data: branchImages.data, updated_at: branchImages.updated_at })
      .from(branchImages)
      .where(and(eq(branchImages.branch_id, branchId), eq(branchImages.kind, kind), eq(branchImages.ref_id, refId)))
      .limit(1);
    if (!row) return null;
    return { mime: row.mime, bytes: Buffer.from(row.data, "base64"), version: imageVersion(row.updated_at) };
  }

  /** ref id → version for every picture of one kind (no bytes). */
  async versions(branchId: string, kind: BranchImageKind): Promise<Map<string, string>> {
    const rows = await db
      .select({ ref_id: branchImages.ref_id, updated_at: branchImages.updated_at })
      .from(branchImages)
      .where(and(eq(branchImages.branch_id, branchId), eq(branchImages.kind, kind)));
    return new Map(rows.map((r) => [r.ref_id, imageVersion(r.updated_at)]));
  }

  /** The café's logo version, or null when it has none. */
  async logoVersion(branchId: string): Promise<string | null> {
    return (await this.versions(branchId, "logo")).get(branchId) ?? null;
  }
}
