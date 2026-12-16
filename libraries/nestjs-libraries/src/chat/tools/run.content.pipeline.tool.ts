import { AgentToolInterface } from '@postmill-ai/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@postmill-ai/nestjs-libraries/chat/auth.context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { ContentPipelineConductorService } from '@postmill-ai/nestjs-libraries/chat/content-pipeline/content-pipeline-conductor.service';
import { LiBacklogService } from '@postmill-ai/nestjs-libraries/chat/li-backlog.service';
import {
  parseOrg,
  parseUser,
  requireRead,
} from '@postmill-ai/nestjs-libraries/chat/tools/tool.helpers';

@Injectable()
export class RunContentPipelineTool implements AgentToolInterface {
  name = 'runContentPipeline';

  constructor(
    private readonly _conductor: ContentPipelineConductorService,
    private readonly _backlog: LiBacklogService
  ) {}

  run() {
    return createTool({
      id: 'runContentPipeline',
      description:
        'Generate on-brand, per-platform social copy through a staged ' +
        'brand-critiqued pipeline. Best for launch posts, campaign copy, ' +
        'or any multi-channel content that must match brand voice.',
      inputSchema: z.object({
        brief: z
          .string()
          .describe('The content brief: topic, goal, and key messages'),
        platforms: z
          .array(z.string())
          .optional()
          .describe(
            'Target platforms (e.g. x, linkedin, instagram). Defaults to x + linkedin.'
          ),
        tone: z
          .string()
          .optional()
          .describe('Desired tone override (e.g. professional, playful)'),
        backlogId: z
          .string()
          .optional()
          .describe(
            "If this copy is being drafted from a backlog idea, pass its id (from backlogIdeas); the idea is then marked 'drafted' automatically."
          ),
      }),
      outputSchema: z.object({
        content: z
          .array(z.string())
          .describe('Flat list of finalized copy variants'),
        perPlatform: z
          .record(z.string(), z.string())
          .describe('Map of platform id to finalized copy'),
      }),
      mcp: {
        annotations: {
          title: 'Run Content Pipeline',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const ctx = context as any;
        requireRead(ctx);
        const org = parseOrg(ctx);
        const user = parseUser(ctx);
        const result = await this._conductor.generate(org.id, user.id, {
          brief: inputData.brief,
          platforms: inputData.platforms,
          tone: inputData.tone,
        });
        // Deterministic lifecycle (R3): a backlog idea that produced copy leaves
        // the open pool now (best-effort) instead of relying on the model to
        // call backlogMark afterwards.
        await this._backlog.markDraftedForOrg(org.id, inputData.backlogId);
        return {
          content: result.content,
          perPlatform: result.perPlatform,
        };
      },
    });
  }
}
