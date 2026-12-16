import { Injectable } from '@nestjs/common';
import { BrandsService } from '@postmill-ai/nestjs-libraries/brands/brands.service';

export type BacklogIdea = {
  id: string;
  hook: string;
  pillar: string | null;
  format: string | null;
  angle: string | null;
};

/**
 * Read/write access to the content brain's `li_backlog` idea queue (a PostgREST
 * table in a separate Supabase project), scoped to a single `li_writer` role.
 *
 * The idea backlog is a STATEFUL queue (status `idea` → `drafted` | `discarded`),
 * deliberately kept OUT of brand RAG (which holds only durable brand grounding).
 * The studio agent proposes from the open pool and marks ideas drafted/discarded
 * so the pool self-cleans.
 *
 * Config (env, never in code):
 *   LI_DB_URL     - the Supabase project url
 *   LI_DB_KEY     - the scoped li_writer JWT (can touch li_* only)
 *   LI_DB_APIKEY  - the project's anon gateway key (passes the API gateway)
 *   LI_BACKLOG_PERSON_MAP - JSON map of brand name/id -> person slug, e.g.
 *     {"Alex Katsnelson":"alex","Iakov Volfkovich":"yakov"}
 */
@Injectable()
export class LiBacklogService {
  constructor(private _brandsService: BrandsService) {}

  isConfigured(): boolean {
    return Boolean(
      process.env.LI_DB_URL && process.env.LI_DB_KEY && process.env.LI_DB_APIKEY,
    );
  }

  private _personMap(): Record<string, string> {
    try {
      const parsed = JSON.parse(process.env.LI_BACKLOG_PERSON_MAP || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  /** Resolve the li_backlog `person` slug for the org's current default brand. */
  async personForOrg(orgId: string): Promise<string | null> {
    const brand = (await this._brandsService.getDefaultBrand(orgId)) as any;
    if (!brand) return null;
    const map = this._personMap();
    return map[brand.name] ?? map[brand.id] ?? null;
  }

  private async _req(
    method: string,
    path: string,
    body?: unknown,
    prefer?: string,
  ): Promise<any> {
    const base = `${String(process.env.LI_DB_URL).replace(/\/$/, '')}/rest/v1`;
    const headers: Record<string, string> = {
      apikey: String(process.env.LI_DB_APIKEY),
      Authorization: `Bearer ${String(process.env.LI_DB_KEY)}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    };
    const fetchFn = (globalThis as any).fetch as (
      u: string,
      i?: any,
    ) => Promise<any>;
    const res = await fetchFn(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `li_backlog ${method} ${res.status}: ${String(text).slice(0, 200)}`,
      );
    }
    return text ? JSON.parse(text) : [];
  }

  async listOpenIdeas(person: string, limit = 10): Promise<BacklogIdea[]> {
    const enc = encodeURIComponent;
    const capped = Math.max(1, Math.min(50, Math.floor(limit) || 10));
    const rows: any[] = await this._req(
      'GET',
      `/li_backlog?person=eq.${enc(person)}&status=eq.idea` +
        `&select=id,hook,pillar,format,angle&order=created_at.desc&limit=${capped}`,
    );
    return (rows || []).map((r) => ({
      id: String(r.id),
      hook: r.hook ?? '',
      pillar: r.pillar ?? null,
      format: r.format ?? null,
      angle: r.angle ?? null,
    }));
  }

  async addIdea(
    person: string,
    idea: { hook: string; pillar?: string; format?: string; angle?: string; source?: string },
  ): Promise<{ id: string }> {
    const rows: any[] = await this._req(
      'POST',
      '/li_backlog',
      [
        {
          person,
          hook: idea.hook,
          pillar: idea.pillar ?? null,
          format: idea.format ?? null,
          angle: idea.angle ?? null,
          source: idea.source ?? 'studio-agent',
          status: 'idea',
          created_by: person,
        },
      ],
      'return=representation',
    );
    return { id: String(rows?.[0]?.id ?? '') };
  }

  async markIdea(
    person: string,
    id: string,
    status: 'drafted' | 'discarded',
  ): Promise<{ id: string; status: string }> {
    const enc = encodeURIComponent;
    const rows: any[] = await this._req(
      'PATCH',
      `/li_backlog?id=eq.${enc(id)}&person=eq.${enc(person)}`,
      { status },
      'return=representation',
    );
    if (!rows || !rows.length) {
      throw new Error(`Backlog idea ${id} not found for this brand`);
    }
    return { id: String(rows[0].id), status: String(rows[0].status) };
  }

  /**
   * Best-effort: mark an idea 'drafted' when a post was generated from it.
   * Fires at copy-generation time from the content tools (R3). Never throws — a
   * backlog write must not break or roll back a successful generation turn.
   */
  async markDraftedForOrg(orgId: string, backlogId?: string): Promise<void> {
    if (!backlogId || !this.isConfigured()) return;
    try {
      const person = await this.personForOrg(orgId);
      if (!person) return;
      await this.markIdea(person, backlogId, 'drafted');
    } catch {
      // best-effort — swallow so generation still returns its content
    }
  }
}
