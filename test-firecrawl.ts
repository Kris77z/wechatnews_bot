
import FirecrawlApp from "npm:firecrawl";
import { ConfigManager } from "./src/utils/config/config-manager.ts";
import * as cheerio from "npm:cheerio";

async function testScrape() {
    const url = "https://www.techflowpost.com/article/detail_29459.html";
    console.log(`Testing scrape for: ${url}`);

    // Manually load .env for testing
    const envText = await Deno.readTextFile(".env");
    const env: Record<string, string> = {};
    for (const line of envText.split("\n")) {
        const [key, value] = line.split("=");
        if (key && value) {
            env[key.trim()] = value.trim();
        }
    }
    const apiKey = env["FIRE_CRAWL_API_KEY"].replace(/"/g, "").replace(/'/g, "");
    if (!apiKey) {
        console.error("API Key not found in .env");
        return;
    }
    console.log(`Using API Key: ${apiKey.substring(0, 5)}...`);

    const app = new FirecrawlApp({ apiKey });

    // Test 1: Markdown extract (Current method)
    console.log("\n--- Method 1: Default Markdown ---");
    const resultMarkdown = await app.scrapeUrl(url, { formats: ["markdown"] });
    if (resultMarkdown.markdown) {
        console.log(`Markdown Length: ${resultMarkdown.markdown.length}`);
        console.log(`Preview (first 200 chars): ${resultMarkdown.markdown.substring(0, 200)}`);
    } else {
        console.log("Markdown scrape failed");
    }

    // Test 2: HTML extract
    console.log("\n--- Method 2: HTML ---");
    const resultHtml = await app.scrapeUrl(url, { formats: ["html"] });
    if (resultHtml.html) {
        console.log(`HTML Length: ${resultHtml.html.length}`);
        const $ = cheerio.load(resultHtml.html);
        // Try to find the main content container specifically for TechFlow
        // Often it's in a specific class or id
        const content = $('body').text();
        console.log(`Body Text Length: ${content.length}`);
        console.log(`Preview (first 200 chars): ${content.substring(0, 200).replace(/\s+/g, ' ')}`);
    } else {
        console.log("HTML scrape failed");
    }
}

testScrape();
