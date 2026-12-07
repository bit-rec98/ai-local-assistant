// Lists the models your API key can use: npm run models
import { loadConfig } from './config.ts';

const config = loadConfig();
if (!config.apiKey) {
  console.error('Set LLM_API_KEY (e.g. in .env) first.');
  process.exit(1);
}

const res = await fetch(`${config.baseUrl}/models`, {
  headers: { Authorization: `Bearer ${config.apiKey}` },
});
if (!res.ok) {
  console.error(`Request failed (${res.status}):`, await res.text());
  process.exit(1);
}

const { data } = (await res.json()) as { data: { id: string }[] };
const ids = data.map((m) => m.id.replace(/^models\//, '')).sort();
console.log(`${ids.length} models available from ${config.provider}:\n`);
for (const id of ids) {
  const mark =
    id === config.model ? '  <- LLM_MODEL' : config.fallbackModels.includes(id) ? '  <- fallback' : '';
  console.log(`  ${id}${mark}`);
}
