import { AgentToolInterface } from '@postmill-ai/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@postmill-ai/nestjs-libraries/chat/auth.context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { LiBacklogService } from '@postmill-ai/nestjs-libraries/chat/li-backlog.service';
import { parseOrg, requireRead } from '@postmill-ai/nestjs-libraries/chat/tools/tool.helpers';

@Injectable()
export class BacklogIdeasTool implements AgentToolInterface {
  constructor(private _backlog: LiBacklogService) {}
  name = 'backlogIdeas';

  run() {
    return createTool({
      id: 'backlogIdeas',
      description:
        "List the brand's OPEN content ideas (the idea backlog) so you can propose post topics to the user. The user often has few ideas of their own, so prefer proposing from here. Each idea has an id, hook, pillar, format and angle. Ideas already drafted or discarded are not returned.",
      inputSchema: z.object({
        limit: z
          .number()
          .optional()
          .describe('Maximum number of open ideas to return (default 10)'),
      }),
      outputSchema: z.object({
        ideas: z.array(
          z.object({
            id: z.string(),
            hook: z.string(),
            pillar: z.string().nullable(),
            format: z.string().nullable(),
            angle: z.string().nullable(),
          }),
        ),
        note: z.string().optional(),
      }),
      mcp: {
        annotations: {
          title: 'Backlog Ideas',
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
        if (!this._backlog.isConfigured()) {
          return { ideas: [], note: 'The idea backlog is not configured for this workspace.' };
        }
        const person = await this._backlog.personForOrg(org.id);
        if (!person) {
          return { ideas: [], note: 'No idea backlog is mapped to the current brand.' };
        }
        const ideas = await this._backlog.listOpenIdeas(person, inputData.limit ?? 10);
        return { ideas };
      },
    });
  }
}
