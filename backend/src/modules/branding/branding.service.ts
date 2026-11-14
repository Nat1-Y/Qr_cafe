import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { businessBranding } from "../../db/tables/business-branding.table";
import { businesses } from "../../db/tables/businesses.table";
import { MAX_IMAGE_BYTES, imageVersion, sniffImage } from "../customer/branch-images.service";
import { SLUG_PATTERN } from "../../common/business-slug";

/** A business's look, without the picture bytes. Null fields = platform default. */
export interface BrandInfo {
  color: string | null;
  /** Changes whenever the logo is replaced; null = no logo. */
  logo_version: string | null;
}

export const EMPTY_BRAND: BrandInfo = { color: null, logo_version: null };

/** "#abc" / "AABBCC" / "#aabbcc" → "#aabbcc". Empty → null. Anything else is refused. */
export function parseBrandColor(input: unknown): string | null {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input !== "string") throw new BadRequestException("Pick a brand colour like #032551.");
  let s = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split("").map((ch) => ch + ch).join("");
  if (!/^[0-9a-f]{6}$/.test(s)) throw new BadRequestException("Pick a brand colour like #032551.");
  return `#${s}`;
}

/**
 * Each business's logo and brand colour (see business_branding). Platform
 * admins set them; everyone signed in to that business then sees them, and
 * the guest page uses them when the café has nothing of its own.
 */
@Injectable()
export class BrandingService {
  async info(businessId: string | null | undefined): Promise<BrandInfo> {
    if (!businessId) return EMPTY_BRAND;
    const [row] = await db
      .select({ color: businessBranding.brand_color, logo_updated_at: businessBranding.logo_updated_at })
      .from(businessBranding)
      .where(eq(businessBranding.business_id, businessId))
      .limit(1);
    return row ? toInfo(row) : EMPTY_BRAND;
  }

  /** Brand info for many businesses at once (business list). */
  async infoMany(ids: string[]): Promise<Map<string, BrandInfo>> {
    if (!ids.length) return new Map();
    const rows = await db
      .select({
        business_id: businessBranding.business_id,
        color: businessBranding.brand_color,
        logo_updated_at: businessBranding.logo_updated_at,
      })
      .from(businessBranding)
      .where(inArray(businessBranding.business_id, ids));
    return new Map(rows.map((r) => [r.business_id, toInfo(r)]));
  }

  /** What signed-in staff of this business see: its name and look. */
  async forBusiness(businessId: string | null | undefined) {
    if (!businessId) return null;
    const [business] = await db
      .select({ id: businesses.id, name: businesses.name, slug: businesses.slug })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);
    if (!business) return null;
    return { business, brand: await this.info(businessId) };
  }

  /**
   * A business's own sign-in page (/<slug> on the web app): its name and
   * look, nothing else. Null when no live business has that short name.
   */
  async bySlug(slug: string) {
    const s = String(slug || "").toLowerCase();
    if (!SLUG_PATTERN.test(s)) return null;
    const [business] = await db
      .select({ id: businesses.id, name: businesses.name, slug: businesses.slug })
      .from(businesses)
      .where(and(eq(businesses.slug, s), isNull(businesses.deleted_at)))
      .limit(1);
    if (!business) return null;
    return { business, brand: await this.info(business.id) };
  }

  async setColor(businessId: string, color: unknown): Promise<BrandInfo> {
    await this.assertBusiness(businessId);
    const brand_color = parseBrandColor(color);
    const now = new Date();
    await db
      .insert(businessBranding)
      .values({ business_id: businessId, brand_color, updated_at: now })
      .onConflictDoUpdate({ target: businessBranding.business_id, set: { brand_color, updated_at: now } });
    return this.info(businessId);
  }

  /** Store (or replace) the logo: the picture bytes, already resized by the browser. */
  async putLogo(businessId: string, body: unknown): Promise<BrandInfo> {
    await this.assertBusiness(businessId);
    const buf = Buffer.isBuffer(body) ? body : null;
    const mime = buf ? sniffImage(buf) : null;
    if (!buf || !mime) throw new BadRequestException("Choose a JPG, PNG or WebP picture.");
    if (buf.length > MAX_IMAGE_BYTES) throw new BadRequestException("That picture is too big. Choose one under 2 MB.");
    const now = new Date();
    const values = {
      logo_mime: mime,
      logo_data: buf.toString("base64"),
      logo_bytes: buf.length,
      logo_updated_at: now,
      updated_at: now,
    };
    await db
      .insert(businessBranding)
      .values({ business_id: businessId, ...values })
      .onConflictDoUpdate({ target: businessBranding.business_id, set: values });
    return this.info(businessId);
  }

  async removeLogo(businessId: string): Promise<BrandInfo> {
    await db
      .update(businessBranding)
      .set({ logo_mime: null, logo_data: null, logo_bytes: null, logo_updated_at: null, updated_at: new Date() })
      .where(eq(businessBranding.business_id, businessId));
    return this.info(businessId);
  }

  async logo(businessId: string): Promise<{ mime: string; bytes: Buffer; version: string } | null> {
    const [row] = await db
      .select({
        mime: businessBranding.logo_mime,
        data: businessBranding.logo_data,
        updated_at: businessBranding.logo_updated_at,
      })
      .from(businessBranding)
      .where(eq(businessBranding.business_id, businessId))
      .limit(1);
    if (!row?.mime || !row.data || !row.updated_at) return null;
    return { mime: row.mime, bytes: Buffer.from(row.data, "base64"), version: imageVersion(row.updated_at) };
  }

  private async assertBusiness(id: string) {
    const [row] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, id)).limit(1);
    if (!row) throw new NotFoundException("We couldn't find that business.");
  }
}

function toInfo(row: { color: string | null; logo_updated_at: Date | null }): BrandInfo {
  return {
    color: row.color ?? null,
    logo_version: row.logo_updated_at ? imageVersion(row.logo_updated_at) : null,
  };
}
