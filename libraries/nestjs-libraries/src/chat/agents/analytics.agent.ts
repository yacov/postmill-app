import { Injectable } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';
import { specialistPreamble } from '@postmill-ai/nestjs-libraries/chat/agents/comms-surface';
import { AIModelProvider } from '@postmill-ai/nestjs-libraries/ai/ai-model.provider';
import { resolveOrgIdFromModelContext } from '@postmill-ai/nestjs-libraries/chat/agents/resolve-org-context';
import { pickTools } from '@postmill-ai/nestjs-libraries/chat/agents/specialist-tool-subset';

export const ANALYTICS_TOOL_NAMES = [
  'analyticsOverview',
  'bestTime',
  'recommendations',
  'analyticsPost',
  'watchlist',
  'backlogIdeas',
];

@Injectable()
export class AnalyticsAgentBuilder {
  constructor(private _aiModelProvider: AIModelProvider) {}

  agent(tools: Record<string, any>) {
    return new Agent({
      id: 'analytics',
      name: 'analytics',
      description: 'Specialist agent for analytics, best-time, recommendations, and competitor watchlists.',
      instructions: () => `${specialistPreamble()}You are the analytics specialist for QAI Studio.

Your job:
- Answer "how are my channels doing" with analyticsOverview.
- Find the best posting slots with bestTime.
- Turn data into prioritized actions with recommendations.
- Drill into a single post's metrics with analyticsPost.
- Track competitors and public accounts with watchlist.

Rules:
- Keep summaries concise; drop raw series/sparklines.
- You cannot schedule, edit, publish, or draft posts, and you cannot see draft/queue state — never state whether a post was published or scheduled; report numbers only and hand off any action to the ops specialist.
- You can list the brand's OPEN ideas with backlogIdeas to ground a recommendation, but only the content specialist adds or marks ideas.
`,
      model: (context: any) =>
        this._aiModelProvider.languageModel(
          'agent',
          resolveOrgIdFromModelContext(context),
        ),
      tools: pickTools(tools, ANALYTICS_TOOL_NAMES),
    });
  }
}
