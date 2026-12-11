const MODEL_UNAVAILABLE_PATTERN = /\b(?:not found|not available|does not exist|not supported|unsupported|not enabled|not allowlisted|permission denied for (?:the )?model|no access to (?:the )?model)\b/i;
const MODEL_REFERENCE_PATTERN = /\bmodel\b|models\/[a-z0-9._-]+/i;

export function getModelCandidates(primary, configuredFallbacks, defaultFallbacks = []) {
  const configured = typeof configuredFallbacks === 'string'
    ? configuredFallbacks.split(',').map((item) => item.trim()).filter(Boolean)
    : [];
  const fallbacks = configured.length ? configured : defaultFallbacks;
  return [...new Set([primary, ...fallbacks].map((item) => String(item || '').trim()).filter(Boolean))];
}

export function isModelUnavailable(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.code ?? 0);
  const message = String(error?.message ?? error ?? '');
  return MODEL_REFERENCE_PATTERN.test(message)
    && MODEL_UNAVAILABLE_PATTERN.test(message)
    && (status === 0 || status === 400 || status === 403 || status === 404);
}

export async function runWithModelFallback({ candidates, invoke, service }) {
  const models = [...new Set((candidates || []).map((item) => String(item || '').trim()).filter(Boolean))];
  if (!models.length) throw new Error('No Gemini models are configured for ' + service + '.');

  const attempted = [];
  for (let index = 0; index < models.length; index += 1) {
    const model = models[index];
    try {
      const value = await invoke(model);
      return { model, value, fallbackUsed: index > 0, attemptedModels: [...attempted, model] };
    } catch (error) {
      if (!isModelUnavailable(error)) throw error;
      attempted.push(model);
      if (index === models.length - 1) {
        const unavailable = new Error(
          'None of the configured ' + service + ' models are available for this Gemini API key: '
          + attempted.join(', ')
          + '. Check model access or add another supported model to the fallback list.',
        );
        unavailable.name = 'ModelFallbackError';
        unavailable.statusCode = 503;
        unavailable.attemptedModels = attempted;
        unavailable.cause = error;
        throw unavailable;
      }
      console.warn(service + ' model "' + model + '" is unavailable; trying "' + models[index + 1] + '".');
    }
  }
  throw new Error('Unable to select a Gemini model for ' + service + '.');
}

export function getGeminiErrorMessage(error, apiKey, service) {
  if (error?.name === 'ModelFallbackError') return error.message;

  const status = Number(error?.status ?? error?.statusCode ?? error?.code ?? 0);
  if (status === 401) return 'Google rejected GEMINI_API_KEY. Create a valid Gemini API key and update the Render environment variable.';
  if (status === 403) return 'Google denied this Gemini request. Check that the Gemini API is enabled and this key/project has access to the requested feature.';
  if (status === 429) return 'Gemini API quota or rate limit reached. Check Google AI Studio usage limits and billing, then try again.';
  if (status === 400 && /api.?key|key format/i.test(String(error?.message || ''))) {
    return 'Google rejected the API key format. Generate a supported Gemini API key and update GEMINI_API_KEY.';
  }

  let detail = String(error?.message ?? '').trim();
  if (apiKey) detail = detail.split(apiKey).join('[redacted API key]');
  detail = detail.replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]');
  if (detail.length > 260) detail = detail.slice(0, 257) + '...';
  return service + ' failed' + (status ? ' (Google API HTTP ' + status + ')' : '')
    + (detail ? ': ' + detail : '. Check the server logs and Gemini API access.');
}
