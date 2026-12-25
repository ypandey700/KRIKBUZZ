const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

export function configuredModel() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  return process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
}

export function hasAiProviderKey() {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
}

async function readResponse(response, provider) {
  if (!response.ok) {
    const error = new Error(`${provider} returned ${response.status}`);
    error.statusCode = 502;
    throw error;
  }
  const data = await response.json();
  const text = provider === 'Gemini'
    ? data.output_text || (data.steps || [])
      .filter(step => step.type === 'model_output')
      .flatMap(step => step.content || [])
      .filter(part => part.type === 'text' && typeof part.text === 'string')
      .map(part => part.text)
      .join('\n')
    : data.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    const error = new Error(`${provider} returned no text`);
    error.statusCode = 502;
    throw error;
  }
  return { text: text.trim(), model: data.model };
}

async function requestGemini(instructions, input, maxOutputTokens) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  const response = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({ model, system_instruction: instructions, input, generation_config: { max_output_tokens: maxOutputTokens } }),
    signal: AbortSignal.timeout(15000)
  });
  const result = await readResponse(response, 'Gemini');
  return { ...result, provider: 'Gemini', model: result.model || model };
}

async function requestGroq(instructions, input, maxOutputTokens) {
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: instructions }, { role: 'user', content: input }],
      max_completion_tokens: maxOutputTokens
    }),
    signal: AbortSignal.timeout(15000)
  });
  const result = await readResponse(response, 'Groq');
  return { ...result, provider: 'Groq', model: result.model || model };
}

export async function generateText(instructions, input, maxOutputTokens = 180) {
  if (!hasAiProviderKey()) {
    const error = new Error('AI providers are not configured');
    error.statusCode = 503;
    throw error;
  }
  let geminiError;
  if (process.env.GEMINI_API_KEY) {
    try { return await requestGemini(instructions, input, maxOutputTokens); }
    catch (error) { geminiError = error; }
  }
  if (process.env.GROQ_API_KEY) {
    try { return await requestGroq(instructions, input, maxOutputTokens); }
    catch (error) {
      console.error('AI providers failed:', error.message, geminiError?.message || '');
      const unavailable = new Error('AI providers could not complete the request');
      unavailable.statusCode = 502;
      throw unavailable;
    }
  }
  console.error('Gemini request failed and no Groq backup is configured:', geminiError?.message || 'unknown error');
  const unavailable = new Error('AI provider could not complete the request');
  unavailable.statusCode = 502;
  throw unavailable;
}
