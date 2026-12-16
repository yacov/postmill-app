import { AgentToolInterface } from '@postmill-ai/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@postmill-ai/nestjs-libraries/chat/auth.context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { LiBacklogService } from '@postmill-ai/nestjs-libraries/chat/li-backlog.service';
import { parseOrg, requireWrite } from '@postmill-ai/nestjs-libraries/chat/tools/tool.helpers';

@Injectable()
export class BacklogAddTool implements AgentToolInterface {
  constructor(private _backlog: LiBacklogService) {}
  name = 'backlogAdd';

  run() {
    return createTool({
      id: 'backlogAdd',
      description:
        "Add a new idea to the brand's idea backlog (saved at status 'idea'). Use this when the user shares a new topic/hook they want to keep for a future post. Do NOT use it for an idea that already exists in the backlog.",
      inputSchema: z.object({
        hook: z.string().describe('The idea hook — a one-line topic for a future post'),
        pillar: z
          .string()
          .optional()
          .describe('Optional content pillar this idea belongs to'),
        format: z.string().optional().describe('Optional format, e.g. story, listicle, how-to'),
        angle: z.string().optional().describe('Optional angle or extra context for the idea'),
      }),
      outputSchema: z.object({
        id: z.string(),
        note: z.string().optional(),
      }),
      mcp: {
        annotations: {
          title: 'Backlog Add Idea',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        requireWrite(context);
        const org = parseOrg(context);
        if (!this._backlog.isConfigured()) {
          return { id: '', note: 'The idea backlog is not configured for this workspace.' };
        }
        const person = await this._backlog.personForOrg(org.id);
        if (!person) {
          return { id: '', note: 'No idea backlog is mapped to the current brand.' };
        }
        const { id } = await this._backlog.addIdea(person, {
          hook: inputData.hook,
          pillar: inputData.pillar,
          format: inputData.format,
          angle: inputData.angle,
        });
        return { id };
      },
    });
  }
}
