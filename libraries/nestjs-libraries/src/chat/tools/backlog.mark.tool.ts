import { AgentToolInterface } from '@postmill-ai/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@postmill-ai/nestjs-libraries/chat/auth.context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { LiBacklogService } from '@postmill-ai/nestjs-libraries/chat/li-backlog.service';
import { parseOrg, requireWrite } from '@postmill-ai/nestjs-libraries/chat/tools/tool.helpers';

@Injectable()
export class BacklogMarkTool implements AgentToolInterface {
  constructor(private _backlog: LiBacklogService) {}
  name = 'backlogMark';

  run() {
    return createTool({
      id: 'backlogMark',
      description:
        "Mark a backlog idea as 'drafted' (once it has been turned into a post draft) or 'discarded' (when it will not be used). This removes it from the open idea pool so it is not proposed again. Pass the idea id from backlogIdeas.",
      inputSchema: z.object({
        id: z.string().describe('The backlog idea id (from backlogIdeas)'),
        status: z
          .enum(['drafted', 'discarded'])
          .describe("'drafted' when it became a post, 'discarded' when the idea is dropped"),
      }),
      outputSchema: z.object({
        id: z.string(),
        status: z.string(),
        note: z.string().optional(),
      }),
      mcp: {
        annotations: {
          title: 'Backlog Mark Idea',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        requireWrite(context);
        const org = parseOrg(context);
        if (!this._backlog.isConfigured()) {
          return { id: inputData.id, status: '', note: 'The idea backlog is not configured for this workspace.' };
        }
        const person = await this._backlog.personForOrg(org.id);
        if (!person) {
          return { id: inputData.id, status: '', note: 'No idea backlog is mapped to the current brand.' };
        }
        const result = await this._backlog.markIdea(person, inputData.id, inputData.status);
        return result;
      },
    });
  }
}
