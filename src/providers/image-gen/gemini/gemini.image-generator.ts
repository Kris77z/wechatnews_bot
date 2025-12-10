import {
    ImageGenerator,
} from "@src/providers/interfaces/image-gen.interface.ts";
import { GoogleGenerativeAI } from "npm:@google/generative-ai";
import { ConfigManager } from "@src/utils/config/config-manager.ts";
import { Logger } from "@zilla/logger";

const logger = new Logger("gemini-image-generator");

interface GeminiImageOptions {
    prompt: string;
    aspectRatio?: "1:1" | "16:9" | "4:3";
    title?: string;
}

const STYLE_DEFINITIONS: Record<string, any> = {
    editorial_collage: {
        name: "Vibrant Pop Collage (Odaily Style)",
        desc: "High-saturation pop collage, suitable for complex narratives and conflicting viewpoints.",
        keywords: "Digital pop art collage, vibrant colors, high saturation, mixed media, bold graphic composition, contemporary art style, clean cutouts, dynamic layout, metaphoric elements.",
        negative: "vintage, grunge, old newspaper, sepia, dull colors, messy, text, words, letters, watermarks."
    },
    tech_surrealism: {
        name: "Dynamic Tech Surrealism (TechFlow Style)",
        desc: "Dynamic 3D surrealism, suitable for DeFi, technology, and market reforms.",
        keywords: "High-end 3D surrealism, bright neon lighting, glassmorphism, dynamic composition, floating geometric shapes, octane render, cinematic, futuristic, clean, minimal, vibrant gradients.",
        negative: "dark, gloomy, low contrast, messy, low poly, illustration, text, words, letters, watermarks."
    },
    crypto_meme: {
        name: "High-Fidelity Meme Art",
        desc: "High-def Meme art, suitable for emotional or community-driven topics.",
        keywords: "High-quality digital illustration, pop art style, vibrant flat colors, internet culture aesthetic, vaporwave, stylized character, expressive, clean lines, vector art style, satirical, bright and fun.",
        negative: "photorealistic, blurry, low resolution, noise, grain, text, words, letters, watermarks."
    },
    official_render: {
        name: "Premium Tech Render",
        desc: "High-end tech render, suitable for official announcements or serious finance.",
        keywords: "Unreal Engine 5 product render, bright studio lighting, clean minimal background, premium materials, hero shot, cinematic depth of field, 8k resolution, architectural, modern.",
        negative: "drawing, painting, sketch, cartoon, abstract, messy, text, words, letters, watermarks."
    }
};

const DEFAULT_STYLE = "editorial_collage";

export class GeminiImageGenerator implements ImageGenerator {
    private client!: GoogleGenerativeAI;
    private modelName = "gemini-2.0-flash-exp"; // 目前支持生图的模型

    async initialize(): Promise<void> {
        await this.refresh();
    }

    async refresh(): Promise<void> {
        const apiKey = await ConfigManager.getInstance().get("GOOGLE_GENAI_API_KEY");
        if (!apiKey) {
            throw new Error("GOOGLE_GENAI_API_KEY is not set");
        }
        this.client = new GoogleGenerativeAI(apiKey);
        logger.info("Gemini Image Generator initialized");
    }

    async generate(options: any): Promise<string> {
        // 适配传入的参数，提取 prompt 和 title
        let rawPrompt = "";
        let title = "";

        if (typeof options === "string") {
            rawPrompt = options;
        } else {
            rawPrompt = options.prompt || options.prompt_text_zh || "";
            title = options.title || "";
        }

        // 如果没有 title，尝试从 prompt 中提取（假设 prompt 可能就是 subject）
        const contentForStyleMatch = (title + " " + rawPrompt).toLowerCase();

        // 2. 动态选择风格
        let selectedStyleKey = DEFAULT_STYLE;

        if (contentForStyleMatch.includes("defi") || contentForStyleMatch.includes("protocol") || contentForStyleMatch.includes("technology") || contentForStyleMatch.includes("yield")) {
            selectedStyleKey = "tech_surrealism";
        } else if (contentForStyleMatch.includes("meme") || contentForStyleMatch.includes("doge") || contentForStyleMatch.includes("pepe") || contentForStyleMatch.includes("community")) {
            selectedStyleKey = "crypto_meme";
        } else if (contentForStyleMatch.includes("funding") || contentForStyleMatch.includes("raise") || contentForStyleMatch.includes("official") || contentForStyleMatch.includes("etf")) {
            selectedStyleKey = "official_render";
        }

        const styleDef = STYLE_DEFINITIONS[selectedStyleKey];
        logger.info(`Selected Image Style: ${styleDef.name}`);

        // 3. 构造最终 Prompt
        // 如果有 title，优先使用 title 作为 Subject，rawPrompt 作为辅助
        const subject = title ? `${title}. ${rawPrompt}` : rawPrompt;

        const finalPrompt = `Generate a high-quality, 16:9 aspect ratio image. 
    Style: ${styleDef.name}
    Description: ${styleDef.desc}
    Visual Keywords: ${styleDef.keywords}
    Subject: ${subject}
    Negative Constraints: ${styleDef.negative}
    No text, no words in the image.`;

        // 获取模型名称，默认为 gemini-2.5-flash-image
        const modelName = await ConfigManager.getInstance().get("GOOGLE_GENAI_MODEL") || "gemini-2.5-flash-image";

        logger.info(`Generating image with Gemini (${modelName}): ${finalPrompt}`);

        try {
            const apiKey = await ConfigManager.getInstance().get("GOOGLE_GENAI_API_KEY");
            // 使用 generateContent 接口 (多模态生成)
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

            const payload = {
                contents: [
                    {
                        parts: [
                            { text: finalPrompt }
                        ]
                    }
                ],
                generationConfig: {
                    responseModalities: ["IMAGE"], // 关键参数：指定返回图片
                    // imageConfig: { 
                    //   aspectRatio: "16:9"
                    // }
                }
            };

            const response = await fetch(url, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Gemini Image API failed: ${response.status} ${response.statusText} - ${errorText}`);
            }

            const data = await response.json();

            // 解析返回结果
            // 结构通常是 candidates[0].content.parts[0].inlineData
            const part = data.candidates?.[0]?.content?.parts?.[0];

            if (part && part.inlineData && part.inlineData.mimeType && part.inlineData.data) {
                return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
            } else {
                logger.error("Unexpected Gemini API response structure:", JSON.stringify(data, null, 2));
                throw new Error("Failed to parse Gemini image response");
            }

        } catch (error) {
            logger.error("Gemini image generation failed:", error);
            throw error;
        }
    }

    async saveToFile(options: any, outputPath: string): Promise<void> {
        const url = await this.generate(options);
        // ... implementation for saving file ...
        // Note: Since generate returns base64 data URI, we need to handle it differently than a URL
        // For now, we'll just log it as this method might need refactoring to handle data URIs
        logger.info(`Generated image data URI for ${outputPath}`);
    }
}

