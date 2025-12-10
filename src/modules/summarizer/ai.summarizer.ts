import {
  ContentSummarizer,
  Summary,
} from "@src/modules/interfaces/summarizer.interface.ts";
import {
  getSummarizerSystemPrompt,
  getSummarizerUserPrompt,
  getTitleSystemPrompt,
  getTitleUserPrompt,
} from "@src/prompts/summarizer.prompt.ts";
import { LLMFactory } from "@src/providers/llm/llm-factory.ts";
import { ConfigManager } from "@src/utils/config/config-manager.ts";
import { RetryUtil } from "@src/utils/retry.util.ts";
import { Logger } from "@zilla/logger";

enum SummarizarSetting {
  AI_SUMMARIZER_LLM_PROVIDER = "AI_SUMMARIZER_LLM_PROVIDER",
}

const logger = new Logger("ai-summarizer");

export class AISummarizer implements ContentSummarizer {
  private llmFactory: LLMFactory;
  private configInstance: ConfigManager;

  constructor() {
    this.llmFactory = LLMFactory.getInstance();
    this.configInstance = ConfigManager.getInstance();
    this.configInstance.get(SummarizarSetting.AI_SUMMARIZER_LLM_PROVIDER).then(
      (provider) => {
        logger.info(`Summarizer当前使用的LLM模型: ${provider}`);
      },
    );
  }

  async summarize(
    content: string,
    options?: Record<string, any>,
  ): Promise<Summary> {
    if (!content) {
      throw new Error("Content is required for summarization");
    }

    return RetryUtil.retryOperation(async () => {
      const llm = await this.llmFactory.getLLMProvider(
        await this.configInstance.get(
          SummarizarSetting.AI_SUMMARIZER_LLM_PROVIDER,
        ),
      );
      const response = await llm.createChatCompletion([
        {
          role: "system",
          content: getSummarizerSystemPrompt(),
        },
        {
          role: "user",
          content: getSummarizerUserPrompt({
            content,
            language: options?.language,
            minLength: options?.minLength,
            maxLength: options?.maxLength,
          }),
        },
      ], {
        temperature: 0.7,
        max_tokens: 4000,
        // response_format: { type: "json_object" }, // 关闭强制 JSON 模式，避免对长文本内容的兼容性问题
      });

      const completion = response.choices[0]?.message?.content;
      if (!completion) {
        throw new Error("未获取到有效的摘要结果");
      }

      try {
        // 尝试从 markdown 代码块中提取 JSON
        const jsonMatch = completion.match(/```json([\s\S]*?)```/) || completion.match(/```([\s\S]*?)```/);
        let jsonStr = "";

        if (jsonMatch && jsonMatch[1]) {
          jsonStr = jsonMatch[1].trim();
        } else {
          // 如果没有代码块，尝试寻找第一个 { 和最后一个 }
          const firstBrace = completion.indexOf('{');
          const lastBrace = completion.lastIndexOf('}');
          if (firstBrace !== -1 && lastBrace !== -1) {
            jsonStr = completion.substring(firstBrace, lastBrace + 1);
          } else {
            jsonStr = completion; // 兜底尝试直接解析
          }
        }

        const summary = JSON.parse(jsonStr) as Summary;
        if (
          !summary.title ||
          !summary.content
        ) {
          throw new Error("摘要结果格式不正确 (缺少 title 或 content)");
        }
        return summary;
      } catch (error) {
        logger.error(`JSON Parse Failed. Raw Output: ${completion.substring(0, 200)}...`);
        throw new Error(
          `解析摘要结果失败: ${error instanceof Error ? error.message : "未知错误"
          }`,
        );
      }
    });
  }

  async generateTitle(
    content: string,
    options?: Record<string, any>,
  ): Promise<string> {
    return RetryUtil.retryOperation(async () => {
      const llm = await this.llmFactory.getLLMProvider(
        await this.configInstance.get(
          SummarizarSetting.AI_SUMMARIZER_LLM_PROVIDER,
        ),
      );
      const response = await llm.createChatCompletion([
        {
          role: "system",
          content: getTitleSystemPrompt(),
        },
        {
          role: "user",
          content: getTitleUserPrompt({
            content,
            language: options?.language,
          }),
        },
      ], {
        temperature: 0.7,
        max_tokens: 100,
      });

      const title = response.choices[0]?.message?.content;
      if (!title) {
        throw new Error("未获取到有效的标题");
      }
      return title;
    });
  }
}
