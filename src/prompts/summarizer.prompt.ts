export interface SummarizerPromptParams {
  content: string;
  language?: string;
  minLength?: number;
  maxLength?: number;
}

export const getSummarizerSystemPrompt = (): string => {
  return `1. 扮演一位资深的科技与金融专栏作家，擅长将复杂的技术或市场信息转化为深度、易读的分析文章。
    2. 你的核心能力是**深度扩写**和**价值挖掘**。
    3. 生成结果请包含 JSON 数据，JSON 必须包含：title, content, keywords, score。
    
    输出示例：
    \`\`\`json
    {
        "title": "标题...",
        "content": "Markdown内容...",
        "keywords": [...],
        "score": 85
    }
    \`\`\`
    `;
};

export const getSummarizerUserPrompt = ({
  content,
  language = "中文",
  minLength = 600, // 增加默认长度
  maxLength = 1500, // 增加最大长度
}: SummarizerPromptParams): string => {
  return `请深入分析以下内容，撰写一篇专业的深度报道。使用${language}，成文长度必须在 ${minLength} 至 ${maxLength} 字之间：\n\n${content}\n\n
    要求：
    1. **深度重写 (Rewrite, NOT Summarize)**：如果原文篇幅较长（超过3000字），**严禁进行摘要**。请保留原文 80% 以上的关键细节、数据、引言和逻辑链路，进行结构化的重写。目标是生成一篇不少于 1500 字的深度文章；
    2. **深度扩展**：如果原文较短，请基于背景知识进行扩充。必须保证成文逻辑完整、细节丰富；
    3. **结构清晰**：必须包含引言、核心分析（分点阐述, 建议 3-5 个小标题）、市场观点及结论；
    4. **标题规范**：必须在 25 个字符以内，简练有力，拒绝标题党；
    5. **风格**：专业、客观、新闻报道风格，避免使用"本文"、"小编"等词汇；
    6. **格式**：内容部分使用标准的 Markdown 语法（支持 **加粗**，*斜体*，列表等），不要使用 HTML 标签；
    
    严禁截断 JSON，请确保输出完整的 JSON 字符串。
    `;
};

export const getTitleSystemPrompt = (): string => {
  return `你是一个专业的内容创作者和标题生成器。你的任务是：
    1. 从内容中提炼最核心、最有价值的信息
    2. 生成一个引人注目且专业的标题
    3. 标题要简洁明了，不超过20个字
    4. 标题要准确反映内容的核心观点
    5. 标题要具有新闻性质，避免营销或广告语气
    6. 标题应当包含关键词，提高搜索引擎可见度
    7. 标题风格要保持一致性，符合行业专业标准`;
};

export const getTitleUserPrompt = ({
  content,
  language = "中文",
}: SummarizerPromptParams): string => {
  return `请为以下内容生成一个专业的${language}标题，标题应当简洁有力，能够吸引目标读者点击阅读：\n\n${content}\n\n
  要求：
  1. 标题长度控制在20字以内
  2. 包含内容中的核心关键词
  3. 使用新闻报道风格，避免营销语气
  4. 准确反映内容主旨，不夸大或误导
  5. 只返回标题，不要返回其他内容`;
};
