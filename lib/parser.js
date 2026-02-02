/**
 * Parse agent conversation traces from various formats
 */

/**
 * Detect the format of the input data
 */
function detectFormat(data) {
  if (Array.isArray(data)) {
    const first = data[0];
    if (!first) return 'generic';
    
    // OpenAI chat format: { role, content, tool_calls? }
    if (first.role && ('content' in first || 'tool_calls' in first)) {
      if (first.tool_calls) return 'openai';
      // Could be either, check for Anthropic specifics
      if (first.content && Array.isArray(first.content)) return 'anthropic';
      return 'openai';
    }
    
    // Anthropic messages API format: { role, content: [{ type, text }] }
    if (first.role && first.content && Array.isArray(first.content)) {
      return 'anthropic';
    }
    
    // Generic event log format
    if (first.type || first.event) return 'generic';
  }
  
  // Single response object
  if (data.choices || data.model?.includes('gpt')) return 'openai-response';
  if (data.content && data.model?.includes('claude')) return 'anthropic-response';
  
  return 'generic';
}

/**
 * Parse OpenAI chat messages format
 */
function parseOpenAI(messages) {
  return messages.map((msg, idx) => {
    const parsed = {
      index: idx,
      role: msg.role,
      content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
      timestamp: msg.timestamp || null,
      toolCalls: [],
      toolResults: [],
    };
    
    // Parse tool calls
    if (msg.tool_calls) {
      parsed.toolCalls = msg.tool_calls.map(tc => ({
        id: tc.id,
        name: tc.function?.name || tc.name,
        arguments: tc.function?.arguments || tc.arguments,
      }));
    }
    
    // Tool result messages
    if (msg.role === 'tool') {
      parsed.toolResults = [{
        toolCallId: msg.tool_call_id,
        content: msg.content,
      }];
    }
    
    return parsed;
  });
}

/**
 * Parse Anthropic messages format
 */
function parseAnthropic(messages) {
  return messages.map((msg, idx) => {
    const parsed = {
      index: idx,
      role: msg.role,
      content: '',
      timestamp: msg.timestamp || null,
      toolCalls: [],
      toolResults: [],
    };
    
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block.type === 'text') {
          parsed.content += block.text;
        } else if (block.type === 'tool_use') {
          parsed.toolCalls.push({
            id: block.id,
            name: block.name,
            arguments: JSON.stringify(block.input),
          });
        } else if (block.type === 'tool_result') {
          parsed.toolResults.push({
            toolCallId: block.tool_use_id,
            content: typeof block.content === 'string' ? block.content : JSON.stringify(block.content),
            isError: block.is_error || false,
          });
        }
      }
    } else if (typeof msg.content === 'string') {
      parsed.content = msg.content;
    }
    
    return parsed;
  });
}

/**
 * Parse generic event log format
 */
function parseGeneric(events) {
  const messages = [];
  
  for (const event of events) {
    const type = event.type || event.event || 'unknown';
    
    if (type === 'message' || type === 'assistant' || type === 'user') {
      messages.push({
        index: messages.length,
        role: event.role || type,
        content: event.content || event.text || event.message || '',
        timestamp: event.timestamp || event.time || null,
        toolCalls: event.tool_calls || event.tools || [],
        toolResults: event.tool_results || [],
      });
    } else if (type === 'tool_call' || type === 'function_call') {
      // Standalone tool call event
      messages.push({
        index: messages.length,
        role: 'assistant',
        content: '',
        timestamp: event.timestamp || null,
        toolCalls: [{
          id: event.id || event.call_id,
          name: event.name || event.function,
          arguments: event.arguments || event.args || '{}',
        }],
        toolResults: [],
      });
    } else if (type === 'tool_result' || type === 'function_result') {
      messages.push({
        index: messages.length,
        role: 'tool',
        content: event.result || event.output || event.content || '',
        timestamp: event.timestamp || null,
        toolCalls: [],
        toolResults: [{
          toolCallId: event.call_id || event.tool_call_id,
          content: event.result || event.output || '',
          isError: event.error || event.is_error || false,
        }],
      });
    }
  }
  
  return messages;
}

/**
 * Main parse function
 */
export function parseTrace(data, formatHint = 'auto') {
  const format = formatHint === 'auto' ? detectFormat(data) : formatHint;
  
  let messages;
  
  switch (format) {
    case 'openai':
    case 'openai-response':
      messages = parseOpenAI(Array.isArray(data) ? data : data.choices?.[0]?.message ? [data.choices[0].message] : []);
      break;
    case 'anthropic':
    case 'anthropic-response':
      messages = parseAnthropic(Array.isArray(data) ? data : [data]);
      break;
    default:
      messages = parseGeneric(Array.isArray(data) ? data : [data]);
  }
  
  return {
    format,
    messages,
    metadata: {
      totalMessages: messages.length,
      userMessages: messages.filter(m => m.role === 'user').length,
      assistantMessages: messages.filter(m => m.role === 'assistant').length,
      toolMessages: messages.filter(m => m.role === 'tool').length,
    },
  };
}
