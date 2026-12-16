import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CasePovBankService } from './case-pov-bank.service';
import { BrandsService } from '@postmill-ai/nestjs-libraries/brands/brands.service';

describe('CasePovBankService', () => {
  let brandsService: { getDefaultBrand: ReturnType<typeof vi.fn> };
  let service: CasePovBankService;
  const prevMap = process.env.LI_BACKLOG_PERSON_MAP;

  beforeEach(() => {
    process.env.LI_BACKLOG_PERSON_MAP = JSON.stringify({ 'Iakov Volfkovich': 'yakov', 'Alex Katsnelson': 'alex' });
    brandsService = { getDefaultBrand: vi.fn() };
    service = new CasePovBankService(brandsService as unknown as BrandsService);
  });

  afterEach(() => {
    process.env.LI_BACKLOG_PERSON_MAP = prevMap;
  });

  it('scopeForOrg returns [person, "qai"] for a mapped brand', async () => {
    brandsService.getDefaultBrand.mockResolvedValue({ id: 'b1', name: 'Alex Katsnelson' });
    expect(await service.scopeForOrg('org-1')).toEqual(['alex', 'qai']);
  });

  it('scopeForOrg returns null for an unmapped brand', async () => {
    brandsService.getDefaultBrand.mockResolvedValue({ id: 'b9', name: 'Some Client' });
    expect(await service.scopeForOrg('org-1')).toBeNull();
  });

  it('searchCases queries scope-union, approved, excludes do-not-use, never selects source_ref/embedding', async () => {
    const reqSpy = vi.spyOn(service as any, '_req').mockResolvedValue([]);
    await service.searchCases(['alex', 'qai'], { mode: 'proof' });
    const path = reqSpy.mock.calls[0][1] as string;
    expect(reqSpy.mock.calls[0][0]).toBe('GET');
    expect(path).toMatch(/\/case_bank\?/);
    expect(path).toMatch(/scope=in\.\(alex,qai\)/);
    expect(path).toMatch(/status=eq\.approved/);
    expect(path).toMatch(/anonymization_level=neq\.do-not-use/);
    expect(path).toMatch(/mode=eq\.proof/);
    expect(path).not.toMatch(/source_ref/);
    expect(path).not.toMatch(/embedding/);
  });

  it('searchPov queries scope-union + approved and omits embedding', async () => {
    const reqSpy = vi.spyOn(service as any, '_req').mockResolvedValue([]);
    await service.searchPov(['yakov', 'qai'], {});
    const path = reqSpy.mock.calls[0][1] as string;
    expect(path).toMatch(/\/pov_bank\?scope=in\.\(yakov,qai\)/);
    expect(path).toMatch(/status=eq\.approved/);
    expect(path).not.toMatch(/embedding/);
  });
});
