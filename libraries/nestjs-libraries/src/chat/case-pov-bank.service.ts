import { Injectable } from '@nestjs/common';
import { BrandsService } from '@postmill-ai/nestjs-libraries/brands/brands.service';

// Agent-facing rows — NEVER carry source_ref or embedding.
export type CaseResult = {
  id: string;
  title: string | null;
  experience: string;
  concrete_detail: string | null;
  archetype: string | null;
  outcome_type: string | null;
  outcome_metric: string | null;
  pillar: string | null;
  vertical: string | null;
  network_fit: string[];
  tone_fit: string | null;
  mode: string;
};

export type PovResult = {
  id: string;
  kind: string | null;
  statement: string;
  reasoning: string | null;
  mode: string;
  pillar: string | null;
  vertical: string | null;
  network_fit: string[];
  tone_fit: string | null;
};

export type BankSearchFilters = {
  mode?: string;
  pillar?: string;
  vertical?: string;
  network?: string;
  kind?: string; // pov_bank only
  limit?: number;
};

/**
 * Read access to the grounding banks (`case_bank`, `pov_bank`) — PostgREST tables in the SAME
 * Supabase project as `li_backlog`, reached through the scoped `li_writer` role. Mirrors
 * LiBacklogService. v1 retrieval is ONTOLOGY FILTERS ONLY (no vector ordering).
 *
 * Leak boundary: searches return the requested scope + shared `qai` only, status `approved` only,
 * `anonymization_level='do-not-use'` excluded, and `source_ref` / `embedding` are NEVER selected.
 *
 * Config (env, never in code) — reuses the li_backlog credentials (same project):
 *   LI_DB_URL, LI_DB_KEY (scoped li_writer JWT), LI_DB_APIKEY (anon gateway key),
 *   LI_BACKLOG_PERSON_MAP (brand name/id -> person slug).
 */
@Injectable()
export class CasePovBankService {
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

  /** Resolve the read scope for the org's default brand: [person, 'qai'], or null if unmapped. */
  async scopeForOrg(orgId: string): Promise<string[] | null> {
    const brand = (await this._brandsService.getDefaultBrand(orgId)) as any;
    if (!brand) return null;
    const map = this._personMap();
    const person = map[brand.name] ?? map[brand.id] ?? null;
    if (!person) return null;
    return [...new Set([person, 'qai'])];
  }

  private async _req(method: string, path: string): Promise<any> {
    const base = `${String(process.env.LI_DB_URL).replace(/\/$/, '')}/rest/v1`;
    const headers: Record<string, string> = {
      apikey: String(process.env.LI_DB_APIKEY),
      Authorization: `Bearer ${String(process.env.LI_DB_KEY)}`,
      'Content-Type': 'application/json',
    };
    const fetchFn = (globalThis as any).fetch as (u: string, i?: any) => Promise<any>;
    const res = await fetchFn(`${base}${path}`, { method, headers });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`case-pov ${method} ${res.status}: ${String(text).slice(0, 200)}`);
    }
    return text ? JSON.parse(text) : [];
  }

  private _cap(limit?: number): number {
    return Math.max(1, Math.min(20, Math.floor(limit ?? 8) || 8));
  }

  private _filterQuery(filters: BankSearchFilters): string {
    const enc = encodeURIComponent;
    let q = '';
    if (filters.mode) q += `&mode=eq.${enc(filters.mode)}`;
    if (filters.pillar) q += `&pillar=eq.${enc(filters.pillar)}`;
    if (filters.vertical) q += `&vertical=eq.${enc(filters.vertical)}`;
    if (filters.network) q += `&network_fit=cs.{${enc(filters.network)}}`;
    return q;
  }

  async searchCases(scopeIn: string[], filters: BankSearchFilters = {}): Promise<CaseResult[]> {
    const path =
      `/case_bank?scope=in.(${scopeIn.join(',')})&status=eq.approved&anonymization_level=neq.do-not-use` +
      this._filterQuery(filters) +
      `&select=id,title,experience,concrete_detail,archetype,outcome_type,outcome_metric,pillar,vertical,network_fit,tone_fit,mode` +
      `&order=created_at.desc&limit=${this._cap(filters.limit)}`;
    const rows: any[] = await this._req('GET', path);
    return (rows || []).map((r) => ({
      id: String(r.id),
      title: r.title ?? null,
      experience: r.experience ?? '',
      concrete_detail: r.concrete_detail ?? null,
      archetype: r.archetype ?? null,
      outcome_type: r.outcome_type ?? null,
      outcome_metric: r.outcome_metric ?? null,
      pillar: r.pillar ?? null,
      vertical: r.vertical ?? null,
      network_fit: Array.isArray(r.network_fit) ? r.network_fit : [],
      tone_fit: r.tone_fit ?? null,
      mode: r.mode ?? 'proof',
    }));
  }

  async searchPov(scopeIn: string[], filters: BankSearchFilters = {}): Promise<PovResult[]> {
    const path =
      `/pov_bank?scope=in.(${scopeIn.join(',')})&status=eq.approved` +
      this._filterQuery(filters) +
      (filters.kind ? `&kind=eq.${encodeURIComponent(filters.kind)}` : '') +
      `&select=id,kind,statement,reasoning,mode,pillar,vertical,network_fit,tone_fit` +
      `&order=created_at.desc&limit=${this._cap(filters.limit)}`;
    const rows: any[] = await this._req('GET', path);
    return (rows || []).map((r) => ({
      id: String(r.id),
      kind: r.kind ?? null,
      statement: r.statement ?? '',
      reasoning: r.reasoning ?? null,
      mode: r.mode ?? 'education',
      pillar: r.pillar ?? null,
      vertical: r.vertical ?? null,
      network_fit: Array.isArray(r.network_fit) ? r.network_fit : [],
      tone_fit: r.tone_fit ?? null,
    }));
  }
}
