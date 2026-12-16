import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CaseBankSearchTool } from './case.bank.search.tool';
import { PovSearchTool } from './pov.search.tool';
import { CasePovBankService } from '../case-pov-bank.service';
import { executeTool, makeOrganization, makeUser } from './__tests__/tool-test.harness';

const org = makeOrganization();
const user = makeUser();

function makeService(overrides = {}) {
  return {
    isConfigured: vi.fn().mockReturnValue(true),
    scopeForOrg: vi.fn().mockResolvedValue(['yakov', 'qai']),
    searchCases: vi.fn().mockResolvedValue([{ id: 'c1', experience: 'caught a drift bug', mode: 'proof' }]),
    searchPov: vi.fn().mockResolvedValue([{ id: 'p1', statement: 'automate a stable process', mode: 'education' }]),
    ...overrides,
  };
}

describe('CaseBankSearchTool', () => {
  let svc: ReturnType<typeof makeService>;
  let tool: CaseBankSearchTool;
  beforeEach(() => {
    svc = makeService();
    tool = new CaseBankSearchTool(svc as unknown as CasePovBankService);
  });

  it('resolves scope and returns cases, passing filters (not the free-text query)', async () => {
    const result = await executeTool(tool, { inputData: { query: 'bugs', mode: 'proof' }, organization: org, user, access: { mode: 'user' } });
    expect(svc.scopeForOrg).toHaveBeenCalledWith(org.id);
    expect(svc.searchCases).toHaveBeenCalledWith(['yakov', 'qai'], expect.objectContaining({ mode: 'proof' }));
    expect(svc.searchCases.mock.calls[0][1]).not.toHaveProperty('query');
    expect(result.cases).toHaveLength(1);
  });

  it('returns an empty list + note when the bank is not configured', async () => {
    svc.isConfigured.mockReturnValue(false);
    const result = await executeTool(tool, { inputData: {}, organization: org, user, access: { mode: 'user' } });
    expect(result.cases).toEqual([]);
    expect(result.note).toBeTruthy();
  });

  it('returns an empty list + note when the brand is unmapped', async () => {
    svc.scopeForOrg.mockResolvedValue(null);
    const result = await executeTool(tool, { inputData: {}, organization: org, user, access: { mode: 'user' } });
    expect(result.cases).toEqual([]);
    expect(result.note).toBeTruthy();
  });

  it('denies read access when access context is missing', async () => {
    await expect(executeTool(tool, { inputData: {}, organization: org, user })).rejects.toThrow('Read access denied');
  });
});

describe('PovSearchTool', () => {
  let svc: ReturnType<typeof makeService>;
  let tool: PovSearchTool;
  beforeEach(() => {
    svc = makeService();
    tool = new PovSearchTool(svc as unknown as CasePovBankService);
  });

  it('resolves scope and returns pov entries', async () => {
    const result = await executeTool(tool, { inputData: { kind: 'principle' }, organization: org, user, access: { mode: 'user' } });
    expect(svc.scopeForOrg).toHaveBeenCalledWith(org.id);
    expect(svc.searchPov).toHaveBeenCalledWith(['yakov', 'qai'], expect.objectContaining({ kind: 'principle' }));
    expect(result.pov).toHaveLength(1);
  });

  it('denies read access when access context is missing', async () => {
    await expect(executeTool(tool, { inputData: {}, organization: org, user })).rejects.toThrow('Read access denied');
  });
});
