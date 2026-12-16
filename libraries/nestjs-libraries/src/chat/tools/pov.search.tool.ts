import { AgentToolInterface } from '@postmill-ai/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@postmill-ai/nestjs-libraries/chat/auth.context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { CasePovBankService } from '@postmill-ai/nestjs-libraries/chat/case-pov-bank.service';
import { parseOrg, requireRead } from '@postmill-ai/nestjs-libraries/chat/tools/tool.helpers';

@Injectable()
export class PovSearchTool implements AgentToolInterface {
  constructor(private _bank: CasePovBankService) {}
  name = 'povSearch';

  run() {
    return createTool({
      id: 'povSearch',
      description:
        "Search the brand's APPROVED point-of-view / principles bank — stances, mental models, honest buyer-answers, explainers, beliefs — to ground a post in Education, Point-of-view, or Human mode (not Proof). Each entry has the statement and the reasoning (the why + counter-argument). Filter by kind, mode, pillar, vertical, or network.",
      inputSchema: z.object({
        query: z.string().optional().describe('Optional free-text focus. v1 ranks by ontology filters.'),
        kind: z.enum(['principle', 'point-of-view', 'buyer-question', 'explainer', 'belief', 'prediction']).optional(),
        mode: z.enum(['education', 'point-of-view', 'human']).optional(),
        pillar: z.string().optional(),
        vertical: z.string().optional(),
        network: z.enum(['linkedin', 'facebook', 'instagram', 'tiktok', 'telegram', 'universal']).optional(),
        limit: z.number().optional().describe('Max entries to return (default 8, cap 20)'),
      }),
      outputSchema: z.object({
        pov: z.array(
          z.object({
            id: z.string(),
            kind: z.string().nullable(),
            statement: z.string(),
            reasoning: z.string().nullable(),
            mode: z.string(),
            pillar: z.string().nullable(),
            vertical: z.string().nullable(),
            network_fit: z.array(z.string()),
            tone_fit: z.string().nullable(),
          }),
        ),
        note: z.string().optional(),
      }),
      mcp: {
        annotations: {
          title: 'POV / Principles Search',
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
          return { pov: [], note: 'The POV bank is not configured for this workspace.' };
        }
        const scope = await this._bank.scopeForOrg(org.id);
        if (!scope) {
          return { pov: [], note: 'No POV bank is mapped to the current brand.' };
        }
        const { query, ...filters } = inputData;
        const pov = await this._bank.searchPov(scope, filters);
        return { pov };
      },
    });
  }
}
