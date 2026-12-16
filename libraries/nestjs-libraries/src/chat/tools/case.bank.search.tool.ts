import { AgentToolInterface } from '@postmill-ai/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@postmill-ai/nestjs-libraries/chat/auth.context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { CasePovBankService } from '@postmill-ai/nestjs-libraries/chat/case-pov-bank.service';
import { parseOrg, requireRead } from '@postmill-ai/nestjs-libraries/chat/tools/tool.helpers';

@Injectable()
export class CaseBankSearchTool implements AgentToolInterface {
  constructor(private _bank: CasePovBankService) {}
  name = 'caseBankSearch';

  run() {
    return createTool({
      id: 'caseBankSearch',
      description:
        "Search the brand's APPROVED, anonymized real-case bank for a true story to ground a post in (Proof mode). Filter by mode, pillar, vertical, or network. Each case has the experience, the ONE concrete detail, an archetype and an outcome. NEVER invent a story — if nothing fits, say so and ask the user for a real one. Provenance is never exposed.",
      inputSchema: z.object({
        query: z
          .string()
          .optional()
          .describe('Optional free-text focus. v1 ranks by ontology filters; semantic ranking lands later.'),
        mode: z.enum(['proof', 'education', 'point-of-view', 'human']).optional(),
        pillar: z.string().optional(),
        vertical: z.string().optional(),
        network: z.enum(['linkedin', 'facebook', 'instagram', 'tiktok', 'telegram', 'universal']).optional(),
        limit: z.number().optional().describe('Max cases to return (default 8, cap 20)'),
      }),
      outputSchema: z.object({
        cases: z.array(
          z.object({
            id: z.string(),
            title: z.string().nullable(),
            experience: z.string(),
            concrete_detail: z.string().nullable(),
            archetype: z.string().nullable(),
            outcome_type: z.string().nullable(),
            outcome_metric: z.string().nullable(),
            pillar: z.string().nullable(),
            vertical: z.string().nullable(),
            network_fit: z.array(z.string()),
            tone_fit: z.string().nullable(),
            mode: z.string(),
          }),
        ),
        note: z.string().optional(),
      }),
      mcp: {
        annotations: {
          title: 'Case Bank Search',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        requireRead(context);
        const org = parseOrg(context);
        if (!this._bank.isConfigured()) {
          return { cases: [], note: 'The case bank is not configured for this workspace.' };
        }
        const scope = await this._bank.scopeForOrg(org.id);
        if (!scope) {
          return { cases: [], note: 'No case bank is mapped to the current brand.' };
        }
        const { query, ...filters } = inputData;
        const cases = await this._bank.searchCases(scope, filters);
        return { cases };
      },
    });
  }
}
