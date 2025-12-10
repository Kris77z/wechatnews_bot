import FirecrawlApp from "npm:firecrawl";
import {
  ContentScraper,
  ScrapedContent,
  ScraperOptions,
} from "@src/modules/interfaces/scraper.interface.ts";
import { ConfigManager } from "@src/utils/config/config-manager.ts";
import { formatDate } from "@src/utils/common.ts";
import zod from "npm:zod";
import { Logger } from "@zilla/logger";

const logger = new Logger("fireCrawl-scraper");

// 1. 定义列表页的 Schema (只提取链接和标题)
const ArticleLinkSchema = zod.object({
  headline: zod.string(),
  link: zod.string(),
  date_posted: zod.string().optional(),
});

const ArticleListSchema = zod.object({
  articles: zod.array(ArticleLinkSchema),
});

export class FireCrawlScraper implements ContentScraper {
  private app!: FirecrawlApp;

  async refresh(): Promise<void> {
    const startTime = Date.now();
    this.app = new FirecrawlApp({
      apiKey: await ConfigManager.getInstance().get("FIRE_CRAWL_API_KEY"),
    });
    logger.debug(`FireCrawlApp 初始化完成, 耗时: ${Date.now() - startTime}ms`);
  }

  private generateId(url: string): string {
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 10000);
    const urlHash = url.split("").reduce((acc, char) => {
      return ((acc << 5) - acc + char.charCodeAt(0)) | 0;
    }, 0);
    return `fc_${timestamp}_${random}_${Math.abs(urlHash)}`;
  }

  async scrape(
    sourceId: string,
    options?: ScraperOptions,
  ): Promise<ScrapedContent[]> {
    try {
      await this.refresh();
      const startTime = Date.now();
      const currentDate = new Date().toLocaleDateString();

      // ==========================================
      // Step 1: 从列表页提取文章链接
      // ==========================================
      logger.info(`[FireCrawl] 正在分析列表页: ${sourceId}`);

      const listPrompt = `
      Analyze the content of the page and extract links to AI or LLM related articles/news.
      
      Rules:
      1. Focus on articles posted today (${currentDate}) or the latest news.
      2. Ignore navigation links, ads, or footer links.
      3. Return a JSON object with a list of articles, each containing 'headline', 'link', and optionally 'date_posted'.
      4. If the link is relative, make it absolute based on ${sourceId}.
      5. Translate headlines to Chinese if possible.
      
      Return format:
      {
        "articles": [
          { "headline": "...", "link": "...", "date_posted": "..." }
        ]
      }
      `;

      const listResult = await this.app.scrapeUrl(sourceId, {
        formats: ["extract"],
        extract: {
          prompt: listPrompt,
          schema: ArticleListSchema,
        },
      });

      if (!listResult.success || !listResult.extract?.articles) {
        logger.warn(`[FireCrawl] 列表页未提取到有效链接: ${sourceId}`);
        return [];
      }

      const articlesToFetch = listResult.extract.articles;
      logger.info(`[FireCrawl] 发现 ${articlesToFetch.length} 篇文章，准备深入抓取前 3 篇...`);

      // ==========================================
      // Step 2: 深入抓取每篇文章的正文
      // ==========================================
      const results: ScrapedContent[] = [];

      // 并发抓取，但限制并发数防止被封 (这里简单起见，使用 Promise.all，量大时建议用 p-limit)
      // 考虑到 FireCrawl 自身处理速度，我们逐个或小批次抓取更稳妥
      // 只抓取前 3 篇，避免浪费资源
      const targetArticles = articlesToFetch.slice(0, 3);

      for (const article of targetArticles) {
        try {
          logger.debug(`[FireCrawl] 正在抓取正文: ${article.headline} (${article.link})`);

          const detailResult = await this.app.scrapeUrl(article.link, {
            formats: ["markdown"],
            onlyMainContent: true, // 启用主内容提取模式，过滤导航栏和侧边栏
          });

          if (!detailResult.success || !detailResult.markdown) {
            logger.warn(`[FireCrawl] 正文抓取失败: ${article.link}`);
            continue;
          }

          results.push({
            id: this.generateId(article.link),
            title: article.headline,
            content: detailResult.markdown, // 这里拿到的是完整的 Markdown 正文
            url: article.link,
            publishDate: formatDate(article.date_posted || new Date().toISOString()),
            score: 0,
            metadata: {
              source: "fireCrawl",
              originalUrl: article.link,
              datePosted: article.date_posted,
            },
          });

          // 简单的延时，避免请求过快
          await new Promise(resolve => setTimeout(resolve, 1000));

        } catch (err) {
          logger.error(`[FireCrawl] 抓取单篇失败: ${article.link}`, err);
        }
      }

      logger.info(
        `[FireCrawl] 抓取完成. 成功: ${results.length}/${articlesToFetch.length}, 总耗时: ${Date.now() - startTime}ms`
      );

      return results;

    } catch (error) {
      logger.error("FireCrawl抓取流程异常:", error);
      throw error;
    }
  }
}
