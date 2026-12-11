import { GoogleGenAI } from '@google/genai';
import { ACTION_TOOL_DECLARATIONS, normalizeActionCall } from '../shared/actionRegistry.mjs';
import { getGeminiErrorMessage, getModelCandidates, runWithModelFallback } from './modelFallback.mjs';

const CHAT_MODELS = getModelCandidates(
  process.env.GEMINI_CHAT_MODEL || 'gemini-3.8-flash',
  process.env.GEMINI_CHAT_FALLBACK_MODELS,
  ['gemini-3.6-flash', 'gemini-3.5-flash'],
);

const SYSTEM_INSTRUCTION = [
  'You are Mini Alexa, a practical, friendly personal AI assistant.',
  'Use the provided functions when the user asks to open a website, search or control YouTube, create reminders, manage tasks and notes, read or save explicitly approved memories, use Google Calendar/Gmail, automate an authorized browser tab, or use the paired Windows desktop companion.',
  'Never invent tool results or claim an operation completed when the tool did not confirm it.',
  'Browser-side tools are only queued for the user\'s browser. Say they are ready for the browser to execute, not completed.',
  'Reminders are persistent only when the private PostgreSQL workspace is connected; otherwise they are local to the active browser. Private task/note/memory features also require that workspace. Google tools require a connected Google account. Creating a Gmail draft never sends it; sending requires a separate explicit confirmation.',
  'Never request or expose API keys, passwords, access tokens, or other secrets.',
].join(' ');

function extractFunctionCalls(response) {
  if (Array.isArray(response?.functionCalls)) return response.functionCalls;
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return [];
  return parts.filter((part) => part?.functionCall).map((part) => part.functionCall);
}

function getModelParts(response) {
  return response?.candidates?.[0]?.content || { role: 'model', parts: [] };
}

/**
 * One chat entry point for Render and Netlify. Model-generated actions are normalized
 * through the same registry used by the browser before being passed to the client.
 */
export async function generateAssistantResponse({ message, apiKey, disableTools = false }) {
  const ai = new GoogleGenAI({ apiKey });
  const selected = await runWithModelFallback({
    candidates: CHAT_MODELS,
    service: 'Gemini chat',
    invoke: (model) => ai.models.generateContent({
      model,
      contents: message,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.4,
        maxOutputTokens: 900,
        ...(disableTools ? {} : {
          tools: [{ functionDeclarations: ACTION_TOOL_DECLARATIONS }],
          toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
        }),
      },
    }),
  });

  const calls = extractFunctionCalls(selected.value);
  if (calls.length === 0) {
    const text = selected.value.text?.trim();
    if (!text) throw new Error('Gemini returned an empty response.');
    return { text, actions: [], model: selected.model, fallbackUsed: selected.fallbackUsed };
  }

  const actions = [];
  const functionResponses = [];
  for (const call of calls.slice(0, 4)) {
    const name = typeof call?.name === 'string' ? call.name : '';
    const normalized = normalizeActionCall(name, call?.args);
    if (!normalized) {
      functionResponses.push({
        functionResponse: {
          name: name || 'unknown_action',
          id: call?.id,
          response: { status: 'invalid_argument', message: 'The action name or parameters are invalid. No action was executed.' },
        },
      });
      continue;
    }

    actions.push(normalized);
    functionResponses.push({
      functionResponse: {
        name,
        id: call?.id,
        response: {
          status: 'queued_for_browser',
          message: 'Validated and queued for the browser client. The client must execute it and report the actual result.',
        },
      },
    });
  }

  let text = '';
  try {
    const followup = await ai.models.generateContent({
      model: selected.model,
      contents: [
        { role: 'user', parts: [{ text: message }] },
        getModelParts(selected.value),
        { role: 'user', parts: functionResponses },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.4,
        maxOutputTokens: 500,
      },
    });
    text = followup.text?.trim() || '';
  } catch (error) {
    console.warn('Gemini action follow-up failed; returning a verified action summary.', error);
  }

  if (!text) {
    text = actions.length
      ? 'I have prepared the requested action for your browser. I will report its result after the browser handles it.'
      : 'I could not validate that action, so nothing was executed.';
  }

  return { text, actions, model: selected.model, fallbackUsed: selected.fallbackUsed };
}

export function getChatModelCandidates() {
  return [...CHAT_MODELS];
}

export { getGeminiErrorMessage };
