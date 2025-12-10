import { RetryUtil } from "@src/utils/retry.util.ts";
import { ScrapedContent } from "@src/modules/interfaces/scraper.interface.ts";
import { LLMFactory } from "@src/providers/llm/llm-factory.ts";
import { ChatMessage } from "@src/providers/interfaces/llm.interface.ts";
import {
  getSystemPrompt,
  getUserPrompt,
} from "@src/prompts/content-ranker.prompt.ts";
import { RankResult } from "@src/modules/interfaces/content-ranker.interface.ts";
import { ConfigManager } from "@src/utils/config/config-manager.ts";
import { Logger } from "@zilla/logger";

const logger = new Logger("ai-content-ranker");

export class ContentRanker {
  private llmFactory: LLMFactory;
  private configInstance: ConfigManager;

  constructor() {
    this.llmFactory = LLMFactory.getInstance();
    this.configInstance = ConfigManager.getInstance();
    this.configInstance.get("AI_CONTENT_RANKER_LLM_PROVIDER").then(
      (provider) => {
        logger.info(`Ranker当前使用的LLM模型: ${provider}`);
      },
    );
  }

  public async rankContents(contents: ScrapedContent[]): Promise<RankResult[]> {
    if (!contents.length) {
      return [];
    }

    const results: RankResult[] = [];
    // 串行处理，避免触发限流
    for (const content of contents) {
      try {
        const score = await this.evaluateContent(content);
        results.push({
          id: content.id,
          score: score,
        });
        // 简单的延时，给 API 喘息时间
        await new Promise(resolve => setTimeout(resolve, 2000));
      } catch (error) {
        logger.error(`评分失败: ${content.id}`, error);
        // 失败给0分，不中断流程
        results.push({
          id: content.id,
          score: 0,
        });
      }
    }
    return results;
  }

  private async evaluateContent(content: ScrapedContent): Promise<number> {
    return await RetryUtil.retryOperation(async () => {
      const llmProvider = await this.llmFactory.getLLMProvider(
        await this.configInstance.get("AI_CONTENT_RANKER_LLM_PROVIDER"),
      );
      const messages: ChatMessage[] = [
        { role: "system", content: getSystemPrompt() },
        { role: "user", content: getUserPrompt([content]) },
      ];

      const response = await llmProvider.createChatCompletion(messages);

      const result = response.choices?.[0]?.message?.content;
      if (!result) {
        throw new Error("未获取到有效的评分结果");
      }

      const parsed = parseRankingResult(result);
      // parseRankingResult 返回的是 RankResult[]，我们取第一个的 score
      return parsed[0]?.score || 0;
    });
  }

  public async rankContentsBatch(
    contents: ScrapedContent[],
    batchSize: number = 5,
  ): Promise<RankResult[]> {
    const results: RankResult[] = [];

    for (let i = 0; i < contents.length; i += batchSize) {
      const batch = contents.slice(i, i + batchSize);
      const batchResults = await this.rankContents(batch);
      results.push(...batchResults);

      if (i + batchSize < contents.length) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    return results;
  }
}

function parseRankingResult(result: string): RankResult[] {
  const lines = result.trim().split("\n");
  const outcomes: RankResult[] = [];

  for (const line of lines) {
    if (!line.trim()) continue;

    // 尝试匹配通用格式: [任意前缀] ID [分隔符] 分数 [任意后缀]
    // 示例: 
    // fc_123: 85
    // 文章ID: fc_123 分数: 85
    // **fc_123**: 85
    // 1. fc_123: 85.5

    // 核心思路：找这一行里最后出现的数字作为分数，前面的非空白部分作为ID候选项
    // 简化策略：直接提取行内的 fc_xxxx 格式 ID 和 数字

    // 1. 尝试提取 ID (假设 ID 以 fc_ 开头，或者就在冒号前)
    // 这里我们假设 ID 是 fc_\d+_\d+_\d+ 格式，或者用户 Prompt 里的 ID
    const idMatch = line.match(/(fc_\d+_\d+_\d+)/);

    // 2. 尝试提取分数 (0-100，可能带小数)
    // 匹配行尾的数字，或者 key: value 里的 value
    const scoreMatch = line.match(/(\d+(?:\.\d+)?)\s*$/) || line.match(/(\d+(?:\.\d+)?)/g);

    if (idMatch && scoreMatch) {
      const id = idMatch[1];
      // 取最后一个匹配到的数字作为分数 (防止 ID 里的数字被误判，虽然后缀匹配优先)
      const scoreStr = Array.isArray(scoreMatch) ? scoreMatch[scoreMatch.length - 1] : scoreMatch[1];
      const score = parseFloat(scoreStr);

      if (!isNaN(score)) {
        outcomes.push({ id, score });
        continue;
      }
    }

    // 如果上面的正则没匹配到，尝试旧的宽松匹配但忽略错误
    try {
      const cleanedLine = line.replace(/文章ID[:：]?/i, "").replace(/\*\*/g, "").trim();
      const simpleMatch = cleanedLine.match(/^(\S+?)(?:[\s:：]+)(\d+(?:\.\d+)?)$/);
      if (simpleMatch) {
        outcomes.push({ id: simpleMatch[1], score: parseFloat(simpleMatch[2]) });
      }
    } catch (e) {
      // ignore
    }
  }

  // 如果没有解析出任何结果，但原文本其实就是一个数字 (针对单一内容评分场景)
  if (outcomes.length === 0) {
    const singleScoreMatch = result.match(/^(\d+(?:\.\d+)?)$/);
    if (singleScoreMatch) {
      // 这里丢失了 ID，由于调用方是串行处理 evaluateContent(content)，
      // 其实外层知道 ID。但这个函数签名是返回 RankResult[]。
      // 我们这里没法知道 ID，只能返回空数组，抛错由外层处理，或者外层应该把 ID 传进来。
      // 鉴于 evaluateContent 实现：它是单篇评分，可以宽容处理。
      // HACK: 如果外层是单篇调用，我们返回一个 dummy ID，外层可以忽略 ID 只看 score 吗？
      // 看 evaluateContent 实现：`return parsed[0]?.score || 0;`
      // 所以 ID 不重要！
      return [{ id: "unknown", score: parseFloat(singleScoreMatch[1]) }];
    }

    // 尝试在整段文本中寻找 `数字`
    const allNumbers = result.match(/(\d+(?:\.\d+)?)/g);
    if (allNumbers && allNumbers.length > 0) {
      // 盲猜最后一个数字是分数
      return [{ id: "unknown", score: parseFloat(allNumbers[allNumbers.length - 1]) }];
    }
  }

  return outcomes;
}
